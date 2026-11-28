import {
  ACTIVITY_BY_ID,
  DRONE_SLOTS,
  HULLS,
  HULL_BY_ID,
  MISSION_BY_ID,
  MODULE_BY_ID,
  NODE_BY_ID,
  PARTS_RECIPE,
  RESEARCH_COST,
  RESTORE_PCT,
  STATION_MODULE_BY_KEY,
  WRECK_BY_ID,
} from '../content';
import type { ActivityDef, Cost, MissionDef, StatId } from '../content/types';
import { canAfford, stationPowerIf } from './ledger';
import type { GameState, ShipInstance, SlotId } from './types';
import { RESOURCES } from './types';

/**
 * Derived rules. Everything here is a pure function of (content, state) and
 * returns integers. No rule reads the clock, the DOM, or a global RNG.
 *
 * Rounding is explicit and always downward on percentage maths, so the same
 * inputs give the same integers on every platform. There is no path where a
 * float becomes a canonical value.
 */

export const MINE_INTERVAL_SECONDS = 30;
export const MAX_SHIP_LEVEL = 10;
export const XP_PER_LEVEL = 100;

/** Apply an integer percentage to an integer base, rounding down. */
function applyPct(base: number, pct: number): number {
  return Math.floor((base * (100 + pct)) / 100);
}

export function shipLevel(xp: number): number {
  return Math.min(MAX_SHIP_LEVEL, 1 + Math.floor(xp / XP_PER_LEVEL));
}

/**
 * Derived ship statistics: hull base, then the level growth band, then each
 * fitted module's percentage bonus to its own stat.
 */
export function shipStats(ship: ShipInstance): Record<StatId, number> {
  const hull = HULL_BY_ID[ship.hull];
  if (!hull) throw new Error(`unknown hull ${ship.hull}`);

  const levelPct = (ship.level - 1) * 8;
  const out: Record<StatId, number> = {
    maxHp: applyPct(hull.base.maxHp, levelPct),
    shield: applyPct(hull.base.shield, levelPct),
    power: applyPct(hull.base.power, levelPct),
    speed: hull.base.speed,
    cargo: applyPct(hull.base.cargo, levelPct),
    mining: applyPct(hull.base.mining, levelPct),
    scan: applyPct(hull.base.scan, levelPct),
    firepower: applyPct(hull.base.firepower, levelPct),
  };

  const bonus: Partial<Record<StatId, number>> = {};
  for (const moduleId of Object.values(ship.equip)) {
    if (!moduleId) continue;
    const def = MODULE_BY_ID[moduleId];
    if (!def) continue;
    bonus[def.stat] = (bonus[def.stat] ?? 0) + def.bonusPct;
  }
  for (const [stat, pct] of Object.entries(bonus) as [StatId, number][]) {
    out[stat] = applyPct(out[stat], pct);
  }
  return out;
}

/** Power drawn by fitted modules. A loadout drawing more than it has is invalid. */
export function shipPowerDraw(ship: ShipInstance): number {
  let draw = 0;
  for (const moduleId of Object.values(ship.equip)) {
    if (!moduleId) continue;
    draw += MODULE_BY_ID[moduleId]?.powerDraw ?? 0;
  }
  return draw;
}

export function shipPowerBudget(ship: ShipInstance): { draw: number; capacity: number } {
  return { draw: shipPowerDraw(ship), capacity: shipStats(ship).power };
}

/** Hold contents summed across resources. */
export function holdUsed(ship: ShipInstance): number {
  let used = 0;
  for (const r of RESOURCES) used += ship.hold[r] ?? 0;
  return used;
}

export function holdFree(ship: ShipInstance): number {
  return Math.max(0, shipStats(ship).cargo - holdUsed(ship));
}

/* ------------------------------------------------------------------ travel */

export function nodeDistance(a: string, b: string): number {
  const na = NODE_BY_ID[a];
  const nb = NODE_BY_ID[b];
  if (!na || !nb) throw new Error(`unknown node in distance ${a}->${b}`);
  const dx = na.x - nb.x;
  const dy = na.y - nb.y;
  const dz = na.z - nb.z;
  return Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz));
}

/** Integer seconds of transit. Minimum 10s so adjacent hops stay readable. */
export function travelSeconds(ship: ShipInstance, from: string, to: string): number {
  const speed = Math.max(1, shipStats(ship).speed);
  return Math.max(10, Math.ceil((nodeDistance(from, to) * 120) / speed));
}

/* ------------------------------------------------------------------ survey */

export function surveySeconds(state: GameState, ship: ShipInstance, node: string): number {
  const def = NODE_BY_ID[node];
  const base = def?.surveySeconds ?? 180;
  const lab = state.station.modules['surveylab']?.level ?? 0;
  const scan = shipStats(ship).scan;
  return Math.max(30, Math.floor((base * 150) / (100 + scan + lab * 15)));
}

/* ------------------------------------------------------------------ mining */

export function miningYield(state: GameState, ship: ShipInstance): number {
  const refinery = state.station.modules['refinery']?.level ?? 0;
  const base = shipStats(ship).mining;
  if (base <= 0) return 0;
  return Math.max(1, applyPct(base, refinery * 10));
}

/** Which resource a node currently yields: the one with the largest remainder. */
export function nodeYieldResource(state: GameState, node: string): (typeof RESOURCES)[number] | null {
  const n = state.nodes[node];
  if (!n) return null;
  let best: (typeof RESOURCES)[number] | null = null;
  let bestAmount = 0;
  for (const r of RESOURCES) {
    const amount = n.deposit[r] ?? 0;
    if (amount > bestAmount) {
      bestAmount = amount;
      best = r;
    }
  }
  return best;
}

/* -------------------------------------------------------------- engagement */

/**
 * Abstract engagement strength. Combat is resolved as a seeded comparison of
 * derived attributes, never by the renderer - visuals are interpolated from
 * the resulting events.
 */
export function engagementStrength(ship: ShipInstance): number {
  const s = shipStats(ship);
  return s.firepower + Math.floor(s.maxHp / 4) + Math.floor(s.shield / 3);
}

/** Hostile force currently holding a location, if any. */
export function hostileAt(
  state: GameState,
  node: string,
): { strength: number; name: string; full?: number } | null {
  const h = state.hostiles[node];
  return h && h.strength > 0 ? h : null;
}

/**
 * Strength a ship brings to an engagement: its own, plus half the strength of
 * every other idle ship of yours on station at the same location. This is the
 * first step toward fleets - a second hull parked alongside genuinely matters.
 */
export function fleetStrength(state: GameState, ship: ShipInstance): number {
  let total = engagementStrength(ship);
  for (const other of state.ships) {
    if (other.id === ship.id || other.node !== ship.node || other.job.kind !== 'idle') continue;
    total += Math.floor(engagementStrength(other) / 2);
  }
  return total;
}

/** Number of trust marks earned with the custodian through dialogue choices. */
export interface CombatMods {
  /** Idle friendly ships sharing the fight, excluding the lead. */
  others: ShipInstance[];
  /** Percent of incoming damage screened by escorts. */
  guardPct: number;
  /** Percent of the lead's hull that tenders patch each round. */
  mendPct: number;
  /** Percent bonus to damage dealt when a line hull leads. */
  linePct: number;
}

/**
 * Roles in a fight. Escorts on station screen incoming fire, tenders patch the
 * lead between rounds, and a line hull leading the fight hits harder. Damage
 * taken is shared: the lead absorbs 60% and the rest is split across the ships
 * standing with it.
 */
export function combatMods(state: GameState, ship: ShipInstance): CombatMods {
  const others = state.ships.filter(
    (o) => o.id !== ship.id && o.node === ship.node && o.job.kind === 'idle',
  );
  const role = (s: ShipInstance): string => HULL_BY_ID[s.hull]?.role ?? '';
  const escorts = others.filter((o) => role(o) === 'escort').length;
  const tenders = others.filter((o) => role(o) === 'support').length;
  return {
    others,
    guardPct: Math.min(30, escorts * 15),
    mendPct: Math.min(6, tenders * 3),
    linePct: role(ship) === 'line' ? 10 : 0,
  };
}

export function trustCount(state: GameState): number {
  return state.flags.filter((f) => f.startsWith('trust:')).length;
}

export function activityBlockers(state: GameState, ship: ShipInstance, def: ActivityDef): Blocker[] {
  const out: Blocker[] = [];
  const live = state.activities[def.id];
  if (!live) return [{ code: 'undiscovered', message: 'Activity not yet discovered.' }];
  if (ship.node !== def.node || ship.job.kind === 'travelling') {
    out.push({ code: 'not_on_station', message: 'Ship must be on station at the site.' });
  } else if (ship.job.kind !== 'idle') {
    out.push({ code: 'ship_busy', message: 'Ship is busy.' });
  }
  if (live.readyAt > state.time) {
    out.push({ code: 'cooldown', message: 'Not available again yet.' });
  }
  if (shipStats(ship)[def.stat] < def.min) {
    out.push({ code: 'stat', message: `Needs ${def.stat === 'maxHp' ? 'hull' : def.stat} ${def.min} or better.` });
  }
  if (state.ships.some((s) => s.job.kind === 'activity' && s.job.activityId === def.id)) {
    out.push({ code: 'in_progress', message: 'Another ship is already on this.' });
  }
  return out;
}

export function activityDef(id: string): ActivityDef | undefined {
  return ACTIVITY_BY_ID[id];
}

export const ENGAGEMENT_ROUND_SECONDS = 10;
/** A ship breaks off once its hull falls below this share of maximum. */
export const WITHDRAW_HULL_PCT = 20;

export interface Projection {
  win: boolean;
  rounds: number;
  /** Lead ship hull remaining at the end, as a percentage of maximum. */
  hullPct: number;
  /** Hostile strength left if the ship is forced to withdraw. */
  hostileLeft: number;
}

/**
 * Expected course of an engagement using the middle of each dice range. The
 * real fight rolls every round, so this is a forecast, not a promise.
 */
export function projectEngagement(state: GameState, ship: ShipInstance, hostileStrength: number): Projection {
  const strength = fleetStrength(state, ship);
  const mods = combatMods(state, ship);
  const maxHp = shipStats(ship).maxHp;
  let hostile = hostileStrength;
  let hp = ship.hp;
  let rounds = 0;
  while (rounds < 60) {
    rounds += 1;
    const dealt = Math.max(1, Math.floor((strength * 25 * (100 + mods.linePct)) / 10000));
    const incoming = Math.max(1, Math.floor((hostile * 20 * (100 - mods.guardPct)) / 10000));
    const taken = mods.others.length > 0 ? Math.max(1, Math.floor((incoming * 60) / 100)) : incoming;
    hostile -= dealt;
    hp = Math.max(1, hp - taken);
    if (mods.mendPct > 0) hp = Math.min(maxHp, hp + Math.floor((maxHp * mods.mendPct) / 100));
    if (hostile <= 0) return { win: true, rounds, hullPct: Math.floor((hp * 100) / maxHp), hostileLeft: 0 };
    if (hp * 100 < maxHp * WITHDRAW_HULL_PCT) break;
  }
  return { win: false, rounds, hullPct: Math.floor((hp * 100) / maxHp), hostileLeft: Math.max(0, hostile) };
}

/* ------------------------------------------------------------------ builds */

export function shipyardLevel(state: GameState): number {
  return state.station.modules['shipyard']?.level ?? 0;
}

export function buildSeconds(state: GameState, hullId: string): number {
  const hull = HULL_BY_ID[hullId];
  if (!hull) throw new Error(`unknown hull ${hullId}`);
  const level = shipyardLevel(state);
  const reduction = Math.min(60, Math.max(0, level - 1) * 15);
  return Math.max(30, Math.floor((hull.buildSeconds * (100 - reduction)) / 100));
}

export interface Blocker {
  code: string;
  message: string;
}

export function hullBlockers(state: GameState, hullId: string): Blocker[] {
  const hull = HULL_BY_ID[hullId];
  if (!hull) return [{ code: 'unknown_hull', message: 'No such hull.' }];
  if (hull.storeOnly) {
    return [{ code: 'store_only', message: 'Sold in the store only. The store opens with the online release.' }];
  }
  const out: Blocker[] = [];
  if (!state.flags.includes(`hull:${hullId}`)) {
    out.push({ code: 'not_unlocked', message: 'Blueprint not yet acquired.' });
  }
  if (shipyardLevel(state) < hull.shipyardLevel) {
    out.push({
      code: 'shipyard_level',
      message: `Requires Shipyard level ${hull.shipyardLevel}.`,
    });
  }
  if (!canAfford(state, hull.cost)) {
    out.push({ code: 'cost', message: 'Insufficient resources.' });
  }
  if ((hull.parts ?? 0) > state.parts) {
    out.push({ code: 'parts', message: `Needs ${hull.parts} hull components. You hold ${state.parts}.` });
  }
  return out;
}

export function fabricationBlockers(state: GameState, moduleId: string): Blocker[] {
  const def = MODULE_BY_ID[moduleId];
  if (!def) return [{ code: 'unknown_module', message: 'No such component.' }];
  const out: Blocker[] = [];
  if (def.source !== 'fabricate') {
    out.push({ code: 'not_fabricable', message: 'Recovered hardware. Cannot be fabricated.' });
    return out;
  }
  const refinery = state.station.modules['refinery']?.level ?? 0;
  if (refinery < def.refineryLevel) {
    out.push({ code: 'refinery_level', message: `Requires Refinery level ${def.refineryLevel}.` });
  }
  if (!canAfford(state, def.cost)) {
    out.push({ code: 'cost', message: 'Insufficient resources.' });
  }
  return out;
}

/* -------------------------------------------------------- station upgrades */

export function stationUpgradeCost(moduleKey: string, toLevel: number): Cost | null {
  const def = STATION_MODULE_BY_KEY[moduleKey];
  if (!def || toLevel < 1 || toLevel > def.maxLevel) return null;
  return def.levels[toLevel - 1]?.cost ?? null;
}

export function stationUpgradeSeconds(moduleKey: string, toLevel: number): number {
  const def = STATION_MODULE_BY_KEY[moduleKey];
  return def?.levels[toLevel - 1]?.seconds ?? 0;
}

export function stationUpgradeBlockers(state: GameState, moduleKey: string): Blocker[] {
  const def = STATION_MODULE_BY_KEY[moduleKey];
  if (!def) return [{ code: 'unknown_module', message: 'No such facility.' }];
  const current = state.station.modules[moduleKey];
  if (!current) return [{ code: 'unknown_module', message: 'No such facility.' }];

  const out: Blocker[] = [];
  const next = current.level + 1;

  if (current.upgradingJob !== null) {
    out.push({ code: 'in_progress', message: 'Work already under way.' });
  }
  if (next > def.maxLevel) {
    out.push({ code: 'max_level', message: 'Already at maximum level.' });
    return out;
  }
  if (def.requires) {
    const gate = state.station.modules[def.requires.key];
    if ((gate?.level ?? 0) < def.requires.level) {
      const gateName = STATION_MODULE_BY_KEY[def.requires.key]?.name ?? def.requires.key;
      out.push({
        code: 'prereq',
        message: `Requires ${gateName} level ${def.requires.level}.`,
      });
    }
  }
  if (moduleKey !== 'command' && next > (state.station.modules['command']?.level ?? 0) + 1) {
    out.push({ code: 'command_tier', message: 'Command Core tier too low.' });
  }
  const cost = def.levels[next - 1]?.cost ?? {};
  if (!canAfford(state, cost)) {
    out.push({ code: 'cost', message: 'Insufficient resources.' });
  }
  const power = stationPowerIf(state, moduleKey, next);
  if (power.net < 0) {
    out.push({
      code: 'power',
      message: `Needs ${-power.net} more power. Upgrade the Fusion Plant.`,
    });
  }
  return out;
}

/* ---------------------------------------------------------------- missions */

export function missionStationPrereqMet(state: GameState, def: MissionDef): boolean {
  for (const req of def.stationPrereq ?? []) {
    if ((state.station.modules[req.key]?.level ?? 0) < req.level) return false;
  }
  return true;
}

export function missionPrereqMet(state: GameState, def: MissionDef): boolean {
  for (const id of def.prereq) {
    if (state.missions[id]?.phase !== 'completed') return false;
  }
  return missionStationPrereqMet(state, def);
}

/** Objectives are satisfied when every one reports its required count. */
export function objectiveTarget(def: MissionDef, index: number): number {
  const obj = def.objectives[index];
  if (!obj) return 0;
  return obj.kind === 'deliver' ? obj.amount : 1;
}

export function missionObjectivesMet(state: GameState, missionId: string): boolean {
  const def = MISSION_BY_ID[missionId];
  const live = state.missions[missionId];
  if (!def || !live) return false;
  return def.objectives.every(
    (_, i) => (live.progress[i] ?? 0) >= objectiveTarget(def, i),
  );
}

/* ------------------------------------------------------------------- slots */

export function slotAccepts(hullId: string, slot: SlotId): boolean {
  return HULL_BY_ID[hullId]?.slots.includes(slot) ?? false;
}

export function fitBlockers(
  state: GameState,
  ship: ShipInstance,
  slot: SlotId,
  moduleId: string,
): Blocker[] {
  const def = MODULE_BY_ID[moduleId];
  const out: Blocker[] = [];
  if (!def) return [{ code: 'unknown_module', message: 'No such component.' }];
  if (ship.node !== state.station.node || ship.job.kind === 'travelling') {
    out.push({ code: 'not_docked', message: 'Ship must be docked at Tallow Station to refit.' });
  }
  if (def.slot !== slot) {
    out.push({ code: 'wrong_slot', message: `${def.name} is a ${def.slot} component.` });
  }
  if (!slotAccepts(ship.hull, slot)) {
    out.push({ code: 'no_such_slot', message: 'This hull has no such slot.' });
  }
  if (ship.job.kind !== 'idle') {
    out.push({ code: 'ship_busy', message: 'Ship must be idle to refit.' });
  }

  // Power is checked against the loadout that would result, with the current
  // occupant of the slot removed first.
  const trial: ShipInstance = { ...ship, equip: { ...ship.equip, [slot]: moduleId } };
  const budget = shipPowerBudget(trial);
  if (budget.draw > budget.capacity) {
    out.push({
      code: 'power',
      message: `Loadout would draw ${budget.draw} of ${budget.capacity} available power.`,
    });
  }
  return out;
}

/** Repair cost scales with missing hull points. */
export function repairCost(ship: ShipInstance, dockLevel = 1): Cost {
  const missing = Math.max(0, shipStats(ship).maxHp - ship.hp);
  const pct = 100 - Math.min(40, Math.max(0, dockLevel - 1) * 20);
  return { credits: Math.ceil((missing * 3 * pct) / 100), alloy: Math.ceil((Math.ceil(missing / 4) * pct) / 100) };
}

export function repairDockLevel(state: GameState): number {
  return state.station.modules['repairdock']?.level ?? 0;
}

/* ------------------------------------------------------------------ wrecks */

function scaleCost(cost: Cost, pct: number): Cost {
  const out: Cost = {};
  if (cost.credits) out.credits = Math.ceil((cost.credits * pct) / 100);
  if (cost.alloy) out.alloy = Math.ceil((cost.alloy * pct) / 100);
  if (cost.silicate) out.silicate = Math.ceil((cost.silicate * pct) / 100);
  if (cost.volatile) out.volatile = Math.ceil((cost.volatile * pct) / 100);
  return out;
}

/** What the fleet yard charges to put a recovered wreck back into service. */
export function restoreCost(wreckId: string): Cost {
  const wreck = WRECK_BY_ID[wreckId];
  const hull = wreck ? HULL_BY_ID[wreck.hull] : undefined;
  if (!wreck || !hull) return {};
  return scaleCost(hull.cost, RESTORE_PCT[wreck.condition]);
}

export function restoreSeconds(state: GameState, wreckId: string): number {
  const wreck = WRECK_BY_ID[wreckId];
  if (!wreck) return 0;
  return Math.max(30, Math.floor((buildSeconds(state, wreck.hull) * RESTORE_PCT[wreck.condition]) / 100));
}

export function restoreBlockers(state: GameState, wreckId: string): Blocker[] {
  const wreck = WRECK_BY_ID[wreckId];
  const hull = wreck ? HULL_BY_ID[wreck.hull] : undefined;
  if (!wreck || !hull) return [{ code: 'unknown_wreck', message: 'No such wreck.' }];
  const out: Blocker[] = [];
  if (state.wrecks[wreckId] !== 'yard') {
    out.push({ code: 'not_in_yard', message: 'Tow the wreck to Tallow first.' });
  }
  if (shipyardLevel(state) < hull.shipyardLevel) {
    out.push({ code: 'shipyard_level', message: `Requires Shipyard level ${hull.shipyardLevel}.` });
  }
  if (!canAfford(state, restoreCost(wreckId))) {
    out.push({ code: 'cost', message: 'Insufficient resources.' });
  }
  const parts = restoreParts(wreckId);
  if (parts > state.parts) {
    out.push({ code: 'parts', message: `Needs ${parts} hull components. You hold ${state.parts}.` });
  }
  return out;
}

/** Wrecks located and still drifting at a site. */
export function wrecksAt(state: GameState, node: string): string[] {
  return Object.keys(state.wrecks)
    .filter((id) => state.wrecks[id] === 'found' && WRECK_BY_ID[id]?.node === node)
    .sort();
}

/** Hull components a restoration consumes. */
export function restoreParts(wreckId: string): number {
  const wreck = WRECK_BY_ID[wreckId];
  const hull = wreck ? HULL_BY_ID[wreck.hull] : undefined;
  if (!wreck || !hull?.parts) return 0;
  return Math.ceil((hull.parts * RESTORE_PCT[wreck.condition]) / 100);
}

/* ---------------------------------------------------------- crafting, drones */

export function partsCost(count: number): Cost {
  return {
    alloy: (PARTS_RECIPE['alloy'] ?? 0) * count,
    silicate: (PARTS_RECIPE['silicate'] ?? 0) * count,
    volatile: (PARTS_RECIPE['volatile'] ?? 0) * count,
  };
}

export function droneSlots(state: GameState): number {
  return DRONE_SLOTS[state.station.modules['dronebay']?.level ?? 0] ?? 0;
}

/** Units one drone delivers each interval. */
export function droneYield(state: GameState): number {
  const level = state.station.modules['dronebay']?.level ?? 0;
  return level <= 0 ? 0 : 4 + level * 2;
}

export function droneBlockers(state: GameState, node: string): Blocker[] {
  const def = NODE_BY_ID[node];
  const live = state.nodes[node];
  if (!def || !live) return [{ code: 'unknown_node', message: 'No such site.' }];
  const out: Blocker[] = [];
  if (droneSlots(state) <= 0) out.push({ code: 'no_bay', message: 'Build a Drone Bay at Tallow first.' });
  else if (state.drones.length >= droneSlots(state)) out.push({ code: 'no_slot', message: 'Every drone is already assigned.' });
  if (state.drones.some((d) => d.node === node)) out.push({ code: 'taken', message: 'A drone already works this site.' });
  if (!live.discovered || (def.surveyable && !live.surveyed)) out.push({ code: 'unsurveyed', message: 'Survey the site first.' });
  if (!nodeYieldResource(state, node)) out.push({ code: 'empty', message: 'Nothing left to gather here.' });
  if (hostileAt(state, node)) out.push({ code: 'hostiles', message: 'Hostiles hold this site.' });
  return out;
}

/* ---------------------------------------------------------------- research */

/** Blueprints a manufacturer's research can still yield. Legendary hulls are wreck-only. */
export function researchPool(state: GameState, manufacturer: string): string[] {
  return HULLS.filter(
    (h) =>
      h.manufacturer === manufacturer &&
      !h.storeOnly &&
      h.rarity !== 'legendary' &&
      !state.flags.includes(`hull:${h.id}`),
  ).map((h) => h.id);
}

export function researchBlockers(state: GameState, manufacturer: string): Blocker[] {
  const out: Blocker[] = [];
  if ((state.station.modules['surveylab']?.level ?? 0) < 1) {
    out.push({ code: 'no_lab', message: 'Requires a Survey Lab at Tallow Station.' });
  }
  if (researchPool(state, manufacturer).length === 0) {
    out.push({ code: 'pool_empty', message: 'No blueprints left to find from this yard.' });
  }
  if (state.research < RESEARCH_COST) {
    out.push({ code: 'points', message: `Needs ${RESEARCH_COST} research points. You hold ${state.research}.` });
  }
  return out;
}
