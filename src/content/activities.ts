import type { FactionId, ResourceId } from '../sim/types';
import type { ActivityDef, StatId } from './types';

/**
 * Side activities: 500 repeatable jobs scattered across the Shelf.
 *
 * They are built from 20 activity types, each with 25 named variants spread
 * over five tiers and the locations where that kind of work makes sense. The
 * catalogue is assembled once at load from the tables below - deterministic,
 * no randomness - so every campaign has the same 500, and what differs
 * between players is which ones they have found.
 *
 * Activities are hidden until discovered: arriving somewhere new, surveying a
 * site, finishing another activity or settling a contract each turn up more.
 */

interface Archetype {
  key: string;
  title: string;
  stat: StatId;
  nodes: string[];
  /** Credits multiplier against the tier baseline, in percent. */
  pay: number;
  resource?: ResourceId;
  rep?: FactionId;
  /** Base damage chance at tier 1; grows with tier. */
  risk?: number;
  /** Base component recovery chance at tier 1; grows with tier. */
  salvage?: number;
  first: [string, string, string, string, string];
  /** One per tier, lowest first. */
  second: [string, string, string, string, string];
  blurbs: [string, string, string];
}

const TIER_MIN: Record<StatId, readonly number[]> = {
  scan: [20, 45, 70, 95, 120],
  firepower: [10, 100, 180, 260, 360],
  cargo: [40, 200, 300, 600, 820],
  speed: [40, 55, 60, 85, 100],
  mining: [6, 18, 21, 24, 30],
  power: [60, 80, 110, 140, 180],
  maxHp: [150, 300, 450, 600, 900],
  shield: [40, 90, 140, 200, 320],
};

const TIER_CREDITS = [160, 320, 560, 900, 1400] as const;
const TIER_SECONDS = [90, 150, 240, 360, 480] as const;
const TIER_RESOURCE = [40, 80, 130, 190, 260] as const;

const ARCHETYPES: readonly Archetype[] = [
  {
    key: 'SALV',
    title: 'Salvage Sweep',
    stat: 'cargo',
    nodes: ['gap', 'hollows', 'cinder', 'breakers', 'needle'],
    pay: 70,
    resource: 'alloy',
    first: ['Brass', 'Hollow', 'Ninefold', 'Drifting', 'Unclaimed'],
    second: ['Lantern', 'Gantry', 'Keel', 'Spine', 'Carrier'],
    blurbs: [
      'A debris field tagged "{q}" near {node}. Nobody has filed on it. Sweep it before somebody does.',
      'Loose plating and a cracked hold, logged as {q}. Good alloy if you have the bay space to carry it.',
      'The {q} wreckage has drifted into reach of {node}. Clean pickings for a hull with room.',
    ],
  },
  {
    key: 'BOARD',
    title: 'Derelict Boarding',
    stat: 'scan',
    nodes: ['hollows', 'needle', 'gap', 'deepwell'],
    pay: 90,
    salvage: 10,
    first: ['Sealed', 'Listing', 'Quiet', 'Frosted', 'Numbered'],
    second: ['Annex', 'Tender', 'Habitat', 'Vault', 'Archive Deck'],
    blurbs: [
      'The {q} near {node} still holds pressure. Scan it deck by deck and take what is not bolted down.',
      'The pre-Quietus {q}: doors unlocked, inventory tags still on everything. Read the layout first.',
      'Somebody left the {q} in a hurry and in good order. That combination usually means there is hardware aboard.',
    ],
  },
  {
    key: 'SCAN',
    title: 'Deep Scan',
    stat: 'scan',
    nodes: ['gap', 'vlow', 'quietus', 'ladder', 'lantern'],
    pay: 85,
    first: ['Faint', 'Recurring', 'Doubled', 'Slow', 'Buried'],
    second: ['Echo', 'Return', 'Harmonic', 'Shadow', 'Carrier Wave'],
    blurbs: [
      'Instruments at {node} keep catching the {q}. Verdance pays for a clean long-baseline read.',
      'The {q} on the survey band, strongest near {node}. Sit on it until the array resolves a source.',
      'The {q} has been logged eleven times and explained none. A patient hull with good sensors could settle it.',
    ],
  },
  {
    key: 'CORE',
    title: 'Core Sampling',
    stat: 'mining',
    nodes: ['ladder', 'cinder'],
    pay: 45,
    resource: 'silicate',
    first: ['Pale', 'Banded', 'Glassy', 'Seventh', 'Deep'],
    second: ['Shelf', 'Seam', 'Terrace', 'Rung', 'Mother Lode'],
    blurbs: [
      'Assay crews want cores from the {q} at {node}. Drill, bag, and bring back the silicate.',
      'The {q} has never been sampled below ten metres. Cut a clean core and keep what comes up.',
      'A prospector marked the {q} and never came back for it. The samples are yours if you can drill them.',
    ],
  },
  {
    key: 'SLAG',
    title: 'Slag Cutting',
    stat: 'mining',
    nodes: ['cinder', 'breakers'],
    pay: 45,
    resource: 'alloy',
    first: ['Black', 'Fused', 'Rusted', 'Twice-Poured', 'Foundry'],
    second: ['Tongue', 'Raft', 'Ingot Field', 'Curtain', 'Heart'],
    blurbs: [
      'The {q} at {node} is near-pure refined alloy, welded to itself. Cut it loose in sections.',
      'A slab of smelter waste called the {q}. Ugly work for a cutting rig, and it pays by the tonne.',
      'Nobody wants to cut the {q} because it eats cutting heads. It is also the richest slag on the Shelf.',
    ],
  },
  {
    key: 'SKIM',
    title: 'Cloud Skim',
    stat: 'mining',
    nodes: ['vlow', 'deepwell'],
    pay: 40,
    resource: 'volatile',
    first: ['Amber', 'Rising', 'Cold', 'Storm-Edge', 'Midnight'],
    second: ['Plume', 'Band', 'Updraft', 'Trough', 'Cell'],
    blurbs: [
      'The {q} is lifting volatiles to skimming altitude over {node}. Ride it while it lasts.',
      'The {q} runs rich for a few hours at a time. Drop a scoop in and hold station.',
      'Pilots avoid the {q}. Prospectors with a strong hull and a full order book do not.',
    ],
  },
  {
    key: 'COUR',
    title: 'Courier Run',
    stat: 'speed',
    nodes: ['tallow', 'gap', 'lantern', 'countinghouse', 'breakers'],
    pay: 80,
    first: ['Sealed', 'Urgent', 'Unmarked', 'Bonded', 'Hand-Carried'],
    second: ['Satchel', 'Case', 'Pouch', 'Strongbox', 'Dispatch'],
    blurbs: [
      'The {q} needs to leave {node} now and arrive unopened. Fast hulls only.',
      'Somebody at {node} will pay well for the {q} delivered before the shift changes.',
      'The {q}: no questions, a deadline. The client is paying for speed and for your short memory.',
    ],
  },
  {
    key: 'HAUL',
    title: 'Bulk Haul',
    stat: 'cargo',
    nodes: ['tallow', 'ladder', 'cinder', 'vlow'],
    pay: 90,
    first: ['Standing', 'Overdue', 'Double', 'Seasonal', 'Charter'],
    second: ['Consignment', 'Load', 'Shipment', 'Manifest', 'Convoy Lot'],
    blurbs: [
      'The {q} is stacked on the dock at {node} waiting for a hull big enough to take it in one trip.',
      'The {q} out of {node} pays flat rate per bay. More hold, more money.',
      'Tallow factors are tired of splitting the {q} across three boats. They want one hull and one invoice.',
    ],
  },
  {
    key: 'PATR',
    title: 'Lane Patrol',
    stat: 'firepower',
    nodes: ['gap', 'tallow', 'ladder'],
    pay: 85,
    rep: 'verdance',
    risk: 8,
    first: ['Dawn', 'Outer', 'Long', 'Silent', 'Picket'],
    second: ['Circuit', 'Watch', 'Sweep', 'Vigil', 'Line'],
    blurbs: [
      'Fly the {q} around {node} with guns showing. Usually nothing happens. That is the service.',
      'Verdance wants a visible escort on the {q}. Raiders tend to reconsider when a warship is in the lane.',
      'The {q} has lost two haulers this month. Hold it for a shift and report what tries you.',
    ],
  },
  {
    key: 'BNTY',
    title: 'Bounty Hunt',
    stat: 'firepower',
    nodes: ['gap', 'needle', 'cinder', 'breakers'],
    pay: 130,
    risk: 22,
    first: ['One-Eyed', 'Grinning', 'Patient', 'Twice-Hanged', 'Red'],
    second: ['Magpie', 'Ferret', 'Jackal', 'Pike', 'Widow'],
    blurbs: [
      'The raider called the {q} was last seen off {node}. The posting pays on proof.',
      'The {q} has a price on its transponder and a habit of shooting first. Bring armour.',
      'Three crews have gone after the {q}. Two came back. The bounty has gone up accordingly.',
    ],
  },
  {
    key: 'ESCT',
    title: 'Convoy Escort',
    stat: 'firepower',
    nodes: ['tallow', 'vlow', 'ladder', 'breakers'],
    pay: 100,
    rep: 'syndics',
    risk: 6,
    first: ['Ore', 'Night', 'Mixed', 'Slow', 'Grand'],
    second: ['Train', 'Run', 'String', 'Caravan', 'Flotilla'],
    blurbs: [
      'The {q} leaves {node} at shift change and wants a gun alongside until it clears the lane.',
      'Syndic crews are paying for cover on the {q}. Stay close, look expensive.',
      'The {q} is a long line of slow money. Somebody always tries. Be the reason they do not.',
    ],
  },
  {
    key: 'DSTR',
    title: 'Distress Response',
    stat: 'speed',
    nodes: ['gap', 'vlow', 'cinder', 'hollows'],
    pay: 70,
    rep: 'verdance',
    first: ['Weak', 'Looping', 'Garbled', 'Fading', 'Wide-Band'],
    second: ['Mayday', 'Beacon', 'Call', 'Flare', 'Last Signal'],
    blurbs: [
      'The {q}, near {node}. Whoever gets there first decides how the story ends.',
      'The {q} has been repeating for an hour. A fast hull could still make it.',
      'Nobody is obliged to answer the {q} out here. The ones who do tend to get answered back.',
    ],
  },
  {
    key: 'BCON',
    title: 'Beacon Service',
    stat: 'scan',
    nodes: ['gap', 'quietus', 'countinghouse', 'tallow'],
    pay: 75,
    rep: 'covenant',
    first: ['Drifting', 'Mute', 'Stuttering', 'Authority', 'Founding'],
    second: ['Buoy', 'Marker', 'Relay', 'Transponder', 'Datum'],
    blurbs: [
      'The {q} off {node} is out of alignment. The Covenant pays to have its charts keep meaning something.',
      'Recalibrate the {q}. Tedious, precise, and oddly well paid.',
      'The {q} is reporting a position it is not in. Find it, read it, and set it right.',
    ],
  },
  {
    key: 'TOW',
    title: 'Wreck Tow',
    stat: 'cargo',
    nodes: ['hollows', 'needle', 'breakers', 'gap'],
    pay: 60,
    resource: 'alloy',
    first: ['Hauler', 'Tug', 'Barge', 'Tanker', 'Carrier'],
    second: ['Sparrow', 'Mule', 'Ox', 'Atlas', 'Leviathan'],
    blurbs: [
      'The hulk of the {q} is adrift near {node}. Hook on and drag it to where it can be cut.',
      'Breakers will pay scrap weight for the {q} if someone can move it. It is heavier than it looks.',
      'The {q} has been a navigation hazard for sixty years. Today it becomes an invoice.',
    ],
  },
  {
    key: 'TRCE',
    title: 'Signal Trace',
    stat: 'scan',
    nodes: ['needle', 'quietus', 'hollows', 'lantern'],
    pay: 95,
    first: ['Counting', 'Patient', 'Daily', 'Whispered', 'Ledger'],
    second: ['Tone', 'Pulse', 'Cadence', 'Refrain', 'Chorus'],
    blurbs: [
      'The {q} threads through the traffic at {node}. Trace it to whatever is sending it.',
      'The {q} repeats on a dead Authority band. Somebody will pay to know where it comes from.',
      'Follow the {q}. It is not addressed to you, which is the interesting part.',
    ],
  },
  {
    key: 'INTC',
    title: 'Smuggler Intercept',
    stat: 'speed',
    nodes: ['gap', 'cinder', 'countinghouse'],
    pay: 110,
    rep: 'covenant',
    risk: 14,
    first: ['Dark', 'Painted', 'Borrowed', 'Fast', 'Ghost'],
    second: ['Skiff', 'Cutter', 'Runner', 'Sloop', 'Clipper'],
    blurbs: [
      'The {q} is running the lane past {node} with its transponder off. Covenant auditors want it stopped.',
      'Catch the {q} before it reaches the Breakers. It will not stop because you asked.',
      'The {q} outruns customs boats for sport. Outrun it back.',
    ],
  },
  {
    key: 'DROP',
    title: 'Quiet Delivery',
    stat: 'cargo',
    nodes: ['breakers', 'gap', 'vlow'],
    pay: 140,
    rep: 'syndics',
    first: ['Unlisted', 'Midnight', 'Heavy', 'Padded', 'Deniable'],
    second: ['Crate', 'Pallet', 'Container', 'Lot', 'Cargo'],
    blurbs: [
      'The {q} needs to get from {node} to somewhere that is not on the manifest. Syndic rates.',
      'Carry the {q}. Do not open the {q}. The pay reflects both instructions.',
      'Brine’s people have the {q} and a shortage of hulls nobody recognises. Yours qualifies.',
    ],
  },
  {
    key: 'CHRT',
    title: 'Chart Revision',
    stat: 'scan',
    nodes: ['lantern', 'ladder', 'cinder', 'vlow', 'gap'],
    pay: 80,
    rep: 'verdance',
    first: ['North', 'Inner', 'Shifted', 'Disputed', 'Uncharted'],
    second: ['Reach', 'Quarter', 'Margin', 'Boundary', 'Expanse'],
    blurbs: [
      'The {q} around {node} no longer matches the Covenant chart. Verdance wants it redrawn honestly.',
      'Resurvey the {q}. The old figures were flattering. The new ones should be true.',
      'The Ministry is paying to correct the {q}, one careful sounding at a time.',
    ],
  },
  {
    key: 'RPAR',
    title: 'Field Repair Call',
    stat: 'power',
    nodes: ['tallow', 'gap', 'ladder', 'vlow', 'breakers'],
    pay: 85,
    first: ['Stalled', 'Venting', 'Dark', 'Limping', 'Crippled'],
    second: ['Skiff', 'Prospector', 'Hauler', 'Tender', 'Liner'],
    blurbs: [
      'The {q} near {node} needs a jump of power and an hour of someone competent.',
      'The {q} cannot restart its plant alone. Lend it yours and bill accordingly.',
      'The crew of the {q} are calling for a hull with reactor to spare. Out here that is most of what kindness is.',
    ],
  },
  {
    key: 'ARCH',
    title: 'Archive Recovery',
    stat: 'scan',
    nodes: ['hollows', 'needle', 'quietus', 'deepwell'],
    pay: 110,
    salvage: 14,
    first: ['Payroll', 'Medical', 'Shift', 'Founding', 'Sealed'],
    second: ['Register', 'Log', 'Roster', 'Charter', 'Testament'],
    blurbs: [
      'The {q} survives in a data core at {node}. Read it out before the core finishes dying.',
      'The {q} names people nobody has named in a century. Recover it intact.',
      'Somewhere at {node} is the {q} the Covenant would rather stayed lost. That alone is a reason.',
    ],
  },
] as const;

const NODE_NAMES: Record<string, string> = {
  tallow: 'Tallow Station',
  gap: "Shepherd's Gap",
  vlow: 'Vantor Low Orbit',
  ladder: 'the Ladder Belt',
  cinder: 'Cinderfall',
  hollows: 'The Hollows',
  needle: 'the Needle Array',
  quietus: 'the Quietus Marker',
  breakers: "Brine's Breakers",
  lantern: 'the Verdance Lantern',
  countinghouse: 'the Counting House',
  deepwell: 'Deepwell',
};

function build(): ActivityDef[] {
  const out: ActivityDef[] = [];
  for (const arch of ARCHETYPES) {
    for (let tierIndex = 0; tierIndex < 5; tierIndex += 1) {
      for (let v = 0; v < 5; v += 1) {
        const tier = tierIndex + 1;
        const index = tierIndex * 5 + v;
        const qualifier = `${arch.first[v]} ${arch.second[tierIndex]}`;
        const node = arch.nodes[(v + tierIndex * 2) % arch.nodes.length] ?? 'tallow';
        const template = arch.blurbs[index % 3] ?? arch.blurbs[0];
        const seconds = TIER_SECONDS[tierIndex] ?? 90;
        const def: ActivityDef = {
          id: `ACT-${arch.key}-${String(index + 1).padStart(2, '0')}`,
          name: `${arch.title}: ${qualifier}`,
          archetype: arch.title,
          node,
          tier,
          blurb: template.replace(/\{q\}/g, qualifier).replace(/\{node\}/g, NODE_NAMES[node] ?? node),
          stat: arch.stat,
          min: TIER_MIN[arch.stat][tierIndex] ?? 0,
          seconds,
          cooldown: seconds * 3,
          credits: Math.floor(((TIER_CREDITS[tierIndex] ?? 160) * arch.pay) / 100),
          xp: 6 * tier + 4,
        };
        if (arch.resource) def.resource = { id: arch.resource, amount: TIER_RESOURCE[tierIndex] ?? 40 };
        if (arch.rep) def.reputation = { faction: arch.rep, amount: tier >= 4 ? 2 : 1 };
        if (arch.risk) def.risk = { chance: arch.risk + tier * 4, damagePct: 10 + tier * 4 };
        if (arch.salvage) def.salvageChance = arch.salvage + tier * 3;
        out.push(def);
      }
    }
  }
  return out;
}

export const ACTIVITIES: readonly ActivityDef[] = build();

export const ACTIVITY_BY_ID: Readonly<Record<string, ActivityDef>> = Object.fromEntries(
  ACTIVITIES.map((a) => [a.id, a]),
);

/** Activities grouped by location, lowest tier first, for discovery order. */
export const ACTIVITIES_BY_NODE: Readonly<Record<string, readonly ActivityDef[]>> = (() => {
  const map: Record<string, ActivityDef[]> = {};
  for (const a of ACTIVITIES) (map[a.node] ??= []).push(a);
  for (const list of Object.values(map)) list.sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
  return map;
})();

export const ACTIVITY_TYPE_COUNT = ARCHETYPES.length;
