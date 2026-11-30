import {
  ACTIVITY_BY_ID,
  BUY_PRICE_PCT,
  DOCTRINE_BY_ID,
  DRONE_SLOTS,
  HOLLOWS_MARKET_PCT,
  INCURSION_NODE_KINDS,
  INCURSION_STRENGTH,
  PARTS_MAX_RUN,
  PARTS_SECONDS,
  REFINE_INPUT,
  REFINE_MAX_BATCHES,
  REFINE_OUTPUT,
  REFINE_SECONDS,
  HULLS,
  HULL_BY_ID,
  MISSION_BY_ID,
  MODULE_BY_ID,
  NODES,
  NODE_BY_ID,
  PARTS_RECIPE,
  RECLAMATION_BY_NODE,
  RECLAMATION_SITES,
  RESEARCH_COST,
  RESOURCE_PRICES,
  RESTORE_PCT,
  STATION_MODULE_BY_KEY,
  WRECK_BY_ID,
} from '../content';
import type { ReclamationStageDef } from '../content/reclamation';
import type { ActivityDef, Battery, Cost, DoctrineDef, MissionDef, StatId } from '../content/types';
import { canAfford, stationPowerIf, storageCap } from './ledger';
import type { DamageType, FleetState, Formation, GameState, HostileForce, Point, RangeBand, RefinedId, ResourceId, ShipInstance, SlotId } from './types';
import { FORMATIONS, REFINED, RESOURCES } from './types';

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
  return Math.max(0, Math.floor((base * (100 + Math.max(-100, pct))) / 100));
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
    // Ultra components pay for their bonus with another stat.
    if (def.malus) bonus[def.malus.stat] = (bonus[def.malus.stat] ?? 0) - def.malus.pct;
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

/** Pseudo node id for a ship holding in open space; its position is `ship.at`. */
export const SPACE = 'space';

/** How far out a ship may be sent: inside the outer range ring, near the plane. */
export const SPACE_RADIUS = 260;
export const SPACE_HEIGHT = 80;

export function inBounds(p: Point): boolean {
  return p.x * p.x + p.z * p.z <= SPACE_RADIUS * SPACE_RADIUS && Math.abs(p.y) <= SPACE_HEIGHT;
}

export function nodePoint(id: string): Point {
  const n = NODE_BY_ID[id];
  if (!n) throw new Error(`unknown node ${id}`);
  return { x: n.x, y: n.y, z: n.z };
}

export function pointDistance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz));
}

/**
 * Where a ship is at `time`, in whole units. Travel is linear between the two
 * ends of the leg, so a ship redirected mid-course leaves from exactly here.
 */
export function shipPoint(ship: ShipInstance, time: number): Point {
  const job = ship.job;
  if (job.kind === 'travelling') {
    const a = job.fromAt ?? nodePoint(job.from);
    const b = job.toAt ?? nodePoint(job.to);
    const span = Math.max(1, job.arrivesAt - job.departedAt);
    const t = Math.min(span, Math.max(0, time - job.departedAt));
    const lerp = (p: number, q: number): number => p + Math.trunc(((q - p) * t) / span);
    return { x: lerp(a.x, b.x), y: lerp(a.y, b.y), z: lerp(a.z, b.z) };
  }
  if (ship.node === SPACE && ship.at) return { ...ship.at };
  return nodePoint(ship.node);
}

/**
 * Spacing between ships of a group sent to one point in open space, and the
 * spot the `index`-th ship takes around that point: the first takes the point
 * itself, the next six a ring of hexagon corners around it, the next six a
 * ring twice as wide, and so on. Integer offsets, so the client and the
 * server put every ship on exactly the same spot.
 */
export const GROUP_SPREAD = 7;

const HEX_RING: readonly [number, number][] = [
  [7, 0],
  [4, 6],
  [-4, 6],
  [-7, 0],
  [-4, -6],
  [4, -6],
];

export function spreadPoint(point: Point, index: number): Point {
  if (index <= 0) return { x: point.x, y: point.y, z: point.z };
  const ring = Math.ceil(index / 6);
  const [dx, dz] = HEX_RING[index % 6] ?? [0, 0];
  const spot = { x: point.x + dx * ring, y: point.y, z: point.z + dz * ring };
  return inBounds(spot) ? spot : { x: point.x, y: point.y, z: point.z };
}

/** Integer seconds of transit. Minimum 10s so adjacent hops stay readable. */
export function travelSeconds(ship: ShipInstance, from: string | Point, to: string | Point): number {
  const speed = Math.max(1, shipStats(ship).speed);
  const a = typeof from === 'string' ? nodePoint(from) : from;
  const b = typeof to === 'string' ? nodePoint(to) : to;
  return Math.max(10, Math.ceil((pointDistance(a, b) * 120) / speed));
}

/* ------------------------------------------------------------------ fleets */

export const FLEET_NAME_MAX = 24;
/** Fleets a campaign may hold at once. */
export const MAX_FLEETS = 12;

/**
 * A fleet name as the rules store it: control characters stripped, outer
 * whitespace trimmed, runs of spaces collapsed. Returns '' for a name that is
 * empty or too long once cleaned, which the caller refuses.
 */
export function cleanFleetName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  return name.length >= 1 && name.length <= FLEET_NAME_MAX ? name : '';
}

/** Fleet ids in ascending order, for stable iteration. */
export function fleetIds(state: GameState): number[] {
  return Object.keys(state.fleets ?? {})
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n))
    .sort((a, b) => a - b);
}

export function fleetById(state: GameState, fleetId: number): FleetState | undefined {
  return state.fleets?.[String(fleetId)];
}

/** The fleet a ship belongs to, if any. */
export function fleetOf(state: GameState, shipId: number): { id: number; fleet: FleetState } | null {
  for (const id of fleetIds(state)) {
    const fleet = fleetById(state, id);
    if (fleet?.ships.includes(shipId)) return { id, fleet };
  }
  return null;
}

/** Member ships in id order, skipping ids that no longer exist. */
export function fleetShips(state: GameState, fleet: FleetState): ShipInstance[] {
  return fleet.ships.map((id) => state.ships.find((s) => s.id === id)).filter((s): s is ShipInstance => s !== undefined);
}

/** Ships in no fleet, in id order. */
export function unassignedShips(state: GameState): ShipInstance[] {
  const taken = new Set<number>();
  for (const id of fleetIds(state)) for (const s of fleetById(state, id)?.ships ?? []) taken.add(s);
  return state.ships.filter((s) => !taken.has(s.id)).sort((a, b) => a.id - b.id);
}

/**
 * The ship that leads a fleet into a fight at a location: the flagship when it
 * is idle there, else the lowest-numbered idle member there. Null when no
 * member is idle at that location.
 */
export function fleetLeadAt(state: GameState, fleet: FleetState, node: string): ShipInstance | null {
  const idle = fleetShips(state, fleet).filter((s) => s.node === node && s.job.kind === 'idle');
  return idle.find((s) => s.id === fleet.flagship) ?? idle[0] ?? null;
}

/**
 * What the whole fleet would bring to an engagement led by its flagship in a
 * formation: the flagship's effective strength plus half of every other
 * member's, the same shares `fleetStrength` uses, judged against the doctrine
 * holding the flagship's location (none if it is clear). A paper figure for
 * the fleet table; the real fight only counts ships actually on station.
 */
export function fleetCombinedStrength(state: GameState, fleet: FleetState, formation: Formation): number {
  const members = fleetShips(state, fleet);
  const lead = members.find((s) => s.id === fleet.flagship) ?? members[0];
  if (!lead) return 0;
  const band = FORMATION_DEFS[formation].band;
  const doctrine = lead.node === SPACE ? null : doctrineAt(state, lead.node);
  let total = effectiveStrength(lead, band, doctrine);
  for (const other of members) {
    if (other.id === lead.id) continue;
    total += Math.floor(effectiveStrength(other, band, doctrine) / 2);
  }
  return total;
}

/* ------------------------------------------------------------------ survey */

export function surveySeconds(state: GameState, ship: ShipInstance, node: string): number {
  const def = NODE_BY_ID[node];
  const base = def?.surveySeconds ?? 180;
  const lab = state.station.modules['surveylab']?.level ?? 0;
  const scan = shipStats(ship).scan + fleetScanBonus(state);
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
export function hostileAt(state: GameState, node: string): HostileForce | null {
  const h = state.hostiles[node];
  return h && h.strength > 0 ? h : null;
}

/* -------------------------------------------------------------- incursions */

/** Sites an incursion could hold right now: charted belts and outposts with nobody else there. */
export function incursionSites(state: GameState): string[] {
  return NODES.filter(
    (n) => INCURSION_NODE_KINDS.includes(n.kind) && n.id !== state.station.node && state.nodes[n.id]?.discovered && !hostileAt(state, n.id),
  ).map((n) => n.id);
}

/** Strength an incursion arrives with, scaled to the fleet so it stays a fight worth having. */
export function incursionStrength(state: GameState): number {
  const fleet = state.ships.reduce((total, s) => total + engagementStrength(s), 0);
  const raw = INCURSION_STRENGTH.floor + Math.floor((fleet * INCURSION_STRENGTH.fleetPct) / 100);
  return Math.max(INCURSION_STRENGTH.min, Math.min(INCURSION_STRENGTH.max, raw));
}

/** Incursions currently holding a site, with where and until when. */
export function activeIncursions(state: GameState): { node: string; force: HostileForce }[] {
  return Object.entries(state.hostiles)
    .filter(([, f]) => f.incursion && f.strength > 0)
    .map(([node, force]) => ({ node, force }))
    .sort((a, b) => a.node.localeCompare(b.node));
}

/** True once the Shelf has started sending trouble: chapter one settled. */
export function incursionsOpen(state: GameState): boolean {
  return state.flags.includes('chapter_1_complete');
}

/** How the force at a location fights, or null for a force with no doctrine. */
export function doctrineAt(state: GameState, node: string): DoctrineDef | null {
  const id = hostileAt(state, node)?.doctrine;
  return id ? (DOCTRINE_BY_ID[id] ?? null) : null;
}

/* ------------------------------------------------- types, ranges, formations */

export interface FormationDef {
  id: Formation;
  name: string;
  /** Distance the formation holds the fight at. */
  band: RangeBand;
  /** Percent added to damage dealt. */
  dealtPct: number;
  /** Percent added to damage taken. */
  takenPct: number;
  /** Share of incoming damage the lead absorbs when others stand with it. */
  leadSharePct: number;
  /** Percent of incoming fire each escort screens, and the cap on the total. */
  guardPer: number;
  guardCap: number;
  blurb: string;
}

export const FORMATION_DEFS: Readonly<Record<Formation, FormationDef>> = {
  line: {
    id: 'line',
    name: 'Line',
    band: 'medium',
    dealtPct: 0,
    takenPct: 0,
    leadSharePct: 60,
    guardPer: 15,
    guardCap: 30,
    blurb: 'Hold at medium range and trade fire. No bonus and no penalty.',
  },
  screen: {
    id: 'screen',
    name: 'Screen',
    band: 'medium',
    dealtPct: -10,
    takenPct: 0,
    leadSharePct: 45,
    guardPer: 20,
    guardCap: 45,
    blurb: 'Escorts forward at medium range. They stop more, the lead takes less, and the fleet hits 10% softer.',
  },
  standoff: {
    id: 'standoff',
    name: 'Standoff',
    band: 'long',
    dealtPct: -15,
    takenPct: 0,
    leadSharePct: 60,
    guardPer: 15,
    guardCap: 30,
    blurb: 'Keep the range open. Long guns work at full effect, anything built for a brawl does not, and the fleet hits 15% softer.',
  },
  wedge: {
    id: 'wedge',
    name: 'Wedge',
    band: 'close',
    dealtPct: 15,
    takenPct: 15,
    leadSharePct: 60,
    guardPer: 15,
    guardCap: 30,
    blurb: 'Drive in to close range. 15% more damage both ways.',
  },
};

const BAND_INDEX: Readonly<Record<RangeBand, number>> = { long: 0, medium: 1, close: 2 };

/** Percent of full effect a battery built for `built` has when the fight is held at `held`. */
export function rangePct(built: RangeBand, held: RangeBand): number {
  return 100 - 25 * Math.abs(BAND_INDEX[built] - BAND_INDEX[held]);
}

/** Percent of full effect a damage type has against a doctrine. */
export function typePct(damage: DamageType, doctrine: DoctrineDef | null): number {
  if (!doctrine) return 100;
  if (doctrine.weak === damage) return 125;
  if (doctrine.resist === damage) return 75;
  return 100;
}

/** The guns a ship fights with: a fitted weapon component, else the hull's own. */
export function shipBattery(ship: ShipInstance): Battery {
  const fitted = ship.equip.weapon ? MODULE_BY_ID[ship.equip.weapon]?.battery : undefined;
  return fitted ?? HULL_BY_ID[ship.hull]?.battery ?? { damage: 'kinetic', range: 'medium' };
}

/**
 * Percent of incoming fire a ship's own fit blunts. Armour stops kinetic
 * rounds and shield generators stop beams; better components stop more.
 * Explosive ordnance is not blunted by either: it has to be shot down, which
 * is the escorts' job (see `combatMods`).
 */
export function mitigationPct(ship: ShipInstance, damage: DamageType | null): number {
  const slot: SlotId | null = damage === 'kinetic' ? 'armor' : damage === 'energy' ? 'shield' : null;
  if (!slot) return 0;
  const fitted = ship.equip[slot];
  const def = fitted ? MODULE_BY_ID[fitted] : undefined;
  return def ? 6 + def.rarity * 4 : 0;
}

/** A ship's strength in this fight: its own, scaled by range and by what the enemy resists. */
export function effectiveStrength(ship: ShipInstance, band: RangeBand, doctrine: DoctrineDef | null): number {
  const battery = shipBattery(ship);
  return Math.floor(
    (engagementStrength(ship) * rangePct(battery.range, band) * typePct(battery.damage, doctrine)) / 10000,
  );
}

/**
 * Strength a ship brings to an engagement: its own, plus half the strength of
 * every other idle ship of yours on station at the same location. Each ship's
 * share is scaled by how well its guns suit the range the formation holds and
 * the force it is shooting at.
 */
export function fleetStrength(state: GameState, ship: ShipInstance, formation: Formation = 'line'): number {
  const band = FORMATION_DEFS[formation].band;
  const doctrine = doctrineAt(state, ship.node);
  let total = effectiveStrength(ship, band, doctrine);
  for (const other of state.ships) {
    if (other.id === ship.id || other.node !== ship.node || other.job.kind !== 'idle') continue;
    total += Math.floor(effectiveStrength(other, band, doctrine) / 2);
  }
  return total;
}

export interface CombatMods {
  formation: FormationDef;
  /** Idle friendly ships sharing the fight, excluding the lead. */
  others: ShipInstance[];
  /** Percent of incoming damage screened by escorts. */
  guardPct: number;
  /** Percent of the lead's hull that tenders patch each round. */
  mendPct: number;
  /** Percent bonus to damage dealt: a line hull leading, plus the formation. */
  dealtPct: number;
  /** Percent of full effect the hostile guns have at the range held. */
  hostileRangePct: number;
  /** Percent of what gets through that the lead's own fit blunts. */
  mitigationPct: number;
  /** Incoming damage as parts per million of hostile strength times the dice roll. */
  takenPpm: number;
  /** Share of incoming damage the lead absorbs when others stand with it. */
  leadSharePct: number;
}

/**
 * Everything that shapes a fight. Escorts on station screen incoming fire
 * (and screen explosive ordnance half as well again), tenders patch the lead
 * between rounds, and a line hull leading the fight hits harder. The formation
 * sets the range, which decides how much of each side's fire lands.
 */
export function combatMods(state: GameState, ship: ShipInstance, formation: Formation = 'line'): CombatMods {
  const def = FORMATION_DEFS[formation];
  const doctrine = doctrineAt(state, ship.node);
  const others = state.ships.filter(
    (o) => o.id !== ship.id && o.node === ship.node && o.job.kind === 'idle',
  );
  const role = (s: ShipInstance): string => HULL_BY_ID[s.hull]?.role ?? '';
  const escorts = others.filter((o) => role(o) === 'escort').length;
  const tenders = others.filter((o) => role(o) === 'support').length;
  const per = doctrine?.damage === 'explosive' ? Math.floor((def.guardPer * 3) / 2) : def.guardPer;
  const guardPct = Math.min(def.guardCap, escorts * per);
  const hostileRangePct = doctrine ? rangePct(doctrine.range, def.band) : 100;
  const mitigation = mitigationPct(ship, doctrine?.damage ?? null);
  return {
    formation: def,
    others,
    guardPct,
    mendPct: Math.min(6, tenders * 3),
    dealtPct: (role(ship) === 'line' ? 10 : 0) + def.dealtPct,
    hostileRangePct,
    mitigationPct: mitigation,
    takenPpm: Math.floor(((100 - guardPct) * hostileRangePct * (100 + def.takenPct) * (100 - mitigation)) / 100),
    leadSharePct: def.leadSharePct,
  };
}

/** Damage dealt this round for a dice roll (a percentage of fleet strength). */
export function roundDealt(strength: number, roll: number, mods: CombatMods): number {
  return Math.max(1, Math.floor((strength * roll * (100 + mods.dealtPct)) / 10000));
}

/** Damage arriving this round, before it is shared across the ships present. */
export function roundIncoming(hostile: number, roll: number, mods: CombatMods): number {
  return Math.max(1, Math.floor((hostile * roll * mods.takenPpm) / 100_000_000));
}

/** The lead's share of incoming damage. */
export function leadTaken(incoming: number, mods: CombatMods): number {
  return mods.others.length > 0 ? Math.max(1, Math.floor((incoming * mods.leadSharePct) / 100)) : incoming;
}

/** Number of trust marks earned with the custodian through dialogue choices. */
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
  if (shipStats(ship)[def.stat] + (def.stat === 'scan' ? fleetScanBonus(state) : 0) < def.min) {
    out.push({ code: 'stat', message: `Needs ${def.stat === 'maxHp' ? 'hull' : def.stat} ${def.min} or better.` });
  }
  if (state.ships.some((s) => s.job.kind === 'activity' && s.job.activityId === def.id)) {
    out.push({ code: 'in_progress', message: 'Another ship is already on this.' });
  }
  if (hostileAt(state, def.node)) {
    out.push({ code: 'hostiles', message: 'Hostiles hold this site. Clear them first.' });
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
export function projectEngagement(
  state: GameState,
  ship: ShipInstance,
  hostileStrength: number,
  formation: Formation = 'line',
): Projection {
  const strength = fleetStrength(state, ship, formation);
  const mods = combatMods(state, ship, formation);
  const maxHp = shipStats(ship).maxHp;
  let hostile = hostileStrength;
  let hp = ship.hp;
  let rounds = 0;
  while (rounds < 60) {
    rounds += 1;
    const dealt = roundDealt(strength, 25, mods);
    const taken = leadTaken(roundIncoming(hostile, 20, mods), mods);
    hostile -= dealt;
    hp = Math.max(1, hp - taken);
    if (mods.mendPct > 0) hp = Math.min(maxHp, hp + Math.floor((maxHp * mods.mendPct) / 100));
    if (hostile <= 0) return { win: true, rounds, hullPct: Math.floor((hp * 100) / maxHp), hostileLeft: 0 };
    if (hp * 100 < maxHp * WITHDRAW_HULL_PCT) break;
  }
  return { win: false, rounds, hullPct: Math.floor((hp * 100) / maxHp), hostileLeft: Math.max(0, hostile) };
}

/**
 * The formation with the best forecast: a win that leaves the most hull, or
 * failing that the one that leaves the least of the hostile force standing.
 */
export function bestFormation(state: GameState, ship: ShipInstance, hostileStrength: number): Formation {
  let best: Formation = 'line';
  let bestScore = -Infinity;
  for (const f of FORMATIONS) {
    const p = projectEngagement(state, ship, hostileStrength, f);
    const score = p.win ? 1_000_000 + p.hullPct * 100 - p.rounds : -p.hostileLeft;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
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

/** Refined materials a run of hull components consumes. */
export function partsCost(count: number): Record<RefinedId, number> {
  return {
    plating: PARTS_RECIPE.plating * count,
    ceramic: PARTS_RECIPE.ceramic * count,
    reagent: PARTS_RECIPE.reagent * count,
  };
}

export function refineryLevel(state: GameState): number {
  return state.station.modules['refinery']?.level ?? 0;
}

export function fabricatorLevel(state: GameState): number {
  return state.station.modules['fabricator']?.level ?? 0;
}

/** Refinery runs in flight. The refinery takes one run per level at a time. */
export function refineRuns(state: GameState): number {
  return state.jobs.filter((j) => j.kind === 'refine_done').length;
}

export function refineSeconds(state: GameState, batches: number): number {
  return batches * (REFINE_SECONDS[refineryLevel(state)] ?? 0);
}

/** Refinery lines: one per level, plus one once Deepwell refines for you. */
export function refineLines(state: GameState): number {
  const level = refineryLevel(state);
  return level < 1 ? 0 : level + (reclaimedStage(state, 'deepwell') >= 3 ? 1 : 0);
}

export function refineBlockers(state: GameState, resource: ResourceId, batches: number): Blocker[] {
  if (!REFINE_OUTPUT[resource]) return [{ code: 'bad_resource', message: 'That cannot be refined.' }];
  if (!Number.isInteger(batches) || batches < 1 || batches > REFINE_MAX_BATCHES) {
    return [{ code: 'bad_count', message: `Refine between 1 and ${REFINE_MAX_BATCHES} batches at a time.` }];
  }
  const out: Blocker[] = [];
  const lines = refineLines(state);
  if (lines < 1) out.push({ code: 'no_refinery', message: 'Requires a Refinery.' });
  else if (refineRuns(state) >= lines) {
    out.push({ code: 'busy', message: lines === 1 ? 'The refinery is already running.' : 'Every refinery line is running.' });
  }
  if (state.stock[resource] < batches * REFINE_INPUT) {
    out.push({ code: 'cost', message: `Needs ${batches * REFINE_INPUT} ${resource}.` });
  }
  return out;
}

/** Fabricator runs in flight. The fabricator takes one run per level at a time. */
export function partsRuns(state: GameState): number {
  return state.jobs.filter((j) => j.kind === 'parts_done').length;
}

export function partsSeconds(state: GameState, count: number): number {
  return count * (PARTS_SECONDS[fabricatorLevel(state)] ?? 0);
}

export function canAffordRefined(state: GameState, cost: Partial<Record<RefinedId, number>>): boolean {
  return REFINED.every((r) => (cost[r] ?? 0) <= state.refined[r]);
}

export function partsBlockers(state: GameState, count: number): Blocker[] {
  if (!Number.isInteger(count) || count < 1 || count > PARTS_MAX_RUN) {
    return [{ code: 'bad_count', message: `Fabricate between 1 and ${PARTS_MAX_RUN} components at a time.` }];
  }
  const out: Blocker[] = [];
  const level = fabricatorLevel(state);
  if (level < 1) out.push({ code: 'no_fabricator', message: 'Requires a Fabricator.' });
  else if (partsRuns(state) >= level) {
    out.push({ code: 'busy', message: level === 1 ? 'The fabricator is already running.' : 'Every fabricator line is running.' });
  }
  if (!canAffordRefined(state, partsCost(count))) {
    out.push({ code: 'cost', message: 'Not enough refined materials for that many components.' });
  }
  return out;
}

/** Hull components already on the fabricator line. */
export function partsIncoming(state: GameState): number {
  return state.jobs.reduce((n, j) => (j.kind === 'parts_done' ? n + (j.count ?? 0) : n), 0);
}

/** Drones the bay can field, plus one flown from the Hollows once they are reclaimed. */
export function droneSlots(state: GameState): number {
  const bay = DRONE_SLOTS[state.station.modules['dronebay']?.level ?? 0] ?? 0;
  return bay < 1 ? 0 : bay + (reclaimedStage(state, 'hollows') >= 3 ? 1 : 0);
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

/* ------------------------------------------------------------------ market */

/** Percent of the sell price the standing order charges to buy: cheaper once the Hollows trade. */
export function buyPricePct(state: GameState): number {
  return reclaimedStage(state, 'hollows') >= 3 ? HOLLOWS_MARKET_PCT : BUY_PRICE_PCT;
}

/** Credits to buy `amount` units, rounded up so the player never gets a fraction free. */
export function buyCost(state: GameState, resource: ResourceId, amount: number): number {
  const price = RESOURCE_PRICES[resource] ?? 0;
  return Math.ceil((amount * price * buyPricePct(state)) / 100);
}

/** Most units of a resource the warehouse can take right now. */
export function buyRoom(state: GameState, resource: ResourceId): number {
  return Math.max(0, storageCap(state) - state.stock[resource]);
}

export function buyBlockers(state: GameState, resource: ResourceId, amount: number): Blocker[] {
  if (!RESOURCES.includes(resource) || (RESOURCE_PRICES[resource] ?? 0) <= 0) {
    return [{ code: 'no_market', message: 'Tallow has no standing order for that.' }];
  }
  if (!Number.isInteger(amount) || amount <= 0) {
    return [{ code: 'bad_amount', message: 'Buy quantity must be a positive whole number.' }];
  }
  const out: Blocker[] = [];
  if (amount > buyRoom(state, resource)) {
    out.push({ code: 'no_room', message: `The warehouse has room for ${buyRoom(state, resource)} more ${resource}.` });
  }
  if (buyCost(state, resource, amount) > state.credits) out.push({ code: 'cost', message: 'Insufficient credits.' });
  return out;
}

/* ------------------------------------------------------------- reclamation */

/** Stages of reclamation finished at a derelict site, 0 to 3. */
export function reclaimedStage(state: GameState, node: string): number {
  return state.reclamation[node]?.stage ?? 0;
}

/** The stage that would start next at a site, or null once it is a working outpost. */
export function nextReclaimStage(state: GameState, node: string): ReclamationStageDef | null {
  const site = RECLAMATION_BY_NODE[node];
  if (!site) return null;
  return site.stages[reclaimedStage(state, node)] ?? null;
}

/** Fleet-wide scan bonus from the Needle relay. */
export function fleetScanBonus(state: GameState): number {
  return reclaimedStage(state, 'needle') >= 3 ? 30 : 0;
}

/** Every site brought all the way back. */
export function reclamationComplete(state: GameState): boolean {
  return RECLAMATION_SITES.every((s) => reclaimedStage(state, s.node) >= 3);
}

export function reclaimBlockers(state: GameState, node: string): Blocker[] {
  const site = RECLAMATION_BY_NODE[node];
  if (!site) return [{ code: 'no_site', message: 'Nothing here to reclaim.' }];
  const live = state.reclamation[node];
  const stage = nextReclaimStage(state, node);
  if (!stage) return [{ code: 'complete', message: `${site.outpost} is fully reclaimed.` }];
  const out: Blocker[] = [];
  if (live?.job !== null && live?.job !== undefined) {
    out.push({ code: 'in_progress', message: 'Crews are already at work on this stage.' });
    return out;
  }
  if (site.capstone) {
    if (!state.flags.includes('chapter_3_complete')) {
      out.push({ code: 'story', message: 'The Marker cannot be touched until the instrument is executed.' });
    }
    const others = RECLAMATION_SITES.filter((s) => !s.capstone && reclaimedStage(state, s.node) < 3);
    if (others.length > 0) {
      out.push({ code: 'capstone', message: `Reclaim ${others.map((s) => NODE_BY_ID[s.node]?.name ?? s.node).join(', ')} first.` });
    }
  }
  if (!state.nodes[node]?.surveyed) out.push({ code: 'unsurveyed', message: 'Survey the site first.' });
  if (hostileAt(state, node)) out.push({ code: 'hostiles', message: 'Hostiles hold this site. Clear them first.' });
  if (!state.ships.some((s) => s.node === node && s.job.kind === 'idle')) {
    out.push({ code: 'no_ship', message: 'Needs an idle ship of yours on station to land the crews.' });
  }
  if (stage.credits > state.credits) out.push({ code: 'cost', message: `Needs ${stage.credits} credits.` });
  if (!canAffordRefined(state, stage.refined)) {
    out.push({ code: 'refined', message: `Needs ${stage.refined.plating} plating, ${stage.refined.ceramic} ceramic and ${stage.refined.reagent} reagent.` });
  }
  if (stage.parts > state.parts) out.push({ code: 'parts', message: `Needs ${stage.parts} hull components. You hold ${state.parts}.` });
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
