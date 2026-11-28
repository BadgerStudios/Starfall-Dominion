import type { HullDef } from './types';

/**
 * Launch roster for the vertical slice: six hulls spanning exploration,
 * extraction, logistics, escort, line combat and support. Three manufacturers
 * give each family a distinct silhouette and stat bias.
 *
 *  Hallow Yards      - thin, sensor-forward, fragile, cheap to run
 *  Orisel Fabrication - wide, industrial, heavy holds, slow
 *  Ketch Drive Works  - engine-dominant warships, strong but power-hungry
 */
export const HULLS: readonly HullDef[] = [
  {
    id: 'HULL-TERN',
    name: 'Tern',
    className: 'Tern-class Surveyor',
    manufacturer: 'Hallow Yards',
    role: 'exploration',
    rarity: 'common',
    shipyardLevel: 1,
    cost: { credits: 900, alloy: 60 },
    buildSeconds: 120,
    crew: 4,
    base: { maxHp: 180, shield: 40, power: 60, speed: 95, cargo: 40, mining: 0, scan: 70, firepower: 10 },
    battery: { damage: 'energy', range: 'long' },
    slots: ['reactor', 'engine', 'sensor', 'cargo', 'utility'],
    blurb:
      'A two-berth survey boat with an oversized sensor mast. Hallow Yards sold three thousand of them to the Shelf Authority before the Quietus; most are still parked where their crews left them.',
    silhouette: 'surveyor',
  },
  {
    id: 'HULL-MATTOCK',
    name: 'Mattock',
    className: 'Mattock-class Prospector',
    manufacturer: 'Orisel Fabrication',
    role: 'mining',
    rarity: 'common',
    shipyardLevel: 1,
    cost: { credits: 1200, alloy: 90 },
    buildSeconds: 180,
    crew: 6,
    base: { maxHp: 320, shield: 60, power: 80, speed: 55, cargo: 220, mining: 18, scan: 30, firepower: 15 },
    battery: { damage: 'explosive', range: 'close' },
    slots: ['reactor', 'engine', 'armor', 'sensor', 'cargo', 'utility'],
    blurb:
      'Cutting head forward, hold amidships, crew quarters bolted on as an afterthought. The Mattock is the reason anyone can afford to work the Shelf at all.',
    silhouette: 'prospector',
  },
  {
    id: 'HULL-DRAY',
    name: 'Dray',
    className: 'Dray-class Hauler',
    manufacturer: 'Orisel Fabrication',
    role: 'cargo',
    rarity: 'uncommon',
    shipyardLevel: 2,
    cost: { credits: 1800, alloy: 140, silicate: 60 },
    buildSeconds: 300,
    crew: 8,
    base: { maxHp: 420, shield: 90, power: 90, speed: 42, cargo: 640, mining: 0, scan: 25, firepower: 10 },
    battery: { damage: 'kinetic', range: 'close' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'cargo', 'utility'],
    blurb:
      'Six modular bays on a spine, with just enough drive to make the trip inside a shift. Slow enough that Syndic raiders consider it a standing invitation.',
    silhouette: 'hauler',
  },
  {
    id: 'HULL-HALBERD',
    name: 'Halberd',
    className: 'Halberd-class Corvette',
    manufacturer: 'Ketch Drive Works',
    role: 'escort',
    rarity: 'uncommon',
    shipyardLevel: 2,
    cost: { credits: 2200, alloy: 160, silicate: 40 },
    buildSeconds: 330,
    crew: 12,
    base: { maxHp: 480, shield: 160, power: 110, speed: 88, cargo: 60, mining: 0, scan: 45, firepower: 110 },
    battery: { damage: 'kinetic', range: 'medium' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'weapon', 'sensor'],
    blurb:
      'Ketch built the Halberd to escort ore convoys through contested lanes, which it does well, and to win arguments with anything lighter than itself, which it does enthusiastically.',
    silhouette: 'corvette',
  },
  {
    id: 'HULL-CORVID',
    name: 'Corvid',
    className: 'Corvid-class Tender',
    manufacturer: 'Hallow Yards',
    role: 'support',
    rarity: 'rare',
    shipyardLevel: 3,
    cost: { credits: 3100, alloy: 220, silicate: 110, volatile: 40 },
    buildSeconds: 420,
    crew: 14,
    base: { maxHp: 520, shield: 140, power: 140, speed: 60, cargo: 300, mining: 6, scan: 60, firepower: 25 },
    battery: { damage: 'energy', range: 'medium' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'sensor', 'cargo', 'utility'],
    blurb:
      'A mobile repair slip with fabrication arms and a surgical bay. A Corvid in the formation is the difference between losing a frigate and spending a week fixing one.',
    silhouette: 'tender',
  },
  {
    id: 'HULL-SABLE',
    name: 'Sable',
    className: 'Sable-class Frigate',
    manufacturer: 'Ketch Drive Works',
    role: 'line',
    rarity: 'rare',
    /** Unlocked by the chapter finale rather than purchased outright. */
    shipyardLevel: 3,
    cost: { credits: 4800, alloy: 340, silicate: 180, volatile: 90 },
    buildSeconds: 600,
    crew: 24,
    base: { maxHp: 900, shield: 320, power: 180, speed: 58, cargo: 120, mining: 0, scan: 55, firepower: 260 },
    battery: { damage: 'kinetic', range: 'long' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'weapon', 'sensor', 'cargo', 'utility'],
    blurb:
      'The heaviest thing a private licence will cover. Eight slots, a spinal mount, and enough armour that the Covenant files a formal objection every time one is registered.',
    silhouette: 'frigate',
  },
  {
    id: 'HULL-GLAIVE',
    name: 'Glaive',
    className: 'Glaive-class Siege Frigate',
    manufacturer: 'Ketch Drive Works',
    role: 'line',
    rarity: 'epic',
    parts: 24,
    shipyardLevel: 3,
    cost: { credits: 9600, alloy: 720, silicate: 380, volatile: 240 },
    buildSeconds: 960,
    crew: 38,
    base: { maxHp: 1250, shield: 380, power: 230, speed: 46, cargo: 90, mining: 0, scan: 50, firepower: 330 },
    battery: { damage: 'explosive', range: 'long' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'weapon', 'sensor', 'cargo', 'utility'],
    blurb:
      'Ketch built eleven for a blockade that never happened. Slower than anything else with a spinal mount, and built to still be there when the shooting stops.',
    silhouette: 'frigate',
  },
  {
    id: 'HULL-ASPHODEL',
    name: 'Asphodel',
    className: 'Asphodel-class Fleet Tender',
    manufacturer: 'Hallow Yards',
    role: 'support',
    rarity: 'legendary',
    parts: 60,
    shipyardLevel: 3,
    cost: { credits: 16000, alloy: 1100, silicate: 760, volatile: 480 },
    buildSeconds: 1500,
    crew: 52,
    base: { maxHp: 1100, shield: 520, power: 300, speed: 60, cargo: 420, mining: 0, scan: 120, firepower: 180 },
    battery: { damage: 'energy', range: 'long' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'weapon', 'sensor', 'cargo', 'utility'],
    blurb:
      'The Shelf Authority flagship pattern: a sensor suite that sees the whole Shelf and shields rated for a siege. No yard has the drawings. The only way to own one is to find one.',
    silhouette: 'tender',
  },
  {
    id: 'HULL-EMBER',
    name: 'Ember Crown',
    className: 'Ember Crown-class Lance',
    manufacturer: 'Ketch Drive Works',
    role: 'escort',
    rarity: 'ultra',
    storeOnly: true,
    shipyardLevel: 99,
    cost: {},
    buildSeconds: 0,
    crew: 18,
    base: { maxHp: 620, shield: 300, power: 260, speed: 118, cargo: 60, mining: 0, scan: 90, firepower: 310 },
    battery: { damage: 'energy', range: 'close' },
    slots: ['reactor', 'engine', 'armor', 'shield', 'weapon', 'sensor', 'cargo', 'utility'],
    blurb:
      'A strike hull in oxide red, faster than anything its weight should be. It hits like a frigate and folds like a corvette: a specialist, not a flagship.',
    silhouette: 'corvette',
  },
] as const;

export const HULL_BY_ID: Readonly<Record<string, HullDef>> = Object.fromEntries(
  HULLS.map((h) => [h.id, h]),
);

/** Hulls available without a mission unlock. */
export const STARTING_HULL_UNLOCKS: readonly string[] = [
  'HULL-TERN',
  'HULL-MATTOCK',
  'HULL-DRAY',
  'HULL-HALBERD',
  'HULL-CORVID',
] as const;
