/**
 * Player profiles: the emblems a player may pick and the titles a campaign
 * can earn. Both are closed lists. The client draws the emblems; the server
 * never accepts a title it cannot derive from the player's own campaign.
 */

/** Emblem ids. The client owns the artwork; the server only checks membership. */
export const EMBLEMS = [
  'anchor',
  'compass',
  'ledger',
  'lantern',
  'sextant',
  'keel',
  'beacon',
  'helix',
  'quill',
  'prow',
  'orbit',
  'ember',
] as const;

export type EmblemId = (typeof EMBLEMS)[number];

export const DEFAULT_EMBLEM: EmblemId = 'anchor';

/** Whole-number facts about a campaign that profiles and titles are computed from. */
export interface ProfileStats {
  ships: number;
  surveys: number;
  contractsSettled: number;
  activitiesDone: number;
  reclamationStages: number;
  /** Highest standing with any faction. */
  bestStanding: number;
}

export interface TitleDef {
  id: string;
  name: string;
  /** How it is earned, for the Shelf UI. */
  blurb: string;
  earned: (stats: ProfileStats) => boolean;
}

export const TITLES: readonly TitleDef[] = [
  { id: 'licensee', name: 'Licensee', blurb: 'Holds a reclamation licence on the Shelf.', earned: () => true },
  { id: 'surveyor', name: 'Surveyor', blurb: 'Surveyed five sites.', earned: (s) => s.surveys >= 5 },
  { id: 'captain', name: 'Captain', blurb: 'Commands five ships.', earned: (s) => s.ships >= 5 },
  { id: 'commodore', name: 'Commodore', blurb: 'Commands nine ships.', earned: (s) => s.ships >= 9 },
  { id: 'contractor', name: 'Contractor', blurb: 'Settled five contracts.', earned: (s) => s.contractsSettled >= 5 },
  { id: 'wayfarer', name: 'Wayfarer', blurb: 'Finished twenty-five side activities.', earned: (s) => s.activitiesDone >= 25 },
  { id: 'reclaimer', name: 'Reclaimer', blurb: 'Completed a reclamation stage.', earned: (s) => s.reclamationStages >= 1 },
  { id: 'warden', name: 'Warden of the Shelf', blurb: 'Completed every reclamation stage.', earned: (s) => s.reclamationStages >= 12 },
  { id: 'envoy', name: 'Envoy', blurb: 'Trusted by a faction.', earned: (s) => s.bestStanding >= 40 },
] as const;

export const TITLE_BY_ID: Readonly<Record<string, TitleDef>> = Object.fromEntries(TITLES.map((t) => [t.id, t]));

export const DEFAULT_TITLE = 'licensee';

/** Ids of every title these stats earn, in list order. Always includes the default. */
export function earnedTitles(stats: ProfileStats): string[] {
  return TITLES.filter((t) => t.earned(stats)).map((t) => t.id);
}
