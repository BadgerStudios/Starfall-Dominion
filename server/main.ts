/**
 * Starfall: Dominion game server.
 *
 *   node server/dist/server.mjs
 *
 * Environment:
 *   PORT         port to listen on (default 8787)
 *   DATA_FILE    SQLite database path (default ./starfall.db)
 *   ADMIN_TOKEN  secret for the /admin routes. Admin routes are off when unset.
 *   CLIENT_DIR   folder holding the built client (default ./dist)
 *
 * Routes: /api/register, /api/login, /api/state, /api/command(s) for the solo
 * campaigns; /api/social/... (chat, players, alliance, market) for the shared
 * layer in server/social.ts and (profile, friends, presence) for
 * server/profiles.ts; /admin/... when ADMIN_TOKEN is set or on ADMIN_PORT. The
 * staff page (server/admin.ts) is GET /admin/ behind the same gate.
 *
 * Put a reverse proxy with TLS in front of this in production; it speaks plain HTTP.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import { brotliCompressSync, constants as zlib, gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import type { GameState } from '../src/sim/types';
import { ADMIN_HTML, ADMIN_PAGE_HEADERS, loopbackAdminOk } from './admin';
import { Profiles } from './profiles';
import type { BlockRow, FriendRequestRow, FriendRow, ProfileRow } from './profiles';
import { Social } from './social';
import { StoreService, type PaymentRow } from './store';
import type { AllianceRow, ChatRow, GoodKind, HelpRow, InviteRow, ListingRow, MemberRow, OrderRow, TradeRow } from './social';
import { World } from './world';
import type { Account, AuditRow, Result, Store } from './world';

const PORT = Number(process.env['PORT'] ?? 8787);
const DATA_FILE = process.env['DATA_FILE'] ?? './starfall.db';
const ADMIN_TOKEN = process.env['ADMIN_TOKEN'] ?? '';
const CLIENT_DIR = process.env['CLIENT_DIR'] ?? './dist';
/** Cap on total accounts, for a closed alpha. 0 means no cap. */
const MAX_ACCOUNTS = Math.max(0, Math.floor(Number(process.env['MAX_ACCOUNTS'] ?? 0)) || 0);
/** New accounts per address per hour. Raise it only for load tests. */
const SIGNUPS = Math.floor(Number(process.env['SIGNUPS_PER_HOUR'] ?? 0)) || undefined;
/** Paths to a certificate and key. With both set the server speaks HTTPS itself. */
/**
 * Set to 1 when a tunnel or reverse proxy on this machine sits in front of the
 * server. The per-address sign-up limit then reads the visitor's address from
 * the proxy's headers; without it every visitor would share the proxy's address.
 * Leave unset when players connect directly, or the header could be forged.
 */
const TRUST_PROXY = process.env['TRUST_PROXY'] === '1';
const TLS_CERT = process.env['TLS_CERT'] ?? '';
const TLS_KEY = process.env['TLS_KEY'] ?? '';
/**
 * A second listener on 127.0.0.1 only, for the server control panel on this
 * machine. Requests on it are trusted for /admin without a token. Never route
 * a tunnel or proxy at it; it is bound to loopback so nothing else can reach it.
 */
const ADMIN_PORT = Math.floor(Number(process.env['ADMIN_PORT'] ?? 0)) || 0;
const STARTED = Date.now();

/** One timestamped line on the console, which the control panel shows live. */
function logLine(tag: string, text: string): void {
  console.log(`${new Date().toISOString()} [${tag}] ${text}`);
}
const MAX_BODY = 4096;

/* ------------------------------------------------------------ sqlite store */

class SqliteStore implements Store {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        pass_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        token_hash TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        banned INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS accounts_token ON accounts(token_hash);
      CREATE TABLE IF NOT EXISTS states (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
        json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        accepted INTEGER NOT NULL,
        detail TEXT NOT NULL
      );
      -- Shared layer (server/social.ts).
      CREATE TABLE IF NOT EXISTS chat (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL,
        at INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS chat_channel ON chat(channel, id);
      CREATE TABLE IF NOT EXISTS mutes (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
        until INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS alliances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        tag TEXT NOT NULL UNIQUE,
        founder INTEGER NOT NULL REFERENCES accounts(id),
        created_at INTEGER NOT NULL,
        treasury INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS alliance_members (
        alliance_id INTEGER NOT NULL REFERENCES alliances(id),
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
        role TEXT NOT NULL,
        joined_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS alliance_members_alliance ON alliance_members(alliance_id);
      CREATE TABLE IF NOT EXISTS alliance_invites (
        alliance_id INTEGER NOT NULL REFERENCES alliances(id),
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        invited_by INTEGER NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (alliance_id, account_id)
      );
      CREATE TABLE IF NOT EXISTS listings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller INTEGER NOT NULL REFERENCES accounts(id),
        kind TEXT NOT NULL,
        item_id TEXT NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL,
        remaining INTEGER NOT NULL,
        price INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS listings_status ON listings(status, expires_at);
      CREATE INDEX IF NOT EXISTS listings_seller ON listings(seller);
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        buyer INTEGER NOT NULL REFERENCES accounts(id),
        kind TEXT NOT NULL,
        item_id TEXT NOT NULL DEFAULT '',
        quantity INTEGER NOT NULL,
        remaining INTEGER NOT NULL,
        price INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS orders_status ON orders(status, expires_at);
      CREATE INDEX IF NOT EXISTS orders_buyer ON orders(buyer);
      CREATE TABLE IF NOT EXISTS trades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        kind TEXT NOT NULL,
        item_id TEXT NOT NULL DEFAULT '',
        amount INTEGER NOT NULL,
        price INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS trades_good ON trades(kind, item_id, at);
      CREATE TABLE IF NOT EXISTS payments (
        ref TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL,
        product TEXT NOT NULL,
        intent TEXT NOT NULL DEFAULT '',
        at INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS payments_intent ON payments(intent);
      CREATE TABLE IF NOT EXISTS alliance_help (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        alliance_id INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        job_id INTEGER NOT NULL,
        what TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        helpers TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS alliance_help_open ON alliance_help(alliance_id, status);
      CREATE TABLE IF NOT EXISTS alliance_week (
        alliance_id INTEGER NOT NULL,
        week INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        baseline INTEGER NOT NULL,
        PRIMARY KEY (alliance_id, week, account_id)
      );
      CREATE TABLE IF NOT EXISTS social_meta (
        key TEXT PRIMARY KEY,
        value INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO social_meta (key, value) VALUES ('fee_sink', 0);
      -- Profiles, friends and blocks (server/profiles.ts).
      CREATE TABLE IF NOT EXISTS profiles (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
        bio TEXT NOT NULL DEFAULT '',
        emblem TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS friend_requests (
        from_id INTEGER NOT NULL REFERENCES accounts(id),
        to_id INTEGER NOT NULL REFERENCES accounts(id),
        at INTEGER NOT NULL,
        PRIMARY KEY (from_id, to_id)
      );
      CREATE INDEX IF NOT EXISTS friend_requests_to ON friend_requests(to_id);
      CREATE TABLE IF NOT EXISTS friends (
        a_id INTEGER NOT NULL REFERENCES accounts(id),
        b_id INTEGER NOT NULL REFERENCES accounts(id),
        since INTEGER NOT NULL,
        PRIMARY KEY (a_id, b_id),
        CHECK (a_id < b_id)
      );
      CREATE INDEX IF NOT EXISTS friends_b ON friends(b_id);
      CREATE TABLE IF NOT EXISTS blocks (
        blocker_id INTEGER NOT NULL REFERENCES accounts(id),
        blocked_id INTEGER NOT NULL REFERENCES accounts(id),
        at INTEGER NOT NULL,
        PRIMARY KEY (blocker_id, blocked_id)
      );
      CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
    `);
  }

  private row(r: Record<string, unknown> | undefined): Account | undefined {
    if (!r) return undefined;
    return {
      id: Number(r['id']),
      name: String(r['name']),
      passHash: String(r['pass_hash']),
      salt: String(r['salt']),
      tokenHash: String(r['token_hash']),
      createdAt: Number(r['created_at']),
      lastSeen: Number(r['last_seen']),
      banned: Number(r['banned']) === 1,
    };
  }

  accountByName(name: string): Account | undefined {
    return this.row(this.db.prepare('SELECT * FROM accounts WHERE name = ?').get(name) as Record<string, unknown> | undefined);
  }
  accountByTokenHash(hash: string): Account | undefined {
    if (!hash) return undefined;
    return this.row(this.db.prepare('SELECT * FROM accounts WHERE token_hash = ?').get(hash) as Record<string, unknown> | undefined);
  }
  accountById(id: number): Account | undefined {
    return this.row(this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined);
  }
  insertAccount(a: Omit<Account, 'id'>): Account {
    const info = this.db
      .prepare('INSERT INTO accounts (name, pass_hash, salt, token_hash, created_at, last_seen, banned) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(a.name, a.passHash, a.salt, a.tokenHash, a.createdAt, a.lastSeen, a.banned ? 1 : 0);
    return { ...a, id: Number(info.lastInsertRowid) };
  }
  updateAccount(a: Account): void {
    this.db
      .prepare('UPDATE accounts SET token_hash = ?, last_seen = ?, banned = ? WHERE id = ?')
      .run(a.tokenHash, a.lastSeen, a.banned ? 1 : 0, a.id);
  }
  loadState(accountId: number): GameState | undefined {
    const r = this.db.prepare('SELECT json FROM states WHERE account_id = ?').get(accountId) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as GameState) : undefined;
  }
  saveState(accountId: number, state: GameState): void {
    this.db
      .prepare('INSERT INTO states (account_id, json) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET json = excluded.json')
      .run(accountId, JSON.stringify(state));
  }
  audit(row: AuditRow): void {
    this.db
      .prepare('INSERT INTO audit (at, account_id, type, accepted, detail) VALUES (?, ?, ?, ?, ?)')
      .run(row.at, row.accountId, row.type, row.accepted ? 1 : 0, row.detail);
  }
  allAccounts(): Account[] {
    return (this.db.prepare('SELECT * FROM accounts ORDER BY id').all() as Record<string, unknown>[])
      .map((r) => this.row(r))
      .filter((a): a is Account => a !== undefined);
  }
  auditTail(limit: number): AuditRow[] {
    return (this.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(limit) as Record<string, unknown>[]).map((r) => ({
      at: Number(r['at']),
      accountId: Number(r['account_id']),
      type: String(r['type']),
      accepted: Number(r['accepted']) === 1,
      detail: String(r['detail']),
    }));
  }

  /* ----------------------------------------------------- shared layer */

  private depth = 0;

  /** One SQLite transaction; nested calls join the outer one. */
  transaction<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    this.depth += 1;
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth -= 1;
    }
  }

  private chatRow(r: Record<string, unknown>): ChatRow {
    return {
      id: Number(r['id']),
      channel: String(r['channel']),
      at: Number(r['at']),
      accountId: Number(r['account_id']),
      name: String(r['name']),
      text: String(r['text']),
    };
  }
  chatInsert(row: Omit<ChatRow, 'id'>): ChatRow {
    const info = this.db
      .prepare('INSERT INTO chat (channel, at, account_id, name, text) VALUES (?, ?, ?, ?, ?)')
      .run(row.channel, row.at, row.accountId, row.name, row.text);
    return { ...row, id: Number(info.lastInsertRowid) };
  }
  chatSince(channel: string, sinceId: number, limit: number): ChatRow[] {
    return (this.db.prepare('SELECT * FROM chat WHERE channel = ? AND id > ? ORDER BY id LIMIT ?').all(channel, sinceId, limit) as Record<string, unknown>[]).map(
      (r) => this.chatRow(r),
    );
  }
  dmThreads(accountId: number, limit: number): ChatRow[] {
    return (
      this.db
        .prepare(
          `SELECT c.* FROM chat c JOIN (SELECT channel, MAX(id) AS mid FROM chat WHERE channel LIKE ? OR channel LIKE ? GROUP BY channel) t
           ON c.id = t.mid ORDER BY c.id DESC LIMIT ?`,
        )
        .all(`dm:${accountId}:%`, `dm:%:${accountId}`, limit) as Record<string, unknown>[]
    ).map((r) => this.chatRow(r));
  }
  chatTrim(channel: string, keep: number): void {
    this.db
      .prepare('DELETE FROM chat WHERE channel = ? AND id NOT IN (SELECT id FROM chat WHERE channel = ? ORDER BY id DESC LIMIT ?)')
      .run(channel, channel, keep);
  }
  muteUntil(accountId: number): number {
    const r = this.db.prepare('SELECT until FROM mutes WHERE account_id = ?').get(accountId) as { until: number } | undefined;
    return r ? Number(r.until) : 0;
  }
  setMute(accountId: number, until: number): void {
    this.db.prepare('INSERT INTO mutes (account_id, until) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET until = excluded.until').run(accountId, until);
  }

  private allianceRow(r: Record<string, unknown> | undefined): AllianceRow | undefined {
    if (!r) return undefined;
    return {
      id: Number(r['id']),
      name: String(r['name']),
      tag: String(r['tag']),
      founder: Number(r['founder']),
      createdAt: Number(r['created_at']),
      treasury: Number(r['treasury']),
    };
  }
  allianceInsert(row: Omit<AllianceRow, 'id'>): AllianceRow {
    const info = this.db
      .prepare('INSERT INTO alliances (name, tag, founder, created_at, treasury) VALUES (?, ?, ?, ?, ?)')
      .run(row.name, row.tag, row.founder, row.createdAt, row.treasury);
    return { ...row, id: Number(info.lastInsertRowid) };
  }
  allianceById(id: number): AllianceRow | undefined {
    return this.allianceRow(this.db.prepare('SELECT * FROM alliances WHERE id = ?').get(id) as Record<string, unknown> | undefined);
  }
  allianceByName(nameLower: string): AllianceRow | undefined {
    return this.allianceRow(this.db.prepare('SELECT * FROM alliances WHERE name = ? COLLATE NOCASE').get(nameLower) as Record<string, unknown> | undefined);
  }
  allianceByTag(tag: string): AllianceRow | undefined {
    return this.allianceRow(this.db.prepare('SELECT * FROM alliances WHERE tag = ?').get(tag) as Record<string, unknown> | undefined);
  }
  allianceUpdate(row: AllianceRow): void {
    this.db.prepare('UPDATE alliances SET founder = ?, treasury = ? WHERE id = ?').run(row.founder, row.treasury, row.id);
  }
  allianceDelete(id: number): void {
    this.db.prepare('DELETE FROM alliance_members WHERE alliance_id = ?').run(id);
    this.db.prepare('DELETE FROM alliances WHERE id = ?').run(id);
  }
  allAlliances(): AllianceRow[] {
    return (this.db.prepare('SELECT * FROM alliances ORDER BY id').all() as Record<string, unknown>[])
      .map((r) => this.allianceRow(r))
      .filter((a): a is AllianceRow => a !== undefined);
  }
  private memberRow(r: Record<string, unknown>): MemberRow {
    return {
      allianceId: Number(r['alliance_id']),
      accountId: Number(r['account_id']),
      role: String(r['role']) as MemberRow['role'],
      joinedAt: Number(r['joined_at']),
    };
  }
  memberInsert(row: MemberRow): void {
    this.db
      .prepare('INSERT INTO alliance_members (alliance_id, account_id, role, joined_at) VALUES (?, ?, ?, ?)')
      .run(row.allianceId, row.accountId, row.role, row.joinedAt);
  }
  memberByAccount(accountId: number): MemberRow | undefined {
    const r = this.db.prepare('SELECT * FROM alliance_members WHERE account_id = ?').get(accountId) as Record<string, unknown> | undefined;
    return r ? this.memberRow(r) : undefined;
  }
  membersOf(allianceId: number): MemberRow[] {
    return (this.db.prepare('SELECT * FROM alliance_members WHERE alliance_id = ? ORDER BY joined_at').all(allianceId) as Record<string, unknown>[]).map((r) =>
      this.memberRow(r),
    );
  }
  memberUpdate(row: MemberRow): void {
    this.db.prepare('UPDATE alliance_members SET role = ? WHERE alliance_id = ? AND account_id = ?').run(row.role, row.allianceId, row.accountId);
  }
  memberDelete(allianceId: number, accountId: number): void {
    this.db.prepare('DELETE FROM alliance_members WHERE alliance_id = ? AND account_id = ?').run(allianceId, accountId);
  }
  private inviteRow(r: Record<string, unknown>): InviteRow {
    return { allianceId: Number(r['alliance_id']), accountId: Number(r['account_id']), invitedBy: Number(r['invited_by']), at: Number(r['at']) };
  }
  inviteInsert(row: InviteRow): void {
    this.db
      .prepare('INSERT INTO alliance_invites (alliance_id, account_id, invited_by, at) VALUES (?, ?, ?, ?)')
      .run(row.allianceId, row.accountId, row.invitedBy, row.at);
  }
  inviteGet(allianceId: number, accountId: number): InviteRow | undefined {
    const r = this.db.prepare('SELECT * FROM alliance_invites WHERE alliance_id = ? AND account_id = ?').get(allianceId, accountId) as
      | Record<string, unknown>
      | undefined;
    return r ? this.inviteRow(r) : undefined;
  }
  invitesFor(accountId: number): InviteRow[] {
    return (this.db.prepare('SELECT * FROM alliance_invites WHERE account_id = ? ORDER BY at').all(accountId) as Record<string, unknown>[]).map((r) => this.inviteRow(r));
  }
  invitesOf(allianceId: number): InviteRow[] {
    return (this.db.prepare('SELECT * FROM alliance_invites WHERE alliance_id = ? ORDER BY at').all(allianceId) as Record<string, unknown>[]).map((r) => this.inviteRow(r));
  }
  inviteDelete(allianceId: number, accountId: number): void {
    this.db.prepare('DELETE FROM alliance_invites WHERE alliance_id = ? AND account_id = ?').run(allianceId, accountId);
  }
  invitesDeleteFor(accountId: number): void {
    this.db.prepare('DELETE FROM alliance_invites WHERE account_id = ?').run(accountId);
  }
  invitesDeleteOf(allianceId: number): void {
    this.db.prepare('DELETE FROM alliance_invites WHERE alliance_id = ?').run(allianceId);
  }

  private listingRow(r: Record<string, unknown>): ListingRow {
    return {
      id: Number(r['id']),
      seller: Number(r['seller']),
      kind: String(r['kind']) as ListingRow['kind'],
      itemId: String(r['item_id']),
      quantity: Number(r['quantity']),
      remaining: Number(r['remaining']),
      price: Number(r['price']),
      createdAt: Number(r['created_at']),
      expiresAt: Number(r['expires_at']),
      status: String(r['status']) as ListingRow['status'],
    };
  }
  listingInsert(row: Omit<ListingRow, 'id'>): ListingRow {
    const info = this.db
      .prepare('INSERT INTO listings (seller, kind, item_id, quantity, remaining, price, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.seller, row.kind, row.itemId, row.quantity, row.remaining, row.price, row.createdAt, row.expiresAt, row.status);
    return { ...row, id: Number(info.lastInsertRowid) };
  }
  listingById(id: number): ListingRow | undefined {
    const r = this.db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.listingRow(r) : undefined;
  }
  listingUpdate(row: ListingRow): void {
    this.db.prepare('UPDATE listings SET remaining = ?, status = ? WHERE id = ?').run(row.remaining, row.status, row.id);
  }
  listingsOpen(): ListingRow[] {
    return (this.db.prepare("SELECT * FROM listings WHERE status = 'open' ORDER BY id").all() as Record<string, unknown>[]).map((r) => this.listingRow(r));
  }
  listingsBySeller(accountId: number): ListingRow[] {
    return (this.db.prepare('SELECT * FROM listings WHERE seller = ? ORDER BY id').all(accountId) as Record<string, unknown>[]).map((r) => this.listingRow(r));
  }
  sinkAdd(amount: number): void {
    this.db.prepare("UPDATE social_meta SET value = value + ? WHERE key = 'fee_sink'").run(amount);
  }
  sinkTotal(): number {
    const r = this.db.prepare("SELECT value FROM social_meta WHERE key = 'fee_sink'").get() as { value: number } | undefined;
    return r ? Number(r.value) : 0;
  }
  private orderRow(r: Record<string, unknown>): OrderRow {
    return {
      id: Number(r['id']),
      buyer: Number(r['buyer']),
      kind: String(r['kind']) as OrderRow['kind'],
      itemId: String(r['item_id']),
      quantity: Number(r['quantity']),
      remaining: Number(r['remaining']),
      price: Number(r['price']),
      createdAt: Number(r['created_at']),
      expiresAt: Number(r['expires_at']),
      status: String(r['status']) as OrderRow['status'],
    };
  }
  orderInsert(row: Omit<OrderRow, 'id'>): OrderRow {
    const info = this.db
      .prepare('INSERT INTO orders (buyer, kind, item_id, quantity, remaining, price, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.buyer, row.kind, row.itemId, row.quantity, row.remaining, row.price, row.createdAt, row.expiresAt, row.status);
    return { ...row, id: Number(info.lastInsertRowid) };
  }
  orderById(id: number): OrderRow | undefined {
    const r = this.db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.orderRow(r) : undefined;
  }
  orderUpdate(row: OrderRow): void {
    this.db.prepare('UPDATE orders SET remaining = ?, status = ? WHERE id = ?').run(row.remaining, row.status, row.id);
  }
  ordersOpen(): OrderRow[] {
    return (this.db.prepare("SELECT * FROM orders WHERE status = 'open' ORDER BY id").all() as Record<string, unknown>[]).map((r) => this.orderRow(r));
  }
  ordersByBuyer(accountId: number): OrderRow[] {
    return (this.db.prepare('SELECT * FROM orders WHERE buyer = ? ORDER BY id').all(accountId) as Record<string, unknown>[]).map((r) => this.orderRow(r));
  }
  tradeInsert(row: Omit<TradeRow, 'id'>): void {
    this.db.prepare('INSERT INTO trades (at, kind, item_id, amount, price) VALUES (?, ?, ?, ?, ?)').run(row.at, row.kind, row.itemId, row.amount, row.price);
  }
  private paymentRow(r: Record<string, unknown>): PaymentRow {
    return {
      ref: String(r['ref']),
      accountId: Number(r['account_id']),
      product: String(r['product']),
      intent: String(r['intent']),
      at: Number(r['at']),
      status: String(r['status']) as PaymentRow['status'],
    };
  }
  paymentByRef(ref: string): PaymentRow | undefined {
    const r = this.db.prepare('SELECT * FROM payments WHERE ref = ?').get(ref) as Record<string, unknown> | undefined;
    return r ? this.paymentRow(r) : undefined;
  }
  paymentByIntent(intent: string): PaymentRow | undefined {
    if (!intent) return undefined;
    const r = this.db.prepare('SELECT * FROM payments WHERE intent = ?').get(intent) as Record<string, unknown> | undefined;
    return r ? this.paymentRow(r) : undefined;
  }
  paymentInsert(row: PaymentRow): void {
    this.db.prepare('INSERT OR IGNORE INTO payments (ref, account_id, product, intent, at, status) VALUES (?, ?, ?, ?, ?, ?)').run(row.ref, row.accountId, row.product, row.intent, row.at, row.status);
  }
  paymentUpdate(row: PaymentRow): void {
    this.db.prepare('UPDATE payments SET status = ? WHERE ref = ?').run(row.status, row.ref);
  }
  paymentsRecent(limit: number): PaymentRow[] {
    return (this.db.prepare('SELECT * FROM payments ORDER BY at DESC LIMIT ?').all(limit) as Record<string, unknown>[]).map((r) => this.paymentRow(r));
  }
  private helpRow(r: Record<string, unknown>): HelpRow {
    let helpers: number[] = [];
    try {
      const raw = JSON.parse(String(r['helpers'] ?? '[]')) as unknown;
      if (Array.isArray(raw)) helpers = raw.filter((n): n is number => Number.isInteger(n));
    } catch {
      helpers = [];
    }
    return {
      id: Number(r['id']),
      allianceId: Number(r['alliance_id']),
      accountId: Number(r['account_id']),
      jobId: Number(r['job_id']),
      what: String(r['what']),
      createdAt: Number(r['created_at']),
      helpers,
      status: String(r['status']) as HelpRow['status'],
    };
  }
  helpInsert(row: Omit<HelpRow, 'id'>): HelpRow {
    const info = this.db
      .prepare('INSERT INTO alliance_help (alliance_id, account_id, job_id, what, created_at, helpers, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.allianceId, row.accountId, row.jobId, row.what, row.createdAt, JSON.stringify(row.helpers), row.status);
    return { ...row, id: Number(info.lastInsertRowid) };
  }
  helpById(id: number): HelpRow | undefined {
    const r = this.db.prepare('SELECT * FROM alliance_help WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.helpRow(r) : undefined;
  }
  helpUpdate(row: HelpRow): void {
    this.db.prepare('UPDATE alliance_help SET helpers = ?, status = ? WHERE id = ?').run(JSON.stringify(row.helpers), row.status, row.id);
  }
  helpsOpen(allianceId: number): HelpRow[] {
    return (this.db.prepare("SELECT * FROM alliance_help WHERE alliance_id = ? AND status = 'open' ORDER BY id").all(allianceId) as Record<string, unknown>[]).map((r) => this.helpRow(r));
  }
  weekBaseline(allianceId: number, week: number, accountId: number): number | undefined {
    const r = this.db.prepare('SELECT baseline FROM alliance_week WHERE alliance_id = ? AND week = ? AND account_id = ?').get(allianceId, week, accountId) as
      | { baseline: number }
      | undefined;
    return r ? Number(r.baseline) : undefined;
  }
  setWeekBaseline(allianceId: number, week: number, accountId: number, units: number): void {
    this.db.prepare('INSERT OR REPLACE INTO alliance_week (alliance_id, week, account_id, baseline) VALUES (?, ?, ?, ?)').run(allianceId, week, accountId, units);
  }
  tradesFor(kind: GoodKind, itemId: string, since: number): TradeRow[] {
    return (this.db.prepare('SELECT * FROM trades WHERE kind = ? AND item_id = ? AND at >= ? ORDER BY id').all(kind, itemId, since) as Record<string, unknown>[]).map((r) => ({
      id: Number(r['id']),
      at: Number(r['at']),
      kind: String(r['kind']) as GoodKind,
      itemId: String(r['item_id']),
      amount: Number(r['amount']),
      price: Number(r['price']),
    }));
  }

  /* ------------------------------------------- profiles, friends, blocks */

  profileGet(accountId: number): ProfileRow | undefined {
    const r = this.db.prepare('SELECT * FROM profiles WHERE account_id = ?').get(accountId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    return {
      accountId: Number(r['account_id']),
      bio: String(r['bio']),
      emblem: String(r['emblem']),
      title: String(r['title']),
      createdAt: Number(r['created_at']),
      updatedAt: Number(r['updated_at']),
    };
  }
  profileUpsert(row: ProfileRow): void {
    this.db
      .prepare(
        'INSERT INTO profiles (account_id, bio, emblem, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(account_id) DO UPDATE SET bio = excluded.bio, emblem = excluded.emblem, title = excluded.title, updated_at = excluded.updated_at',
      )
      .run(row.accountId, row.bio, row.emblem, row.title, row.createdAt, row.updatedAt);
  }
  private requestRow(r: Record<string, unknown>): FriendRequestRow {
    return { fromId: Number(r['from_id']), toId: Number(r['to_id']), at: Number(r['at']) };
  }
  friendRequestInsert(row: FriendRequestRow): void {
    this.db.prepare('INSERT INTO friend_requests (from_id, to_id, at) VALUES (?, ?, ?)').run(row.fromId, row.toId, row.at);
  }
  friendRequestGet(fromId: number, toId: number): FriendRequestRow | undefined {
    const r = this.db.prepare('SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ?').get(fromId, toId) as Record<string, unknown> | undefined;
    return r ? this.requestRow(r) : undefined;
  }
  friendRequestsFrom(accountId: number): FriendRequestRow[] {
    return (this.db.prepare('SELECT * FROM friend_requests WHERE from_id = ? ORDER BY at').all(accountId) as Record<string, unknown>[]).map((r) => this.requestRow(r));
  }
  friendRequestsTo(accountId: number): FriendRequestRow[] {
    return (this.db.prepare('SELECT * FROM friend_requests WHERE to_id = ? ORDER BY at').all(accountId) as Record<string, unknown>[]).map((r) => this.requestRow(r));
  }
  friendRequestsDeleteBetween(a: number, b: number): void {
    this.db.prepare('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').run(a, b, b, a);
  }
  private friendRow(r: Record<string, unknown>): FriendRow {
    return { aId: Number(r['a_id']), bId: Number(r['b_id']), since: Number(r['since']) };
  }
  friendInsert(row: FriendRow): void {
    this.db.prepare('INSERT INTO friends (a_id, b_id, since) VALUES (?, ?, ?)').run(row.aId, row.bId, row.since);
  }
  friendGet(a: number, b: number): FriendRow | undefined {
    const r = this.db.prepare('SELECT * FROM friends WHERE a_id = ? AND b_id = ?').get(a, b) as Record<string, unknown> | undefined;
    return r ? this.friendRow(r) : undefined;
  }
  friendsOf(accountId: number): FriendRow[] {
    return (this.db.prepare('SELECT * FROM friends WHERE a_id = ? OR b_id = ? ORDER BY since').all(accountId, accountId) as Record<string, unknown>[]).map((r) =>
      this.friendRow(r),
    );
  }
  friendDelete(a: number, b: number): void {
    this.db.prepare('DELETE FROM friends WHERE a_id = ? AND b_id = ?').run(a, b);
  }
  private blockRow(r: Record<string, unknown>): BlockRow {
    return { blockerId: Number(r['blocker_id']), blockedId: Number(r['blocked_id']), at: Number(r['at']) };
  }
  blockInsert(row: BlockRow): void {
    this.db.prepare('INSERT INTO blocks (blocker_id, blocked_id, at) VALUES (?, ?, ?)').run(row.blockerId, row.blockedId, row.at);
  }
  blockGet(blockerId: number, blockedId: number): BlockRow | undefined {
    const r = this.db.prepare('SELECT * FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blockerId, blockedId) as Record<string, unknown> | undefined;
    return r ? this.blockRow(r) : undefined;
  }
  blocksBy(blockerId: number): BlockRow[] {
    return (this.db.prepare('SELECT * FROM blocks WHERE blocker_id = ? ORDER BY at').all(blockerId) as Record<string, unknown>[]).map((r) => this.blockRow(r));
  }
  blocksOf(blockedId: number): BlockRow[] {
    return (this.db.prepare('SELECT * FROM blocks WHERE blocked_id = ? ORDER BY at').all(blockedId) as Record<string, unknown>[]).map((r) => this.blockRow(r));
  }
  blockDelete(blockerId: number, blockedId: number): void {
    this.db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, blockedId);
  }
}

/* ------------------------------------------------------------------ http */

const store = new SqliteStore(DATA_FILE);
const clock = (): number => Date.now();
const world = new World(store, clock, {
  maxAccounts: MAX_ACCOUNTS,
  ...(SIGNUPS ? { signupsPerHour: SIGNUPS } : {}),
});
const social = new Social(store, world, clock);
const profiles = new Profiles(store, world, clock);
const shop = new StoreService(store, world, clock, {
  stripeKey: process.env['STRIPE_SECRET_KEY'] ?? '',
  webhookSecret: process.env['STRIPE_WEBHOOK_SECRET'] ?? '',
  publicUrl: process.env['PUBLIC_URL'] ?? 'https://starfall.badgerstudios.net/',
});

/** A body as text, for the payment webhook, whose signature covers the exact bytes. */
function readRaw(req: IncomingMessage, limit = 65536): Promise<string | null> {
  return new Promise((resolveRaw) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        resolveRaw(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveRaw(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolveRaw(null));
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

function reply<T>(res: ServerResponse, result: Result<T>): void {
  if (result.ok) send(res, 200, result.value);
  else send(res, result.status, { error: result.error });
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        resolve(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function bearer(req: IncomingMessage): string {
  const header = req.headers['authorization'] ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

const LOCAL_ADMIN = Symbol('localAdmin');

function isAdmin(req: IncomingMessage): boolean {
  if ((req as IncomingMessage & { [LOCAL_ADMIN]?: boolean })[LOCAL_ADMIN] === true) return true;
  if (!ADMIN_TOKEN) return false;
  const given = Buffer.from(bearer(req));
  const want = Buffer.from(ADMIN_TOKEN);
  return given.length === want.length && timingSafeEqual(given, want);
}

function header(req: IncomingMessage, name: string): string {
  const value = req.headers[name];
  return (Array.isArray(value) ? value[value.length - 1] : value) ?? '';
}

/** The visitor's address: the socket's, or behind a trusted proxy the one the proxy reports. */
function clientAddress(req: IncomingMessage): string {
  const direct = req.socket.remoteAddress ?? 'unknown';
  if (!TRUST_PROXY) return direct;
  // The right-most forwarded entry is the one our own proxy added.
  const forwarded = header(req, 'x-forwarded-for').split(',').pop()?.trim() ?? '';
  return (header(req, 'cf-connecting-ip').trim() || forwarded || direct).slice(0, 64);
}

let clientHtml = '';
try {
  clientHtml = readFileSync(join(CLIENT_DIR, 'index.html'), 'utf8');
} catch {
  clientHtml = '';
}

/* ------------------------------------------------------------- static files */

const CLIENT_ROOT = resolve(CLIENT_DIR);

/** The only file types the client folder serves. Anything else is a 404. */
const TYPES: Record<string, { type: string; text: boolean }> = {
  '.html': { type: 'text/html; charset=utf-8', text: true },
  '.js': { type: 'text/javascript; charset=utf-8', text: true },
  '.css': { type: 'text/css; charset=utf-8', text: true },
  '.json': { type: 'application/json; charset=utf-8', text: true },
  '.webmanifest': { type: 'application/manifest+json; charset=utf-8', text: true },
  '.svg': { type: 'image/svg+xml', text: true },
  '.png': { type: 'image/png', text: false },
  '.jpg': { type: 'image/jpeg', text: false },
  '.webp': { type: 'image/webp', text: false },
  '.avif': { type: 'image/avif', text: false },
  '.glb': { type: 'model/gltf-binary', text: false },
  '.woff2': { type: 'font/woff2', text: false },
};

/** Compressed copies of text files, keyed by path, encoding and modification time. */
const packed = new Map<string, Buffer>();

function encodingFor(req: IncomingMessage): 'br' | 'gzip' | '' {
  const accept = String(req.headers['accept-encoding'] ?? '');
  return /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
}

/**
 * Serve a file from the built client. Paths are resolved inside CLIENT_ROOT
 * and refused if they climb out of it or name a hidden file. Text is sent
 * compressed; everything carries an ETag so repeat visits cost a 304.
 */
function serveStatic(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  let rel: string;
  try {
    rel = decodeURIComponent(path === '/' ? '/index.html' : path);
  } catch {
    return false;
  }
  if (rel.includes('\0') || rel.includes('\\') || rel.split('/').some((part) => part.startsWith('.'))) return false;
  const file = resolve(CLIENT_ROOT, '.' + rel);
  if (!file.startsWith(CLIENT_ROOT + sep)) return false;
  const kind = TYPES[extname(file).toLowerCase()];
  if (!kind) return false;
  let info;
  try {
    info = statSync(file);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;

  const tag = `"${createHash('sha1').update(`${file}:${info.size}:${info.mtimeMs}`).digest('base64url').slice(0, 16)}"`;
  const page = kind.type.startsWith('text/html') || rel === '/sw.js';
  const headers: Record<string, string> = {
    'content-type': kind.type,
    etag: tag,
    // The page and worker must pick up a new release at once; art can be cached a day.
    'cache-control': page ? 'no-cache' : 'public, max-age=86400',
    'x-content-type-options': 'nosniff',
    vary: 'accept-encoding',
  };
  if (req.headers['if-none-match'] === tag) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }

  const encoding = kind.text ? encodingFor(req) : '';
  if (encoding) {
    const key = `${file}:${encoding}:${info.mtimeMs}`;
    let body = packed.get(key);
    if (!body) {
      const raw = readFileSync(file);
      body =
        encoding === 'br'
          ? brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9, [zlib.BROTLI_PARAM_SIZE_HINT]: raw.length } })
          : gzipSync(raw, { level: 9 });
      packed.set(key, body);
    }
    headers['content-encoding'] = encoding;
    headers['content-length'] = String(body.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }

  headers['content-length'] = String(info.size);
  res.writeHead(200, headers);
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
  return true;
}

/**
 * The Android and desktop shells load the page from their own origin and call
 * this server across origins. Only those origins are allowed; the browser
 * build is same-origin and never needs this. Sessions are bearer tokens, so
 * no cookies are exposed by it.
 */
const SHELL_ORIGINS = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost', 'null']);

function allowShell(req: IncomingMessage, res: ServerResponse): void {
  const origin = String(req.headers['origin'] ?? '');
  if (!SHELL_ORIGINS.has(origin)) return;
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  res.setHeader('access-control-allow-headers', 'authorization, content-type');
  res.setHeader('access-control-max-age', '600');
  res.setHeader('vary', 'origin');
}

const handler: RequestListener = (req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname;
    const address = clientAddress(req);
    allowShell(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });

    if (req.method === 'POST' && (path === '/api/register' || path === '/api/login')) {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      const result = path === '/api/register' ? world.register(body['name'], body['password'], address) : world.login(body['name'], body['password']);
      logLine(path === '/api/register' ? 'signup' : 'login', `${String(body['name'] ?? '').slice(0, 20)} ${result.ok ? 'ok' : `refused (${result.error})`}`);
      return reply(res, result);
    }
    if (req.method === 'GET' && path === '/api/state') return reply(res, world.state(bearer(req)));
    if (req.method === 'POST' && path === '/api/command') {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      return reply(res, world.command(bearer(req), body['command']));
    }
    if (req.method === 'POST' && path === '/api/commands') {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      return reply(res, world.commands(bearer(req), body['commands']));
    }

    if (path.startsWith('/api/social/')) {
      const token = bearer(req);
      const rest = path.slice('/api/social/'.length);
      if (req.method === 'GET') {
        if (rest.startsWith('chat/')) return reply(res, social.read(token, decodeURIComponent(rest.slice(5)), Number(url.searchParams.get('since') ?? 0)));
        if (rest === 'players') return reply(res, social.players(token));
        if (rest === 'dms') return reply(res, social.threads(token));
        if (rest.startsWith('dm/')) return reply(res, social.dmWith(token, decodeURIComponent(rest.slice(3))));
        if (rest === 'alliance') return reply(res, social.alliance(token));
        if (rest === 'market') return reply(res, social.listings(token, url.searchParams.get('kind') ?? undefined, url.searchParams.get('id') ?? undefined));
        if (rest === 'market/orders') return reply(res, social.orders(token, url.searchParams.get('kind') ?? undefined, url.searchParams.get('id') ?? undefined));
        if (rest === 'market/prices') return reply(res, social.prices(token, url.searchParams.get('kind') ?? undefined, url.searchParams.get('id') ?? undefined));
        if (rest === 'profile') return reply(res, profiles.profile(token, ''));
        if (rest.startsWith('profile/')) return reply(res, profiles.profile(token, decodeURIComponent(rest.slice(8))));
        if (rest === 'friends') return reply(res, profiles.friends(token));
        if (rest === 'presence') return reply(res, profiles.presence(token));
        return send(res, 404, { error: 'Not found.' });
      }
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found.' });
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      if (rest.startsWith('chat/')) return reply(res, social.post(token, decodeURIComponent(rest.slice(5)), body['text']));
      switch (rest) {
        case 'alliance/create':
          return reply(res, social.createAlliance(token, body['name'], body['tag']));
        case 'alliance/invite':
          return reply(res, social.invite(token, body['name']));
        case 'alliance/accept':
          return reply(res, social.accept(token, body['allianceId']));
        case 'alliance/decline':
          return reply(res, social.decline(token, body['allianceId']));
        case 'alliance/leave':
          return reply(res, social.leave(token));
        case 'alliance/kick':
          return reply(res, social.kick(token, body['name']));
        case 'alliance/role':
          return reply(res, social.setRole(token, body['name'], body['role']));
        case 'alliance/donate':
          return reply(res, social.donate(token, body['amount']));
        case 'alliance/help-ask':
          return reply(res, social.askHelp(token, body['jobId']));
        case 'alliance/help':
          return reply(res, social.giveHelp(token, body['requestId']));
        case 'alliance/help-all':
          return reply(res, social.helpAll(token));
        case 'alliance/payout':
          return reply(res, social.payout(token, body['name'], body['amount']));
        case 'market/create':
          return reply(res, social.createListing(token, body['kind'], body['id'], body['amount'], body['price']));
        case 'market/buy':
          return reply(res, social.buy(token, body['listingId'], body['amount']));
        case 'market/cancel':
          return reply(res, social.cancel(token, body['listingId']));
        case 'market/order':
          return reply(res, social.createOrder(token, body['kind'], body['id'], body['amount'], body['price']));
        case 'market/fill':
          return reply(res, social.fill(token, body['orderId'], body['amount']));
        case 'market/order-cancel':
          return reply(res, social.cancelOrder(token, body['orderId']));
        case 'profile':
          return reply(res, profiles.edit(token, body['bio'], body['emblem'], body['title']));
        case 'friends/request':
          return reply(res, profiles.request(token, body['name']));
        case 'friends/accept':
          return reply(res, profiles.accept(token, body['name']));
        case 'friends/decline':
          return reply(res, profiles.decline(token, body['name']));
        case 'friends/cancel':
          return reply(res, profiles.cancel(token, body['name']));
        case 'friends/remove':
          return reply(res, profiles.remove(token, body['name']));
        case 'friends/block':
          return reply(res, profiles.block(token, body['name']));
        case 'friends/unblock':
          return reply(res, profiles.unblock(token, body['name']));
        case 'report':
          return reply(res, social.report(token, body['name'], body['reason']));
        default:
          return send(res, 404, { error: 'Not found.' });
      }
    }

    if (path === '/api/store' && req.method === 'GET') return send(res, 200, shop.catalogue());
    if (path === '/api/store/checkout' && req.method === 'POST') {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      return reply(res, await shop.checkout(bearer(req), body['productId']));
    }
    if (path === '/api/store/webhook' && req.method === 'POST') {
      const raw = await readRaw(req);
      if (raw === null) return send(res, 400, { error: 'Bad request.' });
      const sig = req.headers['stripe-signature'];
      const hooked = shop.webhook(raw, Array.isArray(sig) ? (sig[0] ?? '') : (sig ?? ''));
      logLine('payment', hooked.ok ? hooked.value.handled : `refused: ${hooked.error}`);
      return reply(res, hooked);
    }

    if (path === '/admin' || path.startsWith('/admin/')) {
      if (!isAdmin(req)) return send(res, 404, { error: 'Not found.' });
      if ((req.method === 'GET' || req.method === 'HEAD') && (path === '/admin' || path === '/admin/' || path === '/admin/ui')) {
        if (path === '/admin') {
          res.writeHead(308, { location: '/admin/', 'cache-control': 'no-store' });
          return res.end();
        }
        res.writeHead(200, ADMIN_PAGE_HEADERS);
        return res.end(req.method === 'HEAD' ? undefined : ADMIN_HTML);
      }
      if (req.method === 'GET' && path === '/admin/payments') return send(res, 200, shop.recent(Number(url.searchParams.get('limit') ?? 50)));
      if (req.method === 'GET' && path === '/admin/stats') {
        const accounts = store.allAccounts();
        const now = Date.now();
        const mem = process.memoryUsage();
        return send(res, 200, {
          uptime: Math.floor((now - STARTED) / 1000),
          rssMb: Math.round(mem.rss / 1048576),
          heapMb: Math.round(mem.heapUsed / 1048576),
          accounts: accounts.length,
          cap: MAX_ACCOUNTS,
          online: accounts.filter((a) => now - a.lastSeen < 3 * 60_000).map((a) => a.name),
          banned: accounts.filter((a) => (a as { banned?: boolean }).banned).length,
          payments: shop.enabled(),
          node: process.version,
        });
      }
      if (req.method === 'GET' && path === '/admin/chat') {
        const ch = url.searchParams.get('channel') ?? 'shelf';
        const since = Math.max(0, Number(url.searchParams.get('since') ?? 0)) || 0;
        // Without a cursor, the newest 200 (a channel keeps at most CHAT_KEEP rows); with one, the next 200 after it.
        return send(res, 200, since > 0 ? store.chatSince(ch, since, 200) : store.chatSince(ch, 0, 1000).slice(-200));
      }
      if (req.method === 'GET' && path === '/admin/reports') return send(res, 200, social.reportsAdmin());
      if (req.method === 'POST' && path === '/admin/reports/resolve') {
        const body = await readJson(req);
        if (!body) return send(res, 400, { error: 'Bad request.' });
        const done = social.resolveReport(body['reporterId'], body['at'], body['action']);
        logLine('admin', `resolve report by #${Number(body['reporterId'])} at ${Number(body['at'])}: ${done.ok ? done.value.resolved : done.error}`);
        return reply(res, done);
      }
      if (req.method === 'POST' && path === '/admin/announce') {
        const body = await readJson(req);
        const text = String(body?.['text'] ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 240);
        if (!text) return send(res, 400, { error: 'Say something.' });
        const row = store.chatInsert({ channel: 'shelf', at: Date.now(), accountId: 0, name: 'tallow control', text });
        logLine('admin', `announcement: ${text}`);
        return send(res, 200, { id: row.id });
      }
      if (req.method === 'POST' && path === '/admin/grant') {
        const body = await readJson(req);
        const granted = shop.adminGrant(Number(body?.['accountId']), String(body?.['productId'] ?? ''), String(body?.['note'] ?? ''));
        logLine('admin', `grant ${String(body?.['productId'] ?? '')} to #${Number(body?.['accountId'])} ${granted.ok ? 'ok' : granted.error}`);
        return reply(res, granted);
      }
      if (req.method === 'GET' && path === '/admin/players') {
        const accounts = new Map(store.allAccounts().map((a) => [a.id, a]));
        const now = Date.now();
        return send(
          res,
          200,
          world.players().map((p) => {
            const until = store.muteUntil(p.id);
            return { ...p, lastSeen: accounts.get(p.id)?.lastSeen ?? 0, createdAt: accounts.get(p.id)?.createdAt ?? 0, mutedUntil: until > now ? until : 0 };
          }),
        );
      }
      if (req.method === 'GET' && path === '/admin/economy') return send(res, 200, world.economy());
      if (req.method === 'GET' && path === '/admin/audit') return send(res, 200, world.auditTail(Number(url.searchParams.get('limit') ?? 100)));
      if (req.method === 'POST' && (path === '/admin/ban' || path === '/admin/unban')) {
        const body = await readJson(req);
        const id = Number(body?.['accountId']);
        const done = world.setBanned(id, path === '/admin/ban');
        logLine('admin', `${path === '/admin/ban' ? 'ban' : 'unban'} #${id} ${done ? 'ok' : 'no such account'}`);
        return send(res, done ? 200 : 404, { ok: true });
      }
      if (req.method === 'POST' && path === '/admin/mute') {
        const body = await readJson(req);
        const done = social.mute(Number(body?.['accountId']), Number(body?.['minutes'] ?? 60));
        logLine('admin', `mute #${Number(body?.['accountId'])} for ${Number(body?.['minutes'] ?? 60)} min ${done ? 'ok' : 'refused'}`);
        return send(res, done ? 200 : 404, { ok: true });
      }
      if (req.method === 'GET' && path === '/admin/alliances') return send(res, 200, social.alliancesAdmin());
      if (req.method === 'GET' && path === '/admin/conservation') return send(res, 200, social.conservation());
      return send(res, 404, { error: 'Not found.' });
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && !path.startsWith('/api/') && serveStatic(req, res, path)) return;
    return send(res, 404, { error: 'Not found.' });
  })().catch((e: unknown) => {
    logLine('error', `${req.method} ${req.url ?? ''}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    send(res, 500, { error: 'Server error.' });
  });
};

const tls = TLS_CERT !== '' && TLS_KEY !== '';
const server = tls
  ? createTlsServer({ cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }, handler)
  : createServer(handler);

if (ADMIN_PORT > 0) {
  createServer((req, res) => {
    // Trusted without a token, but only for requests that cannot come from another web page (see server/admin.ts).
    if (loopbackAdminOk(header(req, 'host'), header(req, 'origin'), header(req, 'sec-fetch-site'))) {
      (req as IncomingMessage & { [LOCAL_ADMIN]?: boolean })[LOCAL_ADMIN] = true;
    }
    handler(req, res);
  }).listen(ADMIN_PORT, '127.0.0.1', () => logLine('start', `control panel port 127.0.0.1:${ADMIN_PORT}`));
}

// A status line every minute for the control panel's feed.
setInterval(() => {
  const accounts = store.allAccounts();
  const now = Date.now();
  const online = accounts.filter((a) => now - a.lastSeen < 3 * 60_000).length;
  logLine('status', `online ${online}, accounts ${accounts.length}, memory ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
}, 60_000).unref();

server.listen(PORT, () => {
  console.log(
    `${new Date().toISOString()} [start] Starfall server on :${PORT} (${tls ? 'HTTPS' : 'plain HTTP'}), data ${DATA_FILE}, admin ${ADMIN_TOKEN ? 'on' : 'off'}, ` +
      `client ${clientHtml ? 'served' : 'not found'}, accounts ${MAX_ACCOUNTS > 0 ? `capped at ${MAX_ACCOUNTS}` : 'uncapped'}, proxy headers ${TRUST_PROXY ? 'trusted' : 'ignored'}`,
  );
});
