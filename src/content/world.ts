import type { RefinedId, ResourceId } from '../sim/types';
import type { DoctrineDef, FactionDef, NodeDef, StationModuleDef } from './types';

/**
 * THE VANTOR SHELF
 *
 * A hundred years ago the moon-chain industrial belt around the gas giant
 * Vantor went dark inside a single hour. No wreckage, no bodies, no distress
 * traffic - every station intact, pressurised, and empty. The Shelf Authority
 * called it the Quietus and sealed the system. Salvage law reopened it five
 * years ago.
 *
 * The player is a newly licensed Reclamation Commander working out of Tallow
 * Station, the only anchorage with air. Three powers want the Shelf: the
 * Covenant of Scales wants it sealed again, the Drift Syndics want it stripped,
 * and Ministry Verdance wants it resettled.
 *
 * The hook: the stations are not empty. They are inventoried. Something has
 * been keeping the ledgers current for a century.
 */

export const SYSTEM_NAME = 'The Vantor Shelf';

export const FACTIONS: readonly FactionDef[] = [
  {
    id: 'covenant',
    name: 'Covenant of Scales',
    accent: '#c7a45a',
    blurb:
      'Corporate successor to the original Shelf Authority. Holds the pre-Quietus charters, and argues that whatever emptied the belt should be left undisturbed.',
  },
  {
    id: 'syndics',
    name: 'Drift Syndics',
    accent: '#c96a4e',
    blurb:
      'A loose compact of independent salvage crews. Fast, well armed, and entirely uninterested in the question of what happened here.',
  },
  {
    id: 'verdance',
    name: 'Ministry Verdance',
    accent: '#6fae7d',
    blurb:
      'A colonial authority from two jumps out, quietly surveying the Shelf for resettlement. Pays well for honest charts.',
  },
] as const;

export const NODES: readonly NodeDef[] = [
  {
    id: 'tallow',
    name: 'Tallow Station',
    kind: 'anchorage',
    x: 0,
    y: 0,
    z: 0,
    discoveredAtStart: true,
    surveyable: false,
    blurb:
      'A grain-hauler’s transfer ring, re-pressurised by squatters and now the Shelf’s only licensed anchorage. Your slip is on the third spoke.',
  },
  {
    id: 'gap',
    name: "Shepherd's Gap",
    kind: 'waypoint',
    x: 58,
    y: 6,
    z: -18,
    discoveredAtStart: true,
    surveyable: true,
    surveySeconds: 150,
    blurb:
      'The clear lane between two shepherd moons. Everything that moves on the Shelf moves through here, which is why the Syndics watch it.',
  },
  {
    id: 'vlow',
    name: 'Vantor Low Orbit',
    kind: 'orbit',
    x: -44,
    y: -12,
    z: -88,
    deposit: { volatile: 4200 },
    discoveredAtStart: true,
    surveyable: true,
    surveySeconds: 180,
    blurb:
      'Skimming altitude over the cloud deck. Volatiles are effectively unlimited and the turbulence is effectively constant.',
  },
  {
    id: 'ladder',
    name: 'Ladder Belt',
    kind: 'belt',
    x: 112,
    y: 18,
    z: 34,
    deposit: { silicate: 3600, alloy: 900 },
    discoveredAtStart: false,
    surveyable: true,
    surveySeconds: 200,
    blurb:
      'A stepped debris belt in a resonance with the inner moon. Rich in silicate, and it moves enough to keep the charts interesting.',
  },
  {
    id: 'cinder',
    name: 'Cinderfall',
    kind: 'belt',
    x: -74,
    y: -4,
    z: 58,
    deposit: { alloy: 3100, silicate: 600 },
    discoveredAtStart: false,
    surveyable: true,
    surveySeconds: 220,
    blurb:
      'The slag field from a century of pre-Quietus smelting, dumped downwell and left to cool. Almost pure refined alloy, if you can cut it loose.',
  },
  {
    id: 'hollows',
    name: 'The Hollows',
    kind: 'derelict',
    x: 42,
    y: 26,
    z: 98,
    discoveredAtStart: false,
    surveyable: true,
    surveySeconds: 300,
    blurb:
      'Nine habitats still holding station in formation, lights on, docking clamps cycled to receive. The Covenant has filed four separate objections to anyone going aboard.',
  },
  {
    id: 'needle',
    name: 'Needle Array',
    kind: 'derelict',
    x: 146,
    y: -20,
    z: -72,
    discoveredAtStart: false,
    surveyable: true,
    surveySeconds: 340,
    blurb:
      'A four-kilometre comms spire that has been transmitting on a dead Authority band since the Quietus. The Syndics got here first and are charging admission.',
  },
  {
    id: 'quietus',
    name: 'Quietus Marker',
    kind: 'marker',
    x: -132,
    y: 40,
    z: -136,
    discoveredAtStart: false,
    surveyable: true,
    surveySeconds: 400,
    blurb:
      'A single Authority beacon at the centre of the Shelf, placed after the event and never explained. The Needle has been talking to it this whole time.',
  },
  {
    id: 'breakers',
    name: "Brine's Breakers",
    kind: 'outpost',
    x: 96,
    y: -8,
    z: 112,
    discoveredAtStart: false,
    surveyable: false,
    blurb:
      'A Syndic breaking yard strung between three gutted ore carriers. Everything here is for sale, including the things that were yours this morning.',
  },
  {
    id: 'lantern',
    name: 'Verdance Lantern',
    kind: 'outpost',
    x: 152,
    y: 24,
    z: 44,
    discoveredAtStart: false,
    surveyable: false,
    blurb:
      'A Ministry survey tender parked at the edge of the Shelf with its running lights politely dimmed. Officially it is not here.',
  },
  {
    id: 'countinghouse',
    name: 'The Counting House',
    kind: 'outpost',
    x: -150,
    y: 12,
    z: 32,
    discoveredAtStart: false,
    surveyable: false,
    blurb:
      'The Covenant of Scales audit platform. Spotless, silent, and staffed by people who can tell you to the unit what you are worth.',
  },
  {
    id: 'deepwell',
    name: 'Deepwell',
    kind: 'derelict',
    x: -8,
    y: -34,
    z: -170,
    discoveredAtStart: false,
    surveyable: true,
    surveySeconds: 420,
    blurb:
      'A storage facility riding just above Vantor’s cloud deck on the night side, where nothing has a reason to look. It appears on no chart and draws more power than Tallow.',
  },
] as const;

export const NODE_BY_ID: Readonly<Record<string, NodeDef>> = Object.fromEntries(
  NODES.map((n) => [n.id, n]),
);

/**
 * Station modules. The reactor supplies a power budget; everything else draws
 * from it, so expansion is a real sequencing decision rather than a queue of
 * unconditional upgrades.
 *
 * `levels` indexing convention: `levels[n]` describes level n+1 - the cost and
 * time to REACH it, and the power and crew it consumes once held. A facility
 * listed in STARTING_STATION_LEVELS at level 1 therefore has an empty cost in
 * `levels[0]`, because that level came with the licence. A facility that starts
 * at level 0 must carry a real cost in `levels[0]`, or it would be free and
 * instant - which is exactly the bug the Survey Lab had.
 */
export const STATION_MODULES: readonly StationModuleDef[] = [
  {
    key: 'command',
    name: 'Command Core',
    maxLevel: 5,
    effect: 'Raises the station tier that gates every other module, and the crew you can berth. Level 5 is the Authority charter: a full station registry, priced like one.',
    blurb: 'Your office, the traffic desk, and a very old coffee machine.',
    // Level 5 is a late credit sink: by the time it is affordable the player has
    // nothing else at Tallow to spend on, so it is priced to take a long while.
    levels: [
      { cost: {}, seconds: 0, power: 10, crew: 0 },
      { cost: { credits: 1400, alloy: 120 }, seconds: 240, power: 14, crew: 0 },
      { cost: { credits: 4200, alloy: 320, silicate: 140 }, seconds: 480, power: 20, crew: 0 },
      { cost: { credits: 9500, alloy: 700, silicate: 380, volatile: 160 }, seconds: 900, power: 28, crew: 0 },
      { cost: { credits: 150_000, alloy: 2400, silicate: 1600, volatile: 900 }, seconds: 3600, power: 40, crew: 0 },
    ],
  },
  {
    key: 'reactor',
    name: 'Fusion Plant',
    maxLevel: 5,
    effect: 'Supplies the station power budget. Every other module draws against it.',
    blurb: 'Two of the four original coils still work. The replacements came off a derelict.',
    levels: [
      { cost: {}, seconds: 0, power: -90, crew: 4 },
      { cost: { credits: 1100, alloy: 140, volatile: 60 }, seconds: 300, power: -180, crew: 6 },
      { cost: { credits: 3400, alloy: 300, silicate: 120, volatile: 180 }, seconds: 600, power: -320, crew: 9 },
      { cost: { credits: 8200, alloy: 640, silicate: 300, volatile: 420 }, seconds: 1080, power: -520, crew: 13 },
      { cost: { credits: 120_000, alloy: 2000, silicate: 1000, volatile: 1800 }, seconds: 3600, power: -800, crew: 18 },
    ],
  },
  {
    key: 'shipyard',
    name: 'Shipyard',
    maxLevel: 3,
    requires: { key: 'command', level: 1 },
    effect: 'Gates which hulls you can lay down, and cuts build time by 15% per level.',
    blurb: 'One covered slip and an open frame. The frame is where the interesting work happens.',
    levels: [
      { cost: {}, seconds: 0, power: 20, crew: 8 },
      { cost: { credits: 2100, alloy: 180, silicate: 70 }, seconds: 420, power: 34, crew: 14 },
      { cost: { credits: 5600, alloy: 460, silicate: 220, volatile: 90 }, seconds: 780, power: 52, crew: 22 },
    ],
  },
  {
    key: 'refinery',
    name: 'Refinery',
    maxLevel: 3,
    requires: { key: 'reactor', level: 1 },
    effect: 'Unlocks each rarity tier of fabricated components, and raises fleet mining yield by 10% per level.',
    blurb: 'Separator stack, crucible, and a tailings line that empties straight downwell.',
    levels: [
      { cost: {}, seconds: 0, power: 24, crew: 6 },
      { cost: { credits: 1900, alloy: 160, volatile: 80 }, seconds: 390, power: 40, crew: 11 },
      { cost: { credits: 5200, alloy: 420, silicate: 190, volatile: 240 }, seconds: 720, power: 62, crew: 18 },
    ],
  },
  {
    key: 'fabricator',
    name: 'Fabricator',
    maxLevel: 3,
    requires: { key: 'refinery', level: 1 },
    effect: 'Turns refined materials into hull components. Each level adds a production line and shortens the run.',
    blurb: 'Three presses, a welding gantry and a foreman who signs every component out by hand.',
    levels: [
      { cost: {}, seconds: 0, power: 0, crew: 4 },
      { cost: { credits: 2000, alloy: 170, silicate: 90 }, seconds: 390, power: 12, crew: 8 },
      { cost: { credits: 5400, alloy: 430, silicate: 240, volatile: 120 }, seconds: 720, power: 22, crew: 13 },
    ],
  },
  {
    key: 'warehouse',
    name: 'Warehouse',
    maxLevel: 4,
    effect: 'Raises the storage ceiling per resource. Deliveries above the ceiling are lost.',
    blurb: 'Four bays, racked to the ceiling, with a dock crew who have opinions about stacking.',
    levels: [
      { cost: {}, seconds: 0, power: 8, crew: 3 },
      { cost: { credits: 800, alloy: 90 }, seconds: 180, power: 12, crew: 5 },
      { cost: { credits: 2400, alloy: 240, silicate: 100 }, seconds: 420, power: 18, crew: 8 },
      { cost: { credits: 6100, alloy: 520, silicate: 280 }, seconds: 720, power: 26, crew: 12 },
    ],
  },
  {
    key: 'surveylab',
    name: 'Survey Lab',
    maxLevel: 3,
    requires: { key: 'command', level: 1 },
    effect: 'Required to read derelict archives, and cuts fleet survey time by 15% per level.',
    blurb: 'Clean room, isolation bench, and a very firm rule about not powering things on.',
    // Starts at level 0, so level 1 carries a real cost. It is priced so the
    // licence grant alone covers it: the main story must never depend on a
    // side contract's reward to proceed.
    levels: [
      { cost: { credits: 1500, alloy: 130, silicate: 60 }, seconds: 360, power: 16, crew: 5 },
      { cost: { credits: 4400, alloy: 340, silicate: 300, volatile: 70 }, seconds: 690, power: 28, crew: 9 },
      { cost: { credits: 9000, alloy: 620, silicate: 540, volatile: 200 }, seconds: 1020, power: 44, crew: 15 },
    ],
  },
  {
    key: 'repairdock',
    name: 'Repair Dock',
    maxLevel: 3,
    requires: { key: 'command', level: 1 },
    effect: 'The only place hull damage is repaired. Each level above the first cuts repair cost by 20%.',
    blurb: 'A cradle, two cranes and a plating crew who measure everything twice.',
    levels: [
      { cost: {}, seconds: 0, power: 0, crew: 2 },
      { cost: { credits: 1600, alloy: 150, silicate: 60 }, seconds: 360, power: 10, crew: 5 },
      { cost: { credits: 4800, alloy: 380, silicate: 200, volatile: 80 }, seconds: 660, power: 18, crew: 9 },
    ],
  },
  {
    key: 'dronebay',
    name: 'Drone Bay',
    maxLevel: 3,
    requires: { key: 'command', level: 1 },
    effect: 'Houses gathering drones that work a surveyed site on their own: 1, 2, then 4 drones, each faster per level.',
    blurb: 'Racks of unarmed gatherers, each about the size of a shuttle and half as clever.',
    levels: [
      { cost: { credits: 1200, alloy: 100, silicate: 40 }, seconds: 300, power: 14, crew: 3 },
      { cost: { credits: 3600, alloy: 300, silicate: 160, volatile: 60 }, seconds: 600, power: 22, crew: 5 },
      { cost: { credits: 8000, alloy: 620, silicate: 340, volatile: 180 }, seconds: 960, power: 34, crew: 8 },
    ],
  },
] as const;

export const STATION_MODULE_BY_KEY: Readonly<Record<string, StationModuleDef>> = Object.fromEntries(
  STATION_MODULES.map((m) => [m.key, m]),
);

/**
 * Standing-order prices at Tallow, in credits per unit.
 *
 * The anchorage buys industrial resources at a fixed rate. This is the only
 * route from extraction to credits, and it exists because without it the
 * chapter can strand a player who loses an engagement: every credit sink
 * (station tiers, hulls, repairs) would be payable only from mission settlements
 * and salvage, so one unlucky fight with an empty treasury has no recovery
 * path. A flat standing order fixes that without needing a full market
 * simulation, and still leaves a real decision - sell the ore or keep it for
 * the next tier.
 */
export const RESOURCE_PRICES: Readonly<Record<string, number>> = {
  alloy: 4,
  silicate: 5,
  volatile: 3,
};

/**
 * Buying raw stock on the standing order costs this percentage of the sell
 * price: 2.5x. It is a credit sink that lets a rich late-game outfit feed the
 * refinery without waiting on the belts. Once the Hollows are reclaimed their
 * market supplies Tallow at the lower rate.
 */
export const BUY_PRICE_PCT = 250;
export const HOLLOWS_MARKET_PCT = 150;

/** Storage ceiling per resource, indexed by warehouse level. */
export const WAREHOUSE_CAPACITY: readonly number[] = [0, 1500, 3200, 6500, 12000] as const;

/** Starting station module levels. */
export const STARTING_STATION_LEVELS: Readonly<Record<string, number>> = {
  command: 1,
  reactor: 1,
  shipyard: 1,
  refinery: 1,
  fabricator: 1,
  warehouse: 1,
  surveylab: 0,
  repairdock: 1,
  dronebay: 0,
};

/** Starting hostile forces, by node. Contracts can add more when accepted. */
export const STARTING_HOSTILES: Readonly<Record<string, { strength: number; name: string; doctrine?: string }>> = {
  needle: { strength: 220, name: 'Syndic picket', doctrine: 'raiders' },
};

/**
 * How each kind of hostile force fights. A force with no doctrine is treated
 * as neutral: no preferred range, no weakness and nothing to blunt its fire.
 */
export const DOCTRINES: readonly DoctrineDef[] = [
  {
    id: 'raiders',
    name: 'Raiders',
    damage: 'explosive',
    range: 'close',
    weak: 'kinetic',
    resist: 'energy',
    blurb: 'Fast boats that close and unload torpedoes. Thin hulls: solid shot goes straight through them.',
  },
  {
    id: 'sentries',
    name: 'Sentry drones',
    damage: 'energy',
    range: 'long',
    weak: 'explosive',
    resist: 'energy',
    blurb: 'Automated lance platforms that hold the range open. Mirror-plated against beams, fragile to blast.',
  },
  {
    id: 'gunline',
    name: 'Gun line',
    damage: 'kinetic',
    range: 'medium',
    weak: 'energy',
    resist: 'explosive',
    blurb: 'Armoured warships trading broadsides. Point defence swats ordnance; their plate does nothing against beams.',
  },
  {
    id: 'wreckers',
    name: 'Wreckers',
    damage: 'kinetic',
    range: 'close',
    weak: 'explosive',
    resist: 'kinetic',
    blurb: 'Breaking-yard tugs with grapples and cutting heads, built to grab a hull and open it. Their plate shrugs off solid shot; blast tears the seams.',
  },
  {
    id: 'minelayers',
    name: 'Minelayers',
    damage: 'explosive',
    range: 'long',
    weak: 'energy',
    resist: 'kinetic',
    blurb: 'Slow platforms that seed a lane with drifting ordnance and loiter well outside it. Shot passes between the mines; a beam cooks the warheads where they drift.',
  },
] as const;

export const DOCTRINE_BY_ID: Readonly<Record<string, DoctrineDef>> = Object.fromEntries(
  DOCTRINES.map((d) => [d.id, d]),
);

/**
 * Incursions. Once chapter one is settled, hostile forces turn up at belts and
 * outposts on their own, hold the site until they are broken or drift off, and
 * pay salvage like any other engagement. Every roll uses the campaign RNG.
 */
export const INCURSION_FORCES: readonly { doctrine: string; name: string }[] = [
  { doctrine: 'raiders', name: 'Syndic raiders' },
  { doctrine: 'sentries', name: 'Stray sentry drones' },
  { doctrine: 'gunline', name: 'Covenant gun line' },
  { doctrine: 'wreckers', name: 'Breaker wreckers' },
  { doctrine: 'minelayers', name: 'Drift minelayers' },
] as const;

/** Node kinds an incursion can hold. Never the anchorage. */
export const INCURSION_NODE_KINDS: readonly NodeDef['kind'][] = ['belt', 'outpost'] as const;

/** Minutes between incursions, inclusive bounds. */
export const INCURSION_GAP_MINUTES: readonly [number, number] = [60, 120] as const;

/** Hours an unanswered incursion holds a site before it drifts off, inclusive bounds. */
export const INCURSION_HOLD_HOURS: readonly [number, number] = [3, 5] as const;

/** Strength: a floor plus this share of the whole fleet's engagement strength, clamped. */
export const INCURSION_STRENGTH = { floor: 200, fleetPct: 40, min: 250, max: 2000 } as const;

/** Drones a bay can field, indexed by Drone Bay level. */
export const DRONE_SLOTS: readonly number[] = [0, 1, 2, 4] as const;

/** Seconds between drone deliveries. */
export const DRONE_INTERVAL_SECONDS = 60;

/**
 * The crafting chain: gather raw stock, refine it, fabricate hull components,
 * assemble a hull at the shipyard.
 *
 * Step two. One refinery batch turns REFINE_INPUT units of a raw resource into
 * one unit of its refined material.
 */
export const REFINE_INPUT = 4;

export const REFINE_OUTPUT: Readonly<Record<ResourceId, RefinedId>> = {
  alloy: 'plating',
  silicate: 'ceramic',
  volatile: 'reagent',
};

/** Most batches one refinery run can take. */
export const REFINE_MAX_BATCHES = 250;

/** Seconds per refinery batch, indexed by Refinery level. Level also sets the number of runs at once. */
export const REFINE_SECONDS: readonly number[] = [0, 6, 4, 3] as const;

/** Step three. Refined materials that make one hull component. */
export const PARTS_RECIPE: Readonly<Record<RefinedId, number>> = {
  plating: 10,
  ceramic: 5,
  reagent: 3,
};

/** Most components one fabricator run can take. */
export const PARTS_MAX_RUN = 60;

/** Seconds per hull component, indexed by Fabricator level. Level also sets the number of runs at once. */
export const PARTS_SECONDS: readonly number[] = [0, 20, 14, 10] as const;

/** Research points one blueprint research run costs. */
export const RESEARCH_COST = 60;

/** Relative odds of each rarity within a manufacturer's research pool. */
export const RESEARCH_WEIGHT: Readonly<Record<string, number>> = {
  common: 50,
  uncommon: 30,
  rare: 15,
  epic: 5,
};
