import {
  ACTIVITIES,
  HULLS,
  HULL_BY_ID,
  MISSIONS,
  NODES,
  NODE_BY_ID,
  RECLAMATION_SITES,
  REFINE_INPUT,
  REFINE_MAX_BATCHES,
  REFINE_OUTPUT,
  RESEARCH_COST,
  PARTS_MAX_RUN,
  STATION_MODULES,
  STATION_MODULE_BY_KEY,
  WRECKS,
  WRECK_BY_ID,
} from '../src/content';
import type { Cost, MissionDef } from '../src/content/types';
import { dispatch } from '../src/sim/engine';
import { storageCap } from '../src/sim/ledger';
import {
  activityBlockers,
  bestFormation,
  buyBlockers,
  buyCost,
  buyRoom,
  droneBlockers,
  engagementStrength,
  fabricatorLevel,
  holdFree,
  holdUsed,
  hostileAt,
  hullBlockers,
  nextReclaimStage,
  nodeYieldResource,
  objectiveTarget,
  partsCost,
  partsIncoming,
  partsRuns,
  projectEngagement,
  reclaimBlockers,
  refineLines,
  refineRuns,
  repairCost,
  repairDockLevel,
  researchPool,
  restoreBlockers,
  restoreCost,
  restoreParts,
  shipStats,
  stationUpgradeBlockers,
  travelSeconds,
} from '../src/sim/rules';
import type { Command, GameState, RefinedId, ResourceId, ShipInstance } from '../src/sim/types';
import { REFINED, RESOURCES } from '../src/sim/types';

/**
 * A goal-driven bot. It plays with the commands a player has and nothing
 * else: no state is edited, nothing is granted. Each call to `botStep` looks
 * at the campaign, works out what it is trying to achieve, and gives orders.
 *
 * Goals, in order: finish the story; clear every hostile force, incursions
 * included; chart, visit and survey every site; bring home and restore every
 * wreck (which drives the refine and fabricate chain); find every blueprint
 * and build one of every hull; raise every facility to its top level; then
 * reclaim the derelicts stage by stage, buying raw stock when the belts
 * cannot keep the chain fed. Ships with nothing else to do take side
 * activities, which is also the income that outlasts the deposits.
 */

/** Credits the bot keeps back before it will buy stock on the standing order. */
const BUY_RESERVE = 50_000;

const ANSWERS: Record<string, string> = {
  'c-marker': 'honest',
  'c-custody': 'refuse',
  'c-firstshift': 'truth',
  'c-quietmoney': 'decline',
  'c-ending': 'release',
};

export interface BotStats {
  accepted: number;
  rejected: number;
  byType: Record<string, number>;
}

export function newBotStats(): BotStats {
  return { accepted: 0, rejected: 0, byType: {} };
}

interface Plan {
  need: Cost;
  /** Ships already given a job this tick. */
  busy: Set<number>;
  stats: BotStats;
  /** Resource a contract wants delivered, if any. */
  delivering: ResourceId | null;
}

function send(state: GameState, plan: Plan, cmd: Command): boolean {
  const ok = !dispatch(state, cmd).some((e) => e.type === 'rejected');
  if (ok) {
    plan.stats.accepted += 1;
    plan.stats.byType[cmd.type] = (plan.stats.byType[cmd.type] ?? 0) + 1;
  } else plan.stats.rejected += 1;
  return ok;
}

const idle = (ship: ShipInstance): boolean => ship.job.kind === 'idle';
const home = (state: GameState): string => state.station.node;

function goTo(state: GameState, plan: Plan, ship: ShipInstance, node: string): boolean {
  if (ship.node === node && ship.job.kind !== 'travelling') return true;
  if (ship.job.kind === 'travelling' || ship.job.kind === 'engaged') return false;
  if (!state.nodes[node]?.discovered) return false;
  send(state, plan, { type: 'order_travel', shipId: ship.id, to: node });
  return false;
}

function currentObjective(state: GameState, def: MissionDef): number {
  const live = state.missions[def.id];
  for (let i = 0; i < def.objectives.length; i += 1) {
    if ((live?.progress[i] ?? 0) < objectiveTarget(def, i)) return i;
  }
  return -1;
}

function want(plan: Plan, cost: Cost): void {
  plan.need.credits = (plan.need.credits ?? 0) + (cost.credits ?? 0);
  for (const r of RESOURCES) plan.need[r] = (plan.need[r] ?? 0) + (cost[r] ?? 0);
}

/** Try to raise a facility to `level`, working through whatever blocks it. */
function ensureStation(state: GameState, plan: Plan, key: string, level: number, depth = 0): void {
  const live = state.station.modules[key];
  const def = STATION_MODULE_BY_KEY[key];
  if (!live || !def || live.level >= level || live.upgradingJob !== null || depth > 4) return;
  const blockers = stationUpgradeBlockers(state, key);
  if (blockers.length === 0) {
    send(state, plan, { type: 'upgrade_station', moduleKey: key });
    return;
  }
  for (const b of blockers) {
    const lvl = (k: string): number => state.station.modules[k]?.level ?? 0;
    if (b.code === 'power') ensureStation(state, plan, 'reactor', lvl('reactor') + 1, depth + 1);
    if (b.code === 'command_tier') ensureStation(state, plan, 'command', lvl('command') + 1, depth + 1);
    if (b.code === 'prereq' && def.requires) ensureStation(state, plan, def.requires.key, def.requires.level, depth + 1);
    if (b.code === 'cost') want(plan, def.levels[live.level]?.cost ?? {});
  }
}

const building = (state: GameState, hullId: string): boolean =>
  state.jobs.some((j) => (j.kind === 'ship_built' || j.kind === 'wreck_restored') && j.hullId === hullId);

/** Hull components wanted this tick, added to by anything that needs them. */
let partsWanted = 0;
/** Refined materials wanted this tick on top of what the components need. */
let refinedWanted: Record<RefinedId, number> = { plating: 0, ceramic: 0, reagent: 0 };

function ensureHull(state: GameState, plan: Plan, hullId: string): ShipInstance | undefined {
  const have = state.ships.find((s) => s.hull === hullId);
  if (have) return have;
  if (building(state, hullId)) return undefined;
  const hull = HULL_BY_ID[hullId];
  if (!hull || hull.storeOnly || !state.flags.includes(`hull:${hullId}`)) return undefined;
  const blockers = hullBlockers(state, hullId);
  if (blockers.length === 0) {
    send(state, plan, { type: 'build_ship', hullId });
    return undefined;
  }
  if (blockers.some((b) => b.code === 'shipyard_level')) ensureStation(state, plan, 'shipyard', hull.shipyardLevel);
  if (blockers.some((b) => b.code === 'cost')) want(plan, hull.cost);
  if (blockers.some((b) => b.code === 'parts')) partsWanted += hull.parts ?? 0;
  return undefined;
}

function repairAtHome(state: GameState, plan: Plan, ship: ShipInstance): void {
  const max = shipStats(ship).maxHp;
  if (goTo(state, plan, ship, home(state)) && idle(ship) && ship.hp < max) {
    if (!send(state, plan, { type: 'repair_ship', shipId: ship.id })) {
      if (repairDockLevel(state) < 1) ensureStation(state, plan, 'repairdock', 1);
      else want(plan, repairCost(ship, repairDockLevel(state)));
    }
  }
}

/** Send everything with guns at a hostile force, in the formation with the best forecast. */
function fight(state: GameState, plan: Plan, node: string): void {
  const force = hostileAt(state, node);
  if (!force || !state.nodes[node]?.discovered) return;
  if (state.flags.includes('hull:HULL-SABLE')) ensureHull(state, plan, 'HULL-SABLE');
  ensureHull(state, plan, 'HULL-HALBERD');
  const group = state.ships.filter((s) => shipStats(s).firepower >= 100 && !plan.busy.has(s.id) && !s.tow);
  if (group.length === 0) return;
  for (const s of group) plan.busy.add(s.id);
  if (group.some((s) => s.job.kind === 'engaged')) return;

  let ready = true;
  for (const s of group) {
    if (s.job.kind === 'travelling') {
      ready = false;
      continue;
    }
    if (s.hp * 100 < shipStats(s).maxHp * 70) {
      repairAtHome(state, plan, s);
      ready = false;
    }
  }
  if (!ready) return;
  let gathered = true;
  for (const s of group) if (!goTo(state, plan, s, node) || !idle(s)) gathered = false;
  if (!gathered) return;

  const lead = [...group].sort((a, b) => engagementStrength(b) - engagementStrength(a) || a.id - b.id)[0];
  if (!lead) return;
  const formation = bestFormation(state, lead, force.strength);
  const forecast = projectEngagement(state, lead, force.strength, formation);
  // Commit when the forecast is at least an honest attempt: damage done stays done.
  if (forecast.win || forecast.rounds >= 2) send(state, plan, { type: 'order_engage', shipId: lead.id, formation });
}

/**
 * Buy raw stock on the standing order when the chain is waiting on it and the
 * treasury is deep enough that waiting on the belts is the slower choice.
 */
function buyStock(state: GameState, plan: Plan, resource: ResourceId, short: number): void {
  const amount = Math.min(short, buyRoom(state, resource));
  if (amount <= 0) return;
  const price = buyCost(state, resource, amount);
  if (state.credits - price - (plan.need.credits ?? 0) < BUY_RESERVE) return;
  if (buyBlockers(state, resource, amount).length === 0) send(state, plan, { type: 'buy', resource, amount });
}

/** Run the refinery and fabricator toward the hull components and refined stock wanted. */
function runChain(state: GameState, plan: Plan, wanted: number): void {
  const short = wanted - state.parts - partsIncoming(state);
  const count = short > 0 ? Math.min(short, PARTS_MAX_RUN) : 0;
  const cost = partsCost(count);
  for (const r of REFINED) cost[r] += refinedWanted[r];
  if (count > 0 && partsRuns(state) < fabricatorLevel(state)) {
    // Fabricate as many as the refined stock on hand allows.
    const can = Math.min(count, ...REFINED.map((r) => Math.floor(state.refined[r] / partsCost(1)[r])));
    if (can > 0) send(state, plan, { type: 'craft_parts', count: can });
  }
  const refining: Partial<Record<RefinedId, number>> = {};
  for (const j of state.jobs) if (j.kind === 'refine_done' && j.refined) refining[j.refined] = (refining[j.refined] ?? 0) + (j.count ?? 0);
  for (const r of RESOURCES) {
    const out = REFINE_OUTPUT[r];
    const lack = cost[out] - state.refined[out] - (refining[out] ?? 0);
    if (lack <= 0) continue;
    const raw = Math.min(lack, REFINE_MAX_BATCHES) * REFINE_INPUT;
    want(plan, { [r]: raw });
    if (refineRuns(state) >= refineLines(state)) continue;
    if (state.stock[r] < raw) buyStock(state, plan, r, raw - state.stock[r]);
    const batches = Math.min(lack, REFINE_MAX_BATCHES, Math.floor(state.stock[r] / REFINE_INPUT));
    if (batches > 0) send(state, plan, { type: 'refine', resource: r, batches });
  }
}

/** Work through the reclamation sites in order: fund the next stage, land a ship, begin. */
function reclaim(state: GameState, plan: Plan): void {
  for (const site of RECLAMATION_SITES) {
    const stage = nextReclaimStage(state, site.node);
    if (!stage) continue;
    const blockers = reclaimBlockers(state, site.node);
    if (blockers.length === 0) {
      send(state, plan, { type: 'reclaim', node: site.node });
      continue;
    }
    const codes = new Set(blockers.map((b) => b.code));
    // Crews already at work here, or a gate only time or the story opens: look at the next site.
    if (codes.has('in_progress') || codes.has('story') || codes.has('capstone') || codes.has('hostiles') || codes.has('unsurveyed')) continue;
    if (codes.has('cost')) want(plan, { credits: stage.credits });
    if (codes.has('refined')) for (const r of REFINED) refinedWanted[r] += stage.refined[r];
    if (codes.has('parts')) partsWanted += stage.parts;
    if (codes.has('no_ship') && codes.size === 1) {
      // Everything is paid for: land the nearest free ship to begin.
      const ship = state.ships
        .filter((s) => !plan.busy.has(s.id) && !s.tow && HULL_BY_ID[s.hull]?.role !== 'mining' && (s.job.kind === 'idle' || s.job.kind === 'travelling'))
        .sort((a, b) => travelSeconds(a, a.node, site.node) - travelSeconds(b, b.node, site.node) || a.id - b.id)[0];
      if (ship) {
        plan.busy.add(ship.id);
        goTo(state, plan, ship, site.node);
      }
    }
    // One stage is funded at a time so the wants never outrun the income.
    break;
  }
}

/** The discovered site that currently yields a resource, richest first. */
function siteFor(state: GameState, resource: ResourceId): string | null {
  let best: string | null = null;
  let bestAmount = 0;
  for (const n of NODES) {
    const live = state.nodes[n.id];
    if (!live?.discovered || hostileAt(state, n.id)) continue;
    if (nodeYieldResource(state, n.id) !== resource) continue;
    const amount = live.deposit[resource] ?? 0;
    if (amount > bestAmount) {
      bestAmount = amount;
      best = n.id;
    }
  }
  return best;
}

function mine(state: GameState, plan: Plan, miner: ShipInstance): boolean {
  if (miner.job.kind === 'travelling') return true;
  let target: ResourceId | null = plan.delivering;
  if (!target) {
    let worst = 0;
    for (const r of RESOURCES) {
      const short = (plan.need[r] ?? 0) - state.stock[r];
      if (short > worst && siteFor(state, r)) {
        worst = short;
        target = r;
      }
    }
  }
  // With nothing short, top up whichever bay is emptiest.
  target ??= [...RESOURCES].filter((r) => siteFor(state, r)).sort((a, b) => state.stock[a] - state.stock[b])[0] ?? null;
  const site = target ? (siteFor(state, target) ?? RESOURCES.map((r) => siteFor(state, r)).find((s) => s) ?? null) : null;

  if (holdFree(miner) <= 0 || (miner.node === home(state) && holdUsed(miner) > 0) || (!site && holdUsed(miner) > 0)) {
    if (goTo(state, plan, miner, home(state)) && idle(miner)) send(state, plan, { type: 'unload', shipId: miner.id });
    return true;
  }
  if (!site) return false;
  if (miner.job.kind === 'mining' && miner.job.node === site) return true;
  if (miner.job.kind === 'mining') send(state, plan, { type: 'recall', shipId: miner.id });
  if (goTo(state, plan, miner, site) && idle(miner)) {
    if (!send(state, plan, { type: 'assign_mining', shipId: miner.id, node: site }) && holdUsed(miner) > 0) {
      goTo(state, plan, miner, home(state));
    }
  }
  return true;
}

/** Put a free ship on the best-paying side activity it can reach. */
function work(state: GameState, plan: Plan, ship: ShipInstance): void {
  if (!idle(ship)) return;
  const stats = shipStats(ship);
  if (ship.hp * 100 < stats.maxHp * 50) {
    repairAtHome(state, plan, ship);
    return;
  }
  let best: { id: string; node: string; score: number } | null = null;
  for (const def of ACTIVITIES) {
    const live = state.activities[def.id];
    if (!live || live.readyAt > state.time || stats[def.stat] < def.min) continue;
    if (!state.nodes[def.node]?.discovered || hostileAt(state, def.node)) continue;
    if (state.ships.some((s) => s.job.kind === 'activity' && s.job.activityId === def.id)) continue;
    const trip = ship.node === def.node ? 0 : travelSeconds(ship, ship.node, def.node);
    const short =
      def.resource && (plan.delivering === def.resource.id || (plan.need[def.resource.id] ?? 0) > state.stock[def.resource.id]);
    const value = def.credits + (def.resource ? def.resource.amount * (short ? 12 : 4) : 0);
    const score = Math.floor((value * 1000) / (def.seconds + trip + 30));
    if (!best || score > best.score) best = { id: def.id, node: def.node, score };
  }
  if (!best) return;
  if (goTo(state, plan, ship, best.node) && idle(ship)) {
    const def = ACTIVITIES.find((a) => a.id === best?.id);
    if (def && activityBlockers(state, ship, def).length === 0) {
      send(state, plan, { type: 'start_activity', shipId: ship.id, activityId: def.id });
    }
  }
}

export interface BotOptions {
  /** Stop once the story is finished rather than playing on. */
  storyOnly?: boolean;
}

export function botStep(state: GameState, stats: BotStats, options: BotOptions = {}): void {
  const plan: Plan = { need: {}, busy: new Set(), stats, delivering: null };
  partsWanted = 0;
  refinedWanted = { plating: 0, ceramic: 0, reagent: 0 };
  const lvl = (k: string): number => state.station.modules[k]?.level ?? 0;
  const scout =
    state.ships.find((s) => s.hull === 'HULL-TERN') ??
    [...state.ships].sort((a, b) => shipStats(b).scan - shipStats(a).scan || a.id - b.id)[0];
  if (!scout) return;

  for (const def of MISSIONS) {
    const phase = state.missions[def.id]?.phase;
    if (phase === 'objectives_complete') send(state, plan, { type: 'claim_mission', missionId: def.id });
    if (phase === 'available') send(state, plan, { type: 'accept_mission', missionId: def.id });
  }

  /* ---------------------------------------------------------------- story */
  const active = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'active').sort(
    (a, b) => (a.type === 'main' ? 0 : 1) - (b.type === 'main' ? 0 : 1),
  );
  for (const def of active) {
    const obj = def.objectives[currentObjective(state, def)];
    if (!obj) continue;
    switch (obj.kind) {
      case 'decide':
        send(state, plan, { type: 'choose', choiceId: obj.choiceId, optionId: ANSWERS[obj.choiceId] ?? '' });
        break;
      case 'travel':
        if (!plan.busy.has(scout.id) && scout.job.kind !== 'surveying') {
          plan.busy.add(scout.id);
          goTo(state, plan, scout, obj.node);
        }
        break;
      case 'survey':
        if (hostileAt(state, obj.node)) break;
        if (NODE_BY_ID[obj.node]?.kind === 'derelict') ensureStation(state, plan, 'surveylab', 1);
        if (!plan.busy.has(scout.id)) {
          plan.busy.add(scout.id);
          if (goTo(state, plan, scout, obj.node) && idle(scout)) send(state, plan, { type: 'order_survey', shipId: scout.id });
        }
        break;
      case 'engage':
        fight(state, plan, obj.node);
        break;
      case 'station':
        ensureStation(state, plan, obj.moduleKey, obj.level);
        break;
      case 'deliver':
        plan.delivering ??= obj.resource;
        break;
    }
  }
  const locked = MISSIONS.find((m) => m.type === 'main' && state.missions[m.id]?.phase === 'locked');
  if (locked && locked.prereq.every((id) => state.missions[id]?.phase === 'completed')) {
    for (const req of locked.stationPrereq ?? []) ensureStation(state, plan, req.key, req.level);
  }
  const storyDone = MISSIONS.every((m) => m.type !== 'main' || state.missions[m.id]?.phase === 'completed');

  if (!options.storyOnly) {
    /* ------------------------------------------------- clear, chart, survey */
    for (const n of NODES) if (hostileAt(state, n.id) && state.nodes[n.id]?.discovered) fight(state, plan, n.id);

    if (!plan.busy.has(scout.id) && scout.job.kind !== 'surveying' && scout.job.kind !== 'travelling' && !scout.tow) {
      const todo = NODES.filter((n) => {
        const live = state.nodes[n.id];
        if (!live?.discovered || hostileAt(state, n.id)) return false;
        if (n.surveyable && !live.surveyed) return n.kind !== 'derelict' || lvl('surveylab') >= 1;
        return !state.flags.includes(`visited:${n.id}`);
      }).sort((a, b) => travelSeconds(scout, scout.node, a.id) - travelSeconds(scout, scout.node, b.id))[0];
      if (NODES.some((n) => n.kind === 'derelict' && state.nodes[n.id]?.discovered && !state.nodes[n.id]?.surveyed)) {
        ensureStation(state, plan, 'surveylab', 1);
      }
      if (todo) {
        plan.busy.add(scout.id);
        if (goTo(state, plan, scout, todo.id) && idle(scout) && todo.surveyable) {
          send(state, plan, { type: 'order_survey', shipId: scout.id });
        }
      }
    }

    /* ---------------------------------------------------------------- wrecks */
    for (const ship of state.ships) {
      if (!ship.tow) continue;
      plan.busy.add(ship.id);
      goTo(state, plan, ship, home(state));
    }
    for (const wreck of WRECKS) {
      const status = state.wrecks[wreck.id];
      if (status === 'found' && !hostileAt(state, wreck.node)) {
        const tug = state.ships
          .filter((s) => !plan.busy.has(s.id) && !s.tow && HULL_BY_ID[s.hull]?.role !== 'mining' && s.job.kind !== 'engaged')
          .sort((a, b) => travelSeconds(a, a.node, wreck.node) - travelSeconds(b, b.node, wreck.node) || a.id - b.id)[0];
        if (tug) {
          plan.busy.add(tug.id);
          if (tug.job.kind === 'activity' || tug.job.kind === 'surveying') continue;
          if (goTo(state, plan, tug, wreck.node) && idle(tug)) send(state, plan, { type: 'recover_wreck', shipId: tug.id, wreckId: wreck.id });
        }
      }
      if (status === 'yard') {
        const blockers = restoreBlockers(state, wreck.id);
        if (blockers.length === 0) send(state, plan, { type: 'restore_wreck', wreckId: wreck.id });
        else {
          const hull = HULL_BY_ID[WRECK_BY_ID[wreck.id]?.hull ?? ''];
          if (blockers.some((b) => b.code === 'shipyard_level') && hull) ensureStation(state, plan, 'shipyard', hull.shipyardLevel);
          if (blockers.some((b) => b.code === 'cost')) want(plan, restoreCost(wreck.id));
          if (blockers.some((b) => b.code === 'parts')) partsWanted += restoreParts(wreck.id);
        }
      }
    }

    /* ------------------------------------------- blueprints, hulls, drones */
    if (state.research >= RESEARCH_COST) {
      if (lvl('surveylab') < 1) ensureStation(state, plan, 'surveylab', 1);
      const maker = [...new Set(HULLS.map((h) => h.manufacturer))].sort().find((m) => researchPool(state, m).length > 0);
      if (maker) send(state, plan, { type: 'research_blueprint', manufacturer: maker });
    }
    if (storyDone) {
      for (const hull of HULLS) if (state.flags.includes(`hull:${hull.id}`)) ensureHull(state, plan, hull.id);
    }
    if (lvl('dronebay') < 1 && storyDone) ensureStation(state, plan, 'dronebay', 1);
    for (const n of NODES) {
      if (n.deposit && droneBlockers(state, n.id).length === 0) send(state, plan, { type: 'assign_drone', node: n.id });
    }

    /* ------------------------------------------------------------ facilities */
    if (storyDone) {
      // One upgrade at a time, cheapest first, so the wants never outrun the income.
      const next = STATION_MODULES.filter((m) => lvl(m.key) < m.maxLevel && state.station.modules[m.key]?.upgradingJob === null).sort(
        (a, b) => (a.levels[lvl(a.key)]?.cost.credits ?? 0) - (b.levels[lvl(b.key)]?.cost.credits ?? 0) || a.key.localeCompare(b.key),
      )[0];
      if (next) ensureStation(state, plan, next.key, lvl(next.key) + 1);
    }

    /* ------------------------------------------------------------ reclamation */
    // The long game: once Tallow is built out (or the treasury is deep anyway),
    // put the surplus into bringing the derelicts back.
    const facilitiesDone = STATION_MODULES.every((m) => lvl(m.key) >= m.maxLevel);
    if (storyDone && (facilitiesDone || state.credits > 300_000)) reclaim(state, plan);
  }
  runChain(state, plan, partsWanted);

  // Room to store what the bigger purchases cost.
  if (RESOURCES.some((r) => (plan.need[r] ?? 0) > storageCap(state))) ensureStation(state, plan, 'warehouse', lvl('warehouse') + 1);

  /* ---------------------------------------------------------- everyone else */
  for (const ship of state.ships) {
    if (plan.busy.has(ship.id) || ship.job.kind === 'engaged' || ship.job.kind === 'travelling') continue;
    if (HULL_BY_ID[ship.hull]?.role === 'mining' && mine(state, plan, ship)) continue;
    if (options.storyOnly) continue;
    if (holdUsed(ship) > 0 && ship.node === home(state) && idle(ship)) send(state, plan, { type: 'unload', shipId: ship.id });
    work(state, plan, ship);
  }

  // Sell whatever is not earmarked when credits are the shortfall.
  if ((plan.need.credits ?? 0) > state.credits) {
    for (const r of RESOURCES) {
      const spare = state.stock[r] - (plan.need[r] ?? 0) - (plan.delivering === r ? 100_000 : 0);
      if (spare > 0) send(state, plan, { type: 'sell', resource: r, amount: spare });
    }
  }
}

/** A single number that only goes up when the outfit has achieved something. */
export function progressScore(state: GameState): number {
  let score = 0;
  for (const m of MISSIONS) if (state.missions[m.id]?.phase === 'completed') score += 1;
  for (const m of Object.values(state.station.modules)) score += m.level;
  for (const n of Object.values(state.nodes)) score += (n.discovered ? 1 : 0) + (n.surveyed ? 1 : 0);
  for (const w of Object.values(state.wrecks)) score += w === 'restored' ? 3 : w === 'hidden' ? 0 : 1;
  score += state.flags.filter((f) => f.startsWith('hull:') || f.startsWith('cleared:') || f.startsWith('visited:')).length;
  score += state.ships.length;
  for (const s of state.ships) score += s.level;
  for (const a of Object.values(state.activities)) score += a.done;
  for (const r of Object.values(state.reclamation ?? {})) score += r.stage * 5;
  return score;
}
