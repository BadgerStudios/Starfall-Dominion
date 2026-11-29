/**
 * Server-side game world.
 *
 * The server owns every player's state. A client sends an intent; the server
 * checks who is asking, checks the shape of the request, advances that
 * player's campaign to the present, runs the same deterministic rules the
 * offline game uses, and stores the result. Nothing a client sends is trusted:
 * it can ask for an order, never for an outcome.
 *
 * This module has no network or disk code. `Store` and `Clock` are injected so
 * the whole thing runs inside a test with simulated time.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { HULL_BY_ID, MISSION_BY_ID, MODULE_BY_ID, NODE_BY_ID, RECLAMATION_BY_NODE, STATION_MODULE_BY_KEY, WRECK_BY_ID, STORE_ITEM_BY_ID } from '../src/content';
import { advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { ledgerBalanced } from '../src/sim/ledger';
import type { Command, GameState, SimEvent } from '../src/sim/types';
import { FORMATIONS, RESOURCES, SLOTS } from '../src/sim/types';
import type { BlockRow, FriendRequestRow, FriendRow, ProfileRow, ProfileStore } from './profiles';
import type { PaymentRow, PaymentStore } from './store';
import type { AllianceRow, ChatRow, GoodKind, HelpRow, InviteRow, ListingRow, MemberRow, OrderRow, SocialStore, TradeRow } from './social';

export interface Account {
  id: number;
  name: string;
  /** scrypt hash, hex. */
  passHash: string;
  salt: string;
  /** sha256 of the current session token, hex. Empty when signed out. */
  tokenHash: string;
  createdAt: number;
  /** Wall-clock milliseconds the campaign was last advanced to. */
  lastSeen: number;
  banned: boolean;
}

export interface AuditRow {
  at: number;
  accountId: number;
  type: string;
  accepted: boolean;
  detail: string;
}

/**
 * Persistence boundary. The SQLite store and the in-memory test store both
 * implement it. The shared layer's tables are declared in `SocialStore`,
 * profiles, friends and blocks in `ProfileStore`.
 */
export interface Store extends SocialStore, ProfileStore, PaymentStore {
  accountByName(name: string): Account | undefined;
  accountByTokenHash(hash: string): Account | undefined;
  accountById(id: number): Account | undefined;
  insertAccount(account: Omit<Account, 'id'>): Account;
  updateAccount(account: Account): void;
  loadState(accountId: number): GameState | undefined;
  saveState(accountId: number, state: GameState): void;
  audit(row: AuditRow): void;
  allAccounts(): Account[];
  auditTail(limit: number): AuditRow[];
}

export type Clock = () => number;

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({
  ok: false,
  status,
  error,
});

/** Longest stretch of absence that is simulated when a player returns. */
export const MAX_OFFLINE_SECONDS = 7 * 24 * 3600;
/** Orders a player may send in a burst, and how fast the allowance refills. */
export const RATE_BURST = 20;
export const RATE_PER_SECOND = 4;
/** Orders one request may carry. Each still costs a rate token. */
export const BATCH_MAX = 8;
/** New accounts one address may create per hour. */
export const SIGNUPS_PER_HOUR = 5;

const NAME_RE = /^[A-Za-z0-9_\- ]{3,20}$/;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString('hex');
}

/* ------------------------------------------------------------ validation */

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 2 ** 31;
/** A signed whole-number coordinate; the rules check it against the charted bounds. */
const isCoord = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 1000;
const isId = (v: unknown, table: Readonly<Record<string, unknown>>): v is string =>
  typeof v === 'string' && v.length <= 40 && Object.prototype.hasOwnProperty.call(table, v);
/** A player-written name on the wire. Short; the rules clean and bound it further. */
const isName = (v: unknown): v is string => typeof v === 'string' && v.length <= 80;
/** Ships one fleet_create may name. */
const FLEET_SHIPS_MAX = 64;

/**
 * Rebuild a command from untrusted input, keeping only the fields each order
 * defines. Anything unknown, mistyped or out of range is refused before it
 * reaches the rules. Returns null for a request that is not a valid order.
 */
export function sanitizeCommand(raw: unknown): Command | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  switch (c['type']) {
    case 'order_travel':
      return isInt(c['shipId']) && isId(c['to'], NODE_BY_ID) ? { type: 'order_travel', shipId: c['shipId'], to: c['to'] } : null;
    case 'order_move':
      return isInt(c['shipId']) && isCoord(c['x']) && isCoord(c['y']) && isCoord(c['z'])
        ? { type: 'order_move', shipId: c['shipId'], x: c['x'], y: c['y'], z: c['z'] }
        : null;
    case 'assign_mining':
      return isInt(c['shipId']) && isId(c['node'], NODE_BY_ID) ? { type: 'assign_mining', shipId: c['shipId'], node: c['node'] } : null;
    case 'set_run':
      return isInt(c['shipId']) && isId(c['node'], NODE_BY_ID) ? { type: 'set_run', shipId: c['shipId'], node: c['node'] } : null;
    case 'clear_run':
      return isInt(c['shipId']) ? { type: 'clear_run', shipId: c['shipId'] } : null;
    case 'queue_travel':
      return isInt(c['shipId']) && isId(c['to'], NODE_BY_ID) ? { type: 'queue_travel', shipId: c['shipId'], to: c['to'] } : null;
    case 'queue_move':
      return isInt(c['shipId']) && isCoord(c['x']) && isCoord(c['y']) && isCoord(c['z'])
        ? { type: 'queue_move', shipId: c['shipId'], x: c['x'], y: c['y'], z: c['z'] }
        : null;
    case 'clear_queue':
      return isInt(c['shipId']) ? { type: 'clear_queue', shipId: c['shipId'] } : null;
    case 'store_buy':
      return typeof c['itemId'] === 'string' && Object.prototype.hasOwnProperty.call(STORE_ITEM_BY_ID, c['itemId']) ? { type: 'store_buy', itemId: c['itemId'] } : null;
    case 'use_token':
      return isInt(c['jobId']) ? { type: 'use_token', jobId: c['jobId'] } : null;
    case 'equip_cosmetic':
      return (c['slot'] === 'label' || c['slot'] === 'frame') && typeof c['itemId'] === 'string' && (c['itemId'] === '' || Object.prototype.hasOwnProperty.call(STORE_ITEM_BY_ID, c['itemId']))
        ? { type: 'equip_cosmetic', slot: c['slot'], itemId: c['itemId'] }
        : null;
    case 'order_engage': {
      if (!isInt(c['shipId'])) return null;
      if (c['formation'] === undefined) return { type: 'order_engage', shipId: c['shipId'] };
      const formation = FORMATIONS.find((f) => f === c['formation']);
      return formation ? { type: 'order_engage', shipId: c['shipId'], formation } : null;
    }
    case 'refine': {
      const resource = RESOURCES.find((r) => r === c['resource']);
      return resource && isInt(c['batches']) ? { type: 'refine', resource, batches: c['batches'] } : null;
    }
    case 'order_survey':
    case 'recall':
    case 'unload':
    case 'repair_ship':
      return isInt(c['shipId']) ? { type: c['type'], shipId: c['shipId'] } : null;
    case 'build_ship':
      return isId(c['hullId'], HULL_BY_ID) ? { type: 'build_ship', hullId: c['hullId'] } : null;
    case 'fit_module': {
      const slot = SLOTS.find((s) => s === c['slot']);
      return isInt(c['shipId']) && slot && isId(c['moduleId'], MODULE_BY_ID)
        ? { type: 'fit_module', shipId: c['shipId'], slot, moduleId: c['moduleId'] }
        : null;
    }
    case 'unfit_module': {
      const slot = SLOTS.find((s) => s === c['slot']);
      return isInt(c['shipId']) && slot ? { type: 'unfit_module', shipId: c['shipId'], slot } : null;
    }
    case 'upgrade_station':
      return isId(c['moduleKey'], STATION_MODULE_BY_KEY) ? { type: 'upgrade_station', moduleKey: c['moduleKey'] } : null;
    case 'accept_mission':
    case 'claim_mission':
      return isId(c['missionId'], MISSION_BY_ID) ? { type: c['type'], missionId: c['missionId'] } : null;
    case 'sell':
    case 'buy': {
      const resource = RESOURCES.find((r) => r === c['resource']);
      return resource && isInt(c['amount']) && c['amount'] > 0 ? { type: c['type'], resource, amount: c['amount'] } : null;
    }
    case 'reclaim':
      return isId(c['node'], RECLAMATION_BY_NODE) ? { type: 'reclaim', node: c['node'] } : null;
    case 'fabricate':
      return isId(c['moduleId'], MODULE_BY_ID) ? { type: 'fabricate', moduleId: c['moduleId'] } : null;
    case 'start_activity':
      return isInt(c['shipId']) && typeof c['activityId'] === 'string' && c['activityId'].length <= 40
        ? { type: 'start_activity', shipId: c['shipId'], activityId: c['activityId'] }
        : null;
    case 'choose':
      return typeof c['choiceId'] === 'string' && typeof c['optionId'] === 'string' && c['choiceId'].length <= 40 && c['optionId'].length <= 40
        ? { type: 'choose', choiceId: c['choiceId'], optionId: c['optionId'] }
        : null;
    case 'recover_wreck':
      return isInt(c['shipId']) && isId(c['wreckId'], WRECK_BY_ID) ? { type: 'recover_wreck', shipId: c['shipId'], wreckId: c['wreckId'] } : null;
    case 'restore_wreck':
      return isId(c['wreckId'], WRECK_BY_ID) ? { type: 'restore_wreck', wreckId: c['wreckId'] } : null;
    case 'craft_parts':
      return isInt(c['count']) ? { type: 'craft_parts', count: c['count'] } : null;
    case 'assign_drone':
    case 'recall_drone':
      return isId(c['node'], NODE_BY_ID) ? { type: c['type'], node: c['node'] } : null;
    case 'research_blueprint':
      return typeof c['manufacturer'] === 'string' && c['manufacturer'].length <= 40
        ? { type: 'research_blueprint', manufacturer: c['manufacturer'] }
        : null;
    case 'fleet_create': {
      // The rules trim, strip and bound the name; the wire form only has to be a short string.
      const ids = c['shipIds'];
      return isName(c['name']) && Array.isArray(ids) && ids.length >= 1 && ids.length <= FLEET_SHIPS_MAX && ids.every((id) => isInt(id))
        ? { type: 'fleet_create', name: c['name'], shipIds: ids.map((id) => id as number) }
        : null;
    }
    case 'fleet_rename':
      return isInt(c['fleetId']) && isName(c['name']) ? { type: 'fleet_rename', fleetId: c['fleetId'], name: c['name'] } : null;
    case 'fleet_assign':
    case 'fleet_flagship':
      return isInt(c['fleetId']) && isInt(c['shipId']) ? { type: c['type'], fleetId: c['fleetId'], shipId: c['shipId'] } : null;
    case 'fleet_remove':
      return isInt(c['shipId']) ? { type: 'fleet_remove', shipId: c['shipId'] } : null;
    case 'fleet_formation': {
      const formation = FORMATIONS.find((f) => f === c['formation']);
      return isInt(c['fleetId']) && formation ? { type: 'fleet_formation', fleetId: c['fleetId'], formation } : null;
    }
    case 'fleet_disband':
    case 'fleet_stop':
    case 'fleet_engage':
    case 'fleet_recall':
      return isInt(c['fleetId']) ? { type: c['type'], fleetId: c['fleetId'] } : null;
    case 'fleet_move':
      return isInt(c['fleetId']) && isId(c['to'], NODE_BY_ID) ? { type: 'fleet_move', fleetId: c['fleetId'], to: c['to'] } : null;
    case 'fleet_move_point':
      return isInt(c['fleetId']) && isCoord(c['x']) && isCoord(c['y']) && isCoord(c['z'])
        ? { type: 'fleet_move_point', fleetId: c['fleetId'], x: c['x'], y: c['y'], z: c['z'] }
        : null;
    default:
      return null;
  }
}

export { ledgerBalanced };

/* ------------------------------------------------------------------ world */

interface Bucket {
  tokens: number;
  at: number;
}

export interface WorldOptions {
  /** New accounts allowed per address per hour. Defaults to SIGNUPS_PER_HOUR. */
  signupsPerHour?: number;
  /** Total accounts the server will hold, for a capped alpha. 0 or unset means no cap. */
  maxAccounts?: number;
}

export class World {
  private readonly buckets = new Map<number, Bucket>();
  private readonly signups = new Map<string, number[]>();

  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
    private readonly options: WorldOptions = {},
  ) {}

  register(name: unknown, password: unknown, address: string): Result<{ token: string; name: string }> {
    if (typeof name !== 'string' || !NAME_RE.test(name)) {
      return fail(400, 'Names are 3 to 20 letters, digits, spaces, hyphens or underscores.');
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return fail(400, 'Passwords are 8 to 128 characters.');
    }
    const now = this.clock();
    const recent = (this.signups.get(address) ?? []).filter((t) => now - t < 3600_000);
    if (recent.length >= (this.options.signupsPerHour ?? SIGNUPS_PER_HOUR)) {
      return fail(429, 'Too many new accounts from this address. Try again later.');
    }
    if (this.store.accountByName(name.toLowerCase())) return fail(409, 'That name is taken.');
    const cap = this.options.maxAccounts ?? 0;
    if (cap > 0 && this.store.allAccounts().length >= cap) {
      return fail(403, 'The alpha is full. No new accounts are being taken right now.');
    }

    const salt = randomBytes(16).toString('hex');
    const token = randomBytes(32).toString('hex');
    const account = this.store.insertAccount({
      name: name.toLowerCase(),
      passHash: hashPassword(password, salt),
      salt,
      tokenHash: hashToken(token),
      createdAt: now,
      lastSeen: now,
      banned: false,
    });
    // Each account gets its own seed so no two campaigns roll the same dice.
    this.store.saveState(account.id, createGame(20261128 + account.id * 7919));
    recent.push(now);
    this.signups.set(address, recent);
    this.store.audit({ at: now, accountId: account.id, type: 'register', accepted: true, detail: '' });
    return { ok: true, value: { token, name: account.name } };
  }

  login(name: unknown, password: unknown): Result<{ token: string; name: string }> {
    if (typeof name !== 'string' || typeof password !== 'string' || password.length > 128) {
      return fail(400, 'Name and password are required.');
    }
    const account = this.store.accountByName(name.toLowerCase());
    // Hash even when the account is unknown so timing does not reveal which names exist.
    const expected = Buffer.from(account?.passHash ?? '00'.repeat(32), 'hex');
    const given = Buffer.from(hashPassword(password, account?.salt ?? 'no-such-account'), 'hex');
    if (!account || !timingSafeEqual(expected, given)) return fail(401, 'Wrong name or password.');
    if (account.banned) return fail(403, 'This account is suspended.');
    const token = randomBytes(32).toString('hex');
    account.tokenHash = hashToken(token);
    this.store.updateAccount(account);
    this.store.audit({ at: this.clock(), accountId: account.id, type: 'login', accepted: true, detail: '' });
    return { ok: true, value: { token, name: account.name } };
  }

  private authed(token: unknown): Result<Account> {
    if (typeof token !== 'string' || token.length !== 64) return fail(401, 'Sign in first.');
    const account = this.store.accountByTokenHash(hashToken(token));
    if (!account) return fail(401, 'Session expired. Sign in again.');
    if (account.banned) return fail(403, 'This account is suspended.');
    return { ok: true, value: account };
  }

  /** Read a stored campaign, bringing one saved under older rules up to date. */
  private load(accountId: number): GameState | undefined {
    const state = this.store.loadState(accountId);
    if (!state) return undefined;
    return migrate(state) ? state : undefined;
  }

  /** Load a campaign and run it forward to the present. */
  private present(account: Account): { state: GameState; events: SimEvent[] } | null {
    const state = this.load(account.id);
    if (!state) return null;
    const now = this.clock();
    const elapsed = Math.min(MAX_OFFLINE_SECONDS, Math.max(0, Math.floor((now - account.lastSeen) / 1000)));
    const events = elapsed > 0 ? advance(state, state.time + elapsed) : [];
    if (elapsed > 0) {
      // Keep the unspent fraction of a second so time never drifts.
      account.lastSeen += elapsed * 1000;
      if (now - account.lastSeen > 1000) account.lastSeen = now;
      this.store.updateAccount(account);
    }
    return { state, events };
  }

  state(token: unknown): Result<{ state: GameState; events: SimEvent[] }> {
    const auth = this.authed(token);
    if (!auth.ok) return auth;
    const live = this.present(auth.value);
    if (!live) return fail(500, 'Campaign not found.');
    // The first sync of a UTC day collects the next login calendar reward.
    const today = new Date(this.clock()).toISOString().slice(0, 10);
    if (live.state.login && live.state.login.last !== today) {
      const events = dispatch(live.state, { type: 'login_reward', date: today });
      if (!events.some((e) => e.type === 'rejected')) live.events.push(...events);
    }
    this.store.saveState(auth.value.id, live.state);
    return { ok: true, value: live };
  }

  /** Who a bearer token belongs to. For the shared layer's routes. */
  authenticate(token: unknown): Result<Account> {
    return this.authed(token);
  }

  /** A stored campaign as it was last saved, without advancing it. For directories and audits. */
  peek(accountId: number): GameState | undefined {
    return this.load(accountId);
  }

  /**
   * Move goods between a campaign and the shared world. Only `server/social.ts`
   * calls this, inside a store transaction; no client can reach it. The
   * campaign is brought to the present first and saved whether or not the
   * rules accept the transfer, since the elapsed time is real either way.
   */
  transfer(accountId: number, cmd: Extract<Command, { type: 'transfer_in' | 'transfer_out' }>): Result<SimEvent[]> {
    const account = this.store.accountById(accountId);
    if (!account) return fail(404, 'No such player.');
    const live = this.present(account);
    if (!live) return fail(500, 'Campaign not found.');
    const events = dispatch(live.state, cmd);
    const rejected = events.find((e) => e.type === 'rejected');
    this.store.saveState(account.id, live.state);
    this.store.audit({
      at: this.clock(),
      accountId: account.id,
      type: cmd.type,
      accepted: !rejected,
      detail: rejected && rejected.type === 'rejected' ? rejected.code : `${cmd.kind}${cmd.id ? ':' + cmd.id : ''}:${cmd.amount}`,
    });
    if (rejected && rejected.type === 'rejected') return fail(400, rejected.message);
    return { ok: true, value: [...live.events, ...events] };
  }

  /** A stored campaign's clock as it would read now, without running it forward. */
  projectedTime(accountId: number): number | undefined {
    const account = this.store.accountById(accountId);
    const state = this.load(accountId);
    if (!account || !state) return undefined;
    return state.time + Math.min(MAX_OFFLINE_SECONDS, Math.max(0, Math.floor((this.clock() - account.lastSeen) / 1000)));
  }

  /** Run a server-issued command (help from an ally) on a campaign, brought to the present first. */
  serverCommand(accountId: number, cmd: Extract<Command, { type: 'help_speedup' | 'grant_purchase' | 'revoke_purchase' }>): Result<SimEvent[]> {
    const account = this.store.accountById(accountId);
    if (!account) return fail(404, 'No such player.');
    const live = this.present(account);
    if (!live) return fail(500, 'Campaign not found.');
    const events = dispatch(live.state, cmd);
    const rejected = events.find((e) => e.type === 'rejected');
    this.store.saveState(account.id, live.state);
    this.store.audit({ at: this.clock(), accountId: account.id, type: cmd.type, accepted: !rejected, detail: 'jobId' in cmd ? String(cmd.jobId) : `${cmd.productId}:${cmd.ref}` });
    if (rejected && rejected.type === 'rejected') return fail(409, rejected.message);
    return { ok: true, value: events };
  }

  private allow(accountId: number, count = 1): boolean {
    const now = this.clock();
    const bucket = this.buckets.get(accountId) ?? { tokens: RATE_BURST, at: now };
    bucket.tokens = Math.min(RATE_BURST, bucket.tokens + ((now - bucket.at) / 1000) * RATE_PER_SECOND);
    bucket.at = now;
    this.buckets.set(accountId, bucket);
    if (bucket.tokens < count) return false;
    bucket.tokens -= count;
    return true;
  }

  command(token: unknown, raw: unknown): Result<{ state: GameState; events: SimEvent[] }> {
    return this.commands(token, [raw]);
  }

  /**
   * Several orders in one round trip, applied in sequence. The whole batch
   * is checked before any of it runs: a malformed order or too few rate
   * tokens refuses everything, so the client never has to guess how far it
   * got. Each order is audited on its own, as if sent alone.
   */
  commands(token: unknown, raws: unknown): Result<{ state: GameState; events: SimEvent[] }> {
    const auth = this.authed(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    const now = this.clock();
    if (!Array.isArray(raws) || raws.length === 0 || raws.length > BATCH_MAX) return fail(400, `Send between 1 and ${BATCH_MAX} orders.`);
    const cmds: Command[] = [];
    for (const raw of raws) {
      const cmd = sanitizeCommand(raw);
      if (!cmd) {
        const type = typeof raw === 'object' && raw !== null ? String((raw as Record<string, unknown>)['type']).slice(0, 40) : 'malformed';
        this.store.audit({ at: now, accountId: account.id, type: 'forged', accepted: false, detail: type });
        return fail(400, 'That is not a valid order.');
      }
      cmds.push(cmd);
    }
    if (!this.allow(account.id, cmds.length)) {
      this.store.audit({ at: now, accountId: account.id, type: 'rate_limited', accepted: false, detail: String(cmds.length) });
      return fail(429, 'Too many orders at once. Slow down.');
    }
    const live = this.present(account);
    if (!live) return fail(500, 'Campaign not found.');
    const events: SimEvent[] = [...live.events];
    for (const cmd of cmds) {
      const result = dispatch(live.state, cmd);
      const rejected = result.find((e) => e.type === 'rejected');
      this.store.audit({
        at: now,
        accountId: account.id,
        type: cmd.type,
        accepted: !rejected,
        detail: rejected && rejected.type === 'rejected' ? rejected.code : '',
      });
      events.push(...result);
    }
    this.store.saveState(account.id, live.state);
    return { ok: true, value: { state: live.state, events } };
  }

  /* --------------------------------------------------------------- admin */

  players(): { id: number; name: string; credits: number; ships: number; time: number; banned: boolean; balanced: boolean }[] {
    return this.store.allAccounts().map((a) => {
      const s = this.load(a.id);
      return {
        id: a.id,
        name: a.name,
        credits: s?.credits ?? 0,
        ships: s?.ships.length ?? 0,
        time: s?.time ?? 0,
        banned: a.banned,
        balanced: s ? ledgerBalanced(s) : false,
      };
    });
  }

  /** Every currency created and destroyed across all players, grouped by cause. */
  economy(): { account: string; reason: string; created: number; destroyed: number }[] {
    const totals = new Map<string, { created: number; destroyed: number }>();
    for (const a of this.store.allAccounts()) {
      const s = this.load(a.id);
      if (!s) continue;
      for (const e of s.ledger) {
        const key = `${e.account}|${e.reason.split(':')[0] ?? e.reason}`;
        const t = totals.get(key) ?? { created: 0, destroyed: 0 };
        if (e.delta > 0) t.created += e.delta;
        else t.destroyed -= e.delta;
        totals.set(key, t);
      }
    }
    return [...totals.entries()]
      .map(([key, t]) => {
        const [account, reason] = key.split('|');
        return { account: account ?? '', reason: reason ?? '', ...t };
      })
      .sort((a, b) => a.account.localeCompare(b.account) || b.created + b.destroyed - (a.created + a.destroyed));
  }

  setBanned(accountId: number, banned: boolean): boolean {
    const account = this.store.accountById(accountId);
    if (!account) return false;
    account.banned = banned;
    if (banned) account.tokenHash = '';
    this.store.updateAccount(account);
    this.store.audit({ at: this.clock(), accountId, type: banned ? 'ban' : 'unban', accepted: true, detail: 'admin' });
    return true;
  }

  auditTail(limit: number): AuditRow[] {
    return this.store.auditTail(Math.min(500, Math.max(1, limit)));
  }
}

/* ----------------------------------------------------------- memory store */

/** Store that keeps everything in memory and round-trips state through JSON, as a database would. */
export class MemoryStore implements Store {
  private accounts: Account[] = [];
  private states = new Map<number, string>();
  private log: AuditRow[] = [];

  accountByName(name: string): Account | undefined {
    return this.accounts.find((a) => a.name === name);
  }
  accountByTokenHash(hash: string): Account | undefined {
    return hash ? this.accounts.find((a) => a.tokenHash === hash) : undefined;
  }
  accountById(id: number): Account | undefined {
    return this.accounts.find((a) => a.id === id);
  }
  insertAccount(account: Omit<Account, 'id'>): Account {
    const row = { ...account, id: this.accounts.length + 1 };
    this.accounts.push(row);
    return row;
  }
  updateAccount(): void {
    /* rows are held by reference */
  }
  loadState(accountId: number): GameState | undefined {
    const raw = this.states.get(accountId);
    return raw ? (JSON.parse(raw) as GameState) : undefined;
  }
  saveState(accountId: number, state: GameState): void {
    this.states.set(accountId, JSON.stringify(state));
  }
  audit(row: AuditRow): void {
    this.log.push(row);
  }
  allAccounts(): Account[] {
    return [...this.accounts];
  }
  auditTail(limit: number): AuditRow[] {
    return this.log.slice(-limit);
  }

  /* ----------------------------------------------------- shared layer */

  private chat: ChatRow[] = [];
  private mutes = new Map<number, number>();
  private alliances: AllianceRow[] = [];
  private members: MemberRow[] = [];
  private invites: InviteRow[] = [];
  private listings: ListingRow[] = [];
  private orders: OrderRow[] = [];
  private trades: TradeRow[] = [];
  private weekBases = new Map<string, number>();
  private helps: HelpRow[] = [];
  private payments: PaymentRow[] = [];
  private sink = 0;
  private profiles: ProfileRow[] = [];
  private friendRequests: FriendRequestRow[] = [];
  private friends: FriendRow[] = [];
  private blocks: BlockRow[] = [];
  private depth = 0;

  /**
   * Atomic enough for tests: everything is snapshotted on the way in and put
   * back if the body throws. States are JSON strings, so copying the map is a
   * true snapshot; the small tables are cloned.
   */
  transaction<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    const snap = {
      accounts: structuredClone(this.accounts),
      states: new Map(this.states),
      chat: structuredClone(this.chat),
      mutes: new Map(this.mutes),
      alliances: structuredClone(this.alliances),
      members: structuredClone(this.members),
      invites: structuredClone(this.invites),
      listings: structuredClone(this.listings),
      orders: structuredClone(this.orders),
      trades: structuredClone(this.trades),
      weekBases: new Map(this.weekBases),
      helps: structuredClone(this.helps),
      payments: structuredClone(this.payments),
      sink: this.sink,
      profiles: structuredClone(this.profiles),
      friendRequests: structuredClone(this.friendRequests),
      friends: structuredClone(this.friends),
      blocks: structuredClone(this.blocks),
    };
    this.depth += 1;
    try {
      return fn();
    } catch (e) {
      this.accounts = snap.accounts;
      this.states = snap.states;
      this.chat = snap.chat;
      this.mutes = snap.mutes;
      this.alliances = snap.alliances;
      this.members = snap.members;
      this.invites = snap.invites;
      this.listings = snap.listings;
      this.orders = snap.orders;
      this.trades = snap.trades;
      this.weekBases = snap.weekBases;
      this.helps = snap.helps;
      this.payments = snap.payments;
      this.sink = snap.sink;
      this.profiles = snap.profiles;
      this.friendRequests = snap.friendRequests;
      this.friends = snap.friends;
      this.blocks = snap.blocks;
      throw e;
    } finally {
      this.depth -= 1;
    }
  }

  chatInsert(row: Omit<ChatRow, 'id'>): ChatRow {
    const full = { ...row, id: (this.chat[this.chat.length - 1]?.id ?? 0) + 1 };
    this.chat.push(full);
    return full;
  }
  chatSince(channel: string, sinceId: number, limit: number): ChatRow[] {
    return this.chat.filter((m) => m.channel === channel && m.id > sinceId).slice(0, limit);
  }
  dmThreads(accountId: number, limit: number): ChatRow[] {
    const latest = new Map<string, ChatRow>();
    for (const m of this.chat) {
      const parts = m.channel.split(':');
      if (parts[0] !== 'dm' || (parts[1] !== String(accountId) && parts[2] !== String(accountId))) continue;
      latest.set(m.channel, m);
    }
    return [...latest.values()].sort((a, b) => b.id - a.id).slice(0, limit);
  }
  chatTrim(channel: string, keep: number): void {
    const ids = this.chat.filter((m) => m.channel === channel).map((m) => m.id);
    const cut = ids.length - keep;
    if (cut <= 0) return;
    const drop = new Set(ids.slice(0, cut));
    this.chat = this.chat.filter((m) => !drop.has(m.id));
  }
  muteUntil(accountId: number): number {
    return this.mutes.get(accountId) ?? 0;
  }
  setMute(accountId: number, until: number): void {
    this.mutes.set(accountId, until);
  }

  allianceInsert(row: Omit<AllianceRow, 'id'>): AllianceRow {
    const full = { ...row, id: (this.alliances[this.alliances.length - 1]?.id ?? 0) + 1 };
    this.alliances.push(full);
    return { ...full };
  }
  allianceById(id: number): AllianceRow | undefined {
    const a = this.alliances.find((r) => r.id === id);
    return a ? { ...a } : undefined;
  }
  allianceByName(nameLower: string): AllianceRow | undefined {
    const a = this.alliances.find((r) => r.name.toLowerCase() === nameLower);
    return a ? { ...a } : undefined;
  }
  allianceByTag(tag: string): AllianceRow | undefined {
    const a = this.alliances.find((r) => r.tag === tag);
    return a ? { ...a } : undefined;
  }
  allianceUpdate(row: AllianceRow): void {
    const i = this.alliances.findIndex((a) => a.id === row.id);
    if (i >= 0) this.alliances[i] = { ...row };
  }
  allianceDelete(id: number): void {
    this.alliances = this.alliances.filter((a) => a.id !== id);
    this.members = this.members.filter((m) => m.allianceId !== id);
  }
  allAlliances(): AllianceRow[] {
    return this.alliances.map((a) => ({ ...a }));
  }
  memberInsert(row: MemberRow): void {
    this.members.push({ ...row });
  }
  memberByAccount(accountId: number): MemberRow | undefined {
    const m = this.members.find((r) => r.accountId === accountId);
    return m ? { ...m } : undefined;
  }
  membersOf(allianceId: number): MemberRow[] {
    return this.members.filter((m) => m.allianceId === allianceId).map((m) => ({ ...m }));
  }
  memberUpdate(row: MemberRow): void {
    const i = this.members.findIndex((m) => m.accountId === row.accountId && m.allianceId === row.allianceId);
    if (i >= 0) this.members[i] = { ...row };
  }
  memberDelete(allianceId: number, accountId: number): void {
    this.members = this.members.filter((m) => !(m.allianceId === allianceId && m.accountId === accountId));
  }
  inviteInsert(row: InviteRow): void {
    this.invites.push({ ...row });
  }
  inviteGet(allianceId: number, accountId: number): InviteRow | undefined {
    return this.invites.find((i) => i.allianceId === allianceId && i.accountId === accountId);
  }
  invitesFor(accountId: number): InviteRow[] {
    return this.invites.filter((i) => i.accountId === accountId);
  }
  invitesOf(allianceId: number): InviteRow[] {
    return this.invites.filter((i) => i.allianceId === allianceId);
  }
  inviteDelete(allianceId: number, accountId: number): void {
    this.invites = this.invites.filter((i) => !(i.allianceId === allianceId && i.accountId === accountId));
  }
  invitesDeleteFor(accountId: number): void {
    this.invites = this.invites.filter((i) => i.accountId !== accountId);
  }
  invitesDeleteOf(allianceId: number): void {
    this.invites = this.invites.filter((i) => i.allianceId !== allianceId);
  }

  listingInsert(row: Omit<ListingRow, 'id'>): ListingRow {
    const full = { ...row, id: (this.listings[this.listings.length - 1]?.id ?? 0) + 1 };
    this.listings.push(full);
    return { ...full };
  }
  listingById(id: number): ListingRow | undefined {
    const l = this.listings.find((r) => r.id === id);
    return l ? { ...l } : undefined;
  }
  listingUpdate(row: ListingRow): void {
    const i = this.listings.findIndex((l) => l.id === row.id);
    if (i >= 0) this.listings[i] = { ...row };
  }
  listingsOpen(): ListingRow[] {
    return this.listings.filter((l) => l.status === 'open').map((l) => ({ ...l }));
  }
  listingsBySeller(accountId: number): ListingRow[] {
    return this.listings.filter((l) => l.seller === accountId).map((l) => ({ ...l }));
  }
  sinkAdd(amount: number): void {
    this.sink += amount;
  }
  sinkTotal(): number {
    return this.sink;
  }
  orderInsert(row: Omit<OrderRow, 'id'>): OrderRow {
    const full = { ...row, id: (this.orders[this.orders.length - 1]?.id ?? 0) + 1 };
    this.orders.push(full);
    return { ...full };
  }
  orderById(id: number): OrderRow | undefined {
    const o = this.orders.find((r) => r.id === id);
    return o ? { ...o } : undefined;
  }
  orderUpdate(row: OrderRow): void {
    const i = this.orders.findIndex((o) => o.id === row.id);
    if (i >= 0) this.orders[i] = { ...row };
  }
  ordersOpen(): OrderRow[] {
    return this.orders.filter((o) => o.status === 'open').map((o) => ({ ...o }));
  }
  ordersByBuyer(accountId: number): OrderRow[] {
    return this.orders.filter((o) => o.buyer === accountId).map((o) => ({ ...o }));
  }
  tradeInsert(row: Omit<TradeRow, 'id'>): void {
    this.trades.push({ ...row, id: (this.trades[this.trades.length - 1]?.id ?? 0) + 1 });
  }
  weekBaseline(allianceId: number, week: number, accountId: number): number | undefined {
    return this.weekBases.get(`${allianceId}:${week}:${accountId}`);
  }
  paymentByRef(ref: string): PaymentRow | undefined {
    const p = this.payments.find((r) => r.ref === ref);
    return p ? { ...p } : undefined;
  }
  paymentByIntent(intent: string): PaymentRow | undefined {
    const p = this.payments.find((r) => r.intent === intent && intent !== '');
    return p ? { ...p } : undefined;
  }
  paymentInsert(row: PaymentRow): void {
    this.payments.push({ ...row });
  }
  paymentUpdate(row: PaymentRow): void {
    const i = this.payments.findIndex((p) => p.ref === row.ref);
    if (i >= 0) this.payments[i] = { ...row };
  }
  paymentsRecent(limit: number): PaymentRow[] {
    return this.payments.slice(-limit).reverse().map((p) => ({ ...p }));
  }
  helpInsert(row: Omit<HelpRow, 'id'>): HelpRow {
    const full = { ...row, id: (this.helps[this.helps.length - 1]?.id ?? 0) + 1 };
    this.helps.push(full);
    return structuredClone(full);
  }
  helpById(id: number): HelpRow | undefined {
    const h = this.helps.find((r) => r.id === id);
    return h ? structuredClone(h) : undefined;
  }
  helpUpdate(row: HelpRow): void {
    const i = this.helps.findIndex((h) => h.id === row.id);
    if (i >= 0) this.helps[i] = structuredClone(row);
  }
  helpsOpen(allianceId: number): HelpRow[] {
    return this.helps.filter((h) => h.allianceId === allianceId && h.status === 'open').map((h) => structuredClone(h));
  }
  setWeekBaseline(allianceId: number, week: number, accountId: number, units: number): void {
    this.weekBases.set(`${allianceId}:${week}:${accountId}`, units);
  }
  tradesFor(kind: GoodKind, itemId: string, since: number): TradeRow[] {
    return this.trades.filter((t) => t.kind === kind && t.itemId === itemId && t.at >= since).map((t) => ({ ...t }));
  }

  /* ------------------------------------------- profiles, friends, blocks */

  profileGet(accountId: number): ProfileRow | undefined {
    const p = this.profiles.find((r) => r.accountId === accountId);
    return p ? { ...p } : undefined;
  }
  profileUpsert(row: ProfileRow): void {
    const i = this.profiles.findIndex((r) => r.accountId === row.accountId);
    if (i >= 0) this.profiles[i] = { ...row };
    else this.profiles.push({ ...row });
  }
  friendRequestInsert(row: FriendRequestRow): void {
    this.friendRequests.push({ ...row });
  }
  friendRequestGet(fromId: number, toId: number): FriendRequestRow | undefined {
    const r = this.friendRequests.find((x) => x.fromId === fromId && x.toId === toId);
    return r ? { ...r } : undefined;
  }
  friendRequestsFrom(accountId: number): FriendRequestRow[] {
    return this.friendRequests.filter((r) => r.fromId === accountId).map((r) => ({ ...r }));
  }
  friendRequestsTo(accountId: number): FriendRequestRow[] {
    return this.friendRequests.filter((r) => r.toId === accountId).map((r) => ({ ...r }));
  }
  friendRequestsDeleteBetween(a: number, b: number): void {
    this.friendRequests = this.friendRequests.filter((r) => !((r.fromId === a && r.toId === b) || (r.fromId === b && r.toId === a)));
  }
  friendInsert(row: FriendRow): void {
    this.friends.push({ ...row });
  }
  friendGet(a: number, b: number): FriendRow | undefined {
    const f = this.friends.find((x) => x.aId === a && x.bId === b);
    return f ? { ...f } : undefined;
  }
  friendsOf(accountId: number): FriendRow[] {
    return this.friends.filter((f) => f.aId === accountId || f.bId === accountId).map((f) => ({ ...f }));
  }
  friendDelete(a: number, b: number): void {
    this.friends = this.friends.filter((f) => !(f.aId === a && f.bId === b));
  }
  blockInsert(row: BlockRow): void {
    this.blocks.push({ ...row });
  }
  blockGet(blockerId: number, blockedId: number): BlockRow | undefined {
    const b = this.blocks.find((x) => x.blockerId === blockerId && x.blockedId === blockedId);
    return b ? { ...b } : undefined;
  }
  blocksBy(blockerId: number): BlockRow[] {
    return this.blocks.filter((b) => b.blockerId === blockerId).map((b) => ({ ...b }));
  }
  blocksOf(blockedId: number): BlockRow[] {
    return this.blocks.filter((b) => b.blockedId === blockedId).map((b) => ({ ...b }));
  }
  blockDelete(blockerId: number, blockedId: number): void {
    this.blocks = this.blocks.filter((b) => !(b.blockerId === blockerId && b.blockedId === blockedId));
  }
}
