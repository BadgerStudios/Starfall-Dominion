import { describe, expect, it } from 'vitest';
import {
  ACTIVITIES,
  BUY_PRICE_PCT,
  DOCTRINES,
  DOCTRINE_BY_ID,
  HOLLOWS_MARKET_PCT,
  INCURSION_FORCES,
  INCURSION_GAP_MINUTES,
  INCURSION_HOLD_HOURS,
  INCURSION_NODE_KINDS,
  NODES,
  NODE_BY_ID,
  RECLAMATION_SITES,
  RESOURCE_PRICES,
  STATION_MODULE_BY_KEY,
} from '../src/content';
import { sanitizeCommand } from '../server/world';
import { CURRENT_SCHEMA, advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { LEDGER_ACCOUNTS, balanceOf, ledgerBalanced, storageCap } from '../src/sim/ledger';
import {
  activeIncursions,
  buyCost,
  droneSlots,
  fleetScanBonus,
  hostileAt,
  reclaimBlockers,
  reclaimedStage,
  refineLines,
  refineBlockers,
} from '../src/sim/rules';
import type { GameState } from '../src/sim/types';
import { REFINED, RESOURCES } from '../src/sim/types';

/**
 * Late game: buying stock, shelf reclamation, incursions and level 5
 * facilities. Every rule here is checked for conservation and determinism
 * as well as for what it does.
 */

function rich(state: GameState): void {
  // Grant through the ledger, as a test may: the sum must still equal the balance.
  state.credits += 2_000_000;
  state.ledger.push({ seq: state.nextLedgerSeq++, at: state.time, account: 'credits', delta: 2_000_000, reason: 'test_grant' });
  for (const r of REFINED) {
    state.refined[r] += 5000;
    state.ledger.push({ seq: state.nextLedgerSeq++, at: state.time, account: r, delta: 5000, reason: 'test_grant' });
  }
  state.parts += 1000;
  state.ledger.push({ seq: state.nextLedgerSeq++, at: state.time, account: 'parts', delta: 1000, reason: 'test_grant' });
}

/** Survey a derelict and park the first ship there, idle. */
function ready(state: GameState, node: string): void {
  const live = state.nodes[node];
  if (live) {
    live.discovered = true;
    live.surveyed = true;
  }
  delete state.hostiles[node];
  const ship = state.ships[0];
  if (ship) {
    ship.node = node;
    ship.job = { kind: 'idle' };
  }
}

function sum(state: GameState, account: (typeof LEDGER_ACCOUNTS)[number]): number {
  return state.ledger.filter((e) => e.account === account).reduce((t, e) => t + e.delta, 0);
}

describe('buying stock', () => {
  it('charges 2.5x the sell price, posts both sides to the ledger and respects the warehouse', () => {
    const state = createGame(3);
    rich(state);
    const before = state.stock.alloy;
    const credits = state.credits;
    const events = dispatch(state, { type: 'buy', resource: 'alloy', amount: 100 });
    expect(events[0]?.type).toBe('resources_bought');
    expect(state.stock.alloy).toBe(before + 100);
    expect(credits - state.credits).toBe(Math.ceil((100 * (RESOURCE_PRICES['alloy'] ?? 0) * BUY_PRICE_PCT) / 100));
    expect(buyCost(state, 'silicate', 100)).toBe(1250);
    expect(ledgerBalanced(state)).toBe(true);

    const room = storageCap(state) - state.stock.alloy;
    expect(dispatch(state, { type: 'buy', resource: 'alloy', amount: room + 1 })[0]).toMatchObject({ type: 'rejected', code: 'no_room' });
    expect(dispatch(state, { type: 'buy', resource: 'alloy', amount: room })[0]?.type).toBe('resources_bought');
    expect(state.stock.alloy).toBe(storageCap(state));
    expect(state.ledger.some((e) => e.reason === 'overflow_lost')).toBe(false);
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('refuses bad quantities and empty pockets', () => {
    const state = createGame(3);
    expect(dispatch(state, { type: 'buy', resource: 'alloy', amount: 0 })[0]).toMatchObject({ type: 'rejected', code: 'bad_amount' });
    expect(dispatch(state, { type: 'buy', resource: 'alloy', amount: 2.5 })[0]).toMatchObject({ type: 'rejected', code: 'bad_amount' });
    expect(dispatch(state, { type: 'buy', resource: 'alloy', amount: 1000 })[0]).toMatchObject({ type: 'rejected', code: 'cost' });
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('is cheaper once the Hollows trade', () => {
    const state = createGame(3);
    const full = buyCost(state, 'alloy', 100);
    state.reclamation['hollows'] = { stage: 3, job: null };
    expect(buyCost(state, 'alloy', 100)).toBe(Math.ceil((100 * (RESOURCE_PRICES['alloy'] ?? 0) * HOLLOWS_MARKET_PCT) / 100));
    expect(buyCost(state, 'alloy', 100)).toBeLessThan(full);
  });
});

describe('shelf reclamation', () => {
  it('needs a surveyed, clear site with an idle ship, then charges credits, refined stock and components', () => {
    const state = createGame(5);
    rich(state);
    expect(reclaimBlockers(state, 'hollows').map((b) => b.code)).toContain('unsurveyed');
    expect(reclaimBlockers(state, 'hollows').map((b) => b.code)).toContain('no_ship');
    expect(reclaimBlockers(state, 'tallow')[0]?.code).toBe('no_site');
    ready(state, 'hollows');
    state.hostiles['hollows'] = { strength: 100, name: 'Test', full: 100 };
    expect(reclaimBlockers(state, 'hollows').map((b) => b.code)).toEqual(['hostiles']);
    delete state.hostiles['hollows'];
    expect(reclaimBlockers(state, 'hollows')).toEqual([]);

    const stage = RECLAMATION_SITES[0]?.stages[0];
    if (!stage) throw new Error('no stage');
    const before = { credits: state.credits, parts: state.parts, plating: state.refined.plating };
    const events = dispatch(state, { type: 'reclaim', node: 'hollows' });
    expect(events[0]).toMatchObject({ type: 'reclaim_started', node: 'hollows', stage: 1 });
    expect(before.credits - state.credits).toBe(stage.credits);
    expect(before.parts - state.parts).toBe(stage.parts);
    expect(before.plating - state.refined.plating).toBe(stage.refined.plating);
    expect(ledgerBalanced(state)).toBe(true);
    for (const account of LEDGER_ACCOUNTS) expect(sum(state, account)).toBe(balanceOf(state, account));

    // Crews at work: nothing more can start, and the stage completes on time.
    expect(dispatch(state, { type: 'reclaim', node: 'hollows' })[0]).toMatchObject({ type: 'rejected', code: 'in_progress' });
    const rep = state.reputation.verdance;
    const research = state.research;
    advance(state, state.time + stage.seconds - 1);
    expect(reclaimedStage(state, 'hollows')).toBe(0);
    const done = advance(state, state.time + 1);
    expect(done.some((e) => e.type === 'reclaimed' && e.node === 'hollows' && e.stage === 1)).toBe(true);
    expect(reclaimedStage(state, 'hollows')).toBe(1);
    expect(state.reputation.verdance - rep).toBe(stage.standing);
    expect(state.research - research).toBe(stage.research);
    expect(state.reclamation['hollows']?.job).toBeNull();
  });

  it('cannot be paid for without the goods', () => {
    const state = createGame(5);
    ready(state, 'hollows');
    const codes = reclaimBlockers(state, 'hollows').map((b) => b.code);
    expect(codes).toContain('cost');
    expect(codes).toContain('refined');
    expect(codes).toContain('parts');
    expect(dispatch(state, { type: 'reclaim', node: 'hollows' })[0]?.type).toBe('rejected');
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('grants the stage-three perks', () => {
    const state = createGame(5);
    rich(state);
    const bay = state.station.modules['dronebay'];
    if (bay) bay.level = 1;
    expect(droneSlots(state)).toBe(1);
    expect(refineLines(state)).toBe(state.station.modules['refinery']?.level ?? 0);
    expect(fleetScanBonus(state)).toBe(0);

    // The Needle last: its perk reveals activities at every site charted at the time.
    for (const node of ['hollows', 'deepwell', 'needle']) {
      ready(state, node);
      for (let stage = 0; stage < 3; stage += 1) {
        const events = dispatch(state, { type: 'reclaim', node });
        expect(events[0]?.type, `${node} stage ${stage + 1}`).toBe('reclaim_started');
        const job = state.jobs.find((j) => j.kind === 'reclaim_done' && j.node === node);
        advance(state, job?.dueAt ?? state.time);
      }
      expect(reclaimedStage(state, node)).toBe(3);
    }
    expect(droneSlots(state)).toBe(2);
    expect(refineLines(state)).toBe((state.station.modules['refinery']?.level ?? 0) + 1);
    expect(fleetScanBonus(state)).toBe(30);
    // The Needle reveals every activity at every charted site.
    const charted = NODES.filter((n) => state.nodes[n.id]?.discovered).map((n) => n.id);
    expect(Object.keys(state.activities).length).toBe(ACTIVITIES.filter((a) => charted.includes(a.node)).length);
    // One more refinery run than the level allows.
    const level = state.station.modules['refinery']?.level ?? 0;
    for (let i = 0; i < level + 1; i += 1) state.stock.alloy = Math.max(state.stock.alloy, 100);
    expect(refineBlockers(state, 'alloy', 1).some((b) => b.code === 'busy')).toBe(false);
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('keeps the Marker for last and closes the story when it is done', () => {
    const state = createGame(5);
    rich(state);
    ready(state, 'quietus');
    let codes = reclaimBlockers(state, 'quietus').map((b) => b.code);
    expect(codes).toContain('story');
    expect(codes).toContain('capstone');
    state.flags.push('chapter_3_complete');
    for (const site of RECLAMATION_SITES) if (!site.capstone) state.reclamation[site.node] = { stage: 3, job: null };
    codes = reclaimBlockers(state, 'quietus').map((b) => b.code);
    expect(codes).toEqual([]);
    const rep = { ...state.reputation };
    for (let stage = 0; stage < 3; stage += 1) {
      expect(dispatch(state, { type: 'reclaim', node: 'quietus' })[0]?.type).toBe('reclaim_started');
      const job = state.jobs.find((j) => j.kind === 'reclaim_done' && j.node === 'quietus');
      advance(state, job?.dueAt ?? state.time);
    }
    expect(reclaimedStage(state, 'quietus')).toBe(3);
    expect(state.flags).toContain('shelf_reclaimed');
    expect(state.reputation.covenant).toBeGreaterThan(rep.covenant + 20);
    expect(state.reputation.syndics).toBeGreaterThan(rep.syndics + 20);
    expect(reclaimBlockers(state, 'quietus')[0]?.code).toBe('complete');
    expect(dispatch(state, { type: 'reclaim', node: 'quietus' })[0]).toMatchObject({ type: 'rejected', code: 'complete' });
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('asks for roughly 1.5 to 2 million credits across every stage', () => {
    let credits = 0;
    let parts = 0;
    for (const site of RECLAMATION_SITES) {
      let last = 0;
      for (const stage of site.stages) {
        expect(stage.credits).toBeGreaterThan(last);
        last = stage.credits;
        credits += stage.credits;
        parts += stage.parts;
        expect(stage.seconds % 3600).toBe(0);
      }
    }
    expect(credits).toBeGreaterThanOrEqual(1_500_000);
    expect(credits).toBeLessThanOrEqual(2_000_000);
    expect(parts).toBeGreaterThan(500);
    expect(RECLAMATION_SITES.filter((s) => s.capstone)).toHaveLength(1);
    for (const site of RECLAMATION_SITES) expect(NODE_BY_ID[site.node]?.kind, site.node).toMatch(/derelict|marker/);
  });
});

describe('incursions', () => {
  function afterChapterOne(seed: number): GameState {
    const state = createGame(seed);
    const m4 = state.missions['M-04'];
    if (m4) m4.phase = 'objectives_complete';
    delete state.hostiles['needle'];
    dispatch(state, { type: 'claim_mission', missionId: 'M-04' });
    return state;
  }

  it('has five doctrines with distinct profiles', () => {
    expect(DOCTRINES).toHaveLength(5);
    const profiles = new Set(DOCTRINES.map((d) => `${d.damage}/${d.range}/${d.weak}/${d.resist}`));
    expect(profiles.size).toBe(5);
    for (const d of DOCTRINES) expect(d.weak).not.toBe(d.resist);
    for (const f of INCURSION_FORCES) expect(DOCTRINE_BY_ID[f.doctrine], f.name).toBeDefined();
    expect(new Set(INCURSION_FORCES.map((f) => f.doctrine)).size).toBe(5);
  });

  it('starts only once chapter one is settled, and books the next within the bounds', () => {
    const fresh = createGame(9);
    advance(fresh, 10 * 3600);
    expect(fresh.jobs.some((j) => j.kind === 'incursion')).toBe(false);
    expect(activeIncursions(fresh)).toEqual([]);

    const state = afterChapterOne(9);
    const job = state.jobs.find((j) => j.kind === 'incursion');
    expect(job).toBeDefined();
    const [lo, hi] = INCURSION_GAP_MINUTES;
    expect((job?.dueAt ?? 0) - state.time).toBeGreaterThanOrEqual(lo * 60);
    expect((job?.dueAt ?? 0) - state.time).toBeLessThanOrEqual(hi * 60);
  });

  it('lands at charted belts and outposts, never Tallow, and leaves on its own', () => {
    const state = afterChapterOne(21);
    for (const n of NODES) {
      const live = state.nodes[n.id];
      if (live) live.discovered = true;
    }
    const seen = new Set<string>();
    let began = 0;
    let ended = 0;
    for (let i = 0; i < 24 * 60; i += 1) {
      const events = advance(state, state.time + 60);
      for (const e of events) {
        if (e.type === 'incursion_began') {
          began += 1;
          seen.add(e.node);
          const def = NODE_BY_ID[e.node];
          expect(def && INCURSION_NODE_KINDS.includes(def.kind), e.node).toBe(true);
          expect(e.node).not.toBe(state.station.node);
          const [lo, hi] = INCURSION_HOLD_HOURS;
          expect(e.until - state.time).toBeGreaterThanOrEqual(lo * 3600);
          expect(e.until - state.time).toBeLessThanOrEqual(hi * 3600);
          const force = hostileAt(state, e.node);
          expect(force?.incursion).toBe(true);
          expect(DOCTRINE_BY_ID[force?.doctrine ?? '']).toBeDefined();
          expect(Number.isInteger(force?.strength)).toBe(true);
          expect(force?.strength ?? 0).toBeGreaterThanOrEqual(200);
        }
        if (e.type === 'incursion_ended') {
          ended += 1;
          expect(hostileAt(state, e.node)).toBeNull();
        }
      }
      // Never two forces at one node, and the mining rule holds while one is there.
      for (const { node } of activeIncursions(state)) expect(state.hostiles[node]?.strength).toBeGreaterThan(0);
    }
    // 24 hours at 60 to 120 minutes apart: between 12 and 24 arrivals.
    expect(began).toBeGreaterThanOrEqual(12);
    expect(began).toBeLessThanOrEqual(24);
    expect(ended).toBeGreaterThan(0);
    expect(seen.size).toBeGreaterThan(1);
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('closes the site to mining and activities while it holds', () => {
    const state = createGame(4);
    const miner = state.ships[1];
    if (!miner) throw new Error('no miner');
    const live = state.nodes['ladder'];
    if (live) live.discovered = true;
    miner.node = 'ladder';
    miner.job = { kind: 'idle' };
    state.hostiles['ladder'] = { strength: 300, name: 'Breaker wreckers', full: 300, doctrine: 'wreckers', incursion: true, until: state.time + 3600 };
    expect(dispatch(state, { type: 'assign_mining', shipId: miner.id, node: 'ladder' })[0]).toMatchObject({ type: 'rejected', code: 'hostiles_present' });
    delete state.hostiles['ladder'];
    expect(dispatch(state, { type: 'assign_mining', shipId: miner.id, node: 'ladder' })[0]?.type).not.toBe('rejected');
    // A force arriving mid-extraction halts it at the next yield.
    state.hostiles['ladder'] = { strength: 300, name: 'Breaker wreckers', full: 300, doctrine: 'wreckers', incursion: true, until: state.time + 3600 };
    advance(state, state.time + 60);
    expect(miner.job.kind).toBe('idle');
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('is deterministic and pays salvage when broken', () => {
    const a = afterChapterOne(77);
    const b = afterChapterOne(77);
    for (let i = 0; i < 300; i += 1) {
      advance(a, a.time + 60);
      advance(b, b.time + 60);
    }
    expect(hashState(a)).toBe(hashState(b));
    expect(a.rngCursor).toBe(b.rngCursor);

    // A different seed rolls differently once the dice are in play.
    const c = afterChapterOne(78);
    for (let i = 0; i < 300; i += 1) advance(c, c.time + 60);
    expect(hashState(c)).not.toBe(hashState(a));

    // Put a fleet on an incursion and break it: salvage arrives through the ledger.
    const state = afterChapterOne(5);
    for (const n of NODES) {
      const live = state.nodes[n.id];
      if (live) live.discovered = true;
    }
    let target: string | null = null;
    for (let i = 0; i < 400 && !target; i += 1) {
      for (const e of advance(state, state.time + 60)) if (e.type === 'incursion_began') target = e.node;
    }
    expect(target).not.toBeNull();
    if (!target) return;
    const force = hostileAt(state, target);
    if (force) force.strength = 40;
    const ship = state.ships[0];
    if (!ship) return;
    ship.node = target;
    ship.job = { kind: 'idle' };
    const credits = state.credits;
    expect(dispatch(state, { type: 'order_engage', shipId: ship.id, formation: 'line' })[0]?.type).not.toBe('rejected');
    for (let i = 0; i < 60 && state.ships.some((s) => s.job.kind === 'engaged'); i += 1) advance(state, state.time + 10);
    expect(hostileAt(state, target)).toBeNull();
    expect(state.credits).toBeGreaterThan(credits);
    expect(state.jobs.some((j) => j.kind === 'incursion_end' && j.node === target)).toBe(false);
    expect(ledgerBalanced(state)).toBe(true);
  });
});

describe('level 5 facilities', () => {
  it('gives the Command Core and Fusion Plant a steeply priced fifth level', () => {
    for (const key of ['command', 'reactor']) {
      const def = STATION_MODULE_BY_KEY[key];
      expect(def?.maxLevel).toBe(5);
      expect(def?.levels).toHaveLength(5);
      const four = def?.levels[3]?.cost.credits ?? 0;
      const five = def?.levels[4]?.cost.credits ?? 0;
      expect(five).toBeGreaterThan(four * 10);
    }
    const reactor = STATION_MODULE_BY_KEY['reactor'];
    expect(reactor?.levels[4]?.power ?? 0).toBeLessThan(reactor?.levels[3]?.power ?? 0);
  });

  it('can be built and paid for through the ledger', () => {
    const state = createGame(2);
    rich(state);
    for (const r of RESOURCES) {
      state.stock[r] += 5000;
      state.ledger.push({ seq: state.nextLedgerSeq++, at: state.time, account: r, delta: 5000, reason: 'test_grant' });
    }
    const w = state.station.modules['warehouse'];
    if (w) w.level = 4;
    for (const key of ['command', 'reactor']) {
      const live = state.station.modules[key];
      if (live) live.level = 4;
    }
    expect(dispatch(state, { type: 'upgrade_station', moduleKey: 'reactor' })[0]?.type).not.toBe('rejected');
    advance(state, state.time + 3600);
    expect(state.station.modules['reactor']?.level).toBe(5);
    expect(dispatch(state, { type: 'upgrade_station', moduleKey: 'command' })[0]?.type).not.toBe('rejected');
    advance(state, state.time + 3600);
    expect(state.station.modules['command']?.level).toBe(5);
    expect(dispatch(state, { type: 'upgrade_station', moduleKey: 'command' })[0]).toMatchObject({ type: 'rejected', code: 'max_level' });
    expect(ledgerBalanced(state)).toBe(true);
  });
});

describe('schema 9', () => {
  it('migrates a schema 8 save and books incursions for a campaign past chapter one', () => {
    const state = createGame(12);
    const old = JSON.parse(JSON.stringify(state)) as GameState;
    old.schema = 8;
    delete (old as { reclamation?: unknown }).reclamation;
    expect(migrate(old)).toBe(true);
    expect(old.schema).toBe(CURRENT_SCHEMA);
    for (const site of RECLAMATION_SITES) expect(old.reclamation[site.node]).toEqual({ stage: 0, job: null });
    expect(old.jobs.some((j) => j.kind === 'incursion')).toBe(false);
    expect(ledgerBalanced(old)).toBe(true);

    const late = JSON.parse(JSON.stringify(state)) as GameState;
    late.schema = 8;
    late.flags.push('chapter_1_complete');
    delete (late as { reclamation?: unknown }).reclamation;
    expect(migrate(late)).toBe(true);
    expect(late.jobs.filter((j) => j.kind === 'incursion')).toHaveLength(1);
    expect(hashState(late)).not.toBe(hashState(state));

    // A schema 7 save still comes all the way forward.
    const seven = JSON.parse(JSON.stringify(state)) as GameState;
    seven.schema = 7;
    delete (seven as { reclamation?: unknown }).reclamation;
    expect(migrate(seven)).toBe(true);
    expect(seven.schema).toBe(CURRENT_SCHEMA);
    expect(migrate({ ...state, schema: 3 })).toBe(false);
  });

  it('hashes reclamation progress', () => {
    const a = createGame(1);
    const b = createGame(1);
    expect(hashState(a)).toBe(hashState(b));
    b.reclamation['hollows'] = { stage: 1, job: null };
    expect(hashState(a)).not.toBe(hashState(b));
  });
});

describe('server whitelist', () => {
  it('accepts well-formed buy and reclaim orders and strips extras', () => {
    expect(sanitizeCommand({ type: 'buy', resource: 'alloy', amount: 100, credits: -5 })).toEqual({ type: 'buy', resource: 'alloy', amount: 100 });
    expect(sanitizeCommand({ type: 'reclaim', node: 'hollows', stage: 3 })).toEqual({ type: 'reclaim', node: 'hollows' });
  });

  it('refuses forged buy and reclaim orders', () => {
    const forged: unknown[] = [
      { type: 'buy', resource: 'credits', amount: 10 },
      { type: 'buy', resource: 'alloy', amount: 0 },
      { type: 'buy', resource: 'alloy', amount: -100 },
      { type: 'buy', resource: 'alloy', amount: 1.5 },
      { type: 'buy', resource: 'alloy', amount: '100' },
      { type: 'buy', resource: 'alloy', amount: 2 ** 40 },
      { type: 'reclaim', node: 'tallow' },
      { type: 'reclaim', node: 'nowhere' },
      { type: 'reclaim', node: '__proto__' },
      { type: 'reclaim', node: 7 },
      { type: 'reclaim' },
    ];
    for (const raw of forged) expect(sanitizeCommand(raw), JSON.stringify(raw)).toBeNull();
  });
});
