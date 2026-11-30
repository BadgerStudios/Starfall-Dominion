/**
 * Canonical simulation types.
 *
 * Invariants enforced across this module:
 *  - Every quantity in canonical state is an integer. No floats are ever
 *    stored. Derived display values may be fractional; canonical ones never.
 *  - No wall-clock access, no DOM, no network, no global RNG. Time is an
 *    explicit integer input (logical seconds since campaign start).
 *  - State transitions happen only through `dispatch` and `advance`, both of
 *    which return new state plus an ordered event list.
 */

export type ResourceId = 'alloy' | 'silicate' | 'volatile';

export const RESOURCES: readonly ResourceId[] = ['alloy', 'silicate', 'volatile'] as const;

/**
 * Refined materials. The refinery turns each raw resource into one of these,
 * and the fabricator turns them into hull components.
 */
export type RefinedId = 'plating' | 'ceramic' | 'reagent';

export const REFINED: readonly RefinedId[] = ['plating', 'ceramic', 'reagent'] as const;

/**
 * Credits, raw stock, refined stock and hull components all share the ledger.
 * `transfer` is the contra account for goods moved between this campaign and
 * the shared world (alliance treasuries, the market). It holds nothing itself:
 * every entry on it mirrors an entry on a real account, so summing it over
 * every campaign on a server proves nothing was created or lost in transit.
 */
export type LedgerAccount = 'credits' | ResourceId | RefinedId | 'parts' | 'transfer' | 'scrip' | 'token';

/** What a server-issued transfer can carry. Modules are counted in inventory, not on the ledger. */
export type TransferKind = 'credits' | ResourceId | RefinedId | 'parts' | 'module' | 'token';

export const TRANSFER_KINDS: readonly TransferKind[] = [
  'credits',
  'alloy',
  'silicate',
  'volatile',
  'plating',
  'ceramic',
  'reagent',
  'parts',
  'module',
  'token',
] as const;

/* ------------------------------------------------------------------ combat */

export type DamageType = 'kinetic' | 'energy' | 'explosive';

export const DAMAGE_TYPES: readonly DamageType[] = ['kinetic', 'energy', 'explosive'] as const;

/** Distance a fight is held at. Every battery has one band it is built for. */
export type RangeBand = 'long' | 'medium' | 'close';

export const RANGE_BANDS: readonly RangeBand[] = ['long', 'medium', 'close'] as const;

/** How the fleet is ordered to fight. Chosen when the engagement is committed. */
export type Formation = 'line' | 'screen' | 'standoff' | 'wedge';

export const FORMATIONS: readonly Formation[] = ['line', 'screen', 'standoff', 'wedge'] as const;

export type SlotId =
  | 'reactor'
  | 'engine'
  | 'armor'
  | 'shield'
  | 'weapon'
  | 'sensor'
  | 'cargo'
  | 'utility';

export const SLOTS: readonly SlotId[] = [
  'reactor',
  'engine',
  'armor',
  'shield',
  'weapon',
  'sensor',
  'cargo',
  'utility',
] as const;

/** 1 = Standard … 5 = Relic. Higher tiers are earned, never purchased. */
/** 1 Standard, 2 Refined, 3 Marked, 4 Sovereign, 5 Relic; 6 Ultra (store-only specialists with a drawback). */
export type Rarity = 1 | 2 | 3 | 4 | 5 | 6;

/** Hull rarity. Ultra hulls are sold in the store and never built or found. */
export type HullRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'ultra';

export const HULL_RARITIES: readonly HullRarity[] = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'ultra',
] as const;

/**
 * hidden   - not yet located
 * found    - located, still drifting at its site
 * towed    - under tow by one of the player's ships
 * yard     - delivered to the fleet yard, awaiting restoration
 * restoring - restoration job in flight
 * restored - commissioned as a ship
 */
export type WreckStatus = 'hidden' | 'found' | 'towed' | 'yard' | 'restoring' | 'restored';

export type ShipRole =
  | 'exploration'
  | 'cargo'
  | 'mining'
  | 'escort'
  | 'line'
  | 'support';

export type FactionId = 'covenant' | 'syndics' | 'verdance';

/** Integer position in system coordinates. */
export interface Point {
  x: number;
  y: number;
  z: number;
}

/** What a ship is currently doing. Exactly one assignment per ship. */
export type ShipJob =
  | { kind: 'idle' }
  | {
      kind: 'travelling';
      /** Node ids, or SPACE for a point in open space given by fromAt / toAt. */
      from: string;
      to: string;
      departedAt: number;
      arrivesAt: number;
      fromAt?: Point;
      toAt?: Point;
    }
  | { kind: 'mining'; node: string; nextYieldAt: number }
  | { kind: 'surveying'; node: string; completesAt: number }
  | {
      kind: 'engaged';
      node: string;
      resolvesAt: number;
      round: number;
      formation?: Formation;
      /** Running totals for the battle report: hostile strength at the start, damage each way so far. */
      startHostile?: number;
      dealtSum?: number;
      takenSum?: number;
    }
  | { kind: 'activity'; node: string; activityId: string; startedAt: number; completesAt: number };

/** One queued leg: a location by id, or a point in open space. */
export type Waypoint = { to: string } | { at: Point };

export interface ShipInstance {
  id: number;
  hull: string;
  name: string;
  level: number;
  xp: number;
  /** Integer hull points remaining. Full health equals derived maxHp. */
  hp: number;
  /** Slot -> module content id. Absent key means empty slot. */
  equip: Partial<Record<SlotId, string>>;
  /** Node id the ship is stationed at, or the origin while travelling. SPACE when holding in open space. */
  node: string;
  /** Position while holding in open space. Present exactly when node is SPACE. */
  at?: Point;
  job: ShipJob;
  /** Integer units of each resource currently in the hold. */
  hold: Partial<Record<ResourceId, number>>;
  /** Wreck id currently under tow, if any. */
  tow?: string;
  /**
   * Standing order: a mining run. The ship mines `node` until its hold is
   * full, flies to Tallow, unloads, flies back and repeats, until the site is
   * worked out, hostiles hold it, or the ship is given another order.
   */
  run?: { node: string };
  /**
   * Waypoints still to fly after the current leg, in order (shift-queued
   * orders). Each is a charted location or a point in open space.
   */
  queue?: Waypoint[];
}

export interface StationModuleState {
  level: number;
  /** Set while an upgrade is in flight; job id completing it. */
  upgradingJob: number | null;
}

export interface StationState {
  node: string;
  modules: Record<string, StationModuleState>;
}

export interface NodeState {
  discovered: boolean;
  surveyed: boolean;
  /** Remaining extractable units, by resource. Mining depletes this. */
  deposit: Partial<Record<ResourceId, number>>;
}

export type MissionPhase =
  | 'locked'
  | 'available'
  | 'active'
  | 'objectives_complete'
  | 'completed';

export interface MissionState {
  phase: MissionPhase;
  /** Objective index -> integer progress count. */
  progress: Record<number, number>;
}

export type JobKind =
  | 'arrive'
  | 'mine_yield'
  | 'survey_done'
  | 'engagement_done'
  | 'engagement_round'
  | 'station_upgrade'
  | 'ship_built'
  | 'wreck_restored'
  | 'drone_yield'
  | 'refine_done'
  | 'parts_done'
  | 'activity_done'
  | 'reclaim_done'
  | 'incursion'
  | 'incursion_end';

export interface Job {
  id: number;
  kind: JobKind;
  dueAt: number;
  shipId?: number;
  node?: string;
  moduleKey?: string;
  hullId?: string;
  activityId?: string;
  wreckId?: string;
  /** Refined material a refinery run turns out. */
  refined?: RefinedId;
  /** Units a refinery or fabricator run delivers. */
  count?: number;
}

export interface LedgerEntry {
  seq: number;
  at: number;
  account: LedgerAccount;
  /** Signed integer. Positive is a credit to the player, negative a debit. */
  delta: number;
  /** Stable reason code, used by tests to prove conservation. */
  reason: string;
}

export interface LogEntry {
  at: number;
  text: string;
  tone: 'info' | 'good' | 'warn' | 'bad';
}

/** A finished engagement, kept for the reports inbox. */
export interface BattleReport {
  id: number;
  at: number;
  node: string;
  shipId: number;
  ship: string;
  formation: Formation;
  won: boolean;
  rounds: number;
  dealt: number;
  taken: number;
  hullLeft: number;
  hullMax: number;
  enemy: string;
  doctrine?: string;
  enemyStart: number;
  enemyLeft: number;
  salvage: number;
}

export interface GameState {
  schema: number;
  contentVersion: string;
  seed: number;
  /** Logical seconds since campaign start. Always an integer. */
  time: number;
  /** Deterministic RNG cursor. Every consuming call advances it. */
  rngCursor: number;
  revision: number;
  nextId: number;
  nextLedgerSeq: number;

  credits: number;
  stock: Record<ResourceId, number>;
  ledger: LedgerEntry[];

  ships: ShipInstance[];
  station: StationState;
  nodes: Record<string, NodeState>;
  missions: Record<string, MissionState>;
  /** Module content ids held in station inventory, with counts. */
  inventory: Record<string, number>;
  jobs: Job[];
  flags: string[];
  reputation: Record<FactionId, number>;
  log: LogEntry[];
  /** Node id -> strength of hostile forces currently holding it. */
  hostiles: Record<string, HostileForce>;
  /** Discovered side activities. Presence of a key means discovered. */
  activities: Record<string, { readyAt: number; done: number }>;
  /** Dialogue choice id -> chosen option id. */
  choices: Record<string, string>;
  /** Wreck id -> where it is in the recovery chain. */
  wrecks: Record<string, WreckStatus>;
  /** Refined materials in store, turned out by the refinery. */
  refined: Record<RefinedId, number>;
  /** Hull components in store, fabricated from refined materials. */
  parts: number;
  /** Research points banked toward blueprint research. */
  research: number;
  /** Gathering drones on station, one per site. */
  drones: { node: string }[];
  /** Derelict node id -> stages of reclamation finished (0..3) and the job in flight, if any. */
  reclamation: Record<string, ReclamationState>;
  /** Fleet id (as a string key) -> the named fleet. Ids come from `nextId`. */
  fleets: Record<string, FleetState>;
  /** The last 40 battle reports, newest last. */
  reports: BattleReport[];
  /** Paid currency, bound to the commander. Only the server grants it, after a verified payment. */
  scrip: number;
  /** Service tokens: single use, tradable on the Shelf market. */
  tokens: number;
  /** Cosmetic store items owned, by id. */
  cosmetics: string[];
  /** Cosmetics in use. */
  equipped: { label?: string; frame?: string };
  /** One-time offers already bought. */
  offers: string[];
  /** Login calendar: days claimed (cumulative, never reset) and the UTC date of the last claim. */
  login: { days: number; last: string };
}

export interface ReclamationState {
  stage: number;
  job: number | null;
}

/**
 * A named fleet: a standing group of ships with a flagship and the formation
 * it fights in. Membership is exclusive (a ship is in at most one fleet), a
 * fleet with no ships left is disbanded, and the flagship is always a member.
 */
export interface FleetState {
  name: string;
  flagship: number | null;
  /** Member ship ids, ascending. */
  ships: number[];
  formation: Formation;
}

export interface HostileForce {
  strength: number;
  name: string;
  full?: number;
  doctrine?: string;
  /** Set on a force that arrived as an incursion; it leaves on its own at `until`. */
  incursion?: boolean;
  until?: number;
}

/* ---------------------------------------------------------------- commands */

export type Command =
  | { type: 'order_travel'; shipId: number; to: string }
  /** Fly to a point in open space. Also redirects or halts a ship under way. */
  | { type: 'order_move'; shipId: number; x: number; y: number; z: number }
  | { type: 'assign_mining'; shipId: number; node: string }
  | { type: 'order_survey'; shipId: number }
  | { type: 'order_engage'; shipId: number; formation?: Formation }
  | { type: 'recall'; shipId: number }
  | { type: 'unload'; shipId: number }
  /** Put a ship on a mining run at a site (see ShipInstance.run). */
  | { type: 'set_run'; shipId: number; node: string }
  /** End a ship's mining run; it finishes what it is doing and waits. */
  | { type: 'clear_run'; shipId: number }
  /** Add a location to the end of a ship's course (shift-queue). Leaves at once if not under way. */
  | { type: 'queue_travel'; shipId: number; to: string }
  /** Add a point in open space to the end of a ship's course. */
  | { type: 'queue_move'; shipId: number; x: number; y: number; z: number }
  /** Drop the queued legs; the current leg is flown out. */
  | { type: 'clear_queue'; shipId: number }
  | { type: 'build_ship'; hullId: string }
  | { type: 'fit_module'; shipId: number; slot: SlotId; moduleId: string }
  | { type: 'unfit_module'; shipId: number; slot: SlotId }
  | { type: 'upgrade_station'; moduleKey: string }
  | { type: 'accept_mission'; missionId: string }
  | { type: 'claim_mission'; missionId: string }
  | { type: 'repair_ship'; shipId: number }
  | { type: 'sell'; resource: ResourceId; amount: number }
  /** Buy raw stock on the standing order, into the warehouse. */
  | { type: 'buy'; resource: ResourceId; amount: number }
  /** Begin the next reclamation stage at a derelict site. */
  | { type: 'reclaim'; node: string }
  | { type: 'fabricate'; moduleId: string }
  | { type: 'start_activity'; shipId: number; activityId: string }
  | { type: 'choose'; choiceId: string; optionId: string }
  | { type: 'recover_wreck'; shipId: number; wreckId: string }
  | { type: 'restore_wreck'; wreckId: string }
  | { type: 'refine'; resource: ResourceId; batches: number }
  | { type: 'craft_parts'; count: number }
  | { type: 'assign_drone'; node: string }
  | { type: 'recall_drone'; node: string }
  | { type: 'research_blueprint'; manufacturer: string }
  /* Named fleets. Membership orders change state only; fleet orders are
     convenience over the per-ship orders above, one per member. */
  | { type: 'fleet_create'; name: string; shipIds: number[] }
  | { type: 'fleet_rename'; fleetId: number; name: string }
  /** Put a ship in a fleet, taking it out of any other. */
  | { type: 'fleet_assign'; fleetId: number; shipId: number }
  | { type: 'fleet_remove'; shipId: number }
  | { type: 'fleet_flagship'; fleetId: number; shipId: number }
  | { type: 'fleet_formation'; fleetId: number; formation: Formation }
  | { type: 'fleet_disband'; fleetId: number }
  | { type: 'fleet_move'; fleetId: number; to: string }
  | { type: 'fleet_move_point'; fleetId: number; x: number; y: number; z: number }
  | { type: 'fleet_stop'; fleetId: number }
  | { type: 'fleet_engage'; fleetId: number }
  | { type: 'fleet_recall'; fleetId: number }
  /**
   * Server-issued transfers to and from the shared world. Never accepted from
   * a client: `sanitizeCommand` does not know them. `id` names the module
   * when kind is 'module' and is otherwise absent.
   */
  | { type: 'transfer_in'; kind: TransferKind; id?: string; amount: number }
  /**
   * Server-issued: an ally's help shortens one timed job by `pct` percent of
   * what is left, at least `minSeconds`. Never accepted from a client.
   */
  | { type: 'help_speedup'; jobId: number; pct: number; minSeconds: number }
  /** Spend scrip on a store item (a service token or a cosmetic). */
  | { type: 'store_buy'; itemId: string }
  /** Spend a service token to finish one timed job now. */
  | { type: 'use_token'; jobId: number }
  /** Wear a cosmetic you own, or take it off with an empty id. */
  | { type: 'equip_cosmetic'; slot: 'label' | 'frame'; itemId: string }
  /** Server-issued after a verified payment: a scrip pack or a one-time offer. `ref` is the payment id. */
  | { type: 'grant_purchase'; productId: string; ref: string }
  /** Server-issued after a refund: take back what the purchase granted, as far as it is still held. */
  | { type: 'revoke_purchase'; productId: string; ref: string }
  /** Server-issued on the first sync of a UTC day: the next login calendar reward. */
  | { type: 'login_reward'; date: string }
  | { type: 'transfer_out'; kind: TransferKind; id?: string; amount: number };

export type SimEvent =
  | { type: 'ship_departed'; shipId: number; from: string; to: string; arrivesAt: number }
  | { type: 'ship_arrived'; shipId: number; node: string }
  | { type: 'resources_yielded'; shipId: number; node: string; resource: ResourceId; amount: number }
  | { type: 'hold_unloaded'; shipId: number; amounts: Partial<Record<ResourceId, number>> }
  | { type: 'survey_complete'; shipId: number; node: string }
  | {
      type: 'engagement_round';
      shipId: number;
      node: string;
      round: number;
      dealt: number;
      taken: number;
      hostileLeft: number;
      hullLeft: number;
      band?: RangeBand;
    }
  | { type: 'engagement_resolved'; shipId: number; node: string; won: boolean; damage: number; salvage: number }
  | { type: 'station_upgraded'; moduleKey: string; level: number }
  | { type: 'ship_built'; shipId: number; hullId: string }
  | { type: 'module_fitted'; shipId: number; slot: SlotId; moduleId: string }
  | { type: 'mission_accepted'; missionId: string }
  | { type: 'mission_objectives_complete'; missionId: string }
  | { type: 'mission_claimed'; missionId: string }
  | { type: 'node_discovered'; node: string }
  | { type: 'resources_sold'; resource: ResourceId; amount: number; credits: number }
  | { type: 'resources_bought'; resource: ResourceId; amount: number; credits: number }
  | { type: 'reclaim_started'; node: string; stage: number; doneAt: number }
  | { type: 'reclaimed'; node: string; stage: number }
  | { type: 'incursion_began'; node: string; strength: number; name: string; until: number }
  | { type: 'incursion_ended'; node: string; name: string }
  | { type: 'module_fabricated'; moduleId: string }
  | { type: 'objective_complete'; missionId: string; index: number }
  | { type: 'activity_started'; shipId: number; activityId: string }
  | {
      type: 'activity_complete';
      shipId: number;
      activityId: string;
      credits: number;
      resource: ResourceId | null;
      amount: number;
      damage: number;
      moduleId: string | null;
    }
  | { type: 'activities_discovered'; ids: string[]; node: string }
  | { type: 'choice_made'; choiceId: string; optionId: string }
  | { type: 'hostiles_appeared'; node: string; strength: number }
  | { type: 'refine_started'; refined: RefinedId; count: number; doneAt: number }
  | { type: 'refine_complete'; refined: RefinedId; count: number }
  | { type: 'parts_started'; count: number; doneAt: number }
  | { type: 'parts_crafted'; count: number }
  | { type: 'drone_assigned'; node: string }
  | { type: 'drone_recalled'; node: string; reason: 'order' | 'exhausted' | 'hostiles' }
  | { type: 'drone_yield'; node: string; resource: ResourceId; amount: number }
  | { type: 'blueprint_acquired'; hullId: string }
  | { type: 'wreck_found'; wreckId: string; node: string }
  | { type: 'wreck_recovered'; shipId: number; wreckId: string }
  | { type: 'wreck_delivered'; shipId: number; wreckId: string }
  | { type: 'transferred'; direction: 'in' | 'out'; kind: TransferKind; id?: string; amount: number }
  | { type: 'fleet_changed'; fleetId: number; change: FleetChange; shipId?: number }
  /** A fleet order went out: how many members took it and how many it did not apply to. */
  | { type: 'fleet_ordered'; fleetId: number; order: FleetOrder; sent: number; skipped: number }
  | { type: 'rejected'; code: string; message: string };

export type FleetChange = 'created' | 'renamed' | 'assigned' | 'removed' | 'flagship' | 'formation' | 'disbanded';
export type FleetOrder = 'move' | 'stop' | 'engage' | 'recall';

export interface StepResult {
  state: GameState;
  events: SimEvent[];
}
