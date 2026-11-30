import {
  ACTIVITIES_BY_NODE,
  ACTIVITY_BY_ID,
  CHOICE_BY_ID,
  CONTENT_VERSION,
  DRONE_INTERVAL_SECONDS,
  INCURSION_FORCES,
  INCURSION_GAP_MINUTES,
  INCURSION_HOLD_HOURS,
  QUIETUS_CLOSE,
  QUIETUS_STANDING,
  RECLAMATION_BY_NODE,
  RECLAMATION_SITES,
  REFINE_INPUT,
  REFINE_OUTPUT,
  RESEARCH_COST,
  RESEARCH_WEIGHT,
  HULL_BY_ID,
  MISSIONS,
  MISSION_BY_ID,
  MODULES,
  MODULE_BY_ID,
  NODES,
  NODE_BY_ID,
  RESOURCE_PRICES,
  STARTING_HOSTILES,
  STARTING_HULL_UNLOCKS,
  STARTING_STATION_LEVELS,
  STATION_MODULES,
  STATION_MODULE_BY_KEY,
  WRECKS,
  WRECK_BY_ID, STORE_ITEM_BY_ID, SCRIP_PACK_BY_ID, OFFER_BY_ID, LOGIN_CALENDAR } from '../content';
import type { MissionDef } from '../content/types';
import { balanceOf, canAfford, post, spend, stationPower, storageCap } from './ledger';
import { rollChance, rollInt } from './rng';
import {
  MINE_INTERVAL_SECONDS,
  activityBlockers,
  buildSeconds,
  cleanFleetName,
  fleetById,
  fleetIds,
  fleetLeadAt,
  fleetOf,
  fleetShips,
  spreadPoint,
  FLEET_NAME_MAX,
  MAX_FLEETS,
  buyBlockers,
  buyCost,
  incursionSites,
  incursionStrength,
  nextReclaimStage,
  reclaimBlockers,
  reclaimedStage,
  ENGAGEMENT_ROUND_SECONDS,
  WITHDRAW_HULL_PCT,
  fabricationBlockers,
  fitBlockers,
  fleetStrength,
  hostileAt,
  hullBlockers,
  holdFree,
  holdUsed,
  miningYield,
  missionPrereqMet,
  nodeYieldResource,
  objectiveTarget,
  repairCost,
  restoreBlockers,
  restoreCost,
  restoreParts,
  restoreSeconds,
  combatMods,
  droneBlockers,
  droneYield,
  leadTaken,
  partsBlockers,
  partsCost,
  partsSeconds,
  refineBlockers,
  refineSeconds,
  roundDealt,
  roundIncoming,
  FORMATION_DEFS,
  repairDockLevel,
  researchBlockers,
  researchPool,
  shipLevel,
  shipStats,
  stationUpgradeBlockers,
  stationUpgradeSeconds,
  surveySeconds,
  travelSeconds,
  trustCount,
  SPACE,
  inBounds,
  nodePoint,
  pointDistance,
  shipPoint,
} from './rules';
import type {
  Command,
  FactionId,
  FleetOrder,
  FleetState,
  GameState,
  Job,
  Point,
  ResourceId,
  ShipInstance,
  SimEvent,
  SlotId,
  StepResult,
  TransferKind, Waypoint, BattleReport } from './types';
import { FORMATIONS, REFINED, RESOURCES } from './types';

/**
 * The engine mutates state in place and bumps `revision`.
 *
 * Immutability is deliberately not used here: determinism is a property of
 * the command stream, not of object identity, and in-place mutation keeps the
 * per-frame `advance` call allocation-free. The UI treats state as read-only
 * and re-reads it when `revision` changes. Every mutation path runs through
 * `dispatch` or `advance`; nothing else may write canonical fields.
 */

const SCHEMA = 14;

const SHIP_NAMES = [
  'Quiet Account',
  'Longhand',
  'Fair Copy',
  'Marginalia',
  'Second Reading',
  'Clerical Error',
  'Standing Order',
  'Addendum',
  'Errata',
  'Receipt in Full',
  'Postscript',
  'Fine Print',
] as const;

function nextShipName(state: GameState): string {
  const used = new Set(state.ships.map((s) => s.name));
  for (const name of SHIP_NAMES) if (!used.has(name)) return name;
  return `Hull ${state.nextId}`;
}

function log(state: GameState, text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
  state.log.unshift({ at: state.time, text, tone });
  if (state.log.length > 120) state.log.length = 120;
}

function schedule(state: GameState, job: Omit<Job, 'id'>): number {
  const id = state.nextId++;
  state.jobs.push({ ...job, id });
  state.jobs.sort((a, b) => a.dueAt - b.dueAt || a.id - b.id);
  return id;
}

function dropJobsForShip(state: GameState, shipId: number): void {
  state.jobs = state.jobs.filter((j) => j.shipId !== shipId);
}

function addStanding(state: GameState, faction: FactionId, delta: number): void {
  state.reputation[faction] = Math.max(-100, Math.min(100, state.reputation[faction] + delta));
}

/** Book the next incursion, one to two campaign hours out, from the seeded dice. */
function scheduleIncursion(state: GameState): void {
  const [lo, hi] = INCURSION_GAP_MINUTES;
  const gap = rollInt(state.seed, state.rngCursor, lo, hi);
  state.rngCursor = gap.cursor;
  schedule(state, { kind: 'incursion', dueAt: state.time + gap.value * 60 });
}

/**
 * Send a ship to a node, or to `toAt` in open space when `to` is SPACE. A ship
 * already under way, or holding in open space, leaves from where it is now.
 */
function depart(state: GameState, ship: ShipInstance, to: string, toAt?: Point): SimEvent[] {
  const fromAt = shipPoint(ship, state.time);
  const from = ship.job.kind === 'travelling' || ship.node === SPACE ? SPACE : ship.node;
  dropJobsForShip(state, ship.id);
  const arrivesAt = state.time + travelSeconds(ship, fromAt, toAt ?? nodePoint(to));
  ship.node = from;
  if (from === SPACE) ship.at = fromAt;
  else delete ship.at;
  ship.job = {
    kind: 'travelling',
    from,
    to,
    departedAt: state.time,
    arrivesAt,
    ...(from === SPACE ? { fromAt } : {}),
    ...(toAt ? { toAt } : {}),
  };
  schedule(state, { kind: 'arrive', dueAt: arrivesAt, shipId: ship.id, node: to });
  log(state, to === SPACE ? `${ship.name} sets course into open space.` : `${ship.name} departs for ${NODE_BY_ID[to]?.name ?? to}.`);
  return [{ type: 'ship_departed', shipId: ship.id, from, to, arrivesAt }];
}

/** Most battle reports a campaign keeps. */
export const REPORTS_KEPT = 40;

function addReport(state: GameState, r: Omit<BattleReport, 'id'>): void {
  const id = (state.reports.at(-1)?.id ?? 0) + 1;
  state.reports.push({ id, ...r });
  if (state.reports.length > REPORTS_KEPT) state.reports.splice(0, state.reports.length - REPORTS_KEPT);
}

/** Timed jobs an ally may help along: building and making things at Tallow. */
export const HELPABLE_JOBS: ReadonlySet<Job['kind']> = new Set(['station_upgrade', 'ship_built', 'refine_done', 'parts_done', 'wreck_restored']);

/** A short name for a timed job, for logs and help requests. */
export function jobLabel(_state: GameState, job: Job): string {
  switch (job.kind) {
    case 'station_upgrade':
      return `the ${STATION_MODULE_BY_KEY[job.moduleKey ?? '']?.name ?? 'facility'} upgrade`;
    case 'ship_built':
      return `the ${HULL_BY_ID[job.hullId ?? '']?.className ?? 'hull'} on the slip`;
    case 'refine_done':
      return `refining ${job.refined ?? 'stock'}`;
    case 'parts_done':
      return 'the hull components';
    case 'wreck_restored':
      return `restoring ${WRECK_BY_ID[job.wreckId ?? '']?.name ?? 'a wreck'}`;
    default:
      return 'the job';
  }
}

function findShip(state: GameState, id: number): ShipInstance | undefined {
  return state.ships.find((s) => s.id === id);
}

function reject(code: string, message: string): StepResult['events'] {
  return [{ type: 'rejected', code, message }];
}

/* -------------------------------------------------------------- migration */

export const CURRENT_SCHEMA = SCHEMA;

/**
 * Bring a saved campaign up to the current schema, in place. Returns false
 * when the save is from rules this build cannot read, in which case the
 * caller must not use it.
 *
 * 13 -> 14: the store (scrip and service tokens on the ledger, cosmetics, offers, login calendar).
 * 12 -> 13: battle reports (`reports`, empty to start).
 * 11 -> 12: queued waypoints (an optional field on ships). Nothing to convert.
 * 10 -> 11: mining runs (an optional field on ships). Nothing to convert.
 * 9 -> 10: named fleets.
 * 8 -> 9: shelf reclamation, incursions, buying stock, level 5 facilities.
 * 7 -> 8: ships may hold in open space.
 * 6 -> 7: refined materials, the Fabricator, hull components on the ledger,
 * and a doctrine for each hostile force.
 */
export function migrate(state: GameState): boolean {
  if (state.schema === SCHEMA) {
    state.contentVersion = CONTENT_VERSION;
    return true;
  }
  if (state.schema === 6) migrate6to7(state);
  // 7 -> 8: ships may hold in open space (`at`, SPACE). Nothing to convert.
  if (state.schema === 7) state.schema = 8;
  if (state.schema === 8) migrate8to9(state);
  if (state.schema === 9) migrate9to10(state);
  if (state.schema === 10) state.schema = 11;
  if (state.schema === 11) state.schema = 12;
  if (state.schema === 12) {
    state.reports ??= [];
    state.schema = 13;
  }
  if (state.schema === 13) {
    state.scrip ??= 0;
    state.tokens ??= 0;
    state.cosmetics ??= [];
    state.equipped ??= {};
    state.offers ??= [];
    state.login ??= { days: 0, last: '' };
    state.schema = 14;
  }
  if (state.schema !== SCHEMA) return false;
  state.contentVersion = CONTENT_VERSION;
  return true;
}

function migrate9to10(state: GameState): void {
  state.fleets ??= {};
  pruneFleets(state);
  state.schema = 10;
}

function migrate8to9(state: GameState): void {
  state.reclamation ??= {};
  for (const site of RECLAMATION_SITES) state.reclamation[site.node] ??= { stage: 0, job: null };
  // A campaign already past chapter one starts getting incursions from now.
  if (state.flags.includes('chapter_1_complete') && !state.jobs.some((j) => j.kind === 'incursion')) {
    scheduleIncursion(state);
  }
  state.schema = 9;
}

function migrate6to7(state: GameState): void {
  state.refined = { plating: 0, ceramic: 0, reagent: 0 };
  state.station.modules['fabricator'] ??= { level: STARTING_STATION_LEVELS['fabricator'] ?? 1, upgradingJob: null };
  // Components crafted under the old rules never touched the ledger. Book them
  // now so the conservation invariant holds for the migrated save.
  const held = Number.isInteger(state.parts) && state.parts > 0 ? state.parts : 0;
  state.parts = 0;
  if (held > 0) post(state, 'parts', held, 'migration');
  for (const [node, force] of Object.entries(state.hostiles)) {
    const known =
      STARTING_HOSTILES[node]?.name === force.name
        ? STARTING_HOSTILES[node]
        : MISSIONS.flatMap((m) => m.spawns ?? []).find((s) => s.node === node && s.name === force.name);
    if (known?.doctrine) force.doctrine = known.doctrine;
  }
  state.schema = 7;
}

/* ------------------------------------------------------------ new campaign */

export function createGame(seed = 20261128): GameState {
  const state: GameState = {
    schema: SCHEMA,
    contentVersion: CONTENT_VERSION,
    seed,
    time: 0,
    rngCursor: 0,
    revision: 0,
    nextId: 1,
    nextLedgerSeq: 1,
    credits: 0,
    stock: { alloy: 0, silicate: 0, volatile: 0 },
    ledger: [],
    ships: [],
    station: {
      node: 'tallow',
      modules: Object.fromEntries(
        STATION_MODULES.map((m) => [
          m.key,
          { level: STARTING_STATION_LEVELS[m.key] ?? 0, upgradingJob: null },
        ]),
      ),
    },
    nodes: Object.fromEntries(
      NODES.map((n) => [
        n.id,
        {
          discovered: n.discoveredAtStart,
          surveyed: false,
          deposit: { ...(n.deposit ?? {}) },
        },
      ]),
    ),
    missions: Object.fromEntries(MISSIONS.map((m) => [m.id, { phase: 'locked', progress: {} }])),
    inventory: {},
    jobs: [],
    flags: STARTING_HULL_UNLOCKS.map((h) => `hull:${h}`),
    reputation: { covenant: 0, syndics: 0, verdance: 0 },
    log: [],
    hostiles: Object.fromEntries(
      Object.entries(STARTING_HOSTILES).map(([node, h]) => [node, { ...h }]),
    ),
    activities: {},
    choices: {},
    wrecks: Object.fromEntries(WRECKS.map((w) => [w.id, 'hidden'])),
    refined: { plating: 0, ceramic: 0, reagent: 0 },
    parts: 0,
    research: 0,
    drones: [],
    reclamation: Object.fromEntries(RECLAMATION_SITES.map((s) => [s.node, { stage: 0, job: null }])),
    fleets: {},
    reports: [],
    scrip: 0,
    tokens: 0,
    cosmetics: [],
    equipped: {},
    offers: [],
    login: { days: 0, last: '' },
  };

  // Starting grant, posted through the ledger so the conservation invariant
  // holds from the very first entry rather than from the first transaction.
  post(state, 'credits', 3200, 'licence_grant');
  post(state, 'alloy', 240, 'licence_grant');
  post(state, 'silicate', 90, 'licence_grant');
  post(state, 'volatile', 60, 'licence_grant');

  state.inventory['MOD-ENG-1'] = 1;
  state.inventory['MOD-SNS-1'] = 1;
  state.inventory['MOD-UTL-1'] = 1;

  state.ships.push(makeShip(state, 'HULL-TERN'));
  state.ships.push(makeShip(state, 'HULL-MATTOCK'));

  // A handful of jobs are posted on the board from the first day.
  discover(state, 'tallow', 6);
  discover(state, 'gap', 2);
  discover(state, 'vlow', 2);
  for (const node of ['tallow']) state.flags.push(`visited:${node}`);

  refreshMissionAvailability(state);
  log(
    state,
    'Reclamation licence issued. Tallow Station slip three is yours. Verdance has work waiting.',
    'good',
  );
  return state;
}

function makeShip(state: GameState, hullId: string): ShipInstance {
  const hull = HULL_BY_ID[hullId];
  if (!hull) throw new Error(`unknown hull ${hullId}`);
  const ship: ShipInstance = {
    id: state.nextId++,
    hull: hullId,
    name: '',
    level: 1,
    xp: 0,
    hp: hull.base.maxHp,
    equip: {},
    node: state.station.node,
    job: { kind: 'idle' },
    hold: {},
  };
  ship.name = nextShipName({ ...state, ships: [...state.ships, ship] });
  return ship;
}

/** Mark every hidden wreck at a site as located. */
function revealWrecks(state: GameState, node: string): SimEvent[] {
  const events: SimEvent[] = [];
  for (const wreck of WRECKS) {
    if (wreck.node !== node || state.wrecks[wreck.id] !== 'hidden') continue;
    state.wrecks[wreck.id] = 'found';
    const hull = HULL_BY_ID[wreck.hull];
    log(state, `Wreck located at ${NODE_BY_ID[node]?.name ?? node}: ${wreck.name}, ${hull?.className ?? 'unknown hull'}.`, 'good');
    events.push({ type: 'wreck_found', wreckId: wreck.id, node });
  }
  return events;
}

/* ----------------------------------------------------------- activities */

/** Reveal up to `count` undiscovered activities at a location, lowest tier first. */
function discover(state: GameState, node: string, count: number): string[] {
  const found: string[] = [];
  for (const def of ACTIVITIES_BY_NODE[node] ?? []) {
    if (found.length >= count) break;
    if (state.activities[def.id]) continue;
    state.activities[def.id] = { readyAt: 0, done: 0 };
    found.push(def.id);
  }
  return found;
}

function discoverEvent(state: GameState, node: string, count: number): SimEvent[] {
  const ids = discover(state, node, count);
  if (ids.length === 0) return [];
  log(
    state,
    `${ids.length} new ${ids.length === 1 ? 'activity' : 'activities'} found at ${NODE_BY_ID[node]?.name ?? node}.`,
    'info',
  );
  return [{ type: 'activities_discovered', ids, node }];
}

function checkLevel(state: GameState, ship: ShipInstance): void {
  const level = shipLevel(ship.xp);
  if (level > ship.level) {
    ship.level = level;
    ship.hp = Math.min(shipStats(ship).maxHp, ship.hp + 40);
    log(state, `${ship.name} promoted to level ${level}.`, 'good');
  }
}

/* ------------------------------------------------------------- missions */

function refreshMissionAvailability(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  for (const def of MISSIONS) {
    const live = state.missions[def.id];
    if (!live || live.phase !== 'locked') continue;
    if (missionPrereqMet(state, def)) {
      live.phase = 'available';
      log(state, `New contract available: ${def.name}.`, 'info');
    }
  }
  return events;
}

/** Index of the objective currently in play. Objectives resolve in order. */
function activeObjective(state: GameState, def: MissionDef): number {
  const live = state.missions[def.id];
  if (!live) return -1;
  for (let i = 0; i < def.objectives.length; i += 1) {
    if ((live.progress[i] ?? 0) < objectiveTarget(def, i)) return i;
  }
  return -1;
}

type ObjectiveSignal =
  | { kind: 'travel'; node: string }
  | { kind: 'survey'; node: string }
  | { kind: 'engage'; node: string }
  | { kind: 'deliver'; resource: ResourceId; amount: number }
  | { kind: 'station'; moduleKey: string; level: number };

/**
 * Feed a world event to every active mission. Only the current objective of
 * each mission can advance, which is what lets a mission say "go there, then
 * come back here" without the return leg completing itself on acceptance.
 */
function signal(state: GameState, sig: ObjectiveSignal): SimEvent[] {
  const events: SimEvent[] = [];
  for (const def of MISSIONS) {
    const live = state.missions[def.id];
    if (!live || live.phase !== 'active') continue;
    const index = activeObjective(state, def);
    if (index < 0) continue;
    const obj = def.objectives[index];
    if (!obj || obj.kind !== sig.kind) continue;

    let add = 0;
    if (obj.kind === 'travel' && sig.kind === 'travel' && obj.node === sig.node) add = 1;
    else if (obj.kind === 'survey' && sig.kind === 'survey' && obj.node === sig.node) add = 1;
    else if (obj.kind === 'engage' && sig.kind === 'engage' && obj.node === sig.node) add = 1;
    else if (obj.kind === 'deliver' && sig.kind === 'deliver' && obj.resource === sig.resource) {
      add = sig.amount;
    } else if (
      obj.kind === 'station' &&
      sig.kind === 'station' &&
      obj.moduleKey === sig.moduleKey &&
      sig.level >= obj.level
    ) {
      add = 1;
    }
    if (add <= 0) continue;

    const target = objectiveTarget(def, index);
    live.progress[index] = Math.min(target, (live.progress[index] ?? 0) + add);
    if ((live.progress[index] ?? 0) >= target) {
      events.push({ type: 'objective_complete', missionId: def.id, index });
    }
  }
  events.push(...reconcile(state));
  return events;
}

/**
 * Credit any current objective that the world already satisfies, then mark
 * missions whose objectives are all met.
 *
 * This closes a whole class of softlock. Objectives resolve in order, so a
 * one-shot fact (a site surveyed, a picket cleared, a facility built) can
 * become true before its objective is the current one. Without reconciliation
 * the event would be missed and could never fire again. Durable world facts
 * are therefore checked directly rather than trusted to arrive as events.
 */
function reconcile(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  for (const def of MISSIONS) {
    const live = state.missions[def.id];
    if (!live || live.phase !== 'active') continue;

    for (;;) {
      const index = activeObjective(state, def);
      if (index < 0) break;
      const obj = def.objectives[index];
      if (!obj) break;
      let satisfied = false;
      if (obj.kind === 'station') {
        satisfied = (state.station.modules[obj.moduleKey]?.level ?? 0) >= obj.level;
      } else if (obj.kind === 'survey') {
        satisfied = state.nodes[obj.node]?.surveyed === true;
      } else if (obj.kind === 'engage') {
        satisfied = state.flags.includes(`cleared:${obj.node}`) && !hostileAt(state, obj.node);
      } else if (obj.kind === 'decide') {
        satisfied = state.choices[obj.choiceId] !== undefined;
      } else if (obj.kind === 'travel' && obj.node !== state.station.node) {
        // A ship already on station at a remote site counts as having gone
        // there. Without this, a ship left parked at the destination by an
        // earlier contract would never produce the arrival the objective is
        // waiting for. Returns to the home anchorage still need a real
        // arrival, or "bring it back" would complete the moment it was asked.
        satisfied = state.ships.some((s) => s.node === obj.node && s.job.kind !== 'travelling');
      }
      if (!satisfied) break;
      live.progress[index] = objectiveTarget(def, index);
      events.push({ type: 'objective_complete', missionId: def.id, index });
    }

    if (activeObjective(state, def) < 0) {
      live.phase = 'objectives_complete';
      events.push({ type: 'mission_objectives_complete', missionId: def.id });
      log(state, `${def.name}: all objectives complete. Report in to claim.`, 'good');
    }
  }
  return events;
}

function grantRewards(state: GameState, def: MissionDef): SimEvent[] {
  const events: SimEvent[] = [];
  const r = def.rewards;
  if (r.credits) post(state, 'credits', r.credits, `mission:${def.id}`);
  for (const res of RESOURCES) {
    const amount = r[res] ?? 0;
    if (amount) post(state, res, amount, `mission:${def.id}`);
  }
  for (const moduleId of r.modules ?? []) {
    state.inventory[moduleId] = (state.inventory[moduleId] ?? 0) + 1;
    const name = MODULE_BY_ID[moduleId]?.name ?? moduleId;
    log(state, `Recovered component: ${name}.`, 'good');
  }
  for (const hullId of r.hulls ?? []) {
    const flag = `hull:${hullId}`;
    if (!state.flags.includes(flag)) {
      state.flags.push(flag);
      log(state, `Blueprint acquired: ${HULL_BY_ID[hullId]?.className ?? hullId}.`, 'good');
    }
  }
  for (const node of r.discovers ?? []) {
    const live = state.nodes[node];
    if (live && !live.discovered) {
      live.discovered = true;
      events.push({ type: 'node_discovered', node });
      log(state, `Chart updated: ${NODE_BY_ID[node]?.name ?? node}.`, 'good');
    }
  }
  for (const flag of r.flags ?? []) {
    if (state.flags.includes(flag)) continue;
    state.flags.push(flag);
    // Chapter one settled: the Shelf starts sending trouble of its own.
    if (flag === 'chapter_1_complete') {
      scheduleIncursion(state);
      log(state, 'Word of the Needle gets round. Expect uninvited company at the belts and outposts from now on.', 'warn');
    }
  }
  for (const [faction, delta] of Object.entries(r.reputation ?? {})) {
    if (typeof delta !== 'number') continue;
    const key = faction as keyof GameState['reputation'];
    state.reputation[key] = Math.max(-100, Math.min(100, state.reputation[key] + delta));
  }

  // Mission experience goes to the whole fleet; it is the outfit that learns.
  for (const ship of state.ships) {
    ship.xp += def.type === 'main' ? 60 : 35;
    checkLevel(state, ship);
  }

  // Settling a contract gets you talked about: new work turns up everywhere
  // you are known.
  for (const node of NODES) {
    if (state.nodes[node.id]?.discovered) events.push(...discoverEvent(state, node.id, 1));
  }
  return events;
}

/* ----------------------------------------------------------------- fleets */

/**
 * Drop ships that no longer exist from every fleet, move a flagship that has
 * gone onto the first remaining member, and disband fleets left empty. Runs
 * after every accepted order, so a fleet can never name a ship that is gone.
 */
function pruneFleets(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  const alive = new Set(state.ships.map((s) => s.id));
  for (const id of fleetIds(state)) {
    const fleet = fleetById(state, id);
    if (!fleet) continue;
    fleet.ships = fleet.ships.filter((s) => alive.has(s)).sort((a, b) => a - b);
    if (fleet.ships.length === 0) {
      delete state.fleets[String(id)];
      log(state, `${fleet.name} has no ships left and is struck from the register.`, 'info');
      events.push({ type: 'fleet_changed', fleetId: id, change: 'disbanded' });
      continue;
    }
    if (fleet.flagship === null || !fleet.ships.includes(fleet.flagship)) fleet.flagship = fleet.ships[0] ?? null;
  }
  return events;
}

/** Take a ship out of whatever fleet holds it. Returns the events of any disbanding that follows. */
function leaveFleet(state: GameState, shipId: number): SimEvent[] {
  const home = fleetOf(state, shipId);
  if (!home) return [];
  home.fleet.ships = home.fleet.ships.filter((s) => s !== shipId);
  const events: SimEvent[] = [{ type: 'fleet_changed', fleetId: home.id, change: 'removed', shipId }];
  if (home.fleet.ships.length === 0) {
    delete state.fleets[String(home.id)];
    log(state, `${home.fleet.name} has no ships left and is struck from the register.`, 'info');
    events.push({ type: 'fleet_changed', fleetId: home.id, change: 'disbanded' });
  } else if (home.fleet.flagship === shipId) {
    home.fleet.flagship = home.fleet.ships[0] ?? null;
    events.push({ type: 'fleet_changed', fleetId: home.id, change: 'flagship', ...(home.fleet.flagship !== null ? { shipId: home.fleet.flagship } : {}) });
  }
  return events;
}

/**
 * Run a per-ship order for each member of a fleet. Members the order does not
 * apply to are skipped rather than failing the whole fleet: their refusals are
 * dropped, and the fleet order is refused only when no member took it, so an
 * accepted fleet order always changed something and a refused one never did.
 */
function fleetOrder(
  state: GameState,
  fleetId: number,
  fleet: FleetState,
  order: FleetOrder,
  orders: (ship: ShipInstance, index: number) => Command | null,
): SimEvent[] {
  const members = fleetShips(state, fleet);
  const events: SimEvent[] = [];
  let sent = 0;
  let skipped = 0;
  let lastRefusal = '';
  members.forEach((ship, index) => {
    const cmd = orders(ship, index);
    if (!cmd) {
      skipped += 1;
      return;
    }
    const result = apply(state, cmd);
    const refused = result.find((e) => e.type === 'rejected');
    if (refused) {
      skipped += 1;
      if (refused.type === 'rejected') lastRefusal = refused.message;
      return;
    }
    sent += 1;
    events.push(...result);
  });
  if (sent === 0) return reject('fleet_idle', lastRefusal || `No ship in ${fleet.name} can take that order right now.`);
  events.unshift({ type: 'fleet_ordered', fleetId, order, sent, skipped });
  return events;
}

/* -------------------------------------------------------------- transfers */

const TRANSFER_LABEL: Record<TransferKind, string> = {
  credits: 'credits',
  alloy: 'alloy',
  silicate: 'silicate',
  volatile: 'volatile',
  plating: 'plating',
  ceramic: 'ceramic',
  reagent: 'reagent',
  parts: 'hull components',
  module: 'module',
  token: 'service tokens',
};

/**
 * Move goods between this campaign and the shared world. The server issues
 * these on behalf of alliances and the market; a client cannot. Each one is
 * double-entered: the real account and the `transfer` contra account move by
 * the same amount in opposite directions, so the sum of `transfer` over every
 * campaign plus whatever the shared world holds is always zero. Nothing is
 * ever truncated: stock that would not fit in the warehouse is refused whole,
 * so the sender's side can be rolled back instead of losing goods to overflow.
 */
function transfer(state: GameState, cmd: Extract<Command, { type: 'transfer_in' | 'transfer_out' }>): SimEvent[] {
  const incoming = cmd.type === 'transfer_in';
  const amount = cmd.amount;
  if (!Number.isInteger(amount) || amount <= 0) return reject('bad_amount', 'Transfer quantity must be a positive whole number.');
  const sign = incoming ? 1 : -1;
  const direction = incoming ? 'in' : 'out';

  if (cmd.kind === 'module') {
    const id = cmd.id ?? '';
    const def = MODULE_BY_ID[id];
    if (!def) return reject('unknown_module', 'No such component.');
    const held = state.inventory[id] ?? 0;
    if (!incoming && held < amount) return reject('insufficient_stock', 'Not that many in station inventory.');
    const left = held + sign * amount;
    if (left === 0) delete state.inventory[id];
    else state.inventory[id] = left;
    post(state, 'transfer', -sign * amount, `transfer_${direction}:module:${id}`);
    log(state, `${amount} ${def.name} transferred ${direction}.`, 'info');
    return [{ type: 'transferred', direction, kind: 'module', id, amount }];
  }

  if (cmd.id !== undefined) return reject('bad_transfer', 'Only modules carry an id.');
  const account = cmd.kind;
  if (!incoming && balanceOf(state, account) < amount) {
    return reject('insufficient_stock', `Not that much ${TRANSFER_LABEL[cmd.kind]} to send.`);
  }
  if (incoming && RESOURCES.includes(account as ResourceId)) {
    const room = storageCap(state) - state.stock[account as ResourceId];
    if (amount > room) return reject('storage_full', `The warehouse has room for ${Math.max(0, room)} more ${TRANSFER_LABEL[cmd.kind]}.`);
  }
  const reason = `transfer_${direction}:${cmd.kind}`;
  post(state, account, sign * amount, reason);
  post(state, 'transfer', -sign * amount, reason);
  log(state, `${amount} ${TRANSFER_LABEL[cmd.kind]} transferred ${direction}.`, 'info');
  return [{ type: 'transferred', direction, kind: cmd.kind, amount }];
}

/* ------------------------------------------------------------- dispatch */

export function dispatch(state: GameState, cmd: Command): SimEvent[] {
  const events = apply(state, cmd);
  if (!events.some((e) => e.type === 'rejected')) {
    state.revision += 1;
    events.push(...pruneFleets(state));
    events.push(...refreshMissionAvailability(state));
  }
  return events;
}

/** Orders that take a ship off its mining run when they succeed. */
const ENDS_RUN: ReadonlySet<Command['type']> = new Set([
  'queue_travel',
  'queue_move',
  'set_run',
  'order_travel',
  'order_move',
  'assign_mining',
  'order_survey',
  'order_engage',
  'recall',
  'start_activity',
  'recover_wreck',
]);

/** Most waypoints a ship will hold. */
export const QUEUE_MAX = 8;

function apply(state: GameState, cmd: Command): SimEvent[] {
  // A direct order replaces any queued course; queuing adds to it.
  const ship = ENDS_RUN.has(cmd.type) && 'shipId' in cmd ? findShip(state, cmd.shipId) : undefined;
  const queued = ship?.queue;
  if (ship && cmd.type !== 'queue_travel' && cmd.type !== 'queue_move') delete ship.queue;
  const events = applyOrder(state, cmd);
  const refused = events.some((e) => e.type === 'rejected');
  if (ship && refused && queued) ship.queue = queued;
  if (ship && !refused && ship.run && cmd.type !== 'set_run') {
    delete ship.run;
    log(state, `${ship.name} leaves its mining run for direct orders.`);
  }
  return events;
}

/** Fly the next queued leg, if there is one. */
function nextWaypoint(state: GameState, ship: ShipInstance): SimEvent[] {
  const next = ship.queue?.shift();
  if (ship.queue && ship.queue.length === 0) delete ship.queue;
  if (!next) return [];
  if ('to' in next) {
    if (next.to === ship.node) return nextWaypoint(state, ship);
    return depart(state, ship, next.to);
  }
  return depart(state, ship, SPACE, next.at);
}

/** Queue a leg, or fly it now when the ship is not under way. */
function queueLeg(state: GameState, ship: ShipInstance, leg: Waypoint): SimEvent[] {
  if (ship.job.kind !== 'travelling') {
    if ('to' in leg) return depart(state, ship, leg.to);
    return depart(state, ship, SPACE, leg.at);
  }
  ship.queue = [...(ship.queue ?? []), leg];
  log(state, `${ship.name} adds ${'to' in leg ? (NODE_BY_ID[leg.to]?.name ?? leg.to) : 'a point in open space'} to its course.`);
  return [];
}

/** Begin extraction at the site the ship is on. The caller has checked it can. */
function startMining(state: GameState, ship: ShipInstance, node: string): void {
  dropJobsForShip(state, ship.id);
  const nextYieldAt = state.time + MINE_INTERVAL_SECONDS;
  ship.job = { kind: 'mining', node, nextYieldAt };
  schedule(state, { kind: 'mine_yield', dueAt: nextYieldAt, shipId: ship.id, node });
  log(state, `${ship.name} begins extraction at ${NODE_BY_ID[node]?.name ?? node}.`);
}

/** Put a docked ship's hold into the warehouse. */
function unloadHold(state: GameState, ship: ShipInstance): SimEvent[] {
  const amounts: Partial<Record<ResourceId, number>> = {};
  const events: SimEvent[] = [];
  for (const r of RESOURCES) {
    const amount = ship.hold[r] ?? 0;
    if (amount <= 0) continue;
    const applied = post(state, r, amount, `unload:${ship.id}`);
    ship.hold[r] = 0;
    amounts[r] = applied;
    if (applied < amount) {
      log(state, `Warehouse full: ${amount - applied} ${r} vented on arrival.`, 'bad');
    }
    events.push(...signal(state, { kind: 'deliver', resource: r, amount: applied }));
  }
  events.unshift({ type: 'hold_unloaded', shipId: ship.id, amounts });
  log(state, `${ship.name} discharges cargo at Tallow.`, 'good');
  return events;
}

/** Why a mining run cannot go on at `node` right now, or null if it can. */
function runBlocked(state: GameState, node: string): string | null {
  if (!nodeYieldResource(state, node)) return 'the site is worked out';
  if (hostileAt(state, node)) return 'hostiles hold the site';
  return null;
}

function endRun(state: GameState, ship: ShipInstance, why: string): void {
  if (!ship.run) return;
  log(state, `${ship.name} ends its mining run at ${NODE_BY_ID[ship.run.node]?.name ?? ship.run.node}: ${why}.`, 'warn');
  delete ship.run;
}

/** The next leg of a mining run from wherever the ship now is. */
function continueRun(state: GameState, ship: ShipInstance): SimEvent[] {
  const run = ship.run;
  if (!run) return [];
  const events: SimEvent[] = [];
  const home = state.station.node;
  if (ship.node === home && ship.job.kind !== 'travelling' && holdUsed(ship) > 0) events.push(...unloadHold(state, ship));
  const blocked = runBlocked(state, run.node);
  if (blocked) {
    endRun(state, ship, blocked);
    // Cargo still aboard goes home rather than waiting at the site.
    if (holdUsed(ship) > 0 && ship.node !== home) events.push(...depart(state, ship, home));
    return events;
  }
  if (holdFree(ship) <= 0) {
    if (ship.node !== home) events.push(...depart(state, ship, home));
    return events;
  }
  if (ship.node === run.node && ship.job.kind !== 'travelling') {
    startMining(state, ship, run.node);
    return events;
  }
  events.push(...depart(state, ship, run.node));
  return events;
}

function applyOrder(state: GameState, cmd: Command): SimEvent[] {
  switch (cmd.type) {
    case 'order_travel': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'engaged') {
        return reject('ship_busy', 'Cannot break off a committed engagement.');
      }
      if (!NODE_BY_ID[cmd.to]) return reject('no_node', 'No such location.');
      if (!state.nodes[cmd.to]?.discovered) return reject('undiscovered', 'Location not on your charts.');
      if (ship.node === cmd.to && ship.job.kind !== 'travelling') {
        return reject('already_there', 'Ship is already on station there.');
      }
      return depart(state, ship, cmd.to);
    }

    case 'order_move': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'engaged') {
        return reject('ship_busy', 'Cannot break off a committed engagement.');
      }
      const target = { x: cmd.x, y: cmd.y, z: cmd.z };
      if (!inBounds(target)) return reject('out_of_bounds', 'That point is beyond the charted Shelf.');
      const here = shipPoint(ship, state.time);
      if (pointDistance(here, target) === 0) {
        if (ship.job.kind !== 'travelling') return reject('already_there', 'Ship is already holding there.');
        // An order to where the ship already is: all stop.
        dropJobsForShip(state, ship.id);
        ship.node = SPACE;
        ship.at = here;
        ship.job = { kind: 'idle' };
        log(state, `${ship.name} comes to a stop.`);
        return [{ type: 'ship_arrived', shipId: ship.id, node: SPACE }];
      }
      return depart(state, ship, SPACE, target);
    }

    case 'assign_mining': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (shipStats(ship).mining <= 0) {
        return reject('cannot_mine', `${ship.name} has no extraction capability.`);
      }
      if (ship.node !== cmd.node || ship.job.kind === 'travelling') {
        return reject('not_on_station', 'Ship must be on station at the site.');
      }
      if (!nodeYieldResource(state, cmd.node)) {
        return reject('no_deposit', 'Nothing left to extract here.');
      }
      if (hostileAt(state, cmd.node)) {
        return reject('hostiles_present', 'Hostiles hold this site. Clear them before extracting.');
      }
      if (holdFree(ship) <= 0) return reject('hold_full', 'Hold is full. Unload first.');

      startMining(state, ship, cmd.node);
      return [];
    }

    case 'set_run': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (shipStats(ship).mining <= 0) return reject('cannot_mine', `${ship.name} has no extraction capability.`);
      if (ship.job.kind === 'engaged') return reject('ship_busy', 'Cannot break off a committed engagement.');
      if (!NODE_BY_ID[cmd.node]) return reject('no_node', 'No such location.');
      if (!state.nodes[cmd.node]?.discovered) return reject('undiscovered', 'Location not on your charts.');
      if (cmd.node === state.station.node) return reject('no_deposit', 'Nothing to extract at Tallow.');
      if (!nodeYieldResource(state, cmd.node)) return reject('no_deposit', 'Nothing left to extract there.');
      if (hostileAt(state, cmd.node)) return reject('hostiles_present', 'Hostiles hold that site. Clear them first.');
      ship.run = { node: cmd.node };
      log(state, `${ship.name} takes a standing order: mining run at ${NODE_BY_ID[cmd.node]?.name ?? cmd.node}.`, 'good');
      // Mining already at the site carries on; anything else starts the loop.
      if (ship.job.kind === 'mining' && ship.job.node === cmd.node) return [];
      return continueRun(state, ship);
    }

    case 'queue_travel': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'engaged') return reject('ship_busy', 'Cannot break off a committed engagement.');
      if (!NODE_BY_ID[cmd.to]) return reject('no_node', 'No such location.');
      if (!state.nodes[cmd.to]?.discovered) return reject('undiscovered', 'Location not on your charts.');
      if ((ship.queue?.length ?? 0) >= QUEUE_MAX) return reject('queue_full', `A course holds at most ${QUEUE_MAX} waypoints.`);
      const last = ship.queue?.at(-1) ?? (ship.job.kind === 'travelling' ? (ship.job.to === SPACE ? null : { to: ship.job.to }) : ship.node === SPACE ? null : { to: ship.node });
      if (last && 'to' in last && last.to === cmd.to) return reject('already_there', 'The course already ends there.');
      return queueLeg(state, ship, { to: cmd.to });
    }

    case 'queue_move': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'engaged') return reject('ship_busy', 'Cannot break off a committed engagement.');
      const at = { x: cmd.x, y: cmd.y, z: cmd.z };
      if (!inBounds(at)) return reject('out_of_bounds', 'That point is beyond the charted Shelf.');
      if ((ship.queue?.length ?? 0) >= QUEUE_MAX) return reject('queue_full', `A course holds at most ${QUEUE_MAX} waypoints.`);
      if (ship.job.kind !== 'travelling' && pointDistance(shipPoint(ship, state.time), at) === 0) return reject('already_there', 'Ship is already holding there.');
      return queueLeg(state, ship, { at });
    }

    case 'clear_queue': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (!ship.queue?.length) return reject('no_queue', `${ship.name} has no queued course.`);
      delete ship.queue;
      log(state, `${ship.name} drops its queued course and flies out the current leg.`);
      return [];
    }

    case 'clear_run': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (!ship.run) return reject('no_run', `${ship.name} has no standing order.`);
      delete ship.run;
      log(state, `${ship.name} will stop after this leg.`);
      return [];
    }

    case 'order_survey': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'travelling') return reject('ship_busy', 'Ship is under way.');
      const node = NODE_BY_ID[ship.node];
      if (!node?.surveyable) return reject('not_surveyable', 'Nothing here to survey.');
      if (node.kind === 'derelict' && (state.station.modules['surveylab']?.level ?? 0) < 1) {
        return reject('need_lab', 'Reading a derelict archive requires a Survey Lab at Tallow.');
      }
      if (state.nodes[ship.node]?.surveyed) {
        return reject('already_surveyed', 'Site already surveyed.');
      }
      if (hostileAt(state, ship.node)) {
        return reject('hostiles_present', 'Hostiles hold this site. Clear them before surveying.');
      }

      dropJobsForShip(state, ship.id);
      const completesAt = state.time + surveySeconds(state, ship, ship.node);
      ship.job = { kind: 'surveying', node: ship.node, completesAt };
      schedule(state, { kind: 'survey_done', dueAt: completesAt, shipId: ship.id, node: ship.node });
      log(state, `${ship.name} begins survey of ${node.name}.`);
      return [];
    }

    case 'order_engage': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'travelling') return reject('ship_busy', 'Ship is under way.');
      if (ship.job.kind === 'engaged') return reject('ship_busy', 'Already engaged.');
      const node = NODE_BY_ID[ship.node];
      if (!node || !hostileAt(state, ship.node)) {
        return reject('no_hostiles', 'No hostiles at this location.');
      }

      const formation = cmd.formation ?? 'line';
      if (!FORMATIONS.includes(formation)) return reject('bad_formation', 'No such formation.');

      dropJobsForShip(state, ship.id);
      const resolvesAt = state.time + ENGAGEMENT_ROUND_SECONDS;
      ship.job = { kind: 'engaged', node: ship.node, resolvesAt, round: 1, formation, startHostile: hostileAt(state, ship.node)?.strength ?? 0, dealtSum: 0, takenSum: 0 };
      schedule(state, {
        kind: 'engagement_round',
        dueAt: resolvesAt,
        shipId: ship.id,
        node: ship.node,
      });
      log(
        state,
        `${ship.name} commits to the engagement at ${node.name} in ${FORMATION_DEFS[formation].name.toLowerCase()} formation.`,
        'warn',
      );
      return [];
    }

    case 'recall': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind === 'travelling') return reject('cannot_recall', 'Cannot recall a ship in transit.');
      if (ship.job.kind === 'engaged') return reject('cannot_recall', 'Cannot break off a committed engagement.');
      if (ship.job.kind === 'idle') return reject('already_idle', 'Ship is already idle.');
      dropJobsForShip(state, ship.id);
      ship.job = { kind: 'idle' };
      log(state, `${ship.name} stands down.`);
      return [];
    }

    case 'unload': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.node !== state.station.node || ship.job.kind === 'travelling') {
        return reject('not_at_station', 'Ship must be docked at Tallow Station.');
      }
      if (holdUsed(ship) === 0) return reject('hold_empty', 'Hold is empty.');
      return unloadHold(state, ship);
    }

    case 'build_ship': {
      const blockers = hullBlockers(state, cmd.hullId);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot build.');
      }
      const hull = HULL_BY_ID[cmd.hullId];
      if (!hull) return reject('unknown_hull', 'No such hull.');
      spend(state, hull.cost, `build:${cmd.hullId}`);
      if (hull.parts) post(state, 'parts', -hull.parts, `build:${cmd.hullId}`);
      const dueAt = state.time + buildSeconds(state, cmd.hullId);
      schedule(state, { kind: 'ship_built', dueAt, hullId: cmd.hullId });
      log(state, `${hull.className} laid down in the shipyard.`);
      return [];
    }

    case 'fit_module': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if ((state.inventory[cmd.moduleId] ?? 0) <= 0) {
        return reject('not_in_stock', 'That component is not in station inventory.');
      }
      const blockers = fitBlockers(state, ship, cmd.slot, cmd.moduleId);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot fit.');
      }

      const previous = ship.equip[cmd.slot];
      if (previous) state.inventory[previous] = (state.inventory[previous] ?? 0) + 1;
      state.inventory[cmd.moduleId] = (state.inventory[cmd.moduleId] ?? 0) - 1;
      if (state.inventory[cmd.moduleId] === 0) delete state.inventory[cmd.moduleId];
      ship.equip[cmd.slot] = cmd.moduleId;
      ship.hp = Math.min(ship.hp, shipStats(ship).maxHp);
      log(state, `${MODULE_BY_ID[cmd.moduleId]?.name} fitted to ${ship.name}.`);
      return [{ type: 'module_fitted', shipId: ship.id, slot: cmd.slot, moduleId: cmd.moduleId }];
    }

    case 'unfit_module': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.job.kind !== 'idle') return reject('ship_busy', 'Ship must be idle to refit.');
      if (ship.node !== state.station.node) {
        return reject('not_docked', 'Ship must be docked at Tallow Station to refit.');
      }
      const moduleId = ship.equip[cmd.slot as SlotId];
      if (!moduleId) return reject('slot_empty', 'Nothing fitted in that slot.');
      delete ship.equip[cmd.slot as SlotId];
      state.inventory[moduleId] = (state.inventory[moduleId] ?? 0) + 1;
      ship.hp = Math.min(ship.hp, shipStats(ship).maxHp);
      log(state, `${MODULE_BY_ID[moduleId]?.name} removed from ${ship.name}.`);
      return [];
    }

    case 'upgrade_station': {
      const blockers = stationUpgradeBlockers(state, cmd.moduleKey);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot upgrade.');
      }
      const live = state.station.modules[cmd.moduleKey];
      const def = STATION_MODULE_BY_KEY[cmd.moduleKey];
      if (!live || !def) return reject('unknown_module', 'No such facility.');

      const next = live.level + 1;
      const cost = def.levels[next - 1]?.cost ?? {};
      spend(state, cost, `station:${cmd.moduleKey}:${next}`);
      const dueAt = state.time + stationUpgradeSeconds(cmd.moduleKey, next);
      live.upgradingJob = schedule(state, {
        kind: 'station_upgrade',
        dueAt,
        moduleKey: cmd.moduleKey,
      });
      log(state, `${def.name} upgrade to level ${next} begins.`);
      return [];
    }

    case 'accept_mission': {
      const def = MISSION_BY_ID[cmd.missionId];
      const live = state.missions[cmd.missionId];
      if (!def || !live) return reject('no_mission', 'No such contract.');
      if (live.phase !== 'available') return reject('not_available', 'Contract is not available.');
      live.phase = 'active';

      const events: SimEvent[] = [{ type: 'mission_accepted', missionId: def.id }];
      // Travel objectives reveal their destination so the order can be given.
      for (const obj of def.objectives) {
        if (obj.kind !== 'travel' && obj.kind !== 'survey' && obj.kind !== 'engage') continue;
        const node = state.nodes[obj.node];
        if (node && !node.discovered) {
          node.discovered = true;
          events.push({ type: 'node_discovered', node: obj.node });
          log(state, `Chart updated: ${NODE_BY_ID[obj.node]?.name ?? obj.node}.`);
        }
      }
      for (const spawn of def.spawns ?? []) {
        state.hostiles[spawn.node] = {
          strength: spawn.strength,
          name: spawn.name,
          full: spawn.strength,
          ...(spawn.doctrine ? { doctrine: spawn.doctrine } : {}),
        };
        state.flags = state.flags.filter((f) => f !== `cleared:${spawn.node}`);
        events.push({ type: 'hostiles_appeared', node: spawn.node, strength: spawn.strength });
        log(state, `${spawn.name} reported at ${NODE_BY_ID[spawn.node]?.name ?? spawn.node}.`, 'warn');
      }
      log(state, `Contract accepted: ${def.name}.`, 'good');
      events.push(...reconcile(state));
      return events;
    }

    case 'claim_mission': {
      const def = MISSION_BY_ID[cmd.missionId];
      const live = state.missions[cmd.missionId];
      if (!def || !live) return reject('no_mission', 'No such contract.');
      if (live.phase !== 'objectives_complete') {
        return reject('not_complete', 'Objectives are not complete.');
      }
      live.phase = 'completed';
      const events: SimEvent[] = grantRewards(state, def);
      events.push({ type: 'mission_claimed', missionId: def.id });
      log(state, `${def.name} settled.`, 'good');
      return events;
    }

    case 'repair_ship': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      if (ship.node !== state.station.node || ship.job.kind !== 'idle') {
        return reject('not_docked', 'Ship must be idle and docked at Tallow.');
      }
      const max = shipStats(ship).maxHp;
      if (ship.hp >= max) return reject('no_damage', 'Hull is already sound.');
      if (repairDockLevel(state) < 1) return reject('no_dock', 'Requires a Repair Dock at Tallow Station.');
      const cost = repairCost(ship, repairDockLevel(state));
      if (!canAfford(state, cost)) return reject('cost', 'Insufficient resources for repairs.');
      spend(state, cost, `repair:${ship.id}`);
      ship.hp = max;
      log(state, `${ship.name} repaired to full hull integrity.`, 'good');
      return [];
    }

    case 'sell': {
      if (!Number.isInteger(cmd.amount) || cmd.amount <= 0) {
        return reject('bad_amount', 'Sell quantity must be a positive whole number.');
      }
      if ((state.stock[cmd.resource] ?? 0) < cmd.amount) {
        return reject('insufficient_stock', 'Not that much in the warehouse.');
      }
      const price = RESOURCE_PRICES[cmd.resource] ?? 0;
      if (price <= 0) return reject('no_market', 'Tallow has no standing order for that.');

      const credits = price * cmd.amount;
      post(state, cmd.resource, -cmd.amount, 'sale');
      post(state, 'credits', credits, 'sale');
      log(state, `Sold ${cmd.amount} ${cmd.resource} on standing order for ${credits} credits.`, 'good');
      return [
        { type: 'resources_sold', resource: cmd.resource, amount: cmd.amount, credits },
      ];
    }

    case 'buy': {
      const blockers = buyBlockers(state, cmd.resource, cmd.amount);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot buy.');
      }
      const credits = buyCost(state, cmd.resource, cmd.amount);
      post(state, 'credits', -credits, 'purchase');
      // Room was checked above, so nothing is vented here.
      const applied = post(state, cmd.resource, cmd.amount, 'purchase');
      log(state, `Bought ${applied} ${cmd.resource} on standing order for ${credits} credits.`, 'info');
      return [{ type: 'resources_bought', resource: cmd.resource, amount: applied, credits }];
    }

    case 'reclaim': {
      const blockers = reclaimBlockers(state, cmd.node);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot reclaim.');
      }
      const site = RECLAMATION_BY_NODE[cmd.node];
      const stage = nextReclaimStage(state, cmd.node);
      if (!site || !stage) return reject('no_site', 'Nothing here to reclaim.');
      const index = reclaimedStage(state, cmd.node) + 1;
      const reason = `reclaim:${cmd.node}:${index}`;
      spend(state, { credits: stage.credits }, reason);
      for (const r of REFINED) if (stage.refined[r] > 0) post(state, r, -stage.refined[r], reason);
      if (stage.parts > 0) post(state, 'parts', -stage.parts, reason);
      const doneAt = state.time + stage.seconds;
      const live = (state.reclamation[cmd.node] ??= { stage: 0, job: null });
      live.job = schedule(state, { kind: 'reclaim_done', dueAt: doneAt, node: cmd.node, count: index });
      log(state, `${NODE_BY_ID[cmd.node]?.name ?? cmd.node}: crews land for stage ${index}, ${stage.title.toLowerCase()}.`, 'good');
      return [{ type: 'reclaim_started', node: cmd.node, stage: index, doneAt }];
    }

    case 'fabricate': {
      const blockers = fabricationBlockers(state, cmd.moduleId);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot fabricate.');
      }
      const def = MODULE_BY_ID[cmd.moduleId];
      if (!def) return reject('unknown_module', 'No such component.');
      spend(state, def.cost, `fabricate:${cmd.moduleId}`);
      state.inventory[cmd.moduleId] = (state.inventory[cmd.moduleId] ?? 0) + 1;
      log(state, `${def.name} fabricated and placed in station inventory.`, 'good');
      return [{ type: 'module_fabricated', moduleId: cmd.moduleId }];
    }

    case 'start_activity': {
      const ship = findShip(state, cmd.shipId);
      const def = ACTIVITY_BY_ID[cmd.activityId];
      if (!ship) return reject('no_ship', 'No such ship.');
      if (!def) return reject('no_activity', 'No such activity.');
      const blockers = activityBlockers(state, ship, def);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot start.');
      }
      const completesAt = state.time + def.seconds;
      ship.job = {
        kind: 'activity',
        node: ship.node,
        activityId: def.id,
        startedAt: state.time,
        completesAt,
      };
      schedule(state, {
        kind: 'activity_done',
        dueAt: completesAt,
        shipId: ship.id,
        node: ship.node,
        activityId: def.id,
      });
      log(state, `${ship.name} takes on ${def.name}.`);
      return [{ type: 'activity_started', shipId: ship.id, activityId: def.id }];
    }

    case 'recover_wreck': {
      const ship = findShip(state, cmd.shipId);
      const wreck = WRECK_BY_ID[cmd.wreckId];
      if (!ship) return reject('no_ship', 'No such ship.');
      if (!wreck || state.wrecks[cmd.wreckId] !== 'found') return reject('no_wreck', 'No wreck to recover.');
      if (ship.job.kind !== 'idle' || ship.node !== wreck.node) {
        return reject('not_on_site', 'Ship must be idle at the wreck.');
      }
      if (ship.tow) return reject('already_towing', 'This ship already has a wreck under tow.');
      if (hostileAt(state, ship.node)) return reject('hostiles', 'Hostiles hold this site. Clear them first.');
      ship.tow = wreck.id;
      state.wrecks[wreck.id] = 'towed';
      log(state, `${ship.name} takes ${wreck.name} under tow.`, 'good');
      return [{ type: 'wreck_recovered', shipId: ship.id, wreckId: wreck.id }];
    }

    case 'restore_wreck': {
      const wreck = WRECK_BY_ID[cmd.wreckId];
      if (!wreck) return reject('no_wreck', 'No such wreck.');
      const blockers = restoreBlockers(state, cmd.wreckId);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot restore.');
      }
      spend(state, restoreCost(cmd.wreckId), `restore:${cmd.wreckId}`);
      if (restoreParts(cmd.wreckId) > 0) post(state, 'parts', -restoreParts(cmd.wreckId), `restore:${cmd.wreckId}`);
      state.wrecks[cmd.wreckId] = 'restoring';
      schedule(state, {
        kind: 'wreck_restored',
        dueAt: state.time + restoreSeconds(state, cmd.wreckId),
        hullId: wreck.hull,
        wreckId: wreck.id,
      });
      log(state, `${wreck.name} moved into the slip for restoration.`);
      return [];
    }

    case 'refine': {
      const blockers = refineBlockers(state, cmd.resource, cmd.batches);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot refine.');
      }
      const refined = REFINE_OUTPUT[cmd.resource];
      post(state, cmd.resource, -cmd.batches * REFINE_INPUT, `refine:${refined}`);
      const doneAt = state.time + refineSeconds(state, cmd.batches);
      schedule(state, { kind: 'refine_done', dueAt: doneAt, refined, count: cmd.batches });
      log(state, `Refinery starts a run of ${cmd.batches} ${refined}.`);
      return [{ type: 'refine_started', refined, count: cmd.batches, doneAt }];
    }

    case 'craft_parts': {
      const blockers = partsBlockers(state, cmd.count);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot fabricate.');
      }
      const cost = partsCost(cmd.count);
      for (const r of REFINED) if (cost[r] > 0) post(state, r, -cost[r], 'fabricate_parts');
      const doneAt = state.time + partsSeconds(state, cmd.count);
      schedule(state, { kind: 'parts_done', dueAt: doneAt, count: cmd.count });
      log(state, `Fabricator starts a run of ${cmd.count} hull component${cmd.count === 1 ? '' : 's'}.`);
      return [{ type: 'parts_started', count: cmd.count, doneAt }];
    }

    case 'assign_drone': {
      const blockers = droneBlockers(state, cmd.node);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot assign a drone.');
      }
      state.drones.push({ node: cmd.node });
      schedule(state, { kind: 'drone_yield', dueAt: state.time + DRONE_INTERVAL_SECONDS, node: cmd.node });
      log(state, `Gathering drone assigned to ${NODE_BY_ID[cmd.node]?.name ?? cmd.node}.`);
      return [{ type: 'drone_assigned', node: cmd.node }];
    }

    case 'recall_drone': {
      const index = state.drones.findIndex((d) => d.node === cmd.node);
      if (index < 0) return reject('no_drone', 'No drone works that site.');
      state.drones.splice(index, 1);
      state.jobs = state.jobs.filter((j) => !(j.kind === 'drone_yield' && j.node === cmd.node));
      log(state, `Drone recalled from ${NODE_BY_ID[cmd.node]?.name ?? cmd.node}.`);
      return [{ type: 'drone_recalled', node: cmd.node, reason: 'order' }];
    }

    case 'research_blueprint': {
      const blockers = researchBlockers(state, cmd.manufacturer);
      if (blockers.length > 0) {
        const first = blockers[0];
        return reject(first?.code ?? 'blocked', first?.message ?? 'Cannot research.');
      }
      // Draw without replacement: the pool only holds blueprints not yet owned,
      // so every run is guaranteed to yield a new one.
      const pool = researchPool(state, cmd.manufacturer);
      const weights = pool.map((id) => RESEARCH_WEIGHT[HULL_BY_ID[id]?.rarity ?? ''] ?? 1);
      const total = weights.reduce((a, b) => a + b, 0);
      const roll = rollInt(state.seed, state.rngCursor, 1, total);
      state.rngCursor = roll.cursor;
      let acc = 0;
      let picked = pool[0] ?? '';
      for (let i = 0; i < pool.length; i += 1) {
        acc += weights[i] ?? 0;
        if (roll.value <= acc) {
          picked = pool[i] ?? picked;
          break;
        }
      }
      state.research -= RESEARCH_COST;
      state.flags.push(`hull:${picked}`);
      log(state, `Research yields the ${HULL_BY_ID[picked]?.className ?? picked} blueprint.`, 'good');
      return [{ type: 'blueprint_acquired', hullId: picked }];
    }

    case 'store_buy': {
      const item = STORE_ITEM_BY_ID[cmd.itemId];
      if (!item) return reject('no_item', 'No such item in the store.');
      const cosmetic = item.kind === 'label' || item.kind === 'frame';
      if (cosmetic && state.cosmetics.includes(item.id)) return reject('owned', 'You already own that.');
      if (item.kind === 'hull' && !HULL_BY_ID[item.ref ?? '']) return reject('no_item', 'No such hull.');
      if (item.kind === 'module' && !MODULE_BY_ID[item.ref ?? '']) return reject('no_item', 'No such component.');
      if (state.scrip < item.scrip) return reject('no_scrip', `Costs ${item.scrip} scrip; you hold ${state.scrip}.`);
      post(state, 'scrip', -item.scrip, `store:${item.id}`);
      if (item.kind === 'token') post(state, 'token', 1, `store:${item.id}`);
      else if (item.kind === 'hull') {
        const ship = makeShip(state, item.ref ?? '');
        state.ships.push(ship);
        log(state, `${HULL_BY_ID[item.ref ?? '']?.className} delivered to Tallow as ${ship.name}.`, 'good');
      } else if (item.kind === 'module') {
        state.inventory[item.ref ?? ''] = (state.inventory[item.ref ?? ''] ?? 0) + 1;
      } else {
        state.cosmetics.push(item.id);
        // A first cosmetic of its kind goes straight on.
        if (!state.equipped[item.kind]) state.equipped[item.kind] = item.id;
      }
      log(state, `Bought ${item.name} for ${item.scrip} scrip.`, 'good');
      return [];
    }

    case 'use_token': {
      const job = state.jobs.find((j) => j.id === cmd.jobId);
      if (!job || !HELPABLE_JOBS.has(job.kind)) return reject('no_job', 'A token finishes a build, refining, fabrication or restoration timer.');
      if (state.tokens < 1) return reject('no_token', 'You hold no service tokens.');
      if (job.dueAt <= state.time) return reject('no_job', 'That job is already done.');
      post(state, 'token', -1, `token_use:${job.kind}`);
      job.dueAt = state.time;
      state.jobs.sort((a, b) => a.dueAt - b.dueAt || a.id - b.id);
      log(state, `A service token finishes ${jobLabel(state, job)} at once.`, 'good');
      return [];
    }

    case 'equip_cosmetic': {
      if (cmd.slot !== 'label' && cmd.slot !== 'frame') return reject('bad_slot', 'No such cosmetic slot.');
      if (cmd.itemId === '') {
        delete state.equipped[cmd.slot];
        return [];
      }
      const item = STORE_ITEM_BY_ID[cmd.itemId];
      if (!item || item.kind !== cmd.slot) return reject('no_item', 'That does not go there.');
      if (!state.cosmetics.includes(item.id)) return reject('not_owned', 'Buy it first.');
      state.equipped[cmd.slot] = item.id;
      return [];
    }

    case 'grant_purchase': {
      const pack = SCRIP_PACK_BY_ID[cmd.productId];
      const offer = OFFER_BY_ID[cmd.productId];
      if (!pack && !offer) return reject('no_product', 'No such product.');
      if (offer && state.offers.includes(offer.id)) return reject('owned', 'That offer was already bought.');
      const ref = cmd.ref.slice(0, 80);
      post(state, 'scrip', (pack ?? offer)!.scrip, `purchase:${cmd.productId}:${ref}`);
      if (offer) {
        if (offer.tokens) post(state, 'token', offer.tokens, `purchase:${cmd.productId}:${ref}`);
        for (const id of offer.cosmetics) {
          if (state.cosmetics.includes(id)) continue;
          state.cosmetics.push(id);
          const kind = STORE_ITEM_BY_ID[id]?.kind;
          if ((kind === 'label' || kind === 'frame') && !state.equipped[kind]) state.equipped[kind] = id;
        }
        state.offers.push(offer.id);
      }
      log(state, `Purchase received: ${(pack ?? offer)!.name}. Thank you for supporting Starfall.`, 'good');
      return [];
    }

    case 'revoke_purchase': {
      const pack = SCRIP_PACK_BY_ID[cmd.productId];
      const offer = OFFER_BY_ID[cmd.productId];
      if (!pack && !offer) return reject('no_product', 'No such product.');
      const ref = cmd.ref.slice(0, 80);
      // Take back scrip and tokens as far as they are still held; what was
      // already spent stays spent and the server flags the account for support.
      const scrip = Math.min(state.scrip, (pack ?? offer)!.scrip);
      if (scrip) post(state, 'scrip', -scrip, `refund:${cmd.productId}:${ref}`);
      if (offer?.tokens) {
        const tokens = Math.min(state.tokens, offer.tokens);
        if (tokens) post(state, 'token', -tokens, `refund:${cmd.productId}:${ref}`);
        state.offers = state.offers.filter((o) => o !== offer.id);
      }
      log(state, `A refund was processed for ${(pack ?? offer)!.name}.`, 'warn');
      return [];
    }

    case 'login_reward': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cmd.date)) return reject('bad_date', 'Bad date.');
      if (state.login.last === cmd.date) return reject('claimed', 'Already claimed today.');
      const day = LOGIN_CALENDAR[state.login.days % LOGIN_CALENDAR.length];
      if (!day) return reject('no_reward', 'No reward.');
      const reason = `login:${state.login.days + 1}`;
      post(state, 'credits', day.credits, reason);
      for (const r of RESOURCES) {
        const n = day[r] ?? 0;
        if (n) post(state, r, n, reason);
      }
      if (day.tokens) post(state, 'token', day.tokens, reason);
      state.login = { days: state.login.days + 1, last: cmd.date };
      log(state, `Day ${state.login.days} of the Tallow calendar: ${day.credits} credits${day.tokens ? ` and ${day.tokens} service token` : ''}${day.alloy || day.volatile ? ' and stock' : ''}.`, 'good');
      return [];
    }

    case 'help_speedup': {
      const job = state.jobs.find((j) => j.id === cmd.jobId);
      if (!job || !HELPABLE_JOBS.has(job.kind)) return reject('no_job', 'That job is already done.');
      if (!Number.isInteger(cmd.pct) || !Number.isInteger(cmd.minSeconds) || cmd.pct < 0 || cmd.minSeconds < 0) return reject('bad_help', 'Bad help.');
      const left = job.dueAt - state.time;
      if (left <= 1) return reject('no_job', 'That job is already done.');
      const cut = Math.min(left - 1, Math.max(cmd.minSeconds, Math.floor((left * cmd.pct) / 100)));
      job.dueAt -= cut;
      state.jobs.sort((a, b) => a.dueAt - b.dueAt || a.id - b.id);
      log(state, `An ally's help takes ${Math.round(cut / 60)} min off ${jobLabel(state, job)}.`, 'good');
      return [];
    }

    case 'transfer_in':
    case 'transfer_out':
      return transfer(state, cmd);

    case 'fleet_create': {
      if (typeof cmd.name !== 'string') return reject('bad_name', 'A fleet needs a name.');
      const name = cleanFleetName(cmd.name);
      if (!name) return reject('bad_name', `Fleet names are 1 to ${FLEET_NAME_MAX} characters.`);
      if (!Array.isArray(cmd.shipIds) || cmd.shipIds.length === 0) return reject('no_ships', 'A fleet needs at least one ship.');
      const ids = [...new Set(cmd.shipIds)];
      if (ids.length !== cmd.shipIds.length) return reject('duplicate_ship', 'A ship was named twice.');
      if (ids.some((id) => !findShip(state, id))) return reject('no_ship', 'No such ship.');
      if (fleetIds(state).length >= MAX_FLEETS) return reject('too_many_fleets', `The register holds at most ${MAX_FLEETS} fleets.`);
      const events: SimEvent[] = [];
      for (const id of ids) events.push(...leaveFleet(state, id));
      const fleetId = state.nextId++;
      const fleet: FleetState = { name, flagship: ids[0] ?? null, ships: [...ids].sort((a, b) => a - b), formation: 'line' };
      state.fleets[String(fleetId)] = fleet;
      log(state, `${name} formed: ${fleet.ships.length} ${fleet.ships.length === 1 ? 'ship' : 'ships'}, ${findShip(state, fleet.flagship ?? -1)?.name ?? 'no'} flagship.`, 'good');
      events.push({ type: 'fleet_changed', fleetId, change: 'created' });
      return events;
    }

    case 'fleet_rename': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      if (typeof cmd.name !== 'string') return reject('bad_name', 'A fleet needs a name.');
      const name = cleanFleetName(cmd.name);
      if (!name) return reject('bad_name', `Fleet names are 1 to ${FLEET_NAME_MAX} characters.`);
      if (name === fleet.name) return reject('same_name', 'That is already its name.');
      log(state, `${fleet.name} renamed ${name}.`);
      fleet.name = name;
      return [{ type: 'fleet_changed', fleetId: cmd.fleetId, change: 'renamed' }];
    }

    case 'fleet_assign': {
      const fleet = fleetById(state, cmd.fleetId);
      const ship = findShip(state, cmd.shipId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      if (!ship) return reject('no_ship', 'No such ship.');
      if (fleet.ships.includes(ship.id)) return reject('already_member', `${ship.name} is already in ${fleet.name}.`);
      const events = leaveFleet(state, ship.id);
      // Leaving may have disbanded the very fleet we are joining only if it was the same one, which the check above rules out.
      fleet.ships = [...fleet.ships, ship.id].sort((a, b) => a - b);
      if (fleet.flagship === null) fleet.flagship = ship.id;
      log(state, `${ship.name} joins ${fleet.name}.`);
      events.push({ type: 'fleet_changed', fleetId: cmd.fleetId, change: 'assigned', shipId: ship.id });
      return events;
    }

    case 'fleet_remove': {
      const ship = findShip(state, cmd.shipId);
      if (!ship) return reject('no_ship', 'No such ship.');
      const home = fleetOf(state, ship.id);
      if (!home) return reject('not_in_fleet', `${ship.name} is not in a fleet.`);
      log(state, `${ship.name} leaves ${home.fleet.name}.`);
      return leaveFleet(state, ship.id);
    }

    case 'fleet_flagship': {
      const fleet = fleetById(state, cmd.fleetId);
      const ship = findShip(state, cmd.shipId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      if (!ship || !fleet.ships.includes(ship.id)) return reject('not_member', 'The flagship must be a ship of the fleet.');
      if (fleet.flagship === ship.id) return reject('already_flagship', `${ship.name} already flies the flag.`);
      fleet.flagship = ship.id;
      log(state, `${ship.name} takes the flag of ${fleet.name}.`);
      return [{ type: 'fleet_changed', fleetId: cmd.fleetId, change: 'flagship', shipId: ship.id }];
    }

    case 'fleet_formation': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      if (!FORMATIONS.includes(cmd.formation)) return reject('bad_formation', 'No such formation.');
      if (fleet.formation === cmd.formation) return reject('same_formation', 'The fleet already fights in that formation.');
      fleet.formation = cmd.formation;
      log(state, `${fleet.name} will fight in ${FORMATION_DEFS[cmd.formation].name.toLowerCase()} formation.`);
      return [{ type: 'fleet_changed', fleetId: cmd.fleetId, change: 'formation' }];
    }

    case 'fleet_disband': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      delete state.fleets[String(cmd.fleetId)];
      log(state, `${fleet.name} disbanded. Its ships stand as independents.`);
      return [{ type: 'fleet_changed', fleetId: cmd.fleetId, change: 'disbanded' }];
    }

    case 'fleet_move': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      if (!NODE_BY_ID[cmd.to]) return reject('no_node', 'No such location.');
      if (!state.nodes[cmd.to]?.discovered) return reject('undiscovered', 'Location not on your charts.');
      return fleetOrder(state, cmd.fleetId, fleet, 'move', (ship) => ({ type: 'order_travel', shipId: ship.id, to: cmd.to }));
    }

    case 'fleet_move_point': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      const target = { x: cmd.x, y: cmd.y, z: cmd.z };
      if (!inBounds(target)) return reject('out_of_bounds', 'That point is beyond the charted Shelf.');
      return fleetOrder(state, cmd.fleetId, fleet, 'move', (ship, index) => ({ type: 'order_move', shipId: ship.id, ...spreadPoint(target, index) }));
    }

    case 'fleet_stop': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      // An order to the point a ship has reached brings it to a halt there.
      return fleetOrder(state, cmd.fleetId, fleet, 'stop', (ship) =>
        ship.job.kind === 'travelling' ? { type: 'order_move', shipId: ship.id, ...shipPoint(ship, state.time) } : null,
      );
    }

    case 'fleet_engage': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      // One ship leads at each hostile site the fleet has idle ships at; the
      // other idle members there stand with it as its screen, which is how
      // the fight counts them. Every member committing on its own would throw
      // away the escort and tender bonuses and take the full fire N times. A
      // site where a member is already fighting has its lead.
      const members = fleetShips(state, fleet);
      const fighting = new Set(members.filter((s) => s.job.kind === 'engaged').map((s) => s.node));
      const sites = [...new Set(members.map((s) => s.node))].filter((node) => node !== SPACE && !fighting.has(node) && hostileAt(state, node)).sort();
      const leads = new Set(sites.map((node) => fleetLeadAt(state, fleet, node)?.id ?? -1));
      return fleetOrder(state, cmd.fleetId, fleet, 'engage', (ship) =>
        leads.has(ship.id) ? { type: 'order_engage', shipId: ship.id, formation: fleet.formation } : null,
      );
    }

    case 'fleet_recall': {
      const fleet = fleetById(state, cmd.fleetId);
      if (!fleet) return reject('no_fleet', 'No such fleet.');
      return fleetOrder(state, cmd.fleetId, fleet, 'recall', (ship) =>
        ship.job.kind === 'mining' || ship.job.kind === 'surveying' || ship.job.kind === 'activity' ? { type: 'recall', shipId: ship.id } : null,
      );
    }

    case 'choose': {
      const def = CHOICE_BY_ID[cmd.choiceId];
      if (!def) return reject('no_choice', 'No such decision.');
      if (state.choices[def.id] !== undefined) {
        return reject('already_chosen', 'That decision has been made.');
      }
      const mission = MISSION_BY_ID[def.mission];
      const live = state.missions[def.mission];
      if (!mission || !live || live.phase !== 'active') {
        return reject('not_now', 'That decision is not in front of you yet.');
      }
      // The decision must be the objective currently in play, so a choice can
      // never be answered ahead of the scene that poses it.
      const current = mission.objectives[activeObjective(state, mission)];
      if (!current || current.kind !== 'decide' || current.choiceId !== def.id) {
        return reject('not_now', 'That decision is not in front of you yet.');
      }
      const option = def.options.find((o) => o.id === cmd.optionId);
      if (!option) return reject('no_option', 'No such option.');
      if ((option.requiresTrust ?? 0) > trustCount(state)) {
        return reject('locked', option.lockedText ?? 'That option is not open to you.');
      }

      state.choices[def.id] = option.id;
      state.flags.push(`choice:${def.id}:${option.id}`);
      for (const flag of option.effects.flags ?? []) {
        if (!state.flags.includes(flag)) state.flags.push(flag);
      }
      if (option.effects.credits) post(state, 'credits', option.effects.credits, `choice:${def.id}`);
      for (const [faction, delta] of Object.entries(option.effects.reputation ?? {})) {
        if (typeof delta !== 'number') continue;
        const key = faction as keyof GameState['reputation'];
        state.reputation[key] = Math.max(-100, Math.min(100, state.reputation[key] + delta));
      }
      log(state, `Decision recorded: ${option.label.replace(/["\u201c\u201d]/g, '')}`, 'info');
      const events: SimEvent[] = [{ type: 'choice_made', choiceId: def.id, optionId: option.id }];
      events.push(...reconcile(state));
      return events;
    }

    default:
      return reject('unknown_command', 'Unrecognised order.');
  }
}

/* -------------------------------------------------------------- advance */

/**
 * Advance logical time to `toTime`, resolving every due job in order.
 *
 * Idle travel, extraction and construction progress by due events rather than
 * per-frame integration, so a long fast-forward costs the same as a short one
 * and produces exactly the same result as many small steps.
 */
export function advance(state: GameState, toTime: number): SimEvent[] {
  if (!Number.isInteger(toTime)) throw new Error('advance: time must be an integer');
  if (toTime <= state.time) return [];

  const events: SimEvent[] = [];
  let guard = 0;

  for (;;) {
    const next = state.jobs[0];
    if (!next || next.dueAt > toTime) break;
    if (++guard > 100_000) throw new Error('advance: job loop did not terminate');

    state.jobs.shift();
    state.time = Math.max(state.time, next.dueAt);
    events.push(...resolveJob(state, next));
  }

  state.time = toTime;
  state.revision += 1;
  events.push(...refreshMissionAvailability(state));
  return events;
}

function resolveJob(state: GameState, job: Job): SimEvent[] {
  switch (job.kind) {
    case 'arrive': {
      const ship = job.shipId === undefined ? undefined : findShip(state, job.shipId);
      if (!ship || !job.node) return [];
      if (job.node === SPACE) {
        const at = ship.job.kind === 'travelling' ? ship.job.toAt : undefined;
        if (!at) return [];
        ship.node = SPACE;
        ship.at = { ...at };
        ship.job = { kind: 'idle' };
        if (ship.queue?.length) return [{ type: 'ship_arrived', shipId: ship.id, node: SPACE }, ...nextWaypoint(state, ship)];
        log(state, `${ship.name} holds position in open space.`);
        return [{ type: 'ship_arrived', shipId: ship.id, node: SPACE }];
      }
      ship.node = job.node;
      delete ship.at;
      ship.job = { kind: 'idle' };
      log(state, `${ship.name} arrives at ${NODE_BY_ID[job.node]?.name ?? job.node}.`);
      const events: SimEvent[] = [{ type: 'ship_arrived', shipId: ship.id, node: job.node }];
      if (!state.flags.includes(`visited:${job.node}`)) {
        state.flags.push(`visited:${job.node}`);
        events.push(...discoverEvent(state, job.node, 3));
      }
      if (ship.tow && job.node === state.station.node) {
        const wreck = WRECK_BY_ID[ship.tow];
        state.wrecks[ship.tow] = 'yard';
        events.push({ type: 'wreck_delivered', shipId: ship.id, wreckId: ship.tow });
        log(state, `${wreck?.name ?? 'Wreck'} delivered to the fleet yard.`, 'good');
        delete ship.tow;
      }
      if (!NODE_BY_ID[job.node]?.surveyable) events.push(...revealWrecks(state, job.node));
      events.push(...signal(state, { kind: 'travel', node: job.node }));
      if (ship.queue?.length) events.push(...nextWaypoint(state, ship));
      else if (ship.run) events.push(...continueRun(state, ship));
      return events;
    }

    case 'mine_yield': {
      const ship = job.shipId === undefined ? undefined : findShip(state, job.shipId);
      if (!ship || !job.node || ship.job.kind !== 'mining') return [];
      const node = state.nodes[job.node];
      const resource = nodeYieldResource(state, job.node);
      if (!node || !resource) {
        ship.job = { kind: 'idle' };
        log(state, `${ship.name} reports the site exhausted.`, 'warn');
        return continueRun(state, ship);
      }

      if (hostileAt(state, job.node)) {
        ship.job = { kind: 'idle' };
        log(state, `${ship.name} halts extraction at ${NODE_BY_ID[job.node]?.name ?? job.node}: hostiles on site.`, 'warn');
        return continueRun(state, ship);
      }

      const wanted = miningYield(state, ship);
      const amount = Math.min(wanted, node.deposit[resource] ?? 0, holdFree(ship));
      if (amount <= 0) {
        ship.job = { kind: 'idle' };
        log(state, `${ship.name} holds full; extraction halted.`, 'warn');
        return [];
      }

      node.deposit[resource] = (node.deposit[resource] ?? 0) - amount;
      ship.hold[resource] = (ship.hold[resource] ?? 0) + amount;
      ship.xp += 2;

      const events: SimEvent[] = [
        { type: 'resources_yielded', shipId: ship.id, node: job.node, resource, amount },
      ];

      if (holdFree(ship) > 0 && nodeYieldResource(state, job.node)) {
        const nextYieldAt = state.time + MINE_INTERVAL_SECONDS;
        ship.job = { kind: 'mining', node: job.node, nextYieldAt };
        schedule(state, { kind: 'mine_yield', dueAt: nextYieldAt, shipId: ship.id, node: job.node });
      } else {
        ship.job = { kind: 'idle' };
        if (ship.run) {
          log(state, `${ship.name}'s hold is full; heading to Tallow to unload.`);
          events.push(...continueRun(state, ship));
        } else {
          log(state, `${ship.name} has a full hold at ${NODE_BY_ID[job.node]?.name}.`, 'warn');
        }
      }
      return events;
    }

    case 'survey_done': {
      const ship = job.shipId === undefined ? undefined : findShip(state, job.shipId);
      if (!ship || !job.node) return [];
      ship.job = { kind: 'idle' };
      const node = state.nodes[job.node];
      if (node) node.surveyed = true;
      ship.xp += 25;
      state.research += 15;

      const events: SimEvent[] = [{ type: 'survey_complete', shipId: ship.id, node: job.node }];
      log(state, `${ship.name} completes survey of ${NODE_BY_ID[job.node]?.name}.`, 'good');

      // Surveying a belt reveals additional deposits that were not visible
      // from a passing scan.
      const def = NODE_BY_ID[job.node];
      if (def?.deposit) {
        const roll = rollInt(state.seed, state.rngCursor, 10, 25);
        state.rngCursor = roll.cursor;
        for (const r of RESOURCES) {
          const base = def.deposit[r];
          if (!base) continue;
          const extra = Math.floor((base * roll.value) / 100);
          if (node && extra > 0) node.deposit[r] = (node.deposit[r] ?? 0) + extra;
        }
        log(state, `Survey reveals a further ${roll.value}% of recoverable deposit.`, 'good');
      }

      checkLevel(state, ship);
      events.push(...revealWrecks(state, job.node));
      events.push(...discoverEvent(state, job.node, 6));
      events.push(...signal(state, { kind: 'survey', node: job.node }));
      return events;
    }

    case 'activity_done': {
      const ship = job.shipId === undefined ? undefined : findShip(state, job.shipId);
      const def = job.activityId ? ACTIVITY_BY_ID[job.activityId] : undefined;
      if (!ship || !def || ship.job.kind !== 'activity') return [];
      ship.job = { kind: 'idle' };

      const live = (state.activities[def.id] ??= { readyAt: 0, done: 0 });
      live.readyAt = state.time + def.cooldown;
      live.done += 1;

      // Pay varies a little run to run; everything is drawn from the seeded RNG.
      const payRoll = rollInt(state.seed, state.rngCursor, 90, 120);
      state.rngCursor = payRoll.cursor;
      const credits = Math.floor((def.credits * payRoll.value) / 100);
      post(state, 'credits', credits, `activity:${def.id}`);

      let amount = 0;
      if (def.resource) {
        amount = post(state, def.resource.id, def.resource.amount, `activity:${def.id}`);
      }
      if (def.reputation) {
        const key = def.reputation.faction;
        state.reputation[key] = Math.max(-100, Math.min(100, state.reputation[key] + def.reputation.amount));
      }

      let damage = 0;
      if (def.risk) {
        const hit = rollChance(state.seed, state.rngCursor, def.risk.chance);
        state.rngCursor = hit.cursor;
        if (hit.hit) {
          damage = Math.max(1, Math.floor((shipStats(ship).maxHp * def.risk.damagePct) / 100));
          ship.hp = Math.max(1, ship.hp - damage);
        }
      }

      let moduleId: string | null = null;
      if (def.salvageChance) {
        const found = rollChance(state.seed, state.rngCursor, def.salvageChance);
        state.rngCursor = found.cursor;
        if (found.hit) {
          // Top-tier work occasionally turns up pre-Quietus hardware.
          const rareRoll = rollChance(state.seed, state.rngCursor, def.tier >= 5 ? 25 : 0);
          state.rngCursor = rareRoll.cursor;
          let rarity = rareRoll.hit ? 4 : Math.min(3, Math.ceil(def.tier / 2));
          // One rare find in five from the hardest work is a Relic.
          if (rareRoll.hit) {
            const relic = rollChance(state.seed, state.rngCursor, 20);
            state.rngCursor = relic.cursor;
            if (relic.hit) rarity = 5;
          }
          // Store-only (ultra) parts are never found.
          const pool = MODULES.filter((m) => m.rarity === rarity && m.source !== 'store');
          if (pool.length > 0) {
            const pick = rollInt(state.seed, state.rngCursor, 0, pool.length - 1);
            state.rngCursor = pick.cursor;
            moduleId = pool[pick.value]?.id ?? null;
            if (moduleId) state.inventory[moduleId] = (state.inventory[moduleId] ?? 0) + 1;
          }
        }
      }

      ship.xp += def.xp;
      checkLevel(state, ship);
      log(
        state,
        `${ship.name} completes ${def.name}: ${credits} credits${amount ? `, ${amount} ${def.resource?.id}` : ''}${
          moduleId ? `, recovered ${MODULE_BY_ID[moduleId]?.name}` : ''
        }${damage ? `. Hull down ${damage}` : ''}.`,
        damage ? 'warn' : 'good',
      );

      const events: SimEvent[] = [
        {
          type: 'activity_complete',
          shipId: ship.id,
          activityId: def.id,
          credits,
          resource: def.resource?.id ?? null,
          amount,
          damage,
          moduleId,
        },
      ];
      // Work leads to work: finishing a job often turns up another nearby.
      const lead = rollChance(state.seed, state.rngCursor, 45);
      state.rngCursor = lead.cursor;
      if (lead.hit) events.push(...discoverEvent(state, def.node, 1));
      // Stock earned on a job arrives at Tallow like any other delivery. This
      // also keeps delivery contracts completable once every deposit on the
      // Shelf has been mined out.
      if (def.resource && amount > 0) {
        events.push(...signal(state, { kind: 'deliver', resource: def.resource.id, amount }));
      }
      return events;
    }

    // 'engagement_done' is the retired single-roll job; a save made mid-fight
    // under the old rules simply resolves as a round.
    case 'engagement_done':
    case 'engagement_round': {
      const ship = job.shipId === undefined ? undefined : findShip(state, job.shipId);
      if (!ship || !job.node || ship.job.kind !== 'engaged') return [];
      const force = hostileAt(state, job.node);
      if (!force) {
        ship.job = { kind: 'idle' };
        return [];
      }
      const round = ship.job.round;
      const full = force.full ?? force.strength;
      force.full = full;

      // Both sides fire on the state at the start of the round. Every roll
      // comes from the seeded RNG, so a fight replays identically.
      const dealtRoll = rollInt(state.seed, state.rngCursor, 18, 32);
      state.rngCursor = dealtRoll.cursor;
      const takenRoll = rollInt(state.seed, state.rngCursor, 14, 26);
      state.rngCursor = takenRoll.cursor;
      const formation = ship.job.formation ?? 'line';
      const mods = combatMods(state, ship, formation);
      const dealt = roundDealt(fleetStrength(state, ship, formation), dealtRoll.value, mods);
      const incoming = roundIncoming(force.strength, takenRoll.value, mods);
      // The lead takes its formation's share when others stand with it; the
      // rest is split across them.
      const taken = leadTaken(incoming, mods);
      if (mods.others.length > 0) {
        const each = Math.floor((incoming - taken) / mods.others.length);
        for (const other of mods.others) other.hp = Math.max(1, other.hp - each);
      }

      const startHostile = ship.job.startHostile ?? force.strength;
      const dealtSum = (ship.job.dealtSum ?? 0) + Math.min(dealt, Math.max(0, force.strength));
      const takenSum = (ship.job.takenSum ?? 0) + taken;
      const report = (won: boolean, salvage: number): void =>
        addReport(state, {
          at: state.time,
          node: job.node ?? '',
          shipId: ship.id,
          ship: ship.name,
          formation,
          won,
          rounds: round,
          dealt: dealtSum,
          taken: takenSum,
          hullLeft: ship.hp,
          hullMax: shipStats(ship).maxHp,
          enemy: force.name,
          ...(force.doctrine ? { doctrine: force.doctrine } : {}),
          enemyStart: startHostile,
          enemyLeft: Math.max(0, force.strength),
          salvage,
        });
      force.strength -= dealt;
      ship.hp = Math.max(1, ship.hp - taken);
      const maxHp = shipStats(ship).maxHp;
      if (mods.mendPct > 0) ship.hp = Math.min(maxHp, ship.hp + Math.floor((maxHp * mods.mendPct) / 100));

      const events: SimEvent[] = [
        {
          type: 'engagement_round',
          shipId: ship.id,
          node: job.node,
          round,
          dealt,
          taken,
          hostileLeft: Math.max(0, force.strength),
          hullLeft: ship.hp,
          band: mods.formation.band,
        },
      ];
      const place = NODE_BY_ID[job.node]?.name ?? job.node;

      if (force.strength <= 0) {
        ship.job = { kind: 'idle' };
        if (!state.flags.includes(`cleared:${job.node}`)) state.flags.push(`cleared:${job.node}`);
        delete state.hostiles[job.node];
        // A broken incursion has nothing left to drift off.
        if (force.incursion) state.jobs = state.jobs.filter((j) => !(j.kind === 'incursion_end' && j.node === job.node));
        const salvageRoll = rollInt(state.seed, state.rngCursor, 200, 400);
        state.rngCursor = salvageRoll.cursor;
        const salvage = Math.floor((full * salvageRoll.value) / 100);
        post(state, 'credits', salvage, `salvage:${job.node}`);
        ship.xp += 60;
        state.research += 20;
        checkLevel(state, ship);
        log(state, `${ship.name} breaks the ${force.name.toLowerCase()} at ${place} in ${round} rounds. Salvage ${salvage} credits.`, 'good');
        report(true, salvage);
        events.push({ type: 'engagement_resolved', shipId: ship.id, node: job.node, won: true, damage: taken, salvage });
        events.push(...signal(state, { kind: 'engage', node: job.node }));
        return events;
      }

      if (ship.hp * 100 < maxHp * WITHDRAW_HULL_PCT) {
        // Damage done to the hostile force stays done: the next sortie starts
        // against what is left, so no engagement is ever a dead end.
        ship.job = { kind: 'idle' };
        ship.xp += 20;
        checkLevel(state, ship);
        log(state, `${ship.name} breaks off at ${place} with the hull failing. ${force.name} reduced to ${force.strength}.`, 'bad');
        report(false, 0);
        // The first time a ship of yours is driven off, Tallow's yard patches
        // it for free, once per campaign, and says why: a first loss should
        // teach, not set the player back (a protected first loss).
        if (!state.flags.includes('first_loss_mended')) {
          state.flags.push('first_loss_mended');
          ship.hp = shipStats(ship).maxHp;
          log(
            state,
            `Tallow's yard patches ${ship.name} free of charge, this once. A ship breaks off below a fifth of its hull and the damage it did stays done; try another formation or bring more ships.`,
            'good',
          );
        }
        events.push({ type: 'engagement_resolved', shipId: ship.id, node: job.node, won: false, damage: taken, salvage: 0 });
        return events;
      }

      const resolvesAt = state.time + ENGAGEMENT_ROUND_SECONDS;
      ship.job = { kind: 'engaged', node: job.node, resolvesAt, round: round + 1, formation, startHostile, dealtSum, takenSum };
      schedule(state, { kind: 'engagement_round', dueAt: resolvesAt, shipId: ship.id, node: job.node });
      return events;
    }

    case 'station_upgrade': {
      if (!job.moduleKey) return [];
      const live = state.station.modules[job.moduleKey];
      const def = STATION_MODULE_BY_KEY[job.moduleKey];
      if (!live || !def) return [];
      live.level += 1;
      live.upgradingJob = null;
      log(state, `${def.name} now at level ${live.level}.`, 'good');
      const events: SimEvent[] = [
        { type: 'station_upgraded', moduleKey: job.moduleKey, level: live.level },
      ];
      events.push(...signal(state, { kind: 'station', moduleKey: job.moduleKey, level: live.level }));
      if (job.moduleKey === 'warehouse') {
        const power = stationPower(state);
        if (power.net < 0) log(state, 'Station power budget is in deficit.', 'bad');
      }
      return events;
    }

    case 'ship_built': {
      if (!job.hullId) return [];
      const ship = makeShip(state, job.hullId);
      state.ships.push(ship);
      log(state, `${HULL_BY_ID[job.hullId]?.className} commissioned as ${ship.name}.`, 'good');
      return [{ type: 'ship_built', shipId: ship.id, hullId: job.hullId }];
    }

    case 'drone_yield': {
      if (!job.node) return [];
      const index = state.drones.findIndex((d) => d.node === job.node);
      if (index < 0) return [];
      const resource = nodeYieldResource(state, job.node);
      const node = state.nodes[job.node];
      const place = NODE_BY_ID[job.node]?.name ?? job.node;
      if (hostileAt(state, job.node) || !resource || !node) {
        state.drones.splice(index, 1);
        const reason = resource ? 'hostiles' : 'exhausted';
        log(state, `Drone returns from ${place}: ${reason === 'hostiles' ? 'hostiles on site' : 'site exhausted'}.`, 'warn');
        return [{ type: 'drone_recalled', node: job.node, reason }];
      }
      const amount = Math.min(droneYield(state), node.deposit[resource] ?? 0);
      node.deposit[resource] = (node.deposit[resource] ?? 0) - amount;
      const applied = post(state, resource, amount, `drone:${job.node}`);
      schedule(state, { kind: 'drone_yield', dueAt: state.time + DRONE_INTERVAL_SECONDS, node: job.node });
      const events: SimEvent[] = [{ type: 'drone_yield', node: job.node, resource, amount: applied }];
      events.push(...signal(state, { kind: 'deliver', resource, amount: applied }));
      return events;
    }

    case 'refine_done': {
      if (!job.refined || !job.count) return [];
      post(state, job.refined, job.count, 'refined');
      log(state, `Refinery run complete: ${job.count} ${job.refined}.`, 'good');
      return [{ type: 'refine_complete', refined: job.refined, count: job.count }];
    }

    case 'parts_done': {
      if (!job.count) return [];
      post(state, 'parts', job.count, 'fabricated');
      log(state, `Fabricator turns out ${job.count} hull component${job.count === 1 ? '' : 's'}.`, 'good');
      return [{ type: 'parts_crafted', count: job.count }];
    }

    case 'wreck_restored': {
      const wreck = job.wreckId ? WRECK_BY_ID[job.wreckId] : undefined;
      if (!wreck || !job.hullId) return [];
      const ship = makeShip(state, job.hullId);
      ship.name = wreck.name;
      state.ships.push(ship);
      state.wrecks[wreck.id] = 'restored';
      state.research += 25;
      log(state, `${wreck.name} restored and commissioned.`, 'good');
      return [{ type: 'ship_built', shipId: ship.id, hullId: job.hullId }];
    }

    case 'reclaim_done': {
      const site = job.node ? RECLAMATION_BY_NODE[job.node] : undefined;
      const live = job.node ? state.reclamation[job.node] : undefined;
      if (!site || !live || !job.node) return [];
      const stage = site.stages[live.stage];
      if (!stage) return [];
      live.stage += 1;
      live.job = null;
      addStanding(state, site.faction, stage.standing);
      state.research += stage.research;
      const place = NODE_BY_ID[job.node]?.name ?? job.node;
      const events: SimEvent[] = [{ type: 'reclaimed', node: job.node, stage: live.stage }];
      log(state, `${place}: ${stage.title} complete. Standing and ${stage.research} research points earned.`, 'good');
      if (live.stage < site.stages.length) return events;

      // Stage three: the site is a working outpost and its perk is permanent.
      log(state, `${site.outpost} is open. ${site.perk}`, 'good');
      if (job.node === 'needle') {
        for (const node of NODES) {
          if (state.nodes[node.id]?.discovered) events.push(...discoverEvent(state, node.id, 1000));
        }
      }
      if (site.capstone) {
        for (const [faction, delta] of Object.entries(QUIETUS_STANDING)) addStanding(state, faction as FactionId, delta);
        if (!state.flags.includes('shelf_reclaimed')) state.flags.push('shelf_reclaimed');
        for (const line of [...QUIETUS_CLOSE].reverse()) log(state, line, 'good');
      }
      return events;
    }

    case 'incursion': {
      const events: SimEvent[] = [];
      const sites = incursionSites(state);
      if (sites.length > 0) {
        const where = rollInt(state.seed, state.rngCursor, 0, sites.length - 1);
        state.rngCursor = where.cursor;
        const who = rollInt(state.seed, state.rngCursor, 0, INCURSION_FORCES.length - 1);
        state.rngCursor = who.cursor;
        const size = rollInt(state.seed, state.rngCursor, 90, 110);
        state.rngCursor = size.cursor;
        const [lo, hi] = INCURSION_HOLD_HOURS;
        const hold = rollInt(state.seed, state.rngCursor, lo * 60, hi * 60);
        state.rngCursor = hold.cursor;
        const node = sites[where.value];
        const force = INCURSION_FORCES[who.value];
        if (node && force) {
          const strength = Math.max(1, Math.floor((incursionStrength(state) * size.value) / 100));
          const until = state.time + hold.value * 60;
          state.hostiles[node] = { strength, name: force.name, full: strength, doctrine: force.doctrine, incursion: true, until };
          schedule(state, { kind: 'incursion_end', dueAt: until, node });
          const place = NODE_BY_ID[node]?.name ?? node;
          log(state, `Incursion: ${force.name} move on ${place}, strength ${strength}. The site is closed while they hold it.`, 'warn');
          events.push({ type: 'incursion_began', node, strength, name: force.name, until });
        }
      }
      scheduleIncursion(state);
      return events;
    }

    case 'incursion_end': {
      const force = job.node ? state.hostiles[job.node] : undefined;
      // Only the force this job was booked for leaves; a later arrival keeps its own clock.
      if (!job.node || !force?.incursion || force.until !== job.dueAt) return [];
      delete state.hostiles[job.node];
      log(state, `${force.name} drift off from ${NODE_BY_ID[job.node]?.name ?? job.node} unchallenged.`, 'info');
      return [{ type: 'incursion_ended', node: job.node, name: force.name }];
    }

    default:
      return [];
  }
}
