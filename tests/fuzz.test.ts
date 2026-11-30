import { describe, expect, it } from 'vitest';
import { ACTIVITIES, HULLS, MISSIONS, MODULES, NODES, STATION_MODULES, STORE_ITEMS, WRECKS } from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { storageCap } from '../src/sim/ledger';
import { SPACE_RADIUS, holdUsed, shipStats } from '../src/sim/rules';
import type { Command, GameState, LedgerAccount } from '../src/sim/types';
import { REFINED, RESOURCES } from '../src/sim/types';

/** A tiny deterministic generator so a failure can be replayed from its seed. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SLOTS = ['weapon', 'utility', 'engine', 'mining', 'cargo', 'sensor'];

/** A player who taps everything: good orders, bad orders, nonsense ids. */
function randomCommand(state: GameState, r: () => number, smart = false): Command {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const ship = state.ships.length && r() < 0.95 ? pick(state.ships).id : 9999;
  const charted = NODES.filter((x) => state.nodes[x.id]?.discovered).map((x) => x.id);
  const node = smart && charted.length && r() < 0.85 ? pick(charted) : r() < 0.9 ? pick(NODES).id : 'nowhere';
  const res = pick(RESOURCES);
  const n = pick([1, 2, 5, 20, 100, 1000, 0, -5]);
  const fleets = Object.keys(state.fleets ?? {}).map(Number);
  const fleet = fleets.length && r() < 0.9 ? pick(fleets) : 77;
  const job = state.jobs.length && r() < 0.9 ? pick(state.jobs).id : 4242;
  const cmds: (() => Command)[] = [
    () => ({ type: 'order_travel', shipId: ship, to: node }),
    () => ({ type: 'order_move', shipId: ship, x: Math.round((r() - 0.5) * SPACE_RADIUS * 1.4), y: 0, z: Math.round((r() - 0.5) * SPACE_RADIUS * 1.4) }),
    () => ({ type: 'assign_mining', shipId: ship, node }),
    () => ({ type: 'order_survey', shipId: ship }),
    () => ({ type: 'order_engage', shipId: ship }),
    () => ({ type: 'recall', shipId: ship }),
    () => ({ type: 'unload', shipId: ship }),
    () => ({ type: 'set_run', shipId: ship, node }),
    () => ({ type: 'clear_run', shipId: ship }),
    () => ({ type: 'queue_travel', shipId: ship, to: node }),
    () => ({ type: 'queue_move', shipId: ship, x: Math.round((r() - 0.5) * SPACE_RADIUS * 1.4), y: 0, z: Math.round((r() - 0.5) * SPACE_RADIUS * 1.4) }),
    () => ({ type: 'clear_queue', shipId: ship }),
    () => ({ type: 'build_ship', hullId: pick(HULLS).id }),
    () => ({ type: 'fit_module', shipId: ship, slot: pick(SLOTS) as never, moduleId: pick(MODULES).id }),
    () => ({ type: 'unfit_module', shipId: ship, slot: pick(SLOTS) as never }),
    () => ({ type: 'upgrade_station', moduleKey: pick(STATION_MODULES).key }),
    () => ({ type: 'accept_mission', missionId: pick(MISSIONS).id }),
    () => ({ type: 'claim_mission', missionId: pick(MISSIONS).id }),
    () => ({ type: 'repair_ship', shipId: ship }),
    () => ({ type: 'sell', resource: res, amount: n }),
    () => ({ type: 'buy', resource: res, amount: n }),
    () => ({ type: 'reclaim', node }),
    () => ({ type: 'fabricate', moduleId: pick(MODULES).id }),
    () => ({ type: 'start_activity', shipId: ship, activityId: pick(ACTIVITIES).id }),
    () => ({ type: 'recover_wreck', shipId: ship, wreckId: pick(WRECKS).id }),
    () => ({ type: 'restore_wreck', wreckId: pick(WRECKS).id }),
    () => ({ type: 'refine', resource: res, batches: n }),
    () => ({ type: 'craft_parts', count: n }),
    () => ({ type: 'assign_drone', node }),
    () => ({ type: 'recall_drone', node }),
    () => ({ type: 'research_blueprint', manufacturer: pick(HULLS).manufacturer }),
    () => ({ type: 'fleet_create', name: 'Fuzz', shipIds: state.ships.slice(0, 1 + Math.floor(r() * 3)).map((s) => s.id) }),
    () => ({ type: 'fleet_assign', fleetId: fleet, shipId: ship }),
    () => ({ type: 'fleet_remove', shipId: ship }),
    () => ({ type: 'fleet_move', fleetId: fleet, to: node }),
    () => ({ type: 'fleet_engage', fleetId: fleet }),
    () => ({ type: 'fleet_recall', fleetId: fleet }),
    () => ({ type: 'fleet_disband', fleetId: fleet }),
    () => ({ type: 'store_buy', itemId: pick(STORE_ITEMS).id }),
    () => ({ type: 'use_token', jobId: job }),
  ];
  return pick(cmds)();
}

const sum = (state: GameState, account: LedgerAccount): number =>
  state.ledger.filter((e) => e.account === account).reduce((t, e) => t + e.delta, 0);

function check(state: GameState, where: string): void {
  const fail = (what: string): never => {
    throw new Error(`${where}: ${what}`);
  };
  if (JSON.stringify(state).includes('NaN')) fail('NaN in state');
  if (!Number.isInteger(state.credits) || state.credits < 0) fail(`credits ${state.credits}`);
  const cap = storageCap(state);
  for (const r of RESOURCES) {
    const v = state.stock[r];
    if (!Number.isInteger(v) || v < 0) fail(`stock ${r} = ${v}`);
    if (v > cap) fail(`stock ${r} ${v} over cap ${cap}`);
  }
  for (const r of REFINED) if (!Number.isInteger(state.refined[r]) || state.refined[r] < 0) fail(`refined ${r} = ${state.refined[r]}`);
  for (const s of state.ships) {
    const st = shipStats(s);
    if (!Number.isInteger(s.hp) || s.hp < 0 || s.hp > st.maxHp) fail(`ship ${s.name} hp ${s.hp}/${st.maxHp}`);
    const used = holdUsed(s);
    if (used < 0 || used > st.cargo) fail(`ship ${s.name} hold ${used}/${st.cargo}`);
    for (const v of Object.values(s.hold)) if (!Number.isInteger(v) || (v ?? 0) < 0) fail(`ship ${s.name} hold value ${v}`);
    if ((s.queue?.length ?? 0) > 8) fail(`ship ${s.name} queue ${s.queue?.length}`);
  }
  if (sum(state, 'credits') !== state.credits) fail(`credits ledger ${sum(state, 'credits')} != ${state.credits}`);
  for (const r of RESOURCES) if (sum(state, r) !== state.stock[r]) fail(`${r} ledger ${sum(state, r)} != ${state.stock[r]}`);
}

function play(seed: number, steps: number, smart = false): { state: GameState; log: [number, Command][]; took: Record<string, number> } {
  const r = rng(seed);
  const state = createGame(seed);
  const log: [number, Command][] = [];
  const took: Record<string, number> = {};
  for (let i = 0; i < steps; i++) {
    const cmd: Command =
      smart && i % 60 === 0
        ? ({ type: 'transfer_in', kind: pick3(r, ['credits', 'alloy', 'silicate', 'volatile', 'plating', 'ceramic', 'reagent', 'parts']), amount: 4000 } as Command)
        : randomCommand(state, r, smart);
    log.push([state.time, cmd]);
    try {
      const ev = dispatch(state, cmd);
      if (!ev.some((e) => e.type === 'rejected')) took[cmd.type] = (took[cmd.type] ?? 0) + 1;
    } catch (e) {
      throw new Error(`seed ${seed} step ${i}: ${cmd.type} threw ${(e as Error).message}\n${JSON.stringify(cmd)}`);
    }
    check(state, `seed ${seed} step ${i} after ${JSON.stringify(cmd)}`);
    const dt = Math.floor(r() * (r() < 0.1 ? 3600 : 240));
    try {
      advance(state, state.time + dt);
    } catch (e) {
      throw new Error(`seed ${seed} step ${i}: advance ${dt}s threw ${(e as Error).message}`);
    }
    check(state, `seed ${seed} step ${i} after ${dt}s`);
  }
  return { state, log, took };
}

const pick3 = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;

describe('fuzz: a player who taps everything', () => {
  for (const seed of [1, 2, 3, 11, 42, 99, 314, 2718, 1001, 1002, 1003, 1004, 1005, 1006]) {
    it(`keeps every rule on seed ${seed}`, () => {
      const { state, log, took } = play(seed, 1500, seed > 1000);
      // The funded player must actually reach the deep systems, not just bounce off refusals.
      if (seed > 1000) for (const t of ['order_travel', 'order_move', 'buy', 'sell']) expect(took[t] ?? 0, t).toBeGreaterThan(0);
      // Replaying the same orders at the same times gives the same world.
      const again = createGame(seed);
      for (const [t, cmd] of log) {
        advance(again, t);
        dispatch(again, cmd);
      }
      advance(again, state.time);
      expect(hashState(again)).toBe(hashState(state));
    }, 120000);
  }
});
