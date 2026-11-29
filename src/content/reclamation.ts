import type { FactionId, RefinedId } from '../sim/types';

/**
 * Shelf reclamation: the long game after the story.
 *
 * Each derelict on the Shelf can be brought back as a working outpost in three
 * stages. A stage needs the site surveyed and clear of hostiles, an idle ship
 * of yours on station to land the crew, and a large bill in credits, refined
 * materials and hull components. Work takes campaign hours. Every stage pays
 * standing with the faction that has a claim on the site and research points;
 * the third stage grants a permanent perk. The Quietus Marker is the capstone
 * and opens only once the other three are finished and the story is settled.
 *
 * Tuning target: the twelve stages absorb about 1.76 million credits, 610 hull
 * components and some 9,900 units of refined material, which is a long way
 * past anything else the game asks for.
 */

export interface ReclamationStageDef {
  title: string;
  /** What the crews are doing, for the card. */
  text: string;
  credits: number;
  refined: Record<RefinedId, number>;
  parts: number;
  seconds: number;
  /** Standing gained with the site's faction. */
  standing: number;
  research: number;
}

export interface ReclamationSiteDef {
  node: string;
  /** Name of the outpost once working. */
  outpost: string;
  faction: FactionId;
  /** Only opens once every other site is fully reclaimed and the story is settled. */
  capstone?: boolean;
  /** Permanent benefit once stage three is done, for the card. */
  perk: string;
  stages: readonly [ReclamationStageDef, ReclamationStageDef, ReclamationStageDef];
}

const h = (hours: number): number => hours * 3600;

export const RECLAMATION_SITES: readonly ReclamationSiteDef[] = [
  {
    node: 'hollows',
    outpost: 'Hollows Exchange',
    faction: 'verdance',
    perk: 'One more gathering drone in the air, and a market: Tallow buys raw stock at 1.5x instead of 2.5x.',
    stages: [
      {
        title: 'Dock and power',
        text: 'Cycle the docking clamps, re-seat the habitat ring on a live bus, and put a hundred-year inventory under new management.',
        credits: 40_000,
        refined: { plating: 150, ceramic: 80, reagent: 40 },
        parts: 15,
        seconds: h(1),
        standing: 6,
        research: 30,
      },
      {
        title: 'Settle the ring',
        text: 'Verdance settlers move into three habitats. The other six are swept, sealed and listed.',
        credits: 90_000,
        refined: { plating: 300, ceramic: 160, reagent: 80 },
        parts: 30,
        seconds: h(2),
        standing: 8,
        research: 45,
      },
      {
        title: 'Open the exchange',
        text: 'A drone bay in habitat four and a trade floor in habitat one. The Hollows start buying and selling again.',
        credits: 160_000,
        refined: { plating: 500, ceramic: 260, reagent: 140 },
        parts: 50,
        seconds: h(3),
        standing: 12,
        research: 60,
      },
    ],
  },
  {
    node: 'needle',
    outpost: 'Needle Relay',
    faction: 'syndics',
    perk: 'The spire watches the whole Shelf for you: every activity at every charted site is revealed, and fleet scan is 30 better on surveys.',
    stages: [
      {
        title: 'Climb the spire',
        text: 'Pressurise the maintenance cars and replace four kilometres of dead cable with something a Syndic crew will certify.',
        credits: 50_000,
        refined: { plating: 180, ceramic: 100, reagent: 60 },
        parts: 20,
        seconds: h(1),
        standing: 6,
        research: 30,
      },
      {
        title: 'Retune the array',
        text: 'Stop the spire talking to the Marker and give it something useful to listen to: traffic, salvage and weather on every lane.',
        credits: 110_000,
        refined: { plating: 360, ceramic: 200, reagent: 120 },
        parts: 40,
        seconds: h(2),
        standing: 8,
        research: 45,
      },
      {
        title: 'Light the relay',
        text: 'The Needle goes live as a Shelf-wide relay, Syndic-run and open to anyone who pays the standing fee. You do not.',
        credits: 190_000,
        refined: { plating: 600, ceramic: 320, reagent: 180 },
        parts: 60,
        seconds: h(3),
        standing: 12,
        research: 60,
      },
    ],
  },
  {
    node: 'deepwell',
    outpost: 'Deepwell Works',
    faction: 'covenant',
    perk: 'Deepwell draws more power than Tallow, and now it refines for you: one more refinery line.',
    stages: [
      {
        title: 'Warm the rails',
        text: 'Bring the storage decks up from cold one at a time, under Covenant audit, with a medical team on every deck.',
        credits: 60_000,
        refined: { plating: 220, ceramic: 120, reagent: 70 },
        parts: 25,
        seconds: h(1),
        standing: 6,
        research: 30,
      },
      {
        title: 'Reopen the works',
        text: 'The separator stacks under the storage decks were never shut down properly. Shut them down properly, then start them again.',
        credits: 130_000,
        refined: { plating: 440, ceramic: 240, reagent: 140 },
        parts: 50,
        seconds: h(2),
        standing: 8,
        research: 45,
      },
      {
        title: 'First shift',
        text: 'The first revived shift takes the refinery floor. Their foreman has opinions about your tailings line.',
        credits: 230_000,
        refined: { plating: 720, ceramic: 400, reagent: 220 },
        parts: 80,
        seconds: h(3),
        standing: 12,
        research: 60,
      },
    ],
  },
  {
    node: 'quietus',
    outpost: 'Quietus Station',
    faction: 'verdance',
    capstone: true,
    perk: 'The Shelf is counted and found whole. Standing with every power rises sharply, and the Marker falls quiet for good.',
    stages: [
      {
        title: 'Anchor the Marker',
        text: 'Build a ring around a beacon that was never meant to be approached. Tally watches every weld.',
        credits: 100_000,
        refined: { plating: 300, ceramic: 160, reagent: 90 },
        parts: 40,
        seconds: h(2),
        standing: 8,
        research: 60,
      },
      {
        title: 'Receive the estate',
        text: 'Every ledger the Needle ever relayed is brought here and reconciled against what the Shelf actually holds.',
        credits: 220_000,
        refined: { plating: 600, ceramic: 320, reagent: 180 },
        parts: 80,
        seconds: h(3),
        standing: 10,
        research: 90,
      },
      {
        title: 'Receipt in full',
        text: 'The count closes. Forty-one thousand two hundred and sixteen, accounted for, and the beacon has nothing left to say.',
        credits: 380_000,
        refined: { plating: 1000, ceramic: 540, reagent: 300 },
        parts: 120,
        seconds: h(4),
        standing: 14,
        research: 120,
      },
    ],
  },
] as const;

export const RECLAMATION_BY_NODE: Readonly<Record<string, ReclamationSiteDef>> = Object.fromEntries(
  RECLAMATION_SITES.map((s) => [s.node, s]),
);

/** Standing with every faction when the capstone closes. */
export const QUIETUS_STANDING: Readonly<Record<FactionId, number>> = {
  covenant: 25,
  syndics: 25,
  verdance: 30,
};

/** The capstone's closing lines, shown once stage three of the Marker is done. */
export const QUIETUS_CLOSE = [
  'The Marker stops transmitting at 04:12 station time. Nobody orders it to. The relay traffic that has run for a century simply ends with a final acknowledgement: counted, and found whole.',
  'Tally does not say goodbye. The last line of the custodian’s log is a balance, and under it, in a hand the Shelf has not seen in a hundred years, a signature.',
  'The Shelf is open. The habitats have lights in them again, the spire talks about weather, and the Deepwell runs a day shift. Nobody is waiting for anything any more.',
] as const;
