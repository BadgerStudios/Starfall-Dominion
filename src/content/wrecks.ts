import type { WreckDef } from './types';

/**
 * Derelict hulls scattered across the Shelf. A wreck is revealed when its site
 * is surveyed (or visited, where a site cannot be surveyed), towed home by any
 * idle ship, and restored at the fleet yard for a share of the hull's price.
 * Wrecks are the only source of legendary hulls.
 */
export const WRECKS: readonly WreckDef[] = [
  {
    id: 'WRK-01',
    name: 'Second Wind',
    hull: 'HULL-TERN',
    node: 'gap',
    condition: 'abandoned',
    blurb: 'Parked with her reactor banked and the galley still stocked. Whoever left meant to come back.',
  },
  {
    id: 'WRK-02',
    name: 'Longhaul Nine',
    hull: 'HULL-DRAY',
    node: 'ladder',
    condition: 'damaged',
    blurb: 'Two bays torn open and the spine intact. The manifest lists cargo nobody has claimed.',
  },
  {
    id: 'WRK-03',
    name: 'Old Seam',
    hull: 'HULL-MATTOCK',
    node: 'needle',
    condition: 'dead',
    blurb: 'A cutting head fused solid and a hull that has been cold for decades.',
  },
  {
    id: 'WRK-04',
    name: 'Magpie',
    hull: 'HULL-CORVID',
    node: 'cinder',
    condition: 'damaged',
    blurb: 'Holed through the engine room. The guns were never fired.',
  },
  {
    id: 'WRK-05',
    name: 'Night Ledger',
    hull: 'HULL-SABLE',
    node: 'hollows',
    condition: 'abandoned',
    blurb: 'Sealed, powered down and registered to a company that never existed.',
  },
  {
    id: 'WRK-06',
    name: 'Standing Order',
    hull: 'HULL-GLAIVE',
    node: 'breakers',
    condition: 'dead',
    blurb: 'One of the eleven. The armour belt is the only part of her that is not scrap.',
  },
  {
    id: 'WRK-07',
    name: 'Asphodel',
    hull: 'HULL-ASPHODEL',
    node: 'deepwell',
    condition: 'dead',
    blurb: 'The name ship of her class, sitting at the bottom of the Deepwell with her lights still on.',
  },
] as const;

export const WRECK_BY_ID: Readonly<Record<string, WreckDef>> = Object.fromEntries(
  WRECKS.map((w) => [w.id, w]),
);

/** Share of the hull's build cost and time that restoration takes, in percent. */
export const RESTORE_PCT: Readonly<Record<WreckDef['condition'], number>> = {
  abandoned: 20,
  damaged: 45,
  dead: 75,
};
