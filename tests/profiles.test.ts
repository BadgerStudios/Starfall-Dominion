import { describe, expect, it } from 'vitest';
import { DEFAULT_EMBLEM, DEFAULT_TITLE, EMBLEMS, NODES, RECLAMATION_SITES, TITLES, earnedTitles } from '../src/content';
import { createGame } from '../src/sim/engine';
import { SPACE, shipPoint } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';
import {
  BIO_MAX_CHARS,
  FRIENDS_MAX,
  FRIEND_REQUESTS_PER_HOUR,
  OUTGOING_MAX,
  PRESENCE_CACHE_MS,
  PRESENCE_GRID,
  PRESENCE_WINDOW_MS,
  Profiles,
  fleetsOf,
  profileStats,
  snapPoint,
} from '../server/profiles';
import { Social } from '../server/social';
import { MemoryStore, World } from '../server/world';

const SECRETS = /token|hash|salt|@|password|credits/i;
const NUL = String.fromCharCode(0);

function setup(): { world: World; social: Social; profiles: Profiles; store: MemoryStore; clock: { now: number } } {
  const clock = { now: 1_800_000_000_000 };
  const store = new MemoryStore();
  const world = new World(store, () => clock.now, { signupsPerHour: 1000 });
  return { world, social: new Social(store, world, () => clock.now), profiles: new Profiles(store, world, () => clock.now), store, clock };
}

function join(world: World, name: string): string {
  const r = world.register(name, 'correct horse battery', '10.0.0.1');
  expect(r.ok, name).toBe(true);
  return r.ok ? r.value.token : '';
}

function stateOf(world: World, token: string): GameState {
  const r = world.state(token);
  if (!r.ok) throw new Error(r.error);
  return r.value.state;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; status: number; error: string }, label = ''): T {
  expect(r.ok, label || (r.ok ? '' : r.error)).toBe(true);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function status(r: { ok: boolean; status?: number }): number {
  return r.ok ? 200 : (r.status ?? 0);
}

/** Load, change and save a stored campaign, as a long game would have left it. */
function prepare(store: MemoryStore, accountId: number, change: (s: GameState) => void): GameState {
  const s = store.loadState(accountId);
  if (!s) throw new Error('no campaign');
  change(s);
  store.saveState(accountId, s);
  return s;
}

/* ------------------------------------------------------------- profiles */

describe('profiles', () => {
  it('start from defaults, validate every edit, and show nothing secret', () => {
    const { profiles, social, world, clock } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    expect(EMBLEMS.length).toBe(12);
    expect(new Set(EMBLEMS).size).toBe(12);
    expect(TITLES.map((t) => t.id)).toContain(DEFAULT_TITLE);

    const own = ok(profiles.profile(a, ''));
    expect(own.name).toBe('wren');
    expect(own.emblem).toBe(DEFAULT_EMBLEM);
    expect(own.title).toBe(DEFAULT_TITLE);
    expect(own.bio).toBe('');
    expect(own.friend).toBe('self');
    expect(own.online).toBe(true);
    expect(own.lastSeen).toBe('now');
    expect(own.memberSince).toBe(Math.floor(clock.now / 86400_000) * 86400_000);
    expect(own.ships).toBe(2);
    expect(own.surveys).toBe(0);
    expect(own.contractsSettled).toBe(0);
    expect(own.reclamationStages).toBe(0);
    expect(own.standing.verdance).toBe('neutral');
    expect(own.titles).toEqual([DEFAULT_TITLE]);
    expect(own.tag).toBeNull();
    expect(own.alliance).toBeNull();
    expect(ok(profiles.profile(a, 'quill')).friend).toBe('none');
    expect(status(profiles.profile(a, 'nobody'))).toBe(404);
    expect(status(profiles.profile(a, 42))).toBe(404);
    expect(status(profiles.profile('', 'wren'))).toBe(401);

    expect(status(profiles.edit(a, undefined, undefined, undefined))).toBe(400);
    expect(status(profiles.edit(a, 42, undefined, undefined))).toBe(400);
    expect(status(profiles.edit(a, 'x'.repeat(BIO_MAX_CHARS + 1), undefined, undefined))).toBe(400);
    expect(status(profiles.edit(a, undefined, 'dragon', undefined))).toBe(400);
    expect(status(profiles.edit(a, undefined, 7, undefined))).toBe(400);
    expect(status(profiles.edit(a, undefined, undefined, 'captain'))).toBe(400);
    expect(status(profiles.edit(a, undefined, undefined, 'Admiral of Everything'))).toBe(400);
    // Nothing above stuck.
    expect(ok(profiles.profile(b, 'wren')).emblem).toBe(DEFAULT_EMBLEM);

    const edited = ok(profiles.edit(a, `  hi${NUL} there\n  `, 'compass', DEFAULT_TITLE));
    expect(edited.bio).toBe('hi there');
    expect(edited.emblem).toBe('compass');
    expect(ok(profiles.edit(a, 'y'.repeat(BIO_MAX_CHARS), undefined, undefined)).bio.length).toBe(BIO_MAX_CHARS);
    // Partial edits leave the other fields alone.
    expect(ok(profiles.edit(a, undefined, 'ledger', undefined)).bio.length).toBe(BIO_MAX_CHARS);
    const seen = ok(profiles.profile(b, 'wren'));
    expect(seen.emblem).toBe('ledger');
    expect(seen.friend).toBe('none');

    // Alliance tag and name come through; the directory carries emblem, title and presence.
    ok(social.createAlliance(a, 'Night Watch', 'NW'));
    expect(ok(profiles.profile(b, 'wren')).tag).toBe('NW');
    expect(ok(profiles.profile(b, 'wren')).alliance).toBe('Night Watch');
    const row = ok(social.players(b)).find((r) => r.name === 'wren');
    expect(row?.emblem).toBe('ledger');
    expect(row?.title).toBe(DEFAULT_TITLE);
    expect(row?.online).toBe(true);

    // Coarse last-seen bands, and nothing secret or exact.
    clock.now += 2 * 3600_000;
    const later = ok(profiles.profile(b, 'wren'));
    expect(later.online).toBe(false);
    expect(later.lastSeen).toBe('day');
    const text = JSON.stringify([own, edited, seen, later]);
    expect(text).not.toMatch(SECRETS);
    expect(text).not.toContain(a);
    expect(text).not.toContain(b);
  });

  it('earn titles from the campaign and never accept one it has not earned', () => {
    const { profiles, store, world } = setup();
    const a = join(world, 'Wren');
    const fresh = profileStats(createGame(1));
    expect(fresh.ships).toBe(2);
    expect(earnedTitles(fresh)).toEqual([DEFAULT_TITLE]);

    const s = prepare(store, 1, (st) => {
      for (const n of NODES.filter((d) => d.surveyable).slice(0, 5)) st.nodes[n.id]!.surveyed = true;
      const first = RECLAMATION_SITES[0]!;
      st.reclamation[first.node] = { stage: 1, job: null };
      const model = st.ships[0]!;
      for (let i = 0; i < 3; i += 1) st.ships.push({ ...structuredClone(model), id: 100 + i, name: `Hull ${i}` });
      st.reputation.verdance = 45;
      for (const id of Object.keys(st.missions).slice(0, 5)) st.missions[id] = { phase: 'completed', progress: {} };
      st.activities['act-a'] = { readyAt: 0, done: 20 };
      st.activities['act-b'] = { readyAt: 0, done: 5 };
    });
    const stats = profileStats(s);
    expect(stats).toEqual({ ships: 5, surveys: 5, contractsSettled: 5, activitiesDone: 25, reclamationStages: 1, bestStanding: 45 });
    const earned = earnedTitles(stats);
    expect(earned).toEqual(['licensee', 'surveyor', 'captain', 'contractor', 'wayfarer', 'reclaimer', 'envoy']);

    const view = ok(profiles.profile(a, ''));
    expect(view.titles).toEqual(earned);
    expect(view.ships).toBe(5);
    expect(view.surveys).toBe(5);
    expect(view.contractsSettled).toBe(5);
    expect(view.activitiesDone).toBe(25);
    expect(view.reclamationStages).toBe(1);
    expect(view.standing.verdance).toBe('trusted');
    expect(ok(profiles.edit(a, undefined, undefined, 'surveyor')).title).toBe('surveyor');
    expect(status(profiles.edit(a, undefined, undefined, 'commodore'))).toBe(400);
    expect(status(profiles.edit(a, undefined, undefined, 'warden'))).toBe(400);

    // Every stage done makes the Warden; nine ships the Commodore.
    const all = RECLAMATION_SITES.reduce((n, site) => n + site.stages.length, 0);
    expect(all).toBe(12);
    const done = prepare(store, 1, (st) => {
      for (const site of RECLAMATION_SITES) st.reclamation[site.node] = { stage: site.stages.length, job: null };
      const model = st.ships[0]!;
      for (let i = 0; i < 4; i += 1) st.ships.push({ ...structuredClone(model), id: 200 + i, name: `More ${i}` });
    });
    expect(earnedTitles(profileStats(done))).toContain('warden');
    expect(earnedTitles(profileStats(done))).toContain('commodore');
    expect(ok(profiles.edit(a, undefined, undefined, 'warden')).title).toBe('warden');
    expect(ok(profiles.profile(a, '')).reclamationStages).toBe(12);
  });
});

/* -------------------------------------------------------------- friends */

describe('friends', () => {
  it('run the request, accept, decline, cancel and remove lifecycle', () => {
    const { profiles, world } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    const c = join(world, 'Marrin');

    expect(status(profiles.request(a, 'wren'))).toBe(400);
    expect(status(profiles.request(a, 'nobody'))).toBe(404);
    expect(status(profiles.request(a, 7))).toBe(404);
    expect(status(profiles.request('', 'quill'))).toBe(401);
    expect(ok(profiles.request(a, 'Quill')).state).toBe('requested');
    expect(status(profiles.request(a, 'quill'))).toBe(409);
    expect(ok(profiles.friends(a)).outgoing.map((f) => f.name)).toEqual(['quill']);
    expect(ok(profiles.friends(b)).incoming.map((f) => f.name)).toEqual(['wren']);
    expect(ok(profiles.friends(c))).toEqual({ friends: [], incoming: [], outgoing: [], blocked: [] });
    expect(ok(profiles.profile(a, 'quill')).friend).toBe('requested');
    expect(ok(profiles.profile(b, 'wren')).friend).toBe('incoming');

    expect(status(profiles.accept(b, 'marrin'))).toBe(404);
    expect(status(profiles.decline(b, 'marrin'))).toBe(404);
    expect(status(profiles.cancel(a, 'marrin'))).toBe(404);
    expect(status(profiles.remove(a, 'quill'))).toBe(404);
    expect(ok(profiles.accept(b, 'wren')).state).toBe('friends');
    const mine = ok(profiles.friends(a));
    expect(mine.friends.map((f) => f.name)).toEqual(['quill']);
    expect(mine.outgoing).toEqual([]);
    expect(mine.friends[0]?.online).toBe(true);
    expect(mine.friends[0]?.minutesAgo).toBe(0);
    expect(mine.friends[0]?.emblem).toBe(DEFAULT_EMBLEM);
    expect(ok(profiles.friends(b)).friends.map((f) => f.name)).toEqual(['wren']);
    expect(ok(profiles.profile(a, 'quill')).friend).toBe('friends');
    expect(status(profiles.request(a, 'quill'))).toBe(409);
    expect(status(profiles.request(b, 'wren'))).toBe(409);

    // Two requests that cross make the friendship at once.
    ok(profiles.request(a, 'marrin'));
    expect(ok(profiles.request(c, 'wren')).state).toBe('friends');
    expect(ok(profiles.friends(a)).friends.map((f) => f.name).sort()).toEqual(['marrin', 'quill']);
    expect(ok(profiles.friends(c)).incoming).toEqual([]);

    ok(profiles.remove(a, 'marrin'));
    expect(status(profiles.remove(a, 'marrin'))).toBe(404);
    expect(ok(profiles.friends(c)).friends).toEqual([]);
    ok(profiles.request(a, 'marrin'));
    ok(profiles.cancel(a, 'marrin'));
    expect(status(profiles.cancel(a, 'marrin'))).toBe(404);
    expect(ok(profiles.friends(c)).incoming).toEqual([]);
    ok(profiles.request(c, 'wren'));
    ok(profiles.decline(a, 'marrin'));
    expect(ok(profiles.friends(c)).outgoing).toEqual([]);
    expect(ok(profiles.profile(a, 'marrin')).friend).toBe('none');
    expect(JSON.stringify(ok(profiles.friends(a)))).not.toMatch(SECRETS);
  });

  it('block drops the friendship and requests, hides chat, and refuses new requests both ways', () => {
    const { profiles, social, world, clock } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    const c = join(world, 'Marrin');
    ok(profiles.request(a, 'quill'));
    ok(profiles.accept(b, 'wren'));

    expect(status(profiles.block(b, 'quill'))).toBe(400);
    expect(status(profiles.block(b, 'nobody'))).toBe(404);
    ok(profiles.block(b, 'wren'));
    ok(profiles.block(b, 'wren'), 'blocking twice is harmless');
    expect(ok(profiles.friends(a)).friends).toEqual([]);
    expect(ok(profiles.friends(b)).friends).toEqual([]);
    expect(ok(profiles.friends(b)).blocked).toEqual(['wren']);
    expect(ok(profiles.friends(a)).blocked).toEqual([]);
    expect(ok(profiles.profile(b, 'wren')).friend).toBe('blocked');
    expect(ok(profiles.profile(a, 'quill')).friend).toBe('none');
    expect(status(profiles.request(a, 'quill'))).toBe(409);
    expect(status(profiles.request(b, 'wren'))).toBe(409);

    // The blocker no longer sees the blocked player's lines; everyone else does.
    ok(social.post(a, 'shelf', 'from wren'));
    ok(social.post(c, 'shelf', 'from marrin'));
    const forB = ok(social.read(b, 'shelf', 0));
    expect(forB.messages.map((m) => m.text)).toEqual(['from marrin']);
    expect(forB.next).toBe(2);
    expect(ok(social.read(c, 'shelf', 0)).messages.map((m) => m.text)).toEqual(['from wren', 'from marrin']);
    expect(ok(social.read(a, 'shelf', 0)).messages.length).toBe(2);
    // A page that ends in hidden lines still moves the cursor on.
    clock.now += 2000;
    ok(social.post(a, 'shelf', 'again'));
    const tail = ok(social.read(b, 'shelf', 2));
    expect(tail.messages).toEqual([]);
    expect(tail.next).toBe(3);

    // Blocking someone who has asked you drops the request in both lists.
    ok(profiles.request(a, 'marrin'));
    ok(profiles.block(c, 'wren'));
    expect(ok(profiles.friends(c)).incoming).toEqual([]);
    expect(ok(profiles.friends(a)).outgoing).toEqual([]);

    ok(profiles.unblock(b, 'wren'));
    expect(status(profiles.unblock(b, 'wren'))).toBe(404);
    expect(status(profiles.unblock(b, 'nobody'))).toBe(404);
    expect(ok(profiles.friends(b)).blocked).toEqual([]);
    expect(ok(profiles.request(a, 'quill')).state).toBe('requested');
    expect(ok(social.read(b, 'shelf', 0)).messages.length).toBe(3);
  });

  it('cap requests per hour, waiting requests and list size', () => {
    const { profiles, store, world, clock } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    for (let i = 0; i < FRIEND_REQUESTS_PER_HOUR; i += 1) {
      ok(profiles.request(a, 'quill'), `request ${i}`);
      ok(profiles.cancel(a, 'quill'));
    }
    expect(status(profiles.request(a, 'quill'))).toBe(429);
    clock.now += 3600_000;
    ok(profiles.request(a, 'quill'));
    ok(profiles.cancel(a, 'quill'));

    // At most 50 requests waiting.
    clock.now += 3600_000;
    for (let i = 0; i < OUTGOING_MAX; i += 1) store.friendRequestInsert({ fromId: 1, toId: 1000 + i, at: clock.now });
    expect(status(profiles.request(a, 'quill'))).toBe(409);
    store.friendRequestsDeleteBetween(1, 1000);
    ok(profiles.request(a, 'quill'));
    ok(profiles.cancel(a, 'quill'));

    // Full lists refuse on both sides, for requests and for accepts.
    for (let i = 0; i < FRIENDS_MAX; i += 1) store.friendInsert({ aId: 1, bId: 2000 + i, since: clock.now });
    expect(ok(profiles.friends(a)).friends.length).toBe(0); // phantom ids have no account and are not shown
    expect(status(profiles.request(a, 'quill'))).toBe(409);
    expect(status(profiles.request(b, 'wren'))).toBe(409);
    store.friendDelete(1, 2000);
    ok(profiles.request(b, 'wren'));
    store.friendInsert({ aId: 1, bId: 2000, since: clock.now });
    expect(status(profiles.accept(a, 'quill'))).toBe(409);
    store.friendDelete(1, 2000);
    expect(ok(profiles.accept(a, 'quill')).state).toBe('friends');
  });
});

/* ------------------------------------------------------------- presence */

describe('presence', () => {
  it('snaps open-space points to the grid and groups fleets', () => {
    expect(snapPoint({ x: 101, y: 3, z: -57 })).toEqual({ x: 100, y: 4, z: -56 });
    expect(snapPoint({ x: 2, y: -2, z: 0 })).toEqual({ x: 4, y: 0, z: 0 });
    const s = createGame(3);
    expect(fleetsOf(s, s.time)).toEqual([{ node: 'tallow', ships: 2, travelling: false }]);
    const ship = s.ships[0]!;
    ship.job = { kind: 'travelling', from: 'tallow', to: SPACE, departedAt: 0, arrivesAt: 100, toAt: { x: 101, y: 3, z: -57 } };
    const mid = fleetsOf(s, 50);
    expect(mid).toEqual([
      { node: SPACE, at: snapPoint(shipPoint(ship, 50)), ships: 1, travelling: true },
      { node: 'tallow', ships: 1, travelling: false },
    ]);
    // Once the leg is over the ship counts as holding at its destination, even before the campaign is advanced.
    expect(fleetsOf(s, 100)[0]).toEqual({ node: SPACE, at: { x: 100, y: 4, z: -56 }, ships: 1, travelling: false });
    ship.job = { kind: 'travelling', from: 'tallow', to: 'gap', departedAt: 0, arrivesAt: 100 };
    expect(fleetsOf(s, 500)).toEqual([{ node: 'gap', ships: 1, travelling: false }, { node: 'tallow', ships: 1, travelling: false }]);
  });

  it('shows everyone seen lately except the viewer and those who blocked them, cached ten seconds, changing no campaign', () => {
    const { profiles, world, store, clock } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    const c = join(world, 'Marrin');
    const snapshot = (): string => JSON.stringify(store.allAccounts().map((acc) => store.loadState(acc.id)));

    const first = ok(profiles.presence(a));
    expect(first.map((p) => p.name)).toEqual(['marrin', 'quill']);
    expect(first[1]?.fleets).toEqual([{ node: 'tallow', ships: 2, travelling: false }]);
    expect(first[1]?.emblem).toBe(DEFAULT_EMBLEM);
    expect(first.some((p) => p.friend)).toBe(false);

    // Quill sends a ship into open space to a point off the grid.
    const quill = stateOf(world, b);
    const shipId = quill.ships[0]!.id;
    const moved = ok(world.command(b, { type: 'order_move', shipId, x: 101, y: 3, z: -57 })).state;
    const ship = moved.ships.find((sh) => sh.id === shipId)!;
    expect(ship.job.kind).toBe('travelling');
    // Still the cached feed.
    expect(ok(profiles.presence(a))[1]?.fleets).toEqual([{ node: 'tallow', ships: 2, travelling: false }]);
    clock.now += PRESENCE_CACHE_MS;
    const before = snapshot();
    const under = ok(profiles.presence(a));
    expect(snapshot()).toBe(before);
    const quillFleets = under.find((p) => p.name === 'quill')!.fleets;
    expect(quillFleets.length).toBe(2);
    const travelling = quillFleets.find((f) => f.travelling)!;
    expect(travelling.node).toBe(SPACE);
    expect(travelling.ships).toBe(1);
    expect(travelling.at).toEqual(snapPoint(shipPoint(ship, moved.time + PRESENCE_CACHE_MS / 1000)));
    for (const k of ['x', 'y', 'z'] as const) expect(Math.abs(travelling.at![k]) % PRESENCE_GRID).toBe(0);

    // Arrival: quill keeps polling, so stays on the feed; the ship holds at the snapped point.
    const travel = ship.job.kind === 'travelling' ? ship.job.arrivesAt - moved.time : 0;
    expect(travel).toBeGreaterThan(0);
    for (let left = travel * 1000; left > 0; left -= 60_000) {
      clock.now += Math.min(60_000, left);
      stateOf(world, b);
    }
    // Marrin stops polling for the whole presence window; Quill keeps at it.
    clock.now += PRESENCE_WINDOW_MS;
    stateOf(world, b);
    const arrived = stateOf(world, b).ships.find((sh) => sh.id === shipId)!;
    expect(arrived.node).toBe(SPACE);
    expect(arrived.at).toEqual({ x: 101, y: 3, z: -57 });
    const after = ok(profiles.presence(a));
    const held = after.find((p) => p.name === 'quill')!.fleets.find((f) => f.node === SPACE)!;
    expect(held).toEqual({ node: SPACE, at: { x: 100, y: 4, z: -56 }, ships: 1, travelling: false });
    // Marrin has not been seen for a while and is gone; the exact point appears nowhere.
    expect(after.map((p) => p.name)).toEqual(['quill']);
    const text = JSON.stringify(after);
    expect(text).not.toMatch(SECRETS);
    expect(text).not.toContain('101');
    expect(text).not.toContain('-57');

    // Friends are flagged; a block hides the blocker from the blocked player's feed, not the other way round.
    stateOf(world, c);
    ok(profiles.request(a, 'quill'));
    ok(profiles.accept(b, 'wren'));
    ok(profiles.block(c, 'wren'));
    clock.now += PRESENCE_CACHE_MS;
    stateOf(world, a);
    stateOf(world, b);
    stateOf(world, c);
    const flagged = ok(profiles.presence(a));
    expect(flagged.map((p) => `${p.name}:${p.friend ? 'friend' : '-'}`)).toEqual(['quill:friend']);
    expect(ok(profiles.presence(c)).map((p) => p.name)).toEqual(['quill', 'wren']);
    expect(ok(profiles.presence(b)).map((p) => `${p.name}:${p.friend ? 'friend' : '-'}`)).toEqual(['marrin:-', 'wren:friend']);

    // Banned players are off the feed; stale ones fall off after three minutes.
    const marrin = store.accountByName('marrin')!;
    expect(world.setBanned(marrin.id, true)).toBe(true);
    clock.now += PRESENCE_CACHE_MS;
    stateOf(world, b);
    expect(ok(profiles.presence(a)).map((p) => p.name)).toEqual(['quill']);
    clock.now += PRESENCE_WINDOW_MS;
    expect(ok(profiles.presence(a))).toEqual([]);
    expect(status(profiles.presence(''))).toBe(401);
    expect(snapshot()).not.toBe(before); // quill's own polling moved its campaign on...
    const settled = snapshot();
    ok(profiles.presence(b));
    expect(snapshot()).toBe(settled); // ...but the feed itself never does.
  });
});
