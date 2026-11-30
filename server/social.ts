/**
 * The shared layer beside the campaigns: chat, the player directory,
 * alliances with a treasury, and the market.
 *
 * Nothing here touches a campaign directly. Goods move between a campaign and
 * the shared world only through the sim's `transfer_in` / `transfer_out`
 * commands, dispatched by `World.transfer` inside one store transaction per
 * social mutation. Each transfer is double-entered on the campaign's ledger
 * (`transfer` contra account), so the conservation invariant extends across
 * players:
 *
 *   for every kind of goods, the sum of `transfer` entries over all campaigns
 *   (units sent out positive, received negative) equals what the shared world
 *   holds: alliance treasuries + the fee sink for credits, open-listing escrow
 *   for everything else.
 *
 * The 5% market fee is a credit sink. The buyer's campaign sends the full
 * price out; the seller's receives the price less the fee; the difference
 * never enters any campaign and is accumulated in `sinkTotal`, which the
 * conservation check counts as held by the shared world. `conservation()`
 * computes the check and the admin route exposes it.
 *
 * No network or disk code lives here. `Store`, `World` and `Clock` are injected.
 */
import { DEFAULT_EMBLEM, DEFAULT_TITLE, FACTIONS, MODULE_BY_ID } from '../src/content';
import type { Command, FactionId, GameState, TransferKind } from '../src/sim/types';
import { TRANSFER_REASON } from '../src/sim/ledger';
import type { Account, Clock, Result, Store, World } from './world';

/* ------------------------------------------------------------------- rows */

import { HELPABLE_JOBS, jobLabel } from '../src/sim/engine';
export interface ChatRow {
  id: number;
  channel: string;
  at: number;
  accountId: number;
  name: string;
  text: string;
}

export type Role = 'founder' | 'officer' | 'member';

export interface AllianceRow {
  id: number;
  name: string;
  tag: string;
  founder: number;
  createdAt: number;
  /** Credits held by the alliance. Always the net of donations and payouts. */
  treasury: number;
}

export interface MemberRow {
  allianceId: number;
  accountId: number;
  role: Role;
  joinedAt: number;
}

export interface InviteRow {
  allianceId: number;
  accountId: number;
  invitedBy: number;
  at: number;
}

/** What may be listed. Never credits, never hulls, never paid currency. */
export type GoodKind = Exclude<TransferKind, 'credits'>;

export const GOOD_KINDS: readonly GoodKind[] = ['alloy', 'silicate', 'volatile', 'plating', 'ceramic', 'reagent', 'parts', 'module', 'token'] as const;

export type ListingStatus = 'open' | 'sold' | 'cancelled' | 'expired';

export interface ListingRow {
  id: number;
  seller: number;
  kind: GoodKind;
  /** Module id when kind is 'module', otherwise ''. */
  itemId: string;
  quantity: number;
  /** Units still in escrow. */
  remaining: number;
  /** Credits per unit. */
  price: number;
  createdAt: number;
  expiresAt: number;
  status: ListingStatus;
}

export type OrderStatus = 'open' | 'filled' | 'cancelled' | 'expired';

/** A standing buy order: credits for `remaining` units at `price` each are held in escrow. */
export interface OrderRow {
  id: number;
  buyer: number;
  kind: GoodKind;
  itemId: string;
  quantity: number;
  remaining: number;
  price: number;
  createdAt: number;
  expiresAt: number;
  status: OrderStatus;
}

/** One completed trade, for price history. */
export interface TradeRow {
  id: number;
  at: number;
  kind: GoodKind;
  itemId: string;
  amount: number;
  price: number;
}

/** A member's request for help on one timed job, and who has helped. */
export interface HelpRow {
  id: number;
  allianceId: number;
  accountId: number;
  jobId: number;
  what: string;
  createdAt: number;
  helpers: number[];
  status: 'open' | 'done';
}

/** Most helps one request takes, each cutting 3% of what is left (at least a minute). */
export const HELP_MAX = 10;
export const HELP_PCT = 3;
export const HELP_MIN_SECONDS = 60;
/** Most open requests a member may have at once. */
export const HELP_OPEN_MAX = 5;

/** Persistence the shared layer needs. `Store` in world.ts extends it. */
export interface SocialStore {
  /** Run `fn` atomically: everything it writes is kept or none of it is. */
  transaction<T>(fn: () => T): T;

  chatInsert(row: Omit<ChatRow, 'id'>): ChatRow;
  chatSince(channel: string, sinceId: number, limit: number): ChatRow[];
  chatTrim(channel: string, keep: number): void;
  /** The newest line of every direct-message channel the account is part of, newest first. */
  dmThreads(accountId: number, limit: number): ChatRow[];
  muteUntil(accountId: number): number;
  setMute(accountId: number, until: number): void;

  allianceInsert(row: Omit<AllianceRow, 'id'>): AllianceRow;
  allianceById(id: number): AllianceRow | undefined;
  allianceByName(nameLower: string): AllianceRow | undefined;
  allianceByTag(tag: string): AllianceRow | undefined;
  allianceUpdate(row: AllianceRow): void;
  allianceDelete(id: number): void;
  allAlliances(): AllianceRow[];
  memberInsert(row: MemberRow): void;
  memberByAccount(accountId: number): MemberRow | undefined;
  membersOf(allianceId: number): MemberRow[];
  memberUpdate(row: MemberRow): void;
  memberDelete(allianceId: number, accountId: number): void;
  inviteInsert(row: InviteRow): void;
  inviteGet(allianceId: number, accountId: number): InviteRow | undefined;
  invitesFor(accountId: number): InviteRow[];
  invitesOf(allianceId: number): InviteRow[];
  inviteDelete(allianceId: number, accountId: number): void;
  invitesDeleteFor(accountId: number): void;
  invitesDeleteOf(allianceId: number): void;

  listingInsert(row: Omit<ListingRow, 'id'>): ListingRow;
  listingById(id: number): ListingRow | undefined;
  listingUpdate(row: ListingRow): void;
  /** Every listing still holding escrow (status open), lapsed or not. */
  listingsOpen(): ListingRow[];
  listingsBySeller(accountId: number): ListingRow[];
  sinkAdd(amount: number): void;
  sinkTotal(): number;

  orderInsert(row: Omit<OrderRow, 'id'>): OrderRow;
  orderById(id: number): OrderRow | undefined;
  orderUpdate(row: OrderRow): void;
  /** Every order still holding escrow (status open), lapsed or not. */
  ordersOpen(): OrderRow[];
  ordersByBuyer(accountId: number): OrderRow[];
  tradeInsert(row: Omit<TradeRow, 'id'>): void;
  helpInsert(row: Omit<HelpRow, 'id'>): HelpRow;
  helpById(id: number): HelpRow | undefined;
  helpUpdate(row: HelpRow): void;
  helpsOpen(allianceId: number): HelpRow[];
  /** A member's delivered-units total when the alliance's week began for them. */
  weekBaseline(allianceId: number, week: number, accountId: number): number | undefined;
  setWeekBaseline(allianceId: number, week: number, accountId: number, units: number): void;
  /** Trades in one good since `since`, oldest first. */
  tradesFor(kind: GoodKind, itemId: string, since: number): TradeRow[];
}

/* --------------------------------------------------------------- limits */

export const CHAT_MAX_CHARS = 240;
export const CHAT_INTERVAL_MS = 2000;
export const CHAT_KEEP = 500;
export const CHAT_PAGE = 100;
export const ALLIANCE_MAX_MEMBERS = 50;
export const LISTINGS_PER_ACCOUNT = 20;
export const ORDERS_PER_ACCOUNT = 10;
/** Days of price history the market screen shows. */
export const HISTORY_DAYS = 14;
export const LISTING_HOURS = 72;
/** Market fee in percent, destroyed on every sale. */
export const MARKET_FEE_PCT = 5;
export const LISTING_MAX_UNITS = 1_000_000;
export const LISTING_MAX_PRICE = 10_000_000;
const DIRECTORY_CACHE_MS = 30_000;
/** A player seen within this window is online: in the directory, on the presence feed and on the map. */
export const PRESENCE_WINDOW_MS = 3 * 60_000;

const ALLIANCE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 '\-]{1,22}[A-Za-z0-9]$/;
const ALLIANCE_TAG_RE = /^[A-Z]{2,5}$/;

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

/** Thrown inside a transaction to abandon it with an HTTP-shaped answer. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const refuse = (status: number, message: string): never => {
  throw new Refusal(status, message);
};

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Standing shown to other players, in coarse bands rather than the exact number. */
export type StandingBand = 'hostile' | 'wary' | 'neutral' | 'friendly' | 'trusted';

export function standingBand(reputation: number): StandingBand {
  if (reputation <= -40) return 'hostile';
  if (reputation <= -10) return 'wary';
  if (reputation < 10) return 'neutral';
  if (reputation < 40) return 'friendly';
  return 'trusted';
}

/* ---------------------------------------------------------------- views */

export interface ChatMessage {
  id: number;
  at: number;
  from: string;
  text: string;
}

/** A direct-message conversation, as the thread list shows it. */
export interface DmThread {
  channel: string;
  with: string;
  online: boolean;
  lastId: number;
  at: number;
  from: string;
  text: string;
}

/** The one channel two accounts share for direct messages: lower id first. */
export function dmChannelOf(a: number, b: number): string {
  return a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`;
}

const DM_RE = /^dm:(\d{1,9}):(\d{1,9})$/;
const REPORT_INTERVAL_MS = 30_000;

export interface PlayerView {
  name: string;
  tag: string | null;
  ships: number;
  /** Whole minutes since the player was last seen. */
  minutesAgo: number;
  /** Seen within the presence window (three minutes). */
  online: boolean;
  emblem: string;
  title: string;
  standing: Record<FactionId, StandingBand>;
}

export interface AllianceView {
  id: number;
  name: string;
  tag: string;
  treasury: number;
  role: Role;
  members: { name: string; role: Role; joinedAt: number }[];
  /** Outstanding invitations this alliance has sent. Officers and the founder only. */
  pending: string[];
  /** The shared weekly goal: ore delivered to Tallow by every member since the week began. */
  week: WeekView;
  /** Members' timers waiting for help. */
  help: HelpView[];
}

export interface HelpView {
  id: number;
  from: string;
  what: string;
  helps: number;
  max: number;
  /** The viewer asked for this one. */
  mine: boolean;
  /** The viewer has already helped it. */
  helped: boolean;
}

export interface WeekView {
  /** Units delivered this week, all members together. */
  total: number;
  tiers: readonly { name: string; units: number }[];
  /** Milliseconds until the week resets (Monday 00:00 UTC). */
  endsIn: number;
  contributions: { name: string; units: number }[];
}

/** The weekly alliance goal's tiers. Fixed, so a quiet member never raises the bar for the rest. */
export const WEEK_TIERS = [
  { name: 'Bronze', units: 5_000 },
  { name: 'Silver', units: 20_000 },
  { name: 'Gold', units: 60_000 },
] as const;

const WEEK_MS = 7 * 86_400_000;
/** A Monday at 00:00 UTC: weeks count from here. */
const WEEK_EPOCH = Date.UTC(2026, 0, 5);

export function weekOf(now: number): number {
  return Math.floor((now - WEEK_EPOCH) / WEEK_MS);
}

/** Every unit of raw ore a campaign has ever unloaded at Tallow. */
export function deliveredUnits(state: GameState | undefined): number {
  if (!state) return 0;
  let n = 0;
  for (const e of state.ledger) if (e.reason.startsWith('unload:') && e.delta > 0) n += e.delta;
  return n;
}

export interface InviteView {
  allianceId: number;
  name: string;
  tag: string;
  from: string;
  members: number;
}

export interface ListingView {
  id: number;
  seller: string;
  kind: GoodKind;
  itemId: string;
  remaining: number;
  price: number;
  expiresAt: number;
  status: ListingStatus;
  mine: boolean;
}

export interface OrderView {
  id: number;
  buyer: string;
  kind: GoodKind;
  itemId: string;
  remaining: number;
  price: number;
  expiresAt: number;
  status: OrderStatus;
  mine: boolean;
}

/** One good's market at a glance, and its history by day. */
export interface PriceView {
  kind: GoodKind;
  itemId: string;
  bestAsk: number | null;
  bestBid: number | null;
  last: number | null;
  days: { day: number; low: number; high: number; avg: number; volume: number }[];
}

export interface ConservationLine {
  kind: string;
  /** Net units sent out of every campaign, from their `transfer` ledgers. */
  campaigns: number;
  /** Units the shared world holds: treasuries and the fee sink, or listing escrow. */
  held: number;
}

/** A player report as the admin page sees it. */
export interface ReportView {
  at: number;
  byId: number;
  by: string;
  targetId: number;
  target: string;
  reason: string;
  /** What the moderator did, or null while open. */
  resolved: string | null;
  resolvedAt: number | null;
  /** The reported player's last lines before the report. */
  context: { channel: string; at: number; text: string }[];
}

/* ---------------------------------------------------------------- social */

export class Social {
  private readonly lastPost = new Map<number, number>();
  private readonly lastReport = new Map<number, number>();
  private directory: { at: number; rows: PlayerView[] } | null = null;

  constructor(
    private readonly store: Store,
    private readonly world: World,
    private readonly clock: Clock,
  ) {}

  /** Run a mutation atomically, turning a `Refusal` into an error result. */
  private run<T>(fn: () => T): Result<T> {
    try {
      return { ok: true, value: this.store.transaction(fn) };
    } catch (e) {
      if (e instanceof Refusal) return fail(e.status, e.message);
      throw e;
    }
  }

  /** Dispatch a transfer on a campaign, abandoning the transaction if the rules refuse it. */
  private move(accountId: number, cmd: Extract<Command, { type: 'transfer_in' | 'transfer_out' }>): void {
    const r = this.world.transfer(accountId, cmd);
    if (!r.ok) refuse(r.status, r.error);
  }

  private membership(accountId: number): { member: MemberRow; alliance: AllianceRow } | null {
    const member = this.store.memberByAccount(accountId);
    if (!member) return null;
    const alliance = this.store.allianceById(member.allianceId);
    return alliance ? { member, alliance } : null;
  }

  private nameOf(accountId: number): string {
    return this.store.accountById(accountId)?.name ?? `#${accountId}`;
  }

  /* ---------------------------------------------------------------- chat */

  /** Which channel a request names, and whether this account may use it. */
  private channelFor(account: Account, raw: unknown): string | null {
    if (typeof raw !== 'string' || raw.length > 40) return null;
    if (raw === 'shelf') return raw;
    const dm = DM_RE.exec(raw);
    if (dm) {
      const a = Number(dm[1]);
      const b = Number(dm[2]);
      if (a >= b || (account.id !== a && account.id !== b)) return null;
      return this.store.accountById(account.id === a ? b : a) ? raw : null;
    }
    const m = /^alliance:(\d{1,9})$/.exec(raw);
    if (!m) return null;
    const own = this.store.memberByAccount(account.id);
    return own && own.allianceId === Number(m[1]) ? raw : null;
  }

  /**
   * A page of chat after `since`. Lines from players the reader has blocked
   * are left out; `next` is the id to poll from, which may be past the last
   * line shown when a page ends in hidden lines.
   */
  read(token: unknown, channel: unknown, since: unknown): Result<{ messages: ChatMessage[]; next: number }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const ch = this.channelFor(auth.value, channel);
    if (!ch) return fail(404, 'No such channel.');
    const cursor = isInt(since, 0, 2 ** 52) ? since : 0;
    const rows = this.store.chatSince(ch, cursor, CHAT_PAGE);
    const blocked = new Set(this.store.blocksBy(auth.value.id).map((b) => b.blockedId));
    const messages = rows.filter((r) => !blocked.has(r.accountId)).map((r) => ({ id: r.id, at: r.at, from: r.name, text: r.text }));
    return { ok: true, value: { messages, next: rows[rows.length - 1]?.id ?? cursor } };
  }

  post(token: unknown, channel: unknown, text: unknown): Result<{ message: ChatMessage }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    const ch = this.channelFor(account, channel);
    if (!ch) return fail(404, 'No such channel.');
    if (typeof text !== 'string') return fail(400, 'Say something.');
    // Control characters (including newlines) are stripped, then the line is trimmed.
    const clean = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '').trim();
    if (clean.length === 0) return fail(400, 'Say something.');
    if (clean.length > CHAT_MAX_CHARS) return fail(400, `Chat lines are at most ${CHAT_MAX_CHARS} characters.`);
    const now = this.clock();
    if (this.store.muteUntil(account.id) > now) return fail(403, 'You are muted.');
    const dm = DM_RE.exec(ch);
    if (dm) {
      const other = Number(dm[1]) === account.id ? Number(dm[2]) : Number(dm[1]);
      if (this.store.blocksBy(account.id).some((b) => b.blockedId === other)) return fail(403, 'You have blocked them. Unblock them to send a message.');
      if (this.store.blocksBy(other).some((b) => b.blockedId === account.id)) return fail(403, 'They are not taking messages from you.');
    }
    const last = this.lastPost.get(account.id) ?? -Infinity;
    if (now - last < CHAT_INTERVAL_MS) return fail(429, 'One line every two seconds.');
    this.lastPost.set(account.id, now);
    const row = this.store.transaction(() => {
      const inserted = this.store.chatInsert({ channel: ch, at: now, accountId: account.id, name: account.name, text: clean });
      this.store.chatTrim(ch, CHAT_KEEP);
      return inserted;
    });
    return { ok: true, value: { message: { id: row.id, at: row.at, from: row.name, text: row.text } } };
  }

  /** The direct-message channel with a named player. */
  dmWith(token: unknown, name: unknown): Result<{ channel: string; with: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const other = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    if (!other) return fail(404, 'No player by that name.');
    if (other.id === auth.value.id) return fail(400, 'That is you.');
    return { ok: true, value: { channel: dmChannelOf(auth.value.id, other.id), with: other.name } };
  }

  /** Every conversation the player is part of, newest first, without anyone they have blocked. */
  threads(token: unknown): Result<DmThread[]> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value.id;
    const blocked = new Set(this.store.blocksBy(me).map((b) => b.blockedId));
    const out: DmThread[] = [];
    for (const row of this.store.dmThreads(me, 50)) {
      const m = DM_RE.exec(row.channel);
      if (!m) continue;
      const otherId = Number(m[1]) === me ? Number(m[2]) : Number(m[1]);
      if (blocked.has(otherId)) continue;
      const other = this.store.accountById(otherId);
      if (!other) continue;
      out.push({
        channel: row.channel,
        with: other.name,
        online: this.clock() - other.lastSeen < PRESENCE_WINDOW_MS,
        lastId: row.id,
        at: row.at,
        from: row.name,
        text: row.text,
      });
    }
    return { ok: true, value: out };
  }

  /** Flag a player to the moderators, with what they said. One report every thirty seconds. */
  report(token: unknown, name: unknown, reason: unknown): Result<{ reported: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const target = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    if (!target) return fail(404, 'No player by that name.');
    if (target.id === auth.value.id) return fail(400, 'That is you.');
    const now = this.clock();
    if (now - (this.lastReport.get(auth.value.id) ?? -Infinity) < REPORT_INTERVAL_MS) return fail(429, 'One report every thirty seconds.');
    this.lastReport.set(auth.value.id, now);
    const why = typeof reason === 'string' ? reason.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 300) : '';
    this.store.audit({ at: now, accountId: auth.value.id, type: 'report', accepted: true, detail: `${target.id}:${target.name}:${why}` });
    return { ok: true, value: { reported: target.name } };
  }

  /** Silence an account for `minutes` (0 lifts the mute). Admin only; the route checks the token. */
  mute(accountId: unknown, minutes: unknown): boolean {
    if (!isInt(accountId, 1, 2 ** 31) || !isInt(minutes, 0, 60 * 24 * 365)) return false;
    if (!this.store.accountById(accountId)) return false;
    this.store.setMute(accountId, minutes === 0 ? 0 : this.clock() + minutes * 60_000);
    this.store.audit({ at: this.clock(), accountId, type: minutes === 0 ? 'unmute' : 'mute', accepted: true, detail: `admin:${minutes}` });
    return true;
  }

  /* ------------------------------------------------------------- reports */

  /**
   * For the admin route: the reports in the audit tail, newest first, each with
   * whether a moderator has resolved it and the reported player's last few
   * lines before the report (Shelf, the pair's direct messages, the target's
   * alliance channel). A report is keyed by its reporter and time; a reporter
   * can send one every thirty seconds, so the pair is unique.
   */
  reportsAdmin(): ReportView[] {
    const tail = this.store.auditTail(500);
    const resolved = new Map<string, { action: string; at: number }>();
    for (const r of tail) {
      if (r.type !== 'report_resolved') continue;
      const [reportAt, action] = r.detail.split(':');
      resolved.set(`${r.accountId}:${reportAt}`, { action: action ?? 'dismissed', at: r.at });
    }
    const reports = tail.filter((r) => r.type === 'report').sort((a, b) => b.at - a.at);
    return reports.map((r) => {
      const [id, name, ...why] = r.detail.split(':');
      const targetId = Number(id);
      const done = resolved.get(`${r.accountId}:${r.at}`);
      return {
        at: r.at,
        byId: r.accountId,
        by: this.store.accountById(r.accountId)?.name ?? `#${r.accountId}`,
        targetId,
        target: name ?? '',
        reason: why.join(':'),
        resolved: done?.action ?? null,
        resolvedAt: done?.at ?? null,
        context: this.reportContext(r.accountId, targetId, r.at),
      };
    });
  }

  /** The reported player's last three lines at or before `at`, on the channels the reporter could have seen. */
  private reportContext(reporterId: number, targetId: number, at: number): { channel: string; at: number; text: string }[] {
    if (!Number.isInteger(targetId) || targetId < 1) return [];
    const channels = ['shelf', `dm:${Math.min(reporterId, targetId)}:${Math.max(reporterId, targetId)}`];
    const member = this.store.memberByAccount(targetId);
    if (member) channels.push(`alliance:${member.allianceId}`);
    const lines: { channel: string; at: number; text: string }[] = [];
    for (const ch of channels) {
      for (const m of this.store.chatSince(ch, 0, CHAT_KEEP)) {
        if (m.accountId === targetId && m.at <= at) lines.push({ channel: ch, at: m.at, text: m.text });
      }
    }
    return lines.sort((a, b) => a.at - b.at).slice(-3);
  }

  /**
   * Mark a report handled. Admin only; the route checks the token. `action`
   * records what the moderator did (the mute or ban itself goes through its
   * own route). Stored as an audit row like the report itself.
   */
  resolveReport(reporterId: unknown, at: unknown, action: unknown): Result<{ resolved: string }> {
    if (!isInt(reporterId, 1, 2 ** 31) || !isInt(at, 0, Number.MAX_SAFE_INTEGER)) return fail(400, 'Which report?');
    const verb = action === undefined ? 'dismissed' : action;
    if (verb !== 'dismissed' && verb !== 'muted' && verb !== 'banned') return fail(400, 'Action must be dismissed, muted or banned.');
    const tail = this.store.auditTail(500);
    if (!tail.some((r) => r.type === 'report' && r.accountId === reporterId && r.at === at)) return fail(404, 'No such report (it may have aged out of the last 500 audit rows).');
    if (tail.some((r) => r.type === 'report_resolved' && r.accountId === reporterId && r.detail.split(':')[0] === String(at))) return fail(409, 'That report is already resolved.');
    this.store.audit({ at: this.clock(), accountId: reporterId, type: 'report_resolved', accepted: true, detail: `${at}:${verb}` });
    return { ok: true, value: { resolved: verb } };
  }

  /* ------------------------------------------------------------- players */

  players(token: unknown): Result<PlayerView[]> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const now = this.clock();
    if (this.directory && now - this.directory.at < DIRECTORY_CACHE_MS) return { ok: true, value: this.directory.rows };
    const tags = new Map<number, string>();
    for (const a of this.store.allAlliances()) for (const m of this.store.membersOf(a.id)) tags.set(m.accountId, a.tag);
    const rows: PlayerView[] = [];
    for (const a of this.store.allAccounts()) {
      if (a.banned) continue;
      const s = this.world.peek(a.id);
      if (!s) continue;
      const standing = {} as Record<FactionId, StandingBand>;
      for (const f of FACTIONS) standing[f.id] = standingBand(s.reputation[f.id] ?? 0);
      const profile = this.store.profileGet(a.id);
      rows.push({
        name: a.name,
        tag: tags.get(a.id) ?? null,
        ships: s.ships.length,
        minutesAgo: Math.max(0, Math.floor((now - a.lastSeen) / 60_000)),
        online: now - a.lastSeen < PRESENCE_WINDOW_MS,
        emblem: profile?.emblem ?? DEFAULT_EMBLEM,
        title: profile?.title ?? DEFAULT_TITLE,
        standing,
      });
    }
    rows.sort((x, y) => x.minutesAgo - y.minutesAgo || x.name.localeCompare(y.name));
    this.directory = { at: now, rows };
    return { ok: true, value: rows };
  }

  /* ----------------------------------------------------------- alliances */

  /**
   * The alliance's week so far. A member first seen this week has their total
   * so far recorded as the start line, so joining mid-week counts from then
   * and nobody's absence takes anything away.
   */
  private week(alliance: AllianceRow): WeekView {
    const now = this.clock();
    const week = weekOf(now);
    const contributions = this.store.membersOf(alliance.id).map((m) => {
      const total = deliveredUnits(this.world.peek(m.accountId));
      let base = this.store.weekBaseline(alliance.id, week, m.accountId);
      if (base === undefined) {
        this.store.setWeekBaseline(alliance.id, week, m.accountId, total);
        base = total;
      }
      return { name: this.nameOf(m.accountId), units: Math.max(0, total - base) };
    });
    contributions.sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
    return {
      total: contributions.reduce((t, c) => t + c.units, 0),
      tiers: WEEK_TIERS,
      endsIn: WEEK_EPOCH + (week + 1) * WEEK_MS - now,
      contributions,
    };
  }

  private view(alliance: AllianceRow, member: MemberRow): AllianceView {
    const officer = member.role !== 'member';
    return {
      id: alliance.id,
      name: alliance.name,
      tag: alliance.tag,
      treasury: alliance.treasury,
      role: member.role,
      members: this.store
        .membersOf(alliance.id)
        .map((m) => ({ name: this.nameOf(m.accountId), role: m.role, joinedAt: m.joinedAt }))
        .sort((a, b) => a.joinedAt - b.joinedAt),
      pending: officer ? this.store.invitesOf(alliance.id).map((i) => this.nameOf(i.accountId)) : [],
      week: this.week(alliance),
      help: this.store.helpsOpen(alliance.id).map((h) => ({
        id: h.id,
        from: this.nameOf(h.accountId),
        what: h.what,
        helps: h.helpers.length,
        max: HELP_MAX,
        mine: h.accountId === member.accountId,
        helped: h.helpers.includes(member.accountId),
      })),
    };
  }

  /* ---------------------------------------------------------- alliance help */

  /** Close requests whose job has finished or left the campaign. */
  private pruneHelp(allianceId: number): void {
    for (const h of this.store.helpsOpen(allianceId)) {
      const s = this.world.peek(h.accountId);
      const live = s?.jobs.find((j) => j.id === h.jobId);
      const now = this.world.projectedTime(h.accountId) ?? 0;
      if (!live || live.dueAt <= now || h.helpers.length >= HELP_MAX || !this.store.memberByAccount(h.accountId) || this.store.memberByAccount(h.accountId)?.allianceId !== allianceId) {
        this.store.helpUpdate({ ...h, status: 'done' });
      }
    }
  }

  /** Ask the alliance to help one timed job along. */
  askHelp(token: unknown, jobId: unknown): Result<HelpView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(jobId, 1, 2 ** 31)) return fail(400, 'Which job?');
    const own = this.membership(account.id);
    if (!own) return fail(403, 'Join an alliance first.');
    const state = this.world.peek(account.id);
    const job = state?.jobs.find((j) => j.id === jobId);
    if (!state || !job || !HELPABLE_JOBS.has(job.kind) || job.dueAt <= state.time) return fail(404, 'That job is not one allies can help with, or it is done.');
    this.pruneHelp(own.alliance.id);
    const open = this.store.helpsOpen(own.alliance.id).filter((h) => h.accountId === account.id);
    if (open.some((h) => h.jobId === jobId)) return fail(409, 'You have already asked for help with that.');
    if (open.length >= HELP_OPEN_MAX) return fail(409, `At most ${HELP_OPEN_MAX} requests at once.`);
    const row = this.store.helpInsert({ allianceId: own.alliance.id, accountId: account.id, jobId, what: jobLabel(state, job), createdAt: this.clock(), helpers: [], status: 'open' });
    this.store.audit({ at: this.clock(), accountId: account.id, type: 'help_ask', accepted: true, detail: `${row.id}:${jobId}` });
    return { ok: true, value: { id: row.id, from: account.name, what: row.what, helps: 0, max: HELP_MAX, mine: true, helped: false } };
  }

  /** Help one request: it shortens the asker's job at once. */
  giveHelp(token: unknown, requestId: unknown): Result<{ helped: string; what: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(requestId, 1, 2 ** 31)) return fail(400, 'Which request?');
    const own = this.membership(account.id);
    if (!own) return fail(403, 'Join an alliance first.');
    const h = this.store.helpById(requestId);
    if (!h || h.status !== 'open' || h.allianceId !== own.alliance.id) return fail(404, 'That request is closed.');
    if (h.accountId === account.id) return fail(400, 'Allies help you; you cannot help yourself.');
    if (h.helpers.includes(account.id)) return fail(409, 'You have already helped with that.');
    const r = this.world.serverCommand(h.accountId, { type: 'help_speedup', jobId: h.jobId, pct: HELP_PCT, minSeconds: HELP_MIN_SECONDS });
    if (!r.ok) {
      this.store.helpUpdate({ ...h, status: 'done' });
      return fail(410, 'That job finished before your help arrived.');
    }
    const helpers = [...h.helpers, account.id];
    this.store.helpUpdate({ ...h, helpers, status: helpers.length >= HELP_MAX ? 'done' : 'open' });
    this.store.audit({ at: this.clock(), accountId: account.id, type: 'help_give', accepted: true, detail: String(h.id) });
    return { ok: true, value: { helped: this.nameOf(h.accountId), what: h.what } };
  }

  /** One tap: help every open request the player can. */
  helpAll(token: unknown): Result<{ count: number }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const own = this.membership(auth.value.id);
    if (!own) return fail(403, 'Join an alliance first.');
    this.pruneHelp(own.alliance.id);
    let count = 0;
    for (const h of this.store.helpsOpen(own.alliance.id)) {
      if (h.accountId === auth.value.id || h.helpers.includes(auth.value.id)) continue;
      if (this.giveHelp(token, h.id).ok) count += 1;
    }
    return { ok: true, value: { count } };
  }

  /** The caller's alliance, if any, and the invitations waiting for them. */
  alliance(token: unknown): Result<{ alliance: AllianceView | null; invites: InviteView[] }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const own = this.membership(auth.value.id);
    const invites: InviteView[] = [];
    for (const i of this.store.invitesFor(auth.value.id)) {
      const a = this.store.allianceById(i.allianceId);
      if (a) invites.push({ allianceId: a.id, name: a.name, tag: a.tag, from: this.nameOf(i.invitedBy), members: this.store.membersOf(a.id).length });
    }
    if (own) this.pruneHelp(own.alliance.id);
    return { ok: true, value: { alliance: own ? this.view(own.alliance, own.member) : null, invites } };
  }

  createAlliance(token: unknown, name: unknown, tag: unknown): Result<AllianceView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (typeof name !== 'string' || !ALLIANCE_NAME_RE.test(name)) return fail(400, 'Alliance names are 3 to 24 letters, digits, spaces, hyphens or apostrophes.');
    if (typeof tag !== 'string' || !ALLIANCE_TAG_RE.test(tag)) return fail(400, 'Tags are 2 to 5 capital letters.');
    return this.run(() => {
      if (this.store.memberByAccount(account.id)) refuse(409, 'Leave your alliance first.');
      if (this.store.allianceByName(name.toLowerCase())) refuse(409, 'That alliance name is taken.');
      if (this.store.allianceByTag(tag)) refuse(409, 'That tag is taken.');
      const now = this.clock();
      const row = this.store.allianceInsert({ name, tag, founder: account.id, createdAt: now, treasury: 0 });
      const member: MemberRow = { allianceId: row.id, accountId: account.id, role: 'founder', joinedAt: now };
      this.store.memberInsert(member);
      this.store.invitesDeleteFor(account.id);
      this.store.audit({ at: now, accountId: account.id, type: 'alliance_create', accepted: true, detail: `${row.id}:${tag}` });
      this.directory = null;
      return this.view(row, member);
    });
  }

  /** Who the caller is acting for; refuses unless they hold one of `roles`. */
  private officerOf(account: Account, roles: Role[]): { member: MemberRow; alliance: AllianceRow } {
    const own = this.membership(account.id);
    if (!own) return refuse(404, 'You are not in an alliance.');
    if (!roles.includes(own.member.role)) return refuse(403, 'Only the founder or an officer can do that.');
    return own;
  }

  private memberNamed(alliance: AllianceRow, name: unknown): { account: Account; member: MemberRow } {
    const account = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    const member = account ? this.store.memberByAccount(account.id) : undefined;
    if (!account || !member || member.allianceId !== alliance.id) return refuse(404, 'No member by that name.');
    return { account, member };
  }

  invite(token: unknown, name: unknown): Result<{ invited: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    return this.run(() => {
      const { alliance } = this.officerOf(auth.value, ['founder', 'officer']);
      const target = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
      if (!target || target.banned) return refuse(404, 'No player by that name.');
      if (this.store.memberByAccount(target.id)) return refuse(409, 'That player is already in an alliance.');
      if (this.store.inviteGet(alliance.id, target.id)) return refuse(409, 'Already invited.');
      if (this.store.membersOf(alliance.id).length >= ALLIANCE_MAX_MEMBERS) return refuse(409, 'The alliance is full.');
      const now = this.clock();
      this.store.inviteInsert({ allianceId: alliance.id, accountId: target.id, invitedBy: auth.value.id, at: now });
      this.store.audit({ at: now, accountId: auth.value.id, type: 'alliance_invite', accepted: true, detail: `${alliance.id}:${target.id}` });
      return { invited: target.name };
    });
  }

  accept(token: unknown, allianceId: unknown): Result<AllianceView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(allianceId, 1, 2 ** 31)) return fail(400, 'Which alliance?');
    return this.run(() => {
      const invite = this.store.inviteGet(allianceId, account.id);
      const alliance = this.store.allianceById(allianceId);
      if (!invite || !alliance) return refuse(404, 'No such invitation.');
      if (this.store.memberByAccount(account.id)) return refuse(409, 'Leave your alliance first.');
      if (this.store.membersOf(alliance.id).length >= ALLIANCE_MAX_MEMBERS) return refuse(409, 'The alliance is full.');
      const now = this.clock();
      const member: MemberRow = { allianceId: alliance.id, accountId: account.id, role: 'member', joinedAt: now };
      this.store.memberInsert(member);
      this.store.invitesDeleteFor(account.id);
      this.store.audit({ at: now, accountId: account.id, type: 'alliance_join', accepted: true, detail: String(alliance.id) });
      this.directory = null;
      return this.view(alliance, member);
    });
  }

  decline(token: unknown, allianceId: unknown): Result<{ ok: true }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    if (!isInt(allianceId, 1, 2 ** 31)) return fail(400, 'Which alliance?');
    return this.run(() => {
      if (!this.store.inviteGet(allianceId, auth.value.id)) return refuse(404, 'No such invitation.');
      this.store.inviteDelete(allianceId, auth.value.id);
      return { ok: true as const };
    });
  }

  /**
   * Leave. The founder must hand over first unless alone, in which case the
   * alliance dissolves and its treasury is returned to them (credits have no
   * storage ceiling, so the return cannot be refused).
   */
  leave(token: unknown): Result<{ dissolved: boolean }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    return this.run(() => {
      const own = this.membership(account.id);
      if (!own) return refuse(404, 'You are not in an alliance.');
      const others = this.store.membersOf(own.alliance.id).filter((m) => m.accountId !== account.id);
      const now = this.clock();
      if (own.member.role === 'founder' && others.length > 0) return refuse(409, 'Hand the alliance to another member before leaving.');
      this.store.memberDelete(own.alliance.id, account.id);
      let dissolved = false;
      if (others.length === 0) {
        if (own.alliance.treasury > 0) this.move(account.id, { type: 'transfer_in', kind: 'credits', amount: own.alliance.treasury });
        this.store.invitesDeleteOf(own.alliance.id);
        this.store.allianceDelete(own.alliance.id);
        dissolved = true;
      }
      this.store.audit({ at: now, accountId: account.id, type: dissolved ? 'alliance_dissolve' : 'alliance_leave', accepted: true, detail: String(own.alliance.id) });
      this.directory = null;
      return { dissolved };
    });
  }

  kick(token: unknown, name: unknown): Result<{ kicked: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    return this.run(() => {
      const { member: me, alliance } = this.officerOf(auth.value, ['founder', 'officer']);
      const target = this.memberNamed(alliance, name);
      if (target.account.id === auth.value.id) return refuse(400, 'Leave instead.');
      if (target.member.role === 'founder' || (me.role === 'officer' && target.member.role !== 'member')) {
        return refuse(403, 'You cannot remove that member.');
      }
      this.store.memberDelete(alliance.id, target.account.id);
      this.store.audit({ at: this.clock(), accountId: auth.value.id, type: 'alliance_kick', accepted: true, detail: `${alliance.id}:${target.account.id}` });
      this.directory = null;
      return { kicked: target.account.name };
    });
  }

  /** Founder only: make a member an officer, an officer a member, or hand over the founder's seat. */
  setRole(token: unknown, name: unknown, role: unknown): Result<{ name: string; role: Role }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    if (role !== 'founder' && role !== 'officer' && role !== 'member') return fail(400, 'Roles are founder, officer or member.');
    return this.run(() => {
      const { member: me, alliance } = this.officerOf(auth.value, ['founder']);
      const target = this.memberNamed(alliance, name);
      if (target.account.id === auth.value.id) return refuse(400, 'You already hold that seat.');
      target.member.role = role;
      this.store.memberUpdate(target.member);
      if (role === 'founder') {
        me.role = 'officer';
        this.store.memberUpdate(me);
        alliance.founder = target.account.id;
        this.store.allianceUpdate(alliance);
      }
      this.store.audit({ at: this.clock(), accountId: auth.value.id, type: 'alliance_role', accepted: true, detail: `${alliance.id}:${target.account.id}:${role}` });
      return { name: target.account.name, role };
    });
  }

  /** Move credits from the caller's campaign into the alliance treasury. */
  donate(token: unknown, amount: unknown): Result<{ treasury: number }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    if (!isInt(amount, 1, 2 ** 31)) return fail(400, 'Donate a positive whole number of credits.');
    return this.run(() => {
      const own = this.membership(auth.value.id);
      if (!own) return refuse(404, 'You are not in an alliance.');
      this.move(auth.value.id, { type: 'transfer_out', kind: 'credits', amount });
      own.alliance.treasury += amount;
      this.store.allianceUpdate(own.alliance);
      this.store.audit({ at: this.clock(), accountId: auth.value.id, type: 'alliance_donate', accepted: true, detail: `${own.alliance.id}:${amount}` });
      return { treasury: own.alliance.treasury };
    });
  }

  /** Founder or officer: pay credits from the treasury into a member's campaign. */
  payout(token: unknown, name: unknown, amount: unknown): Result<{ treasury: number; to: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    if (!isInt(amount, 1, 2 ** 31)) return fail(400, 'Pay out a positive whole number of credits.');
    return this.run(() => {
      const { alliance } = this.officerOf(auth.value, ['founder', 'officer']);
      const target = this.memberNamed(alliance, name);
      if (alliance.treasury < amount) return refuse(400, `The treasury holds ${alliance.treasury} credits.`);
      alliance.treasury -= amount;
      this.store.allianceUpdate(alliance);
      this.move(target.account.id, { type: 'transfer_in', kind: 'credits', amount });
      this.store.audit({ at: this.clock(), accountId: auth.value.id, type: 'alliance_payout', accepted: true, detail: `${alliance.id}:${target.account.id}:${amount}` });
      return { treasury: alliance.treasury, to: target.account.name };
    });
  }

  /** For the admin route: every alliance with its size. */
  alliancesAdmin(): (AllianceRow & { members: number; founderName: string })[] {
    return this.store.allAlliances().map((a) => ({ ...a, members: this.store.membersOf(a.id).length, founderName: this.nameOf(a.founder) }));
  }

  /* -------------------------------------------------------------- market */

  /** The payload of a transfer command for `amount` of a listed good. */
  private goods(kind: GoodKind, itemId: string, amount: number): { kind: GoodKind; id?: string; amount: number } {
    return kind === 'module' ? { kind, id: itemId, amount } : { kind, amount };
  }

  /**
   * Return escrow on every listing past its expiry. A return the seller's
   * warehouse cannot take is left in escrow (the listing stays open but
   * lapsed: hidden from buyers) and tried again next time, or the seller
   * cancels it once there is room.
   */
  private sweep(now: number): void {
    for (const o of this.store.ordersOpen()) {
      if (o.expiresAt > now) continue;
      const r = this.run(() => {
        if (o.remaining > 0) this.move(o.buyer, { type: 'transfer_in', kind: 'credits', amount: o.remaining * o.price });
        o.status = 'expired';
        this.store.orderUpdate(o);
      });
      if (r.ok) this.store.audit({ at: now, accountId: o.buyer, type: 'order_expire', accepted: true, detail: String(o.id) });
    }
    for (const l of this.store.listingsOpen()) {
      if (l.expiresAt > now) continue;
      const r = this.run(() => {
        this.move(l.seller, { type: 'transfer_in', ...this.goods(l.kind, l.itemId, l.remaining) });
        l.status = 'expired';
        this.store.listingUpdate(l);
      });
      if (r.ok) this.store.audit({ at: now, accountId: l.seller, type: 'listing_expire', accepted: true, detail: String(l.id) });
    }
  }

  private listingView(l: ListingRow, viewer: number): ListingView {
    return {
      id: l.id,
      seller: this.nameOf(l.seller),
      kind: l.kind,
      itemId: l.itemId,
      remaining: l.remaining,
      price: l.price,
      expiresAt: l.expiresAt,
      status: l.status,
      mine: l.seller === viewer,
    };
  }

  /** Open listings anyone may buy, plus the caller's own in every state still worth showing. */
  listings(token: unknown, kind: unknown, itemId: unknown): Result<{ listings: ListingView[]; mine: ListingView[] }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const now = this.clock();
    this.sweep(now);
    const filterKind = GOOD_KINDS.find((k) => k === kind);
    const filterId = typeof itemId === 'string' && itemId.length <= 40 ? itemId : undefined;
    const open = this.store
      .listingsOpen()
      .filter((l) => l.expiresAt > now && (!filterKind || l.kind === filterKind) && (!filterId || l.itemId === filterId))
      .sort((a, b) => a.price - b.price || a.id - b.id)
      .slice(0, 200);
    const mine = this.store
      .listingsBySeller(auth.value.id)
      .filter((l) => l.status === 'open')
      .sort((a, b) => b.id - a.id);
    return { ok: true, value: { listings: open.map((l) => this.listingView(l, auth.value.id)), mine: mine.map((l) => this.listingView(l, auth.value.id)) } };
  }

  createListing(token: unknown, kind: unknown, itemId: unknown, amount: unknown, price: unknown): Result<ListingView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    const good = GOOD_KINDS.find((k) => k === kind);
    if (!good) return fail(400, 'Only stock, refined materials, hull components and modules can be listed.');
    let id = '';
    if (good === 'module') {
      if (typeof itemId !== 'string' || itemId.length > 40 || !Object.prototype.hasOwnProperty.call(MODULE_BY_ID, itemId)) return fail(400, 'No such module.');
      id = itemId;
    } else if (itemId !== undefined && itemId !== '') {
      return fail(400, 'Only modules carry an id.');
    }
    if (!isInt(amount, 1, LISTING_MAX_UNITS)) return fail(400, 'List a positive whole number of units.');
    if (!isInt(price, 1, LISTING_MAX_PRICE)) return fail(400, 'Price is a positive whole number of credits per unit.');
    const now = this.clock();
    this.sweep(now);
    return this.run(() => {
      const open = this.store.listingsBySeller(account.id).filter((l) => l.status === 'open').length;
      if (open >= LISTINGS_PER_ACCOUNT) return refuse(409, `You already have ${LISTINGS_PER_ACCOUNT} listings up.`);
      this.move(account.id, { type: 'transfer_out', ...this.goods(good, id, amount) });
      const row = this.store.listingInsert({
        seller: account.id,
        kind: good,
        itemId: id,
        quantity: amount,
        remaining: amount,
        price,
        createdAt: now,
        expiresAt: now + LISTING_HOURS * 3600_000,
        status: 'open',
      });
      this.store.audit({ at: now, accountId: account.id, type: 'listing_create', accepted: true, detail: `${row.id}:${good}${id ? ':' + id : ''}:${amount}@${price}` });
      return this.listingView(row, account.id);
    });
  }

  /**
   * Buy `amount` units. The buyer sends the full price out; the seller
   * receives it less the fee, which is destroyed and counted in the sink.
   * If the goods will not fit in the buyer's warehouse, nothing moves.
   */
  buy(token: unknown, listingId: unknown, amount: unknown): Result<{ listing: ListingView; paid: number; fee: number }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(listingId, 1, 2 ** 31)) return fail(400, 'Which listing?');
    if (!isInt(amount, 1, LISTING_MAX_UNITS)) return fail(400, 'Buy a positive whole number of units.');
    const now = this.clock();
    this.sweep(now);
    return this.run(() => {
      const l = this.store.listingById(listingId);
      if (!l || l.status !== 'open' || l.expiresAt <= now) return refuse(404, 'That listing is gone.');
      if (l.seller === account.id) return refuse(400, 'That is your own listing. Cancel it instead.');
      if (amount > l.remaining) return refuse(400, `Only ${l.remaining} left.`);
      const total = l.price * amount;
      if (!Number.isSafeInteger(total)) return refuse(400, 'That order is too large.');
      const fee = Math.floor((total * MARKET_FEE_PCT) / 100);
      this.move(account.id, { type: 'transfer_out', kind: 'credits', amount: total });
      this.move(account.id, { type: 'transfer_in', ...this.goods(l.kind, l.itemId, amount) });
      if (total - fee > 0) this.move(l.seller, { type: 'transfer_in', kind: 'credits', amount: total - fee });
      this.store.sinkAdd(fee);
      l.remaining -= amount;
      if (l.remaining === 0) l.status = 'sold';
      this.store.listingUpdate(l);
      this.store.tradeInsert({ at: now, kind: l.kind, itemId: l.itemId, amount, price: l.price });
      this.store.audit({ at: now, accountId: account.id, type: 'listing_buy', accepted: true, detail: `${l.id}:${amount}:${total}:${fee}` });
      return { listing: this.listingView(l, account.id), paid: total, fee };
    });
  }

  /** Take a listing down and return what is left in escrow. Works on lapsed listings too. */
  cancel(token: unknown, listingId: unknown): Result<ListingView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(listingId, 1, 2 ** 31)) return fail(400, 'Which listing?');
    return this.run(() => {
      const l = this.store.listingById(listingId);
      if (!l || l.seller !== account.id) return refuse(404, 'No such listing of yours.');
      if (l.status !== 'open') return refuse(409, 'That listing is already closed.');
      this.move(account.id, { type: 'transfer_in', ...this.goods(l.kind, l.itemId, l.remaining) });
      l.status = 'cancelled';
      this.store.listingUpdate(l);
      this.store.audit({ at: this.clock(), accountId: account.id, type: 'listing_cancel', accepted: true, detail: String(l.id) });
      return this.listingView(l, account.id);
    });
  }

  /* ---------------------------------------------------------- buy orders */

  private orderView(o: OrderRow, viewer: number): OrderView {
    return { id: o.id, buyer: this.nameOf(o.buyer), kind: o.kind, itemId: o.itemId, remaining: o.remaining, price: o.price, expiresAt: o.expiresAt, status: o.status, mine: o.buyer === viewer };
  }

  /** Open buy orders, best price first, plus the caller's own. */
  orders(token: unknown, kind: unknown, itemId: unknown): Result<{ orders: OrderView[]; mine: OrderView[] }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const now = this.clock();
    this.sweep(now);
    const filterKind = GOOD_KINDS.find((k) => k === kind);
    const filterId = typeof itemId === 'string' && itemId.length <= 40 ? itemId : undefined;
    const open = this.store
      .ordersOpen()
      .filter((o) => o.expiresAt > now && (!filterKind || o.kind === filterKind) && (!filterId || o.itemId === filterId))
      .sort((a, b) => b.price - a.price || a.id - b.id)
      .slice(0, 200);
    const mine = this.store
      .ordersByBuyer(auth.value.id)
      .filter((o) => o.status === 'open')
      .sort((a, b) => b.id - a.id);
    return { ok: true, value: { orders: open.map((o) => this.orderView(o, auth.value.id)), mine: mine.map((o) => this.orderView(o, auth.value.id)) } };
  }

  /** Post a buy order: the credits for every unit leave the buyer's campaign into escrow now. */
  createOrder(token: unknown, kind: unknown, itemId: unknown, amount: unknown, price: unknown): Result<OrderView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    const good = GOOD_KINDS.find((k) => k === kind);
    if (!good) return fail(400, 'Only stock, refined materials, hull components and modules can be ordered.');
    let id = '';
    if (good === 'module') {
      if (typeof itemId !== 'string' || itemId.length > 40 || !Object.prototype.hasOwnProperty.call(MODULE_BY_ID, itemId)) return fail(400, 'No such module.');
      id = itemId;
    } else if (itemId !== undefined && itemId !== '') {
      return fail(400, 'Only modules carry an id.');
    }
    if (!isInt(amount, 1, LISTING_MAX_UNITS)) return fail(400, 'Order a positive whole number of units.');
    if (!isInt(price, 1, LISTING_MAX_PRICE)) return fail(400, 'Price is a positive whole number of credits per unit.');
    const escrow = amount * price;
    if (!Number.isSafeInteger(escrow)) return fail(400, 'That order is too large.');
    const now = this.clock();
    this.sweep(now);
    return this.run(() => {
      const open = this.store.ordersByBuyer(account.id).filter((o) => o.status === 'open').length;
      if (open >= ORDERS_PER_ACCOUNT) return refuse(409, `You already have ${ORDERS_PER_ACCOUNT} buy orders up.`);
      this.move(account.id, { type: 'transfer_out', kind: 'credits', amount: escrow });
      const row = this.store.orderInsert({
        buyer: account.id,
        kind: good,
        itemId: id,
        quantity: amount,
        remaining: amount,
        price,
        createdAt: now,
        expiresAt: now + LISTING_HOURS * 3600_000,
        status: 'open',
      });
      this.store.audit({ at: now, accountId: account.id, type: 'order_create', accepted: true, detail: `${row.id}:${good}${id ? ':' + id : ''}:${amount}@${price}` });
      return this.orderView(row, account.id);
    });
  }

  /**
   * Sell into a buy order. The seller's goods go to the buyer; the escrowed
   * credits go to the seller less the fee, which is destroyed. If the goods
   * will not fit in the buyer's warehouse, nothing moves.
   */
  fill(token: unknown, orderId: unknown, amount: unknown): Result<{ order: OrderView; earned: number; fee: number }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(orderId, 1, 2 ** 31)) return fail(400, 'Which order?');
    if (!isInt(amount, 1, LISTING_MAX_UNITS)) return fail(400, 'Sell a positive whole number of units.');
    const now = this.clock();
    this.sweep(now);
    return this.run(() => {
      const o = this.store.orderById(orderId);
      if (!o || o.status !== 'open' || o.expiresAt <= now) return refuse(404, 'That order is gone.');
      if (o.buyer === account.id) return refuse(400, 'That is your own order. Cancel it instead.');
      if (amount > o.remaining) return refuse(400, `They only want ${o.remaining} more.`);
      const total = o.price * amount;
      const fee = Math.floor((total * MARKET_FEE_PCT) / 100);
      this.move(account.id, { type: 'transfer_out', ...this.goods(o.kind, o.itemId, amount) });
      const delivered = this.world.transfer(o.buyer, { type: 'transfer_in', ...this.goods(o.kind, o.itemId, amount) });
      if (!delivered.ok) refuse(409, 'The buyer has no room for that right now.');
      if (total - fee > 0) this.move(account.id, { type: 'transfer_in', kind: 'credits', amount: total - fee });
      this.store.sinkAdd(fee);
      o.remaining -= amount;
      if (o.remaining === 0) o.status = 'filled';
      this.store.orderUpdate(o);
      this.store.tradeInsert({ at: now, kind: o.kind, itemId: o.itemId, amount, price: o.price });
      this.store.audit({ at: now, accountId: account.id, type: 'order_fill', accepted: true, detail: `${o.id}:${amount}:${total}:${fee}` });
      return { order: this.orderView(o, account.id), earned: total - fee, fee };
    });
  }

  /** Withdraw a buy order and return the credits still in escrow. */
  cancelOrder(token: unknown, orderId: unknown): Result<OrderView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (!isInt(orderId, 1, 2 ** 31)) return fail(400, 'Which order?');
    return this.run(() => {
      const o = this.store.orderById(orderId);
      if (!o || o.buyer !== account.id) return refuse(404, 'No such order of yours.');
      if (o.status !== 'open') return refuse(409, 'That order is already closed.');
      if (o.remaining > 0) this.move(account.id, { type: 'transfer_in', kind: 'credits', amount: o.remaining * o.price });
      o.status = 'cancelled';
      this.store.orderUpdate(o);
      this.store.audit({ at: this.clock(), accountId: account.id, type: 'order_cancel', accepted: true, detail: String(o.id) });
      return this.orderView(o, account.id);
    });
  }

  /** Best ask, best bid, last trade and daily history for one good. */
  prices(token: unknown, kind: unknown, itemId: unknown): Result<PriceView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const good = GOOD_KINDS.find((k) => k === kind);
    if (!good) return fail(400, 'Which good?');
    const id = good === 'module' && typeof itemId === 'string' && itemId.length <= 40 ? itemId : '';
    const now = this.clock();
    this.sweep(now);
    const asks = this.store.listingsOpen().filter((l) => l.kind === good && l.itemId === id && l.expiresAt > now);
    const bids = this.store.ordersOpen().filter((o) => o.kind === good && o.itemId === id && o.expiresAt > now);
    const DAY = 86_400_000;
    const trades = this.store.tradesFor(good, id, now - HISTORY_DAYS * DAY);
    const byDay = new Map<number, { low: number; high: number; value: number; volume: number }>();
    for (const t of trades) {
      const day = Math.floor(t.at / DAY) * DAY;
      const d = byDay.get(day) ?? { low: t.price, high: t.price, value: 0, volume: 0 };
      d.low = Math.min(d.low, t.price);
      d.high = Math.max(d.high, t.price);
      d.value += t.price * t.amount;
      d.volume += t.amount;
      byDay.set(day, d);
    }
    return {
      ok: true,
      value: {
        kind: good,
        itemId: id,
        bestAsk: asks.length ? Math.min(...asks.map((l) => l.price)) : null,
        bestBid: bids.length ? Math.max(...bids.map((o) => o.price)) : null,
        last: trades.at(-1)?.price ?? null,
        days: [...byDay].sort((a, b) => a[0] - b[0]).map(([day, d]) => ({ day, low: d.low, high: d.high, avg: Math.round(d.value / d.volume), volume: d.volume })),
      },
    };
  }

  /* -------------------------------------------------------- conservation */

  /** Total credits destroyed by market fees since the server began. */
  feeSink(): number {
    return this.store.sinkTotal();
  }

  /**
   * The cross-player invariant: for every kind of goods, what every campaign
   * has sent out net equals what the shared world holds. Reads every
   * campaign, so it is for tests and the admin route, not the request path.
   */
  conservation(): { ok: boolean; lines: ConservationLine[] } {
    const campaigns = new Map<string, number>();
    const add = (map: Map<string, number>, key: string, n: number): void => {
      map.set(key, (map.get(key) ?? 0) + n);
    };
    for (const a of this.store.allAccounts()) {
      const s: GameState | undefined = this.world.peek(a.id);
      if (!s) continue;
      for (const e of s.ledger) {
        if (e.account !== 'transfer' || !e.reason.startsWith(TRANSFER_REASON)) continue;
        // transfer_out:credits -> credits; transfer_in:module:MOD-X -> module:MOD-X
        add(campaigns, e.reason.slice(e.reason.indexOf(':') + 1), e.delta);
      }
    }
    const held = new Map<string, number>();
    add(held, 'credits', this.store.sinkTotal());
    for (const a of this.store.allAlliances()) add(held, 'credits', a.treasury);
    for (const l of this.store.listingsOpen()) add(held, l.kind === 'module' ? `module:${l.itemId}` : l.kind, l.remaining);
    for (const o of this.store.ordersOpen()) add(held, 'credits', o.remaining * o.price);
    const keys = [...new Set([...campaigns.keys(), ...held.keys()])].sort();
    const lines = keys.map((kind) => ({ kind, campaigns: campaigns.get(kind) ?? 0, held: held.get(kind) ?? 0 }));
    return { ok: lines.every((l) => l.campaigns === l.held), lines };
  }
}
