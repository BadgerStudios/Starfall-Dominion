import type { MissionDef } from './types';

/**
 * Chapter 1: "Cold Inventory".
 *
 * Chapter one teaches the whole loop in order: survey, extract, deliver,
 * expand the station, then commit to a contested engagement. Chapters two and
 * three follow in this file. Estimates are design targets, not measured
 * playtime.
 */
export const MISSIONS: readonly MissionDef[] = [
  {
    id: 'M-01',
    name: 'Cold Inventory',
    type: 'main',
    chapter: 1,
    faction: 'verdance',
    prereq: [],
    estimateMinutes: 12,
    briefing:
      'Ministry Verdance will pay for an honest look at The Hollows — nine habitats still holding formation with their lights on. The Covenant says the site is unsafe. Verdance says the Covenant has said that about everything for five years. Take a surveyor out, read what you can, and bring the record back to Tallow.',
    debrief:
      'The habitats are not derelict. They are stocked, swept, and inventoried — and the manifest timestamps are current to within the hour. Something aboard has been counting the stores every day for a hundred years. Verdance pays without comment and asks you not to file the timestamps with the Covenant.',
    objectives: [
      { kind: 'travel', node: 'hollows', text: 'Move a ship to The Hollows' },
      { kind: 'survey', node: 'hollows', text: 'Complete a survey of the habitat cluster' },
      { kind: 'travel', node: 'tallow', text: 'Return the record to Tallow Station' },
    ],
    rewards: {
      credits: 2600,
      alloy: 180,
      modules: ['MOD-SNS-2'],
      discovers: ['ladder', 'cinder'],
      flags: ['ledger_seen'],
      reputation: { verdance: 12, covenant: -6 },
    },
  },
  {
    id: 'M-02',
    name: 'Short Ballast',
    type: 'side',
    chapter: 1,
    faction: null,
    prereq: [],
    estimateMinutes: 10,
    briefing:
      'Tallow’s refinery is running on fumes and the dock crew have started rationing the crucible. Volatiles skim cheap out of Vantor low orbit — assign a hull that can mine, let it fill, and bring the load home. Nothing about this job is difficult; it just has to get done before the stack goes cold.',
    debrief:
      'The crucible is lit again and the refinery foreman stops mentioning it every time you walk past. Tallow adds a standing order for the same run.',
    objectives: [
      { kind: 'deliver', resource: 'volatile', amount: 150, text: 'Deliver 150 volatile to Tallow Station' },
    ],
    rewards: {
      credits: 1300,
      silicate: 80,
      modules: ['MOD-CRG-2'],
    },
  },
  {
    id: 'M-03',
    name: 'Cut and Carry',
    type: 'side',
    chapter: 1,
    faction: 'syndics',
    prereq: ['M-01'],
    estimateMinutes: 14,
    briefing:
      'The Drift Syndics are short on structural alloy and would rather buy it from a licensed outfit than explain where else it came from. Cinderfall is a century of smelting slag, cooled and waiting. Cut four hundred units loose, land it at Tallow, and have the refinery stack running at second tier so it can actually be processed.',
    debrief:
      'The Syndics settle in full and in cash, which from them is close to a compliment. Your refinery can now turn out Refined-tier components, which matters more than the fee.',
    objectives: [
      { kind: 'deliver', resource: 'alloy', amount: 400, text: 'Deliver 400 alloy to Tallow Station' },
      { kind: 'station', moduleKey: 'refinery', level: 2, text: 'Bring the Refinery to level 2' },
    ],
    rewards: {
      credits: 2200,
      volatile: 120,
      modules: ['MOD-UTL-2'],
      reputation: { syndics: 10, covenant: -4 },
    },
  },
  {
    id: 'M-04',
    name: 'The Needle Answers',
    type: 'main',
    chapter: 1,
    faction: 'verdance',
    prereq: ['M-01'],
    stationPrereq: [
      { key: 'reactor', level: 2 },
      { key: 'surveylab', level: 1 },
    ],
    estimateMinutes: 18,
    briefing:
      'The record you pulled from The Hollows was not addressed to the Authority. It was addressed to the Needle Array, and the Needle has been answering. The Syndics have a picket on the spire and are charging for access. Verdance will not pay a toll. Go and take the reading.',
    debrief:
      'The picket breaks and the spire lets you aboard without being asked. The Needle is not transmitting to anyone outside the Shelf. It is relaying — between the habitats and a single Authority beacon at the system’s centre that was placed after the Quietus. The traffic is an inventory. The Shelf has spent a century reporting that everything is accounted for, and the beacon has spent a century acknowledging it. Somebody is being reassured. Verdance clears you for the Marker.',
    objectives: [
      { kind: 'travel', node: 'needle', text: 'Move a ship to the Needle Array' },
      { kind: 'engage', node: 'needle', text: 'Break the Syndic picket' },
      { kind: 'survey', node: 'needle', text: 'Read the relay traffic' },
    ],
    rewards: {
      credits: 5400,
      alloy: 260,
      silicate: 140,
      modules: ['MOD-WPN-3', 'MOD-SNS-4'],
      hulls: ['HULL-SABLE'],
      discovers: ['quietus'],
      flags: ['needle_answered', 'chapter_1_complete'],
      reputation: { verdance: 18, syndics: -14 },
    },
  },
  /* ------------------------------------------------ chapter two: Standing Count */
  {
    id: 'M-05',
    name: 'The Marker',
    type: 'main',
    chapter: 2,
    faction: 'verdance',
    prereq: ['M-04'],
    stationPrereq: [{ key: 'surveylab', level: 2 }],
    estimateMinutes: 14,
    briefing:
      'The Needle relays to a single beacon at the centre of the Shelf, and the beacon answers. Go to the Quietus Marker, complete the survey handshake, and hear what it has been saying for a hundred years.',
    debrief:
      'The beacon is a custodian. It calls itself Tally, it counts 41,216 of something every day, and it is waiting for a receiver. It has given you coordinates on the night side of Vantor.',
    objectives: [
      { kind: 'travel', node: 'quietus', text: 'Move a ship to the Quietus Marker' },
      { kind: 'survey', node: 'quietus', text: 'Complete the survey handshake' },
      { kind: 'decide', choiceId: 'c-marker', text: 'Answer the custodian' },
    ],
    rewards: {
      credits: 4200,
      silicate: 160,
      flags: ['tally_met'],
      reputation: { verdance: 8 },
    },
  },
  {
    id: 'M-06',
    name: 'Chain of Custody',
    type: 'main',
    chapter: 2,
    faction: 'covenant',
    prereq: ['M-05'],
    estimateMinutes: 10,
    briefing:
      'Senior Auditor Marrin of the Covenant of Scales wants to buy the Marker record. She has invited you to the Counting House to hear an offer. Go, listen, decide, and come home.',
    debrief:
      'Marrin did not ask where the coordinates lead. She already knows. Whatever is at Deepwell, the Covenant has been sitting on it for a century.',
    objectives: [
      { kind: 'travel', node: 'countinghouse', text: 'Move a ship to the Counting House' },
      { kind: 'decide', choiceId: 'c-custody', text: 'Answer the Auditor’s offer' },
      { kind: 'travel', node: 'tallow', text: 'Return to Tallow Station' },
    ],
    rewards: { credits: 2500, alloy: 200 },
  },
  {
    id: 'M-07',
    name: 'Deepwell',
    type: 'main',
    chapter: 2,
    faction: null,
    prereq: ['M-06'],
    estimateMinutes: 20,
    spawns: [{ node: 'deepwell', strength: 420, name: 'Covenant sentry drones', doctrine: 'sentries' }],
    briefing:
      'Tally’s coordinates resolve to an uncharted structure on Vantor’s night side, guarded by automated Covenant sentries. Break the sentry line and survey what they are guarding. Other ships of yours on station lend half their strength to the one that engages.',
    debrief:
      'The crew of the Vantor Shelf never died. When the Authority defaulted, its custodian shelved all 41,216 of them in cold storage as assets of the estate. They are alive. They are still waiting for the settlement.',
    objectives: [
      { kind: 'travel', node: 'deepwell', text: 'Move a ship to Deepwell' },
      { kind: 'engage', node: 'deepwell', text: 'Break the sentry line' },
      { kind: 'survey', node: 'deepwell', text: 'Survey the facility' },
    ],
    rewards: {
      credits: 7000,
      alloy: 300,
      modules: ['MOD-SHD-4'],
      flags: ['sleepers_found', 'chapter_2_complete'],
      reputation: { verdance: 10, covenant: -12 },
    },
  },
  {
    id: 'M-08',
    name: 'Breakers’ Due',
    type: 'side',
    chapter: 2,
    faction: 'syndics',
    prereq: ['M-04'],
    estimateMinutes: 12,
    briefing:
      'Brine wants to settle up after the Needle. Land five hundred silicate at Tallow for the Syndic yard, then visit the Breakers in person.',
    debrief: 'You and the Drift Syndics are square, and the Breakers are on your chart.',
    objectives: [
      { kind: 'deliver', resource: 'silicate', amount: 500, text: 'Deliver 500 silicate to Tallow Station' },
      { kind: 'travel', node: 'breakers', text: 'Visit Brine’s Breakers' },
    ],
    rewards: { credits: 2800, modules: ['MOD-ENG-3'], reputation: { syndics: 14 } },
  },
  {
    id: 'M-09',
    name: 'Honest Charts',
    type: 'side',
    chapter: 2,
    faction: 'verdance',
    prereq: ['M-04'],
    estimateMinutes: 15,
    briefing:
      'Every chart of the Shelf in circulation was drawn by the Covenant. Verdance wants honest ones: survey Shepherd’s Gap, Vantor Low Orbit, the Ladder Belt and Cinderfall. Sites you have already surveyed count.',
    debrief: 'Four honest charts delivered. The Verdance Lantern is now on yours.',
    objectives: [
      { kind: 'survey', node: 'gap', text: 'Survey Shepherd’s Gap' },
      { kind: 'survey', node: 'vlow', text: 'Survey Vantor Low Orbit' },
      { kind: 'survey', node: 'ladder', text: 'Survey the Ladder Belt' },
      { kind: 'survey', node: 'cinder', text: 'Survey Cinderfall' },
    ],
    rewards: {
      credits: 3200,
      modules: ['MOD-CRG-3'],
      discovers: ['lantern'],
      reputation: { verdance: 12 },
    },
  },
  {
    id: 'M-14',
    name: 'Quiet Money',
    type: 'side',
    chapter: 2,
    faction: 'covenant',
    prereq: ['M-06'],
    estimateMinutes: 6,
    briefing:
      'Auditor Marrin wants to put you on retainer. It commits you to a conversation and nothing more, she says. Visit the Counting House and give her an answer.',
    debrief: 'Your answer is on the record, in more ledgers than one.',
    objectives: [
      { kind: 'travel', node: 'countinghouse', text: 'Move a ship to the Counting House' },
      { kind: 'decide', choiceId: 'c-quietmoney', text: 'Answer the retainer offer' },
    ],
    rewards: { credits: 500 },
  },

  /* --------------------------------------------- chapter three: Receipt in Full */
  {
    id: 'M-10',
    name: 'Power of Attorney',
    type: 'main',
    chapter: 3,
    faction: null,
    prereq: ['M-07'],
    stationPrereq: [
      { key: 'command', level: 3 },
      { key: 'reactor', level: 3 },
    ],
    estimateMinutes: 22,
    briefing:
      'Tally has drafted a petition making you receiver of last resort for the estate. A receiver needs standing, and a revival needs heat: land nine hundred volatile and six hundred alloy at Tallow for the warming rails.',
    debrief:
      'You are provisional receiver of the estate of the Vantor Shelf Authority. Regulations allow one trial revival before a general one.',
    objectives: [
      { kind: 'deliver', resource: 'volatile', amount: 900, text: 'Deliver 900 volatile to Tallow Station' },
      { kind: 'deliver', resource: 'alloy', amount: 600, text: 'Deliver 600 alloy to Tallow Station' },
    ],
    rewards: { credits: 6000, modules: ['MOD-RCT-4'], flags: ['receiver'] },
  },
  {
    id: 'M-11',
    name: 'The First Shift',
    type: 'main',
    chapter: 3,
    faction: null,
    prereq: ['M-10'],
    estimateMinutes: 10,
    briefing:
      'One trial revival: Berth 00001, Shift Foreman Dessa Karr. Go to Deepwell, be the first voice she hears in a hundred years, and bring her to Tallow.',
    debrief:
      'Dessa Karr is awake and reading the indenture. The Covenant has seen one sleeper wake and will not permit a second.',
    objectives: [
      { kind: 'travel', node: 'deepwell', text: 'Move a ship to Deepwell' },
      { kind: 'decide', choiceId: 'c-firstshift', text: 'Answer Foreman Karr' },
      { kind: 'travel', node: 'tallow', text: 'Bring her to Tallow Station' },
    ],
    rewards: { credits: 3000, flags: ['karr_awake'] },
  },
  {
    id: 'M-12',
    name: 'The Blockade',
    type: 'main',
    chapter: 3,
    faction: 'covenant',
    prereq: ['M-11'],
    estimateMinutes: 18,
    spawns: [{ node: 'gap', strength: 700, name: 'Covenant injunction squadron', doctrine: 'gunline' }],
    briefing:
      'A Covenant squadron is holding Shepherd’s Gap to enforce an injunction over the estate. Break the line. Bring your heaviest hull and park the rest of the fleet beside it: every other ship on station lends half its strength.',
    debrief: 'The injunction has lapsed. The way to the Marker is open, and so is the instrument.',
    objectives: [{ kind: 'engage', node: 'gap', text: 'Break the blockade at Shepherd’s Gap' }],
    rewards: { credits: 8000, silicate: 300, reputation: { covenant: -10 } },
  },
  {
    id: 'M-13',
    name: 'Receipt in Full',
    type: 'main',
    chapter: 3,
    faction: null,
    prereq: ['M-12'],
    estimateMinutes: 8,
    briefing:
      'Go to the Quietus Marker and execute the instrument. Verdance, the Covenant and Foreman Karr have each told you what they want. The signature is yours.',
    debrief: 'The instrument is executed. The Shelf will live with what you signed.',
    objectives: [
      { kind: 'travel', node: 'quietus', text: 'Move a ship to the Quietus Marker' },
      { kind: 'decide', choiceId: 'c-ending', text: 'Execute the instrument' },
    ],
    rewards: { credits: 5000, flags: ['chapter_3_complete'] },
  },
] as const;

export const MISSION_BY_ID: Readonly<Record<string, MissionDef>> = Object.fromEntries(
  MISSIONS.map((m) => [m.id, m]),
);
