/**
 * The store's catalogue: scrip packs and one-time offers bought with money,
 * and what scrip buys. Prices follow docs/store.md and the success-factors
 * research: money buys time (the service token), convenience and cosmetics;
 * every hull is built or recovered in play; nothing here is random; every
 * scrip price is shown beside its real-money value (100 scrip is about $1).
 *
 * Ultra hulls and crates are deliberately absent: the store opens with the
 * token and cosmetics, and the rest waits for the first month's economy
 * report (docs/store.md, soft launch).
 */

/** Scrip per US dollar, for showing real-money value beside scrip prices. */
export const SCRIP_PER_USD = 100;

export interface ScripPack {
  id: string;
  name: string;
  /** Price in US cents. */
  cents: number;
  scrip: number;
  /** Extra over the base rate, for the badge. */
  bonusPct: number;
}

export const SCRIP_PACKS: readonly ScripPack[] = [
  { id: 'PACK-100', name: 'Pouch of scrip', cents: 99, scrip: 100, bonusPct: 0 },
  { id: 'PACK-550', name: 'Purse of scrip', cents: 499, scrip: 550, bonusPct: 10 },
  { id: 'PACK-1150', name: 'Strongbox of scrip', cents: 999, scrip: 1150, bonusPct: 15 },
  { id: 'PACK-2400', name: 'Vault of scrip', cents: 1999, scrip: 2400, bonusPct: 20 },
  { id: 'PACK-6500', name: 'Treasury of scrip', cents: 4999, scrip: 6500, bonusPct: 30 },
];

export interface Offer {
  id: string;
  name: string;
  cents: number;
  scrip: number;
  tokens: number;
  cosmetics: readonly string[];
  blurb: string;
}

/** One-time offers, shown together once the first contract is settled. */
export const OFFERS: readonly Offer[] = [
  {
    id: 'OFFER-STARTER',
    name: 'Licensee starter',
    cents: 499,
    scrip: 500,
    tokens: 2,
    cosmetics: ['LABEL-BRASS'],
    blurb: '500 scrip, 2 service tokens and the Tallow Brass label colour. Once per commander.',
  },
  {
    id: 'OFFER-COMMANDER',
    name: 'Commander starter',
    cents: 999,
    scrip: 1100,
    tokens: 5,
    cosmetics: ['LABEL-VERDIGRIS', 'FRAME-GILT'],
    blurb: '1,100 scrip, 5 service tokens, the Verdigris label colour and the Gilt emblem frame. Once per commander.',
  },
];

export type StoreItemKind = 'token' | 'label' | 'frame' | 'hull' | 'module';

export interface StoreItem {
  id: string;
  kind: StoreItemKind;
  name: string;
  /** Price in scrip. */
  scrip: number;
  /** Colour shown in the swatch and, for labels and frames, used in the game. */
  colour?: string;
  blurb: string;
  /** Ultra hulls and components: the hull or module id this item delivers. */
  ref?: string;
}

export const STORE_ITEMS: readonly StoreItem[] = [
  {
    id: 'TOKEN',
    kind: 'token',
    name: 'Service token',
    scrip: 120,
    blurb: 'Finishes one build, refining, fabrication or restoration timer at once. Single use. Tradable on the Shelf market for credits.',
  },
  { id: 'LABEL-BRASS', kind: 'label', name: 'Tallow Brass labels', scrip: 150, colour: '#ecca86', blurb: 'Your ships and fleets are labelled in brass on every map.' },
  { id: 'LABEL-SIGNAL', kind: 'label', name: 'Signal Cyan labels', scrip: 150, colour: '#6fd6e6', blurb: 'Your ships and fleets are labelled in signal cyan.' },
  { id: 'LABEL-VERDIGRIS', kind: 'label', name: 'Verdigris labels', scrip: 150, colour: '#86c9a2', blurb: 'Your ships and fleets are labelled in verdigris.' },
  { id: 'LABEL-EMBER', kind: 'label', name: 'Ember labels', scrip: 150, colour: '#f08a5d', blurb: 'Your ships and fleets are labelled in ember.' },
  { id: 'LABEL-VIOLET', kind: 'label', name: 'Royal Violet labels', scrip: 150, colour: '#b49bf0', blurb: 'Your ships and fleets are labelled in royal violet.' },
  { id: 'FRAME-GILT', kind: 'frame', name: 'Gilt frame', scrip: 200, colour: '#ecca86', blurb: 'A gilt ring around your emblem on your profile, in chat and at the top right.' },
  { id: 'FRAME-ICE', kind: 'frame', name: 'Ice frame', scrip: 200, colour: '#a8e4f0', blurb: 'An ice-blue ring around your emblem.' },
  { id: 'FRAME-EMBER', kind: 'frame', name: 'Ember frame', scrip: 200, colour: '#f08a5d', blurb: 'An ember ring around your emblem.' },
  // Ultra hulls and components: specialists, each strong in one thing and weak in another (no paid power).
  { id: 'ULTRA-HULL-EMBER', kind: 'hull', ref: 'HULL-EMBER', name: 'Ember Crown', scrip: 3000, colour: '#d8584a', blurb: 'A strike hull in oxide red: hits like a frigate, folds like a corvette.' },
  { id: 'ULTRA-HULL-HALO', kind: 'hull', ref: 'HULL-HALO', name: 'Halo Regent', scrip: 2400, colour: '#d8584a', blurb: 'Far surveyor with a halo of sensor petals. Sees furthest; cannot fight.' },
  { id: 'ULTRA-HULL-SPECTER', kind: 'hull', ref: 'HULL-SPECTER', name: 'Specter Veil', scrip: 2200, colour: '#d8584a', blurb: 'The fastest hull on the Shelf. A courier and scout, not a warship.' },
  { id: 'ULTRA-HULL-CARAVEL', kind: 'hull', ref: 'HULL-CARAVEL', name: 'Gilt Caravel', scrip: 2600, colour: '#d8584a', blurb: 'A clipper with a warehouse for a hold. Quick, rich and unarmed.' },
  { id: 'ULTRA-HULL-ANVIL', kind: 'hull', ref: 'HULL-ANVIL', name: 'Anvil Sovereign', scrip: 2800, colour: '#d8584a', blurb: 'Three cutting heads. Eats a seam in a shift and cannot defend it.' },
  { id: 'ULTRA-HULL-THRESHER', kind: 'hull', ref: 'HULL-THRESHER', name: 'Thresher', scrip: 3000, colour: '#d8584a', blurb: 'A close-range breaker. Deadly at knife range, helpless at a distance.' },
  { id: 'ULTRA-HULL-NOVA', kind: 'hull', ref: 'HULL-NOVA', name: 'Nova Lance', scrip: 3200, colour: '#d8584a', blurb: 'A spinal lance with a ship around it. Long reach, glass jaw.' },
  { id: 'ULTRA-HULL-BASTION', kind: 'hull', ref: 'HULL-BASTION', name: 'Ironwake Bastion', scrip: 3200, colour: '#d8584a', blurb: 'A slab of armour that draws fire for the fleet and barely shoots back.' },
  { id: 'ULTRA-HULL-MERIDIAN', kind: 'hull', ref: 'HULL-MERIDIAN', name: 'Meridian Ark', scrip: 3400, colour: '#d8584a', blurb: 'A slow white ark: power and holds for the whole fleet, no teeth.' },
  { id: 'ULTRA-MOD-ULT-RCT', kind: 'module', ref: 'MOD-ULT-RCT', name: 'Ember Heart', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-ENG', kind: 'module', ref: 'MOD-ULT-ENG', name: 'Wraithline Drive', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-ENG2', kind: 'module', ref: 'MOD-ULT-ENG2', name: 'Comet Kicker', scrip: 400, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-ARM', kind: 'module', ref: 'MOD-ULT-ARM', name: 'Bastion Lattice', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-SHD', kind: 'module', ref: 'MOD-ULT-SHD', name: 'Aegis Bloom', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-WPN', kind: 'module', ref: 'MOD-ULT-WPN', name: 'Sunspear', scrip: 600, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-WPN2', kind: 'module', ref: 'MOD-ULT-WPN2', name: 'Breaker Maw', scrip: 600, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-WPN3', kind: 'module', ref: 'MOD-ULT-WPN3', name: 'Needlestorm', scrip: 550, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-SNS', kind: 'module', ref: 'MOD-ULT-SNS', name: 'Oracle Array', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-CRG', kind: 'module', ref: 'MOD-ULT-CRG', name: 'Leviathan Hold', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-UTL', kind: 'module', ref: 'MOD-ULT-UTL', name: 'Crown Cutter', scrip: 450, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'ULTRA-MOD-ULT-UTL2', kind: 'module', ref: 'MOD-ULT-UTL2', name: 'Phantom Baffle', scrip: 400, colour: '#d8584a', blurb: 'Ultra component: a specialist that trades one stat for another. See Refit for the numbers.' },
  { id: 'FRAME-VOID', kind: 'frame', name: 'Void frame', scrip: 200, colour: '#7c6cff', blurb: 'A deep violet ring around your emblem.' },
];

export const STORE_ITEM_BY_ID: Readonly<Record<string, StoreItem>> = Object.fromEntries(STORE_ITEMS.map((i) => [i.id, i]));
export const SCRIP_PACK_BY_ID: Readonly<Record<string, ScripPack>> = Object.fromEntries(SCRIP_PACKS.map((p) => [p.id, p]));
export const OFFER_BY_ID: Readonly<Record<string, Offer>> = Object.fromEntries(OFFERS.map((o) => [o.id, o]));

export interface LoginDay {
  day: number;
  credits: number;
  alloy?: number;
  silicate?: number;
  volatile?: number;
  tokens?: number;
}

/**
 * The login calendar: 28 days, cumulative. A missed day costs nothing: the
 * next claim is simply the next day on the calendar (no streaks, no resets),
 * which keeps it the non-punitive kind the research and PEGI distinguish.
 */
export const LOGIN_CALENDAR: readonly LoginDay[] = Array.from({ length: 28 }, (_, i) => {
  const day = i + 1;
  if (day % 7 === 0) return { day, credits: 500 + day * 25, tokens: 1 };
  if (day % 3 === 0) return { day, credits: 300, alloy: 120, silicate: 60 };
  if (day % 2 === 0) return { day, credits: 400, volatile: 50 };
  return { day, credits: 350 + day * 10 };
});
