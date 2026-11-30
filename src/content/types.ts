import type { DamageType, FactionId, HullRarity, RangeBand, Rarity, ResourceId, ShipRole, SlotId } from '../sim/types';

/** Content definitions are immutable per release and never mutated at runtime. */

export interface Cost {
  credits?: number;
  alloy?: number;
  silicate?: number;
  volatile?: number;
}

/** Stats a module can modify. All integers in canonical state. */
export type StatId =
  | 'maxHp'
  | 'shield'
  | 'power'
  | 'speed'
  | 'cargo'
  | 'mining'
  | 'scan'
  | 'firepower';

/** What a ship's guns fire and the distance they are built for. */
export interface Battery {
  damage: DamageType;
  range: RangeBand;
}

/** How a hostile force fights: what it fires, where it wants the range, what hurts it. */
export interface DoctrineDef {
  id: string;
  name: string;
  damage: DamageType;
  range: RangeBand;
  /** Damage type this force takes 25% more from. */
  weak: DamageType;
  /** Damage type this force takes 25% less from. */
  resist: DamageType;
  blurb: string;
}

export interface HullDef {
  id: string;
  name: string;
  className: string;
  manufacturer: string;
  role: ShipRole;
  rarity: HullRarity;
  /** Sold in the store only: cannot be built from a blueprint or found as a wreck. */
  storeOnly?: boolean;
  /** Hull components consumed on top of the listed cost. */
  parts?: number;
  /** Shipyard level required to build this hull. */
  shipyardLevel: number;
  cost: Cost;
  buildSeconds: number;
  crew: number;
  /** Base integer stats before modules. */
  base: Record<StatId, number>;
  /** Built-in guns. A fitted weapon component replaces them. */
  battery: Battery;
  slots: readonly SlotId[];
  /** Short in-fiction description shown in the hull gallery. */
  blurb: string;
  /** Procedural silhouette family used by the renderer. */
  silhouette: 'surveyor' | 'prospector' | 'hauler' | 'corvette' | 'frigate' | 'tender';
}

export interface WreckDef {
  id: string;
  /** Registry name painted on the hull. */
  name: string;
  hull: string;
  node: string;
  /** abandoned: intact. damaged: needs parts. dead: hull only. */
  condition: 'abandoned' | 'damaged' | 'dead';
  blurb: string;
}

export interface ModuleDef {
  id: string;
  name: string;
  slot: SlotId;
  rarity: Rarity;
  stat: StatId;
  /** Integer percentage bonus applied to the hull's base stat. */
  bonusPct: number;
  /** Power drawn from the hull's power budget. */
  powerDraw: number;
  cost: Cost;
  /** Whether the player can fabricate it, or only earn it. */
  source: 'fabricate' | 'reward' | 'store';
  /** Ultra components trade one stat for another: this stat falls by this many percent. */
  malus?: { stat: StatId; pct: number };
  /** Refinery level required to fabricate. Ignored for reward-only modules. */
  refineryLevel: number;
  /** Weapon components only: the battery this mount gives the ship. */
  battery?: Battery;
  blurb: string;
}

export interface NodeDef {
  id: string;
  name: string;
  kind: 'anchorage' | 'waypoint' | 'belt' | 'orbit' | 'derelict' | 'marker' | 'outpost';
  /** Integer logical coordinates. Rendering derives camera-relative floats. */
  x: number;
  y: number;
  z: number;
  /** Starting extractable units. Depletes permanently as it is mined. */
  deposit?: Partial<Record<ResourceId, number>>;
  discoveredAtStart: boolean;
  surveyable: boolean;
  /** Seconds a survey takes, before scan modifiers. */
  surveySeconds?: number;
  blurb: string;
}

export interface StationModuleDef {
  key: string;
  name: string;
  maxLevel: number;
  /** Cost and time per level, indexed from level 1 upward. */
  levels: { cost: Cost; seconds: number; power: number; crew: number }[];
  /** Other station module key and minimum level required to upgrade. */
  requires?: { key: string; level: number };
  blurb: string;
  /** What each level materially changes, for the UI. */
  effect: string;
}

export type Objective =
  | { kind: 'travel'; node: string; text: string }
  | { kind: 'survey'; node: string; text: string }
  | { kind: 'deliver'; resource: ResourceId; amount: number; text: string }
  | { kind: 'engage'; node: string; text: string }
  | { kind: 'station'; moduleKey: string; level: number; text: string }
  /** Satisfied once the player has answered the named dialogue choice. */
  | { kind: 'decide'; choiceId: string; text: string };

export interface MissionDef {
  id: string;
  name: string;
  type: 'main' | 'side';
  chapter: number;
  faction: FactionId | null;
  /** Mission ids that must be completed first. */
  prereq: string[];
  /** Station requirements before the mission becomes available. */
  stationPrereq?: { key: string; level: number }[];
  /** Hostile forces that appear when the contract is accepted. */
  spawns?: { node: string; strength: number; name: string; doctrine?: string }[];
  briefing: string;
  debrief: string;
  objectives: Objective[];
  rewards: {
    credits?: number;
    alloy?: number;
    silicate?: number;
    volatile?: number;
    modules?: string[];
    hulls?: string[];
    discovers?: string[];
    flags?: string[];
    reputation?: Partial<Record<FactionId, number>>;
  };
  /** Design-time estimate in minutes of active play. Not a measured figure. */
  estimateMinutes: number;
}

export interface FactionDef {
  id: FactionId;
  name: string;
  /** Accent used only alongside a text label, never as the sole signal. */
  accent: string;
  blurb: string;
}

/* ------------------------------------------------------------- dialogue */

export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  faction: FactionId | 'tallow' | 'custodian' | 'sleeper';
}

export interface SceneLine {
  who: string;
  text: string;
}

export interface ChoiceOption {
  id: string;
  label: string;
  /** Shown instead of the option when its requirement is not met. */
  lockedText?: string;
  /** Minimum number of trust flags required to pick this option. */
  requiresTrust?: number;
  effects: {
    flags?: string[];
    credits?: number;
    reputation?: Partial<Record<FactionId, number>>;
  };
  reply: SceneLine[];
}

export interface ChoiceDef {
  id: string;
  mission: string;
  prompt: string;
  options: ChoiceOption[];
}

export interface SceneDef {
  id: string;
  lines: SceneLine[];
  /** Choice presented after the last line. */
  choiceId?: string;
}

/* ------------------------------------------------------------ activities */

export interface ActivityDef {
  id: string;
  name: string;
  archetype: string;
  node: string;
  /** 1..5. Higher tiers ask more of the ship and pay more. */
  tier: number;
  blurb: string;
  stat: StatId;
  /** Minimum value of `stat` the assigned ship must have. */
  min: number;
  seconds: number;
  cooldown: number;
  credits: number;
  resource?: { id: ResourceId; amount: number };
  xp: number;
  reputation?: { faction: FactionId; amount: number };
  /** Percent chance the hull takes damage, and how much of max hull. */
  risk?: { chance: number; damagePct: number };
  /** Percent chance of recovering a component. */
  salvageChance?: number;
}
