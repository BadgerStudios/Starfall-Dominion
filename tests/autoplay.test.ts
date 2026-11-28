import { describe, expect, it } from 'vitest';
import { HULL_BY_ID, MISSIONS, NODE_BY_ID, STATION_MODULE_BY_KEY } from '../src/content';
import type { Cost, MissionDef } from '../src/content/types';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { canAfford } from '../src/sim/ledger';
import {
  holdFree,
  holdUsed,
  hostileAt,
  hullBlockers,
  objectiveTarget,
  projectEngagement,
  shipStats,
  stationUpgradeBlockers,
} from '../src/sim/rules';
import type { GameState, LedgerAccount, ResourceId, ShipInstance } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';

/**
 * A bot that plays a brand-new campaign to an ending using only the commands
 * a player has. Nothing is granted, skipped or edited: every credit is earned
 * by extraction, sale, salvage and settlement. Its job is to prove the economy
 * carries a fresh licence all the way through and that no step strands it.
 *
 * It is a plain greedy planner and not a clever player, so the time it takes
 * is an upper bound on a sensible human's, not an estimate of it.
 */

const MINE_AT: Record<ResourceId, string> = { alloy: 'cinder', silicate: 'ladder', volatile: 'vlow' };
const ANSWERS: Record<string, string> = {
  'c-marker': 'honest',
  'c-custody': 'refuse',
  'c-firstshift': 'truth',
  'c-quietmoney': 'decline',
  'c-ending': 'release',
};

function send(state: GameState, cmd: Parameters<typeof dispatch>[1]): boolean {
  return !dispatch(state, cmd).some((e) => e.type === 'rejected');
}

function idle(ship: ShipInstance): boolean {
  return ship.job.kind === 'idle';
}

function goTo(state: GameState, ship: ShipInstance, node: string): boolean {
  if (ship.node === node && ship.job.kind !== 'travelling') return true;
  if (ship.job.kind === 'travelling' || ship.job.kind === 'engaged') return false;
  if (!state.nodes[node]?.discovered) return false;
  send(state, { type: 'order_travel', shipId: ship.id, to: node });
  return false;
}

function currentObjective(state: GameState, def: MissionDef): number {
  const live = state.missions[def.id];
  for (let i = 0; i < def.objectives.length; i += 1) {
    if ((live?.progress[i] ?? 0) < objectiveTarget(def, i)) return i;
  }
  return -1;
}

interface Plan {
  /** Resources the outfit is trying to accumulate. */
  need: Cost;
  /** Ships already given a job this tick. */
  busy: Set<number>;
}

function want(plan: Plan, cost: Cost): void {
  plan.need.credits = (plan.need.credits ?? 0) + (cost.credits ?? 0);
  for (const r of RESOURCES) plan.need[r] = (plan.need[r] ?? 0) + (cost[r] ?? 0);
}

/** Try to raise a station module to `level`, recursing through whatever blocks it. */
function ensureStation(state: GameState, plan: Plan, key: string, level: number, depth = 0): void {
  const live = state.station.modules[key];
  const def = STATION_MODULE_BY_KEY[key];
  if (!live || !def || live.level >= level || live.upgradingJob !== null || depth > 4) return;
  const blockers = stationUpgradeBlockers(state, key);
  if (blockers.length === 0) {
    send(state, { type: 'upgrade_station', moduleKey: key });
    return;
  }
  for (const b of blockers) {
    if (b.code === 'power') ensureStation(state, plan, 'reactor', (state.station.modules['reactor']?.level ?? 0) + 1, depth + 1);
    if (b.code === 'command_tier') ensureStation(state, plan, 'command', (state.station.modules['command']?.level ?? 0) + 1, depth + 1);
    if (b.code === 'prereq' && def.requires) ensureStation(state, plan, def.requires.key, def.requires.level, depth + 1);
    if (b.code === 'cost') want(plan, def.levels[live.level]?.cost ?? {});
  }
}

function ensureHull(state: GameState, plan: Plan, hullId: string): ShipInstance | undefined {
  const have = state.ships.find((s) => s.hull === hullId);
  if (have) return have;
  if (state.jobs.some((j) => j.kind === 'ship_built' && j.hullId === hullId)) return undefined;
  const hull = HULL_BY_ID[hullId];
  if (!hull || !state.flags.includes(`hull:${hullId}`)) return undefined;
  const blockers = hullBlockers(state, hullId);
  if (blockers.length === 0) {
    send(state, { type: 'build_ship', hullId });
    return undefined;
  }
  if (blockers.some((b) => b.code === 'shipyard_level')) ensureStation(state, plan, 'shipyard', hull.shipyardLevel);
  if (blockers.some((b) => b.code === 'cost')) want(plan, hull.cost);
  return undefined;
}

function fight(state: GameState, plan: Plan, node: string): void {
  // Heaviest hull available leads; the corvette rides along in support.
  const sable = state.flags.includes('hull:HULL-SABLE') ? ensureHull(state, plan, 'HULL-SABLE') : undefined;
  const halberd = ensureHull(state, plan, 'HULL-HALBERD');
  const lead = sable ?? halberd;
  if (!lead) return;
  const group = [lead, ...(sable && halberd ? [halberd] : [])];
  for (const s of group) plan.busy.add(s.id);
  const force = hostileAt(state, node);
  if (!force) return;

  for (const s of group) {
    if (s.job.kind === 'engaged' || s.job.kind === 'travelling') return;
    const max = shipStats(s).maxHp;
    if (s.hp * 100 < max * 70) {
      // Patch up before the next sortie.
      if (goTo(state, s, 'tallow') && s.hp < max) {
        if (!send(state, { type: 'repair_ship', shipId: s.id })) want(plan, { credits: (max - s.hp) * 3, alloy: Math.ceil((max - s.hp) / 4) });
      }
      return;
    }
  }
  let gathered = true;
  for (const s of group) if (!goTo(state, s, node)) gathered = false;
  if (!gathered) return;
  // Only commit when the forecast is at least an honest attempt.
  const forecast = projectEngagement(state, lead, force.strength);
  if (forecast.win || forecast.rounds >= 2) send(state, { type: 'order_engage', shipId: lead.id });
}

function step(state: GameState): void {
  const plan: Plan = { need: {}, busy: new Set() };
  const tern = state.ships.find((s) => s.hull === 'HULL-TERN');
  const mattock = state.ships.find((s) => s.hull === 'HULL-MATTOCK');
  if (!tern || !mattock) throw new Error('starting fleet missing');

  for (const def of MISSIONS) {
    const phase = state.missions[def.id]?.phase;
    if (phase === 'objectives_complete') send(state, { type: 'claim_mission', missionId: def.id });
    if (phase === 'available') send(state, { type: 'accept_mission', missionId: def.id });
  }

  let delivering: ResourceId | null = null;
  const active = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'active').sort(
    (a, b) => (a.type === 'main' ? 0 : 1) - (b.type === 'main' ? 0 : 1),
  );
  for (const def of active) {
    const obj = def.objectives[currentObjective(state, def)];
    if (!obj) continue;
    switch (obj.kind) {
      case 'decide':
        send(state, { type: 'choose', choiceId: obj.choiceId, optionId: ANSWERS[obj.choiceId] ?? '' });
        break;
      case 'travel':
        if (!plan.busy.has(tern.id) && tern.job.kind !== 'surveying') {
          plan.busy.add(tern.id);
          goTo(state, tern, obj.node);
        }
        break;
      case 'survey':
        if (hostileAt(state, obj.node)) break;
        if (NODE_BY_ID[obj.node]?.kind === 'derelict') ensureStation(state, plan, 'surveylab', 1);
        if (!plan.busy.has(tern.id)) {
          plan.busy.add(tern.id);
          if (goTo(state, tern, obj.node) && idle(tern)) send(state, { type: 'order_survey', shipId: tern.id });
        }
        break;
      case 'engage':
        fight(state, plan, obj.node);
        break;
      case 'station':
        ensureStation(state, plan, obj.moduleKey, obj.level);
        break;
      case 'deliver':
        delivering ??= obj.resource;
        break;
    }
  }

  // Work toward whatever is locking the next main contract.
  const locked = MISSIONS.find((m) => m.type === 'main' && state.missions[m.id]?.phase === 'locked');
  if (locked && locked.prereq.every((id) => state.missions[id]?.phase === 'completed')) {
    for (const req of locked.stationPrereq ?? []) ensureStation(state, plan, req.key, req.level);
  }
  // Room to store what the bigger purchases cost.
  const cap = [0, 1500, 3200, 6500, 12000][state.station.modules['warehouse']?.level ?? 1] ?? 1500;
  if (RESOURCES.some((r) => (plan.need[r] ?? 0) > cap)) ensureStation(state, plan, 'warehouse', (state.station.modules['warehouse']?.level ?? 1) + 1);

  // The prospector: deliver for a contract first, then whatever is short,
  // then alloy to sell.
  if (!plan.busy.has(mattock.id) && mattock.job.kind !== 'travelling') {
    let target: ResourceId = delivering ?? 'alloy';
    if (!delivering) {
      let worst = 0;
      for (const r of RESOURCES) {
        const short = (plan.need[r] ?? 0) - state.stock[r];
        if (short > worst && state.nodes[MINE_AT[r]]?.discovered) {
          worst = short;
          target = r;
        }
      }
    }
    if (!state.nodes[MINE_AT[target]]?.discovered) target = 'volatile';
    const site = MINE_AT[target];
    if (holdFree(mattock) <= 0 || (mattock.node === 'tallow' && holdUsed(mattock) > 0)) {
      if (goTo(state, mattock, 'tallow') && idle(mattock)) send(state, { type: 'unload', shipId: mattock.id });
    } else if (mattock.job.kind !== 'mining') {
      if (goTo(state, mattock, site) && idle(mattock)) {
        if (!send(state, { type: 'assign_mining', shipId: mattock.id, node: site }) && holdUsed(mattock) > 0) {
          goTo(state, mattock, 'tallow');
        }
      }
    }
  }

  // Sell whatever is not earmarked when credits are the shortfall.
  if ((plan.need.credits ?? 0) > state.credits) {
    for (const r of RESOURCES) {
      const spare = state.stock[r] - (plan.need[r] ?? 0) - (delivering === r ? 100_000 : 0);
      if (spare > 0) send(state, { type: 'sell', resource: r, amount: spare });
    }
  }
  void canAfford;
}

describe('fresh-start playthrough', () => {
  it('reaches an ending from a new licence with nothing granted', () => {
    const state = createGame(20261128);
    const LIMIT = 60 * 3600;
    const reached: Record<string, number> = {};
    while (!state.flags.includes('chapter_3_complete') && state.time < LIMIT) {
      step(state);
      advance(state, state.time + 20);
      for (const m of MISSIONS) {
        if (state.missions[m.id]?.phase === 'completed' && reached[m.id] === undefined) reached[m.id] = state.time;
      }
    }

    const hours = (t: number): string => (t / 3600).toFixed(2);
    const timeline = MISSIONS.filter((m) => reached[m.id] !== undefined)
      .sort((a, b) => (reached[a.id] ?? 0) - (reached[b.id] ?? 0))
      .map((m) => `${m.id} ${hours(reached[m.id] ?? 0)}h`)
      .join(', ');
    console.log(`fresh-start bot: ${timeline}`);
    console.log(`fresh-start bot: finished at ${hours(state.time)} campaign hours with ${state.credits} credits, ${state.ships.length} ships`);

    const stuck = MISSIONS.filter((m) => m.type === 'main' && state.missions[m.id]?.phase !== 'completed').map(
      (m) => `${m.id}:${state.missions[m.id]?.phase}`,
    );
    expect(stuck, `main contracts unfinished after ${hours(state.time)}h`).toEqual([]);
    expect(state.flags).toContain('ending:release');

    const sum = (a: LedgerAccount): number => state.ledger.filter((e) => e.account === a).reduce((t, e) => t + e.delta, 0);
    expect(sum('credits')).toBe(state.credits);
    for (const r of RESOURCES) expect(sum(r)).toBe(state.stock[r]);
    expect(state.credits).toBeGreaterThanOrEqual(0);
  });
});
