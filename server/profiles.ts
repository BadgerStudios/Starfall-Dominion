/**
 * Player profiles, friends and the presence feed.
 *
 * Everything here is read beside the campaigns, never through them: a profile
 * is computed from a stored campaign with `World.peek`, the presence feed
 * derives fleet positions from stored ship jobs with the pure `shipPoint`, and
 * no route in this file dispatches a command or saves a state. The only rows
 * written are the social tables below, always inside `store.transaction`.
 *
 * What other players may learn about a player is deliberately coarse: counts
 * and bands, never credits or stock; "member since" to the day, "last seen" in
 * bands; open-space positions rounded to a 4-unit grid and never older than a
 * ten-second cache.
 *
 * No network or disk code lives here. `Store`, `World` and `Clock` are injected.
 */
import { DEFAULT_EMBLEM, DEFAULT_TITLE, EMBLEMS, FACTIONS, earnedTitles } from '../src/content';
import type { EmblemId, ProfileStats } from '../src/content';
import { SPACE, shipPoint } from '../src/sim/rules';
import type { FactionId, GameState, Point } from '../src/sim/types';
import { PRESENCE_WINDOW_MS, standingBand } from './social';
import type { StandingBand } from './social';
export { PRESENCE_WINDOW_MS };
import { MAX_OFFLINE_SECONDS } from './world';
import type { Account, Clock, Result, Store, World } from './world';

/* ------------------------------------------------------------------- rows */

export interface ProfileRow {
  accountId: number;
  bio: string;
  emblem: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface FriendRequestRow {
  fromId: number;
  toId: number;
  at: number;
}

/** Stored once per pair with aId < bId. */
export interface FriendRow {
  aId: number;
  bId: number;
  since: number;
}

export interface BlockRow {
  blockerId: number;
  blockedId: number;
  at: number;
}

/** Persistence for profiles, friends and blocks. `Store` in world.ts extends it. */
export interface ProfileStore {
  profileGet(accountId: number): ProfileRow | undefined;
  profileUpsert(row: ProfileRow): void;

  friendRequestInsert(row: FriendRequestRow): void;
  friendRequestGet(fromId: number, toId: number): FriendRequestRow | undefined;
  friendRequestsFrom(accountId: number): FriendRequestRow[];
  friendRequestsTo(accountId: number): FriendRequestRow[];
  /** Remove any request in either direction between the two accounts. */
  friendRequestsDeleteBetween(a: number, b: number): void;

  friendInsert(row: FriendRow): void;
  friendGet(a: number, b: number): FriendRow | undefined;
  friendsOf(accountId: number): FriendRow[];
  friendDelete(a: number, b: number): void;

  blockInsert(row: BlockRow): void;
  blockGet(blockerId: number, blockedId: number): BlockRow | undefined;
  /** Accounts this one has blocked. */
  blocksBy(blockerId: number): BlockRow[];
  /** Accounts that have blocked this one. */
  blocksOf(blockedId: number): BlockRow[];
  blockDelete(blockerId: number, blockedId: number): void;
}

/* --------------------------------------------------------------- limits */

export const BIO_MAX_CHARS = 280;
export const FRIENDS_MAX = 200;
export const OUTGOING_MAX = 50;
export const BLOCKS_MAX = 500;
export const FRIEND_REQUESTS_PER_HOUR = 20;
export const PRESENCE_CACHE_MS = 10_000;
/** Open-space positions are snapped to this grid before anyone else sees them. */
export const PRESENCE_GRID = 4;

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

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

/** The same scrub chat lines get: control and invisible characters out, then trimmed. */
const scrub = (text: string): string => text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '').trim();

/* ---------------------------------------------------------------- views */

export type FriendState = 'self' | 'none' | 'requested' | 'incoming' | 'friends' | 'blocked';

export type LastSeenBand = 'now' | 'hour' | 'day' | 'week' | 'month' | 'longer';

export interface ProfileView {
  name: string;
  tag: string | null;
  alliance: string | null;
  emblem: string;
  title: string;
  bio: string;
  /** Wall-clock milliseconds of the day the account was created (midnight UTC). */
  memberSince: number;
  online: boolean;
  lastSeen: LastSeenBand;
  ships: number;
  surveys: number;
  contractsSettled: number;
  activitiesDone: number;
  reclamationStages: number;
  standing: Record<FactionId, StandingBand>;
  /** Titles this campaign has earned, so the owner can pick one. */
  titles: string[];
  /** The viewer's relation to this player. */
  friend: FriendState;
}

export interface FriendEntry {
  name: string;
  tag: string | null;
  emblem: string;
  title: string;
  online: boolean;
  /** Whole minutes since last seen. */
  minutesAgo: number;
}

export interface FriendsView {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
  blocked: string[];
}

export interface FleetView {
  /** Node id, or SPACE for a point in open space. */
  node: string;
  /** Present only in open space; every coordinate is a multiple of PRESENCE_GRID. */
  at?: Point;
  ships: number;
  travelling: boolean;
}

export interface PresenceView {
  name: string;
  tag: string | null;
  emblem: string;
  fleets: FleetView[];
  friend?: true;
}

/* ---------------------------------------------------------------- stats */

/** The whole-number facts a profile shows, read from a campaign without changing it. */
export function profileStats(s: GameState): ProfileStats {
  let surveys = 0;
  for (const n of Object.values(s.nodes)) if (n.surveyed) surveys += 1;
  let contractsSettled = 0;
  for (const m of Object.values(s.missions)) if (m.phase === 'completed') contractsSettled += 1;
  let activitiesDone = 0;
  for (const a of Object.values(s.activities)) activitiesDone += a.done;
  let reclamationStages = 0;
  for (const r of Object.values(s.reclamation)) reclamationStages += r.stage;
  let bestStanding = -Infinity;
  for (const f of FACTIONS) bestStanding = Math.max(bestStanding, s.reputation[f.id] ?? 0);
  return { ships: s.ships.length, surveys, contractsSettled, activitiesDone, reclamationStages, bestStanding: Number.isFinite(bestStanding) ? bestStanding : 0 };
}

export function lastSeenBand(now: number, lastSeen: number): LastSeenBand {
  const ago = Math.max(0, now - lastSeen);
  if (ago < PRESENCE_WINDOW_MS) return 'now';
  if (ago < 3600_000) return 'hour';
  if (ago < 86400_000) return 'day';
  if (ago < 7 * 86400_000) return 'week';
  if (ago < 30 * 86400_000) return 'month';
  return 'longer';
}

const snap = (v: number): number => {
  const r = Math.round(v / PRESENCE_GRID) * PRESENCE_GRID;
  return r === 0 ? 0 : r; // never -0
};

/** Snap an open-space point to the presence grid. */
export function snapPoint(p: Point): Point {
  return { x: snap(p.x), y: snap(p.y), z: snap(p.z) };
}

/**
 * Where a campaign's ships are at logical time `t`, grouped by node or by
 * snapped open-space point. A leg that has finished by `t` counts as arrived,
 * exactly as `advance` would place it. Pure: the state is never touched.
 */
export function fleetsOf(s: GameState, t: number): FleetView[] {
  const groups = new Map<string, FleetView>();
  for (const ship of s.ships) {
    let view: FleetView;
    const job = ship.job;
    if (job.kind === 'travelling' && t < job.arrivesAt) {
      view = { node: SPACE, at: snapPoint(shipPoint(ship, t)), ships: 1, travelling: true };
    } else if (job.kind === 'travelling') {
      view = job.to === SPACE && job.toAt ? { node: SPACE, at: snapPoint(job.toAt), ships: 1, travelling: false } : { node: job.to, ships: 1, travelling: false };
    } else if (ship.node === SPACE && ship.at) {
      view = { node: SPACE, at: snapPoint(ship.at), ships: 1, travelling: false };
    } else {
      view = { node: ship.node, ships: 1, travelling: false };
    }
    const key = view.at ? `${view.travelling ? 't' : 'h'}:${view.at.x},${view.at.y},${view.at.z}` : `n:${view.node}`;
    const have = groups.get(key);
    if (have) have.ships += 1;
    else groups.set(key, view);
  }
  return [...groups.values()];
}

/* -------------------------------------------------------------- profiles */

export class Profiles {
  private readonly requests = new Map<number, number[]>();
  private feed: { at: number; rows: { accountId: number; view: PresenceView }[] } | null = null;

  constructor(
    private readonly store: Store,
    private readonly world: World,
    private readonly clock: Clock,
  ) {}

  private run<T>(fn: () => T): Result<T> {
    try {
      return { ok: true, value: this.store.transaction(fn) };
    } catch (e) {
      if (e instanceof Refusal) return fail(e.status, e.message);
      throw e;
    }
  }

  /** A player by name, as another player may address them. Banned accounts do not exist. */
  private player(name: unknown): Account | undefined {
    const account = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    return account && !account.banned ? account : undefined;
  }

  private allianceOf(accountId: number): { tag: string; name: string } | null {
    const m = this.store.memberByAccount(accountId);
    const a = m ? this.store.allianceById(m.allianceId) : undefined;
    return a ? { tag: a.tag, name: a.name } : null;
  }

  /** The stored profile, or the defaults for an account that never edited one. */
  row(account: Account): ProfileRow {
    return this.store.profileGet(account.id) ?? { accountId: account.id, bio: '', emblem: DEFAULT_EMBLEM, title: DEFAULT_TITLE, createdAt: account.createdAt, updatedAt: account.createdAt };
  }

  private pair(a: number, b: number): [number, number] {
    return a < b ? [a, b] : [b, a];
  }

  private areFriends(a: number, b: number): boolean {
    const [x, y] = this.pair(a, b);
    return this.store.friendGet(x, y) !== undefined;
  }

  private relation(viewer: number, other: number): FriendState {
    if (viewer === other) return 'self';
    if (this.store.blockGet(viewer, other)) return 'blocked';
    if (this.areFriends(viewer, other)) return 'friends';
    if (this.store.friendRequestGet(viewer, other)) return 'requested';
    if (this.store.friendRequestGet(other, viewer)) return 'incoming';
    return 'none';
  }

  private view(viewer: Account, target: Account, state: GameState): ProfileView {
    const now = this.clock();
    const p = this.row(target);
    const stats = profileStats(state);
    const alliance = this.allianceOf(target.id);
    const standing = {} as Record<FactionId, StandingBand>;
    for (const f of FACTIONS) standing[f.id] = standingBand(state.reputation[f.id] ?? 0);
    return {
      name: target.name,
      tag: alliance?.tag ?? null,
      alliance: alliance?.name ?? null,
      emblem: p.emblem,
      title: p.title,
      bio: p.bio,
      memberSince: Math.floor(target.createdAt / 86400_000) * 86400_000,
      online: now - target.lastSeen < PRESENCE_WINDOW_MS,
      lastSeen: lastSeenBand(now, target.lastSeen),
      ships: stats.ships,
      surveys: stats.surveys,
      contractsSettled: stats.contractsSettled,
      activitiesDone: stats.activitiesDone,
      reclamationStages: stats.reclamationStages,
      standing,
      titles: earnedTitles(stats),
      friend: this.relation(viewer.id, target.id),
    };
  }

  /** A player's public profile. An empty name is the caller's own. */
  profile(token: unknown, name: unknown): Result<ProfileView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const target = name === '' || name === undefined ? auth.value : this.player(name);
    if (!target) return fail(404, 'No player by that name.');
    const state = this.world.peek(target.id);
    if (!state) return fail(404, 'No player by that name.');
    return { ok: true, value: this.view(auth.value, target, state) };
  }

  /**
   * Edit the caller's own profile. Each field is optional; a title must be one
   * the campaign has earned at the time it is chosen, and stays once chosen.
   */
  edit(token: unknown, bio: unknown, emblem: unknown, title: unknown): Result<ProfileView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const account = auth.value;
    if (bio === undefined && emblem === undefined && title === undefined) return fail(400, 'Nothing to change.');
    const state = this.world.peek(account.id);
    if (!state) return fail(500, 'Campaign not found.');
    const row = this.row(account);
    if (bio !== undefined) {
      if (typeof bio !== 'string') return fail(400, 'The bio is text.');
      const clean = scrub(bio);
      if (clean.length > BIO_MAX_CHARS) return fail(400, `Bios are at most ${BIO_MAX_CHARS} characters.`);
      row.bio = clean;
    }
    if (emblem !== undefined) {
      const found = EMBLEMS.find((e): e is EmblemId => e === emblem);
      if (!found) return fail(400, 'No such emblem.');
      row.emblem = found;
    }
    if (title !== undefined) {
      const earned = earnedTitles(profileStats(state));
      if (typeof title !== 'string' || !earned.includes(title)) return fail(400, 'You have not earned that title.');
      row.title = title;
    }
    const now = this.clock();
    row.updatedAt = now;
    return this.run(() => {
      this.store.profileUpsert(row);
      this.store.audit({ at: now, accountId: account.id, type: 'profile_edit', accepted: true, detail: `${row.emblem}:${row.title}:${row.bio.length}` });
      this.feed = null;
      return this.view(account, account, state);
    });
  }

  /* ------------------------------------------------------------- friends */

  private entry(account: Account): FriendEntry {
    const p = this.row(account);
    const now = this.clock();
    return {
      name: account.name,
      tag: this.allianceOf(account.id)?.tag ?? null,
      emblem: p.emblem,
      title: p.title,
      online: now - account.lastSeen < PRESENCE_WINDOW_MS,
      minutesAgo: Math.max(0, Math.floor((now - account.lastSeen) / 60_000)),
    };
  }

  private entries(ids: number[]): FriendEntry[] {
    const out: FriendEntry[] = [];
    for (const id of ids) {
      const a = this.store.accountById(id);
      if (a) out.push(this.entry(a));
    }
    return out.sort((x, y) => x.minutesAgo - y.minutesAgo || x.name.localeCompare(y.name));
  }

  friends(token: unknown): Result<FriendsView> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value.id;
    return {
      ok: true,
      value: {
        friends: this.entries(this.store.friendsOf(me).map((f) => (f.aId === me ? f.bId : f.aId))),
        incoming: this.entries(this.store.friendRequestsTo(me).map((r) => r.fromId)),
        outgoing: this.entries(this.store.friendRequestsFrom(me).map((r) => r.toId)),
        blocked: this.store
          .blocksBy(me)
          .map((b) => this.store.accountById(b.blockedId)?.name ?? '')
          .filter((n) => n !== '')
          .sort(),
      },
    };
  }

  private allowRequest(accountId: number, now: number): boolean {
    const recent = (this.requests.get(accountId) ?? []).filter((t) => now - t < 3600_000);
    this.requests.set(accountId, recent);
    if (recent.length >= FRIEND_REQUESTS_PER_HOUR) return false;
    recent.push(now);
    return true;
  }

  private befriend(a: number, b: number, now: number): void {
    if (this.store.friendsOf(a).length >= FRIENDS_MAX) refuse(409, `Friend lists hold ${FRIENDS_MAX} players.`);
    if (this.store.friendsOf(b).length >= FRIENDS_MAX) refuse(409, "That player's friend list is full.");
    this.store.friendRequestsDeleteBetween(a, b);
    const [x, y] = this.pair(a, b);
    this.store.friendInsert({ aId: x, bId: y, since: now });
  }

  /**
   * Ask to be friends. If the other player has already asked, the two
   * requests meet and the friendship is made at once.
   */
  request(token: unknown, name: unknown): Result<{ state: FriendState; name: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    const target = this.player(name);
    if (!target) return fail(404, 'No player by that name.');
    if (target.id === me.id) return fail(400, 'That is you.');
    const now = this.clock();
    return this.run(() => {
      if (this.store.blockGet(me.id, target.id) || this.store.blockGet(target.id, me.id)) return refuse(409, 'You cannot add that player.');
      if (this.areFriends(me.id, target.id)) return refuse(409, 'You are already friends.');
      if (this.store.friendRequestGet(me.id, target.id)) return refuse(409, 'Already asked.');
      if (!this.allowRequest(me.id, now)) return refuse(429, 'Too many friend requests this hour.');
      if (this.store.friendRequestGet(target.id, me.id)) {
        this.befriend(me.id, target.id, now);
        this.store.audit({ at: now, accountId: me.id, type: 'friend_accept', accepted: true, detail: String(target.id) });
        return { state: 'friends' as const, name: target.name };
      }
      if (this.store.friendsOf(me.id).length >= FRIENDS_MAX) return refuse(409, `Friend lists hold ${FRIENDS_MAX} players.`);
      if (this.store.friendsOf(target.id).length >= FRIENDS_MAX) return refuse(409, "That player's friend list is full.");
      if (this.store.friendRequestsFrom(me.id).length >= OUTGOING_MAX) return refuse(409, `At most ${OUTGOING_MAX} requests may be waiting.`);
      this.store.friendRequestInsert({ fromId: me.id, toId: target.id, at: now });
      this.store.audit({ at: now, accountId: me.id, type: 'friend_request', accepted: true, detail: String(target.id) });
      return { state: 'requested' as const, name: target.name };
    });
  }

  accept(token: unknown, name: unknown): Result<{ state: FriendState; name: string }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    const target = this.player(name);
    if (!target) return fail(404, 'No player by that name.');
    const now = this.clock();
    return this.run(() => {
      if (!this.store.friendRequestGet(target.id, me.id)) return refuse(404, 'No request from that player.');
      this.befriend(me.id, target.id, now);
      this.store.audit({ at: now, accountId: me.id, type: 'friend_accept', accepted: true, detail: String(target.id) });
      this.feed = null;
      return { state: 'friends' as const, name: target.name };
    });
  }

  decline(token: unknown, name: unknown): Result<{ ok: true }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    const target = this.player(name);
    if (!target) return fail(404, 'No player by that name.');
    return this.run(() => {
      if (!this.store.friendRequestGet(target.id, me.id)) return refuse(404, 'No request from that player.');
      this.store.friendRequestsDeleteBetween(target.id, me.id);
      return { ok: true as const };
    });
  }

  cancel(token: unknown, name: unknown): Result<{ ok: true }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    const target = this.player(name);
    if (!target) return fail(404, 'No player by that name.');
    return this.run(() => {
      if (!this.store.friendRequestGet(me.id, target.id)) return refuse(404, 'No request to that player.');
      this.store.friendRequestsDeleteBetween(me.id, target.id);
      return { ok: true as const };
    });
  }

  remove(token: unknown, name: unknown): Result<{ ok: true }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    // Removing works on a banned ex-friend too, so the list can always be tidied.
    const target = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    if (!target) return fail(404, 'No player by that name.');
    return this.run(() => {
      if (!this.areFriends(me.id, target.id)) return refuse(404, 'You are not friends.');
      const [x, y] = this.pair(me.id, target.id);
      this.store.friendDelete(x, y);
      this.store.audit({ at: this.clock(), accountId: me.id, type: 'friend_remove', accepted: true, detail: String(target.id) });
      this.feed = null;
      return { ok: true as const };
    });
  }

  /**
   * Block a player: the friendship and any pending request both ways are
   * dropped, their chat lines are hidden from the blocker, they cannot ask
   * again, and the blocker leaves their presence feed.
   */
  block(token: unknown, name: unknown): Result<{ ok: true }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    const target = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    if (!target) return fail(404, 'No player by that name.');
    if (target.id === me.id) return fail(400, 'That is you.');
    const now = this.clock();
    return this.run(() => {
      if (!this.store.blockGet(me.id, target.id)) {
        if (this.store.blocksBy(me.id).length >= BLOCKS_MAX) return refuse(409, `At most ${BLOCKS_MAX} players can be blocked.`);
        this.store.blockInsert({ blockerId: me.id, blockedId: target.id, at: now });
      }
      const [x, y] = this.pair(me.id, target.id);
      this.store.friendDelete(x, y);
      this.store.friendRequestsDeleteBetween(me.id, target.id);
      this.store.audit({ at: now, accountId: me.id, type: 'block', accepted: true, detail: String(target.id) });
      this.feed = null;
      return { ok: true as const };
    });
  }

  unblock(token: unknown, name: unknown): Result<{ ok: true }> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const me = auth.value;
    const target = typeof name === 'string' && name.length <= 20 ? this.store.accountByName(name.toLowerCase()) : undefined;
    if (!target) return fail(404, 'No player by that name.');
    return this.run(() => {
      if (!this.store.blockGet(me.id, target.id)) return refuse(404, 'That player is not blocked.');
      this.store.blockDelete(me.id, target.id);
      this.store.audit({ at: this.clock(), accountId: me.id, type: 'unblock', accepted: true, detail: String(target.id) });
      return { ok: true as const };
    });
  }

  /* ------------------------------------------------------------ presence */

  /**
   * Every fleet on the Shelf right now, as the viewer may see it. The whole
   * feed is built once per PRESENCE_CACHE_MS from stored campaigns (nothing is
   * advanced or saved); the viewer, anyone who has blocked the viewer, and
   * every banned or stale account are left out per call.
   */
  presence(token: unknown): Result<PresenceView[]> {
    const auth = this.world.authenticate(token);
    if (!auth.ok) return auth;
    const now = this.clock();
    if (!this.feed || now - this.feed.at >= PRESENCE_CACHE_MS) this.feed = { at: now, rows: this.buildFeed(now) };
    const me = auth.value.id;
    const hidden = new Set(this.store.blocksOf(me).map((b) => b.blockerId));
    const friends = new Set(this.store.friendsOf(me).map((f) => (f.aId === me ? f.bId : f.aId)));
    const out: PresenceView[] = [];
    for (const r of this.feed.rows) {
      if (r.accountId === me || hidden.has(r.accountId)) continue;
      const view: PresenceView = { ...r.view, fleets: r.view.fleets.map((f) => ({ ...f, ...(f.at ? { at: { ...f.at } } : {}) })) };
      if (friends.has(r.accountId)) view.friend = true;
      out.push(view);
    }
    return { ok: true, value: out };
  }

  private buildFeed(now: number): { accountId: number; view: PresenceView }[] {
    const tags = new Map<number, string>();
    for (const a of this.store.allAlliances()) for (const m of this.store.membersOf(a.id)) tags.set(m.accountId, a.tag);
    const rows: { accountId: number; view: PresenceView }[] = [];
    for (const a of this.store.allAccounts()) {
      if (a.banned || now - a.lastSeen >= PRESENCE_WINDOW_MS) continue;
      const s = this.world.peek(a.id);
      if (!s) continue;
      // The same logical time `present` would advance the campaign to.
      const t = s.time + Math.min(MAX_OFFLINE_SECONDS, Math.max(0, Math.floor((now - a.lastSeen) / 1000)));
      rows.push({ accountId: a.id, view: { name: a.name, tag: tags.get(a.id) ?? null, emblem: this.row(a).emblem, fleets: fleetsOf(s, t) } });
    }
    rows.sort((x, y) => x.view.name.localeCompare(y.view.name));
    return rows;
  }
}
