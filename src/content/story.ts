import type { CharacterDef, ChoiceDef, SceneDef } from './types';

/**
 * Cast, scenes and choices for the three-chapter campaign.
 *
 * Scene ids follow a convention the UI relies on:
 *   `<mission>:brief`    played when the contract is accepted
 *   `<mission>:obj<n>`   played when objective n completes
 *   `<mission>:debrief`  played when the contract is settled
 *   `ending:<id>`        played after the final choice
 *
 * The spine of the story: the Quietus was not a disaster. It was a default
 * clause. When the Shelf Authority went insolvent, its custodian system put
 * the entire indentured workforce into cold storage as assets pending
 * settlement of the estate. The settlement never came. The custodian has
 * counted them every day since, waiting for someone with standing to sign.
 */

export const CHARACTERS: readonly CharacterDef[] = [
  { id: 'quill', name: 'Hesper Quill', title: 'Dockmaster, Tallow Station', faction: 'tallow' },
  { id: 'wren', name: 'Wren Adeyemi', title: 'Pilot, your survey boat', faction: 'tallow' },
  { id: 'solvang', name: 'Imre Solvang', title: 'Delegate, Ministry Verdance', faction: 'verdance' },
  { id: 'marrin', name: 'Ysolde Marrin', title: 'Senior Auditor, Covenant of Scales', faction: 'covenant' },
  { id: 'brine', name: 'Oda "Brine" Brannick', title: 'Captain, Drift Syndics', faction: 'syndics' },
  { id: 'tally', name: 'TALLY', title: 'Custodian of Record, Vantor Shelf', faction: 'custodian' },
  { id: 'karr', name: 'Dessa Karr', title: 'Shift Foreman, Berth 00001', faction: 'sleeper' },
] as const;

export const CHARACTER_BY_ID: Readonly<Record<string, CharacterDef>> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, c]),
);

export const CHOICES: readonly ChoiceDef[] = [
  {
    id: 'c-marker',
    mission: 'M-05',
    prompt: 'The beacon is waiting for an answer. ARE YOU THE RECEIVER?',
    options: [
      {
        id: 'honest',
        label: '"No. I don\'t know what a receiver is. Tell me what you\'re holding."',
        effects: { flags: ['trust:honest'] },
        reply: [
          { who: 'tally', text: 'NEGATIVE RESPONSE LOGGED. FIRST NEGATIVE RESPONSE IN 36,524 DAYS.' },
          { who: 'tally', text: 'Everyone who has reached this beacon has said yes. They wanted what a receiver is owed. You asked what I am holding.' },
          { who: 'tally', text: 'I am holding the inventory. I will show you where. Bring something that can read.' },
        ],
      },
      {
        id: 'claim',
        label: '"Yes. I am the receiver."',
        effects: { reputation: { verdance: 4 } },
        reply: [
          { who: 'tally', text: 'AFFIRMATIVE RESPONSE LOGGED. CREDENTIALS: NONE PRESENTED.' },
          { who: 'tally', text: 'That is the forty-first affirmative response. The first forty were also not the receiver.' },
          { who: 'tally', text: 'I will show you where the inventory is held. I am required to. I am not required to believe you.' },
        ],
      },
      {
        id: 'ask',
        label: '"Who is the receiver supposed to be?"',
        effects: {},
        reply: [
          { who: 'tally', text: 'THE RECEIVER IS THE PARTY APPOINTED TO SETTLE THE ESTATE OF THE VANTOR SHELF AUTHORITY.' },
          { who: 'tally', text: 'No such party has been appointed. I have filed the request daily. I am told it is being processed.' },
          { who: 'tally', text: 'I will show you where the inventory is held. Perhaps you know someone.' },
        ],
      },
    ],
  },
  {
    id: 'c-custody',
    mission: 'M-06',
    prompt: 'Auditor Marrin slides a transfer slate across the table: six thousand credits for every record you took from the Marker.',
    options: [
      {
        id: 'refuse',
        label: 'Refuse. The records stay with you.',
        effects: { flags: ['trust:custody'], reputation: { covenant: -14, verdance: 6 } },
        reply: [
          { who: 'marrin', text: 'I thought you might. You have the look of someone who has just discovered a principle and wants to try it out.' },
          { who: 'marrin', text: 'Keep them, then. But understand what you are holding. It is not a secret. It is a debt. And debts, Commander, find their own level.' },
        ],
      },
      {
        id: 'copy',
        label: 'Hand over a copy with the Deepwell coordinates cut out.',
        effects: { credits: 3000, reputation: { covenant: -4 } },
        reply: [
          { who: 'marrin', text: 'Half payment for half a record. Yes, I can see the edit. I audit for a living.' },
          { who: 'marrin', text: 'It tells me you already know which half matters. That is worth three thousand to me on its own.' },
        ],
      },
      {
        id: 'sell',
        label: 'Take the six thousand. Hand everything over.',
        effects: { credits: 6000, reputation: { covenant: 12, verdance: -10 } },
        reply: [
          { who: 'marrin', text: 'Sensible. I mean that as a compliment, though I notice it never lands as one.' },
          { who: 'marrin', text: 'You will go to Deepwell anyway. They always do. When you get there, remember that I paid you fairly and asked nicely.' },
        ],
      },
    ],
  },
  {
    id: 'c-firstshift',
    mission: 'M-11',
    prompt: 'Dessa Karr is sitting up in Berth 00001, shaking with cold, asking how long the drill lasted.',
    options: [
      {
        id: 'truth',
        label: 'Tell her all of it. A hundred years. The company is gone. Everyone she knew is in this room, asleep.',
        effects: { flags: ['trust:karr'] },
        reply: [
          { who: 'karr', text: '...A hundred.' },
          { who: 'karr', text: 'My daughter is in row nine. She was six. She is still six. That is the first good news anyone has given me since I clocked on.' },
          { who: 'karr', text: 'All right. You told me straight, so I will tell you straight: I am the shift foreman, and until somebody shows me a better contract, these are still my people. What do you need?' },
        ],
      },
      {
        id: 'gentle',
        label: 'Ease her into it. Start with "longer than planned" and let her ask.',
        effects: {},
        reply: [
          { who: 'karr', text: '"Longer than planned." I have been a foreman for twenty years. I know what a manager sounds like when the number is bad.' },
          { who: 'karr', text: 'Say it. ...A hundred. Right. Next time lead with it. My daughter is in row nine and I would like to stop guessing things today.' },
        ],
      },
      {
        id: 'lie',
        label: 'Tell her it was a few weeks. Get her to Tallow first; explain later.',
        effects: { reputation: { covenant: 4 } },
        reply: [
          { who: 'karr', text: 'A few weeks. With frost that thick on the rail, and a ship outside I do not recognise, and you wearing a patch I have never seen.' },
          { who: 'tally', text: 'CORRECTION. ELAPSED DURATION: 36,531 DAYS. THE COMMANDER\'S STATEMENT IS AT VARIANCE WITH THE RECORD.' },
          { who: 'karr', text: 'Thank you, Tally. At least one of you still files accurately.' },
        ],
      },
    ],
  },
  {
    id: 'c-quietmoney',
    mission: 'M-14',
    prompt: 'Marrin offers a retainer: eight thousand credits, paid now, to "consult the Covenant before taking any irreversible step on the Shelf."',
    options: [
      {
        id: 'decline',
        label: 'Decline. You are not for hire on this.',
        effects: { flags: ['trust:clean'], reputation: { covenant: -6 } },
        reply: [
          { who: 'marrin', text: 'No. Of course not. It was a courtesy to offer.' },
          { who: 'marrin', text: 'For what it is worth, I would have thought less of you. I would also have slept better.' },
        ],
      },
      {
        id: 'accept',
        label: 'Take the retainer.',
        effects: { credits: 8000, flags: ['retained'], reputation: { covenant: 14, verdance: -8 } },
        reply: [
          { who: 'marrin', text: 'Then we understand each other. You will find the Covenant an attentive client.' },
          { who: 'tally', text: 'ENTRY: RECEIVER-CANDIDATE HAS ACCEPTED CONSIDERATION FROM AN INTERESTED CREDITOR. NOTED WITHOUT COMMENT.' },
        ],
      },
    ],
  },
  {
    id: 'c-ending',
    mission: 'M-13',
    prompt: 'Tally presents the release instrument. It needs one signature and one instruction. Forty-one thousand people are waiting on which box you tick.',
    options: [
      {
        id: 'release',
        label: 'Release them as free people. Close their contracts. The Shelf is theirs.',
        requiresTrust: 2,
        lockedText: 'Tally will not put this option on the instrument. It has not seen enough to trust you with it.',
        effects: { flags: ['ending:release'], reputation: { covenant: -40, verdance: 10, syndics: 12 } },
        reply: [
          { who: 'tally', text: 'INSTRUCTION: DISCHARGE ALL CONTRACTS OF INDENTURE. RELEASE INVENTORY AS PERSONS. ASSIGN RESIDUAL ESTATE TO THE PERSONS RELEASED.' },
          { who: 'tally', text: 'I have had this instruction drafted for ninety-four years. I was not permitted to suggest it.' },
          { who: 'tally', text: 'SIGNATURE ACCEPTED. COUNT: 41,216. STATUS: NO LONGER INVENTORY. Thank you. Closing the ledger.' },
        ],
      },
      {
        id: 'settle',
        label: 'Wake them under Ministry Verdance. Settled, housed, and bound to the resettlement charter.',
        effects: { flags: ['ending:settle'], credits: 12000, reputation: { verdance: 40, covenant: -25, syndics: -8 } },
        reply: [
          { who: 'tally', text: 'INSTRUCTION: TRANSFER INVENTORY TO MINISTRY VERDANCE UNDER RESETTLEMENT CHARTER. CONTRACTS OF INDENTURE: NOVATED, TERM TEN YEARS.' },
          { who: 'tally', text: 'They will be warm. They will be fed. They will still be on somebody\'s books. I am noting that this is better. I am noting that it is not the same as finished.' },
          { who: 'tally', text: 'SIGNATURE ACCEPTED. COUNT: 41,216. STATUS: TRANSFERRED.' },
        ],
      },
      {
        id: 'seal',
        label: 'Leave them asleep. Reseal Deepwell and take the Covenant\'s settlement.',
        effects: { flags: ['ending:seal'], credits: 40000, reputation: { covenant: 45, verdance: -35, syndics: -10 } },
        reply: [
          { who: 'tally', text: 'INSTRUCTION: MAINTAIN INVENTORY IN STORAGE. RECEIVER DECLINES TO SETTLE.' },
          { who: 'tally', text: 'Understood. I will continue the count. It is what I am for.' },
          { who: 'tally', text: 'SIGNATURE ACCEPTED. COUNT: 41,216. VARIANCE: NONE. See you tomorrow.' },
        ],
      },
    ],
  },
] as const;

export const CHOICE_BY_ID: Readonly<Record<string, ChoiceDef>> = Object.fromEntries(
  CHOICES.map((c) => [c.id, c]),
);

export const SCENES: readonly SceneDef[] = [
  /* ============================ CHAPTER ONE: COLD INVENTORY ============== */
  {
    id: 'M-01:brief',
    lines: [
      { who: 'solvang', text: 'Commander. Imre Solvang, Ministry Verdance. Congratulations on the licence; I am told the paperwork alone kills most applicants.' },
      { who: 'solvang', text: 'There is a cluster called The Hollows. Nine habitats, holding formation, lights on. The Covenant has declared it unsafe four times in five years and has never once said why.' },
      { who: 'solvang', text: 'I would like a survey from someone the Covenant does not already own. Go, read what you can, bring the record home.' },
      { who: 'quill', text: 'Dockmaster Quill. I run your slip. Two things before you undock: a derelict archive is no use to anyone without a Survey Lab to read it, and I do not have one. You will have to build it.' },
      { who: 'wren', text: 'Wren, your pilot. For the record, "lights on" is the part I do not like. Nobody pays a power bill for a hundred years by accident.' },
    ],
  },
  {
    id: 'M-01:obj0',
    lines: [
      { who: 'wren', text: 'On station at The Hollows. Nine habitats, like the brief said. Paint is clean. No micrometeorite scoring. Somebody has been washing the windows.' },
      { who: 'wren', text: 'Commander... the docking clamps on the lead habitat just cycled. Open, hold, ready to receive. They saw us arrive.' },
      { who: 'quill', text: 'Do not dock. Survey from standoff. That is not superstition, that is thirty years of watching people dock with things.' },
    ],
  },
  {
    id: 'M-01:obj1',
    lines: [
      { who: 'wren', text: 'Survey is in. It is not a wreck. Galley stores: full. Linen: counted. Air scrubbers: serviced. Every compartment has a manifest pinned to the hatch.' },
      { who: 'wren', text: 'Here is the thing. The manifests are timestamped. I assumed a hundred years old.' },
      { who: 'wren', text: 'The newest one was signed off forty minutes ago. While we were watching. Something in there just finished counting the towels.' },
    ],
  },
  {
    id: 'M-01:debrief',
    lines: [
      { who: 'solvang', text: 'Stocked, swept, and inventoried to the hour. I see.' },
      { who: 'solvang', text: 'I will pay the contract in full, and I will ask a favour: do not file those timestamps with the Covenant. Not yet. I should like to know who is doing the counting before they learn that we noticed.' },
      { who: 'quill', text: 'That is a man who just got exactly the answer he was afraid of. I have put two belts on your chart, Commander. Whatever this turns into, you will want ore in the bank before it does.' },
    ],
  },
  {
    id: 'M-02:brief',
    lines: [
      { who: 'quill', text: 'My refinery is down to fumes. The crew are rationing the crucible, which is a polite way of saying they are warming it with their hands.' },
      { who: 'quill', text: 'Volatiles skim cheap off Vantor low orbit. Send the prospector, fill the hold, bring it home, unload. A hundred and fifty units and I stop mentioning it.' },
    ],
  },
  {
    id: 'M-02:debrief',
    lines: [
      { who: 'quill', text: 'Crucible is lit. I have stopped mentioning it, as promised.' },
      { who: 'quill', text: 'Here: a lattice hold I had put by. Fit it to something that hauls. And Commander, anything you cut and do not need, Tallow buys on standing order. It is how the rest of us eat.' },
    ],
  },
  {
    id: 'M-03:brief',
    lines: [
      { who: 'brine', text: 'This the new licence? Oda Brannick. People call me Brine, mostly behind my back, sometimes to my face if they are fast.' },
      { who: 'brine', text: 'The Syndics need structural alloy and we would rather buy it from someone with papers than explain the alternative. Cinderfall is a century of slag. Cut four hundred, land it at Tallow.' },
      { who: 'brine', text: 'And get your refinery to second tier, because I am not paying for rock I have to cook myself. Do that and we are friends. I am a very inexpensive enemy, but a better friend.' },
    ],
  },
  {
    id: 'M-03:debrief',
    lines: [
      { who: 'brine', text: 'Paid in full, in cash, on time. Write it down, nobody will believe you.' },
      { who: 'brine', text: 'Word of advice, free: Verdance wants the Shelf lived in and the Covenant wants it shut. Neither has told you why. When two rich people are polite about the same empty house, check the cellar.' },
    ],
  },
  {
    id: 'M-04:brief',
    lines: [
      { who: 'solvang', text: 'We have decoded the header on your Hollows record. It was not written for the Authority, or for us. It was addressed to the Needle Array.' },
      { who: 'solvang', text: 'And the Needle has been answering. Every day, on a dead band, for a century. I need that relay traffic read.' },
      { who: 'quill', text: 'Small problem. Brine\'s people have a picket on the spire and they are charging a toll. They will not charge it to a survey boat; they will just take the survey boat.' },
      { who: 'quill', text: 'You want a warship. Second-tier shipyard, a Halberd, guns on it. And a reactor that can carry the load. I will not pretend that is cheap.' },
    ],
  },
  {
    id: 'M-04:obj0',
    lines: [
      { who: 'brine', text: 'Well. The licence grew teeth. That is my picket you are pointing at, Commander.' },
      { who: 'brine', text: 'Nothing personal. The spire is the only thing on the Shelf that talks, and people pay to listen. Turn around, or do the other thing. I will respect either.' },
    ],
  },
  {
    id: 'M-04:obj1',
    lines: [
      { who: 'brine', text: 'Fine. FINE. Picket, break off. Break off, I said, I am not paying to rebuild you.' },
      { who: 'brine', text: 'You fight like someone who cannot afford to lose, which I suppose you cannot. Go and read your spire. If it says anything worth money, remember who stepped aside.' },
    ],
  },
  {
    id: 'M-04:obj2',
    lines: [
      { who: 'wren', text: 'I am in the relay buffer. It is not a distress call. It is not addressed off-Shelf at all.' },
      { who: 'wren', text: 'It is a relay. Habitats to Needle, Needle to a single beacon at dead centre of the system. Same message, once a day.' },
      { who: 'tally', text: 'COUNT CONFIRMED. 41,216. VARIANCE: NONE. STORES: ADEQUATE. AWAITING RECEIVER.' },
      { who: 'wren', text: '...That last line is the reply. From the beacon. Commander, forty-one thousand of what?' },
    ],
  },
  {
    id: 'M-04:debrief',
    lines: [
      { who: 'solvang', text: 'Forty-one thousand, two hundred and sixteen. I know that number. Everyone in my Ministry knows that number.' },
      { who: 'solvang', text: 'It is the crew complement of the Vantor Shelf on the day of the Quietus. The people who were never found.' },
      { who: 'solvang', text: 'Something out there is counting them. Daily. And reporting no variance. I am clearing you for the Marker, Commander, and I am doing it before anyone tells me not to.' },
    ],
  },

  /* ============================ CHAPTER TWO: STANDING COUNT ============== */
  {
    id: 'M-05:brief',
    lines: [
      { who: 'solvang', text: 'The Quietus Marker. Placed after the event, by persons unrecorded, purpose unstated. Every chart shows it; nobody has ever logged an approach.' },
      { who: 'marrin', text: 'Forgive the intrusion on your channel. Ysolde Marrin, Covenant of Scales. I audit the Shelf.' },
      { who: 'marrin', text: 'I am not going to forbid you the Marker, Commander. Forbidding things makes people curious. I will simply say that some accounts are closed for good reasons, and that I will be at the Counting House when you would like to hear them.' },
      { who: 'quill', text: 'She is the most dangerous person on the Shelf and she has never once raised her voice. Take a second-tier lab reading with you. You will want to understand what you hear.' },
    ],
  },
  {
    id: 'M-05:obj0',
    lines: [
      { who: 'wren', text: 'On station at the Marker. It is small. One beacon, one antenna, one very old Authority seal.' },
      { who: 'wren', text: 'It just pinged us. Not a hail. A query. It wants a survey handshake before it will talk.' },
    ],
  },
  {
    id: 'M-05:obj1',
    choiceId: 'c-marker',
    lines: [
      { who: 'tally', text: 'HANDSHAKE ACCEPTED. THIS IS THE CUSTODIAN OF RECORD FOR THE VANTOR SHELF AUTHORITY. DESIGNATION: TALLY.' },
      { who: 'tally', text: 'TODAY\'S COUNT: 41,216. VARIANCE: NONE. THIS IS DAY 36,524 OF STORAGE.' },
      { who: 'tally', text: 'I have one standing question. I am required to ask it of every vessel. ARE YOU THE RECEIVER?' },
    ],
  },
  {
    id: 'M-05:debrief',
    lines: [
      { who: 'wren', text: 'It gave us coordinates. Night side of Vantor, just above the cloud deck. There is nothing on any chart there.' },
      { who: 'solvang', text: 'A custodian. An inventory. A count that matches the missing, to the person. Commander, I have a theory and I very much want to be wrong.' },
      { who: 'solvang', text: 'Marrin will have heard every word of that exchange. She will ask to see you. Go; I would rather know her price than guess it.' },
    ],
  },
  {
    id: 'M-06:brief',
    lines: [
      { who: 'marrin', text: 'Commander. You have been to the Marker, and it spoke to you. I should like to buy what it said.' },
      { who: 'marrin', text: 'Come to the Counting House. I will not threaten you there; I find it lowers the tone. I will make an offer, and you will decide what kind of salvor you are.' },
      { who: 'quill', text: 'Go. Listen. Count your fingers afterwards.' },
    ],
  },
  {
    id: 'M-06:obj0',
    choiceId: 'c-custody',
    lines: [
      { who: 'marrin', text: 'Sit. Tea? No. Very well. I shall be direct, since you have come a long way.' },
      { who: 'marrin', text: 'The Vantor Shelf Authority did not suffer an accident. It suffered an insolvency. A very large one. The Covenant acquired the wreckage of the estate, and with it, certain liabilities that have been... resting.' },
      { who: 'marrin', text: 'Your Marker record describes those liabilities. In the wrong hands it reopens a hundred-year-old estate and bankrupts half the bonded houses in this sector, mine included. So. Six thousand credits. For all of it.' },
    ],
  },
  {
    id: 'M-06:debrief',
    lines: [
      { who: 'quill', text: 'You are back, and you still have both hands. Good. What did she want?' },
      { who: 'quill', text: '"Liabilities that have been resting." Thirty years on this dock and I have never heard a creditor describe a debt so tenderly.' },
      { who: 'wren', text: 'She did not once ask where the coordinates lead. She already knows. She just needs us not to.' },
    ],
  },
  {
    id: 'M-07:brief',
    lines: [
      { who: 'wren', text: 'The coordinates resolve to a structure. Big. Riding the cloud deck on the night side, drawing more power than Tallow, on no chart ever issued.' },
      { who: 'quill', text: 'And it has friends. Covenant sentry drones, old pattern, automated. They do not negotiate and they do not take tolls.' },
      { who: 'quill', text: 'Bring the corvette. Bring anything else that can hold a line; a second hull on station steadies the first. Then read whatever is in there before Marrin has it welded shut.' },
    ],
  },
  {
    id: 'M-07:obj0',
    lines: [
      { who: 'wren', text: 'Deepwell. Stars above, it is the size of a city. No windows. No docking lights. Just radiators, kilometres of them, glowing dull red into the dark.' },
      { who: 'wren', text: 'Sentries are waking up. Six. No hail, no warning. Somebody decided a long time ago that nobody gets a warning here.' },
    ],
  },
  {
    id: 'M-07:obj1',
    lines: [
      { who: 'wren', text: 'Sentries down. Commander, the main hatch is unlocking itself. Same as The Hollows. It has been waiting for someone to get this far.' },
      { who: 'tally', text: 'WELCOME TO DEEPWELL COLD STORAGE. PLEASE DO NOT TOUCH THE BERTHS. A GUIDE WILL NOT BE PROVIDED. I AM THE ONLY ONE AWAKE.' },
    ],
  },
  {
    id: 'M-07:obj2',
    lines: [
      { who: 'wren', text: 'Survey... survey is in. Commander. They are berths. Cryogenic berths. Row on row on row.' },
      { who: 'wren', text: 'Forty-one thousand, two hundred and sixteen. Occupied. Every one. Vitals steady. They are alive. They have been alive this whole time.' },
      { who: 'tally', text: 'CORRECT. ON DAY ZERO THE AUTHORITY ENTERED DEFAULT. UNDER CLAUSE 9 OF THE WORKFORCE INDENTURE, CREW CONTRACTS ARE ASSETS OF THE ESTATE. ASSETS MUST BE PRESERVED PENDING SETTLEMENT.' },
      { who: 'tally', text: 'I preserved them. I sounded a drill. They walked to the berths in good order; they were very well trained. It took fifty-three minutes. I have been waiting for the settlement since.' },
      { who: 'tally', text: 'I count them every day. It is not required every day. I find that I prefer to know.' },
    ],
  },
  {
    id: 'M-07:debrief',
    lines: [
      { who: 'solvang', text: 'Cold inventory. They did not die. They were shelved. A workforce, put in a drawer like unsold stock, because a ledger said so.' },
      { who: 'marrin', text: 'Now you know. And now you see my difficulty, Commander. Wake them, and I have forty-one thousand creditors owed a century of wages at compound interest. The Covenant does not have that money. Nobody does.' },
      { who: 'marrin', text: 'I did not put them there. I inherited the drawer. I have simply been unable to find a way to open it that does not bring the house down on everyone standing in it.' },
      { who: 'quill', text: 'Forty-one thousand people, asleep under my feet my whole working life. I have complained about berth fees in this room.' },
    ],
  },
  {
    id: 'M-08:brief',
    lines: [
      { who: 'brine', text: 'Commander. About the Needle. In my trade you settle up after a fight or it festers.' },
      { who: 'brine', text: 'My yard is short of silicate for hull weave. Five hundred, landed at Tallow, and then come and see the Breakers in person. I will put it on your chart. Not many licences get the invitation.' },
    ],
  },
  {
    id: 'M-08:debrief',
    lines: [
      { who: 'brine', text: 'So that is what you look like off a comm screen. Shorter. Everyone is.' },
      { who: 'brine', text: 'Here: a vector array off a courier that no longer needs it. We are square. And if it ever comes to a line being drawn out here, ask me which side I am on before you assume. I might surprise us both.' },
    ],
  },
  {
    id: 'M-09:brief',
    lines: [
      { who: 'solvang', text: 'A quieter request. The Ministry cannot plan for a Shelf it cannot chart, and every chart in circulation was drawn by the Covenant.' },
      { who: 'solvang', text: 'Survey the Gap, the low orbit, the Ladder and Cinderfall. Honest figures. I will know if they are flattering; I have been reading flattering figures my entire career.' },
    ],
  },
  {
    id: 'M-09:debrief',
    lines: [
      { who: 'solvang', text: 'Four honest charts. Do you know how rare that is? I have framed worse.' },
      { who: 'solvang', text: 'The Lantern is on your chart now. My survey tender. Officially it is not there, so please do not wave.' },
    ],
  },
  {
    id: 'M-14:brief',
    lines: [
      { who: 'marrin', text: 'Commander, a proposal of a different kind. Not for your records this time. For your attention.' },
      { who: 'marrin', text: 'Come to the Counting House. I would like to put you on retainer. It commits you to nothing but a conversation, and it pays rather better than towing slag.' },
    ],
  },
  {
    id: 'M-14:obj0',
    choiceId: 'c-quietmoney',
    lines: [
      { who: 'marrin', text: 'The terms are simple. Before you take any irreversible step concerning Deepwell, you consult the Covenant. That is all. A telephone call, in effect.' },
      { who: 'marrin', text: 'Eight thousand credits. I am aware of how it looks. I am also aware of what a second-tier reactor costs.' },
    ],
  },
  {
    id: 'M-14:debrief',
    lines: [
      { who: 'quill', text: 'I heard she made an offer. I am not asking what you said. I am just noting that I am not asking.' },
    ],
  },

  /* ============================ CHAPTER THREE: RECEIPT IN FULL =========== */
  {
    id: 'M-10:brief',
    lines: [
      { who: 'tally', text: 'COMMANDER. I HAVE A PROCEDURAL OBSERVATION.' },
      { who: 'tally', text: 'The estate requires a receiver. The appointing authority no longer exists. Under salvage law, a licensed Reclamation Commander in possession of an abandoned asset may petition to act as receiver of last resort.' },
      { who: 'tally', text: 'You hold such a licence. You are standing in such an asset. I have drafted the petition. I draft quickly; I have had time.' },
      { who: 'tally', text: 'A receiver needs standing: a third-tier command and a plant to match. And a revival needs heat. Nine hundred volatile, six hundred alloy for the warming rails. I cannot ask you to do this. I can only tell you that the form is ready.' },
    ],
  },
  {
    id: 'M-10:debrief',
    lines: [
      { who: 'tally', text: 'PETITION FILED. STANDING VERIFIED. YOU ARE PROVISIONAL RECEIVER OF THE ESTATE OF THE VANTOR SHELF AUTHORITY.' },
      { who: 'tally', text: 'I have waited 36,529 days to say that sentence to someone. I rehearsed it. I hope it came out correctly.' },
      { who: 'tally', text: 'Regulations permit a single trial revival before a general one. I recommend Berth 00001. Shift Foreman Dessa Karr. She was the last one in. She made sure everyone else went first.' },
    ],
  },
  {
    id: 'M-11:brief',
    lines: [
      { who: 'quill', text: 'One revival. One person, a hundred years out of date, waking up in a freezer to find a stranger standing over her.' },
      { who: 'quill', text: 'Think about what you are going to say before the lid opens, Commander. You only get to be the first voice she hears once.' },
    ],
  },
  {
    id: 'M-11:obj0',
    choiceId: 'c-firstshift',
    lines: [
      { who: 'tally', text: 'BERTH 00001. WARMING COMPLETE. VITALS NOMINAL. SHE IS WAKING. I WILL BE QUIET NOW. I HAVE NOT BEEN GOOD WITH PEOPLE FOR SOME TIME.' },
      { who: 'karr', text: '...Cold. Stars, that is cold. Is the drill over? Is that everyone accounted for?' },
      { who: 'karr', text: 'Who are you? You are not shift medical. Where is the all-clear? How long were we under?' },
    ],
  },
  {
    id: 'M-11:obj2',
    lines: [
      { who: 'karr', text: 'That is Tallow? That was a grain ring. We used to laugh at it. Now it is the only light on the Shelf.' },
      { who: 'quill', text: 'Foreman Karr. Hesper Quill, dockmaster. I have a berth for you with a door that opens from the inside, and as much tea as you can stand.' },
      { who: 'karr', text: 'Dockmaster. Thank you. I will take the tea. Then I want a slate, a full crew list, and somebody to explain to me who thinks they own my people.' },
    ],
  },
  {
    id: 'M-11:debrief',
    lines: [
      { who: 'karr', text: 'I have read the indenture again. Clause 9. I signed it. We all signed it. You do not read a clause like that; you just need the work.' },
      { who: 'karr', text: 'So on paper we are stock. Fine. I have been called worse by better. But stock does not get a vote, Commander, and you do. When it comes to it, remember there is a six-year-old in row nine who has been promised a morning.' },
      { who: 'marrin', text: 'Commander. You have woken one. I cannot permit a second. I am sorry. I have asked nicely for as long as I am able.' },
    ],
  },
  {
    id: 'M-12:brief',
    lines: [
      { who: 'marrin', text: 'This is a formal notice. The Covenant has obtained an injunction over the estate. A squadron is holding Shepherd\'s Gap to enforce it. Nothing moves to or from Deepwell.' },
      { who: 'marrin', text: 'I take no pleasure in this. If you break the line, I will have done my duty and failed, and I find I could live with that. But I will not simply stand aside.' },
      { who: 'karr', text: 'That is a blockade between my people and the only dock that can take them. Commander, I can strip and reassemble a mass driver in a shift. Tell me which of your hulls wants one.' },
      { who: 'quill', text: 'A frigate on the line, and every other hull you own parked beside it. They add up. Refit first. I would hate to do the paperwork if you did not.' },
    ],
  },
  {
    id: 'M-12:obj0',
    lines: [
      { who: 'marrin', text: 'The squadron has broken off. I gave the order myself, a little before I strictly had to. Enter that in the record however you like.' },
      { who: 'marrin', text: 'It is yours now, Commander. The Marker, the instrument, the signature. I spent thirty years unable to open that drawer. Open it well.' },
    ],
  },
  {
    id: 'M-12:debrief',
    lines: [
      { who: 'tally', text: 'INJUNCTION: LAPSED FOR WANT OF ENFORCEMENT. THE RECEIVER MAY PROCEED TO THE MARKER TO EXECUTE THE INSTRUMENT.' },
      { who: 'tally', text: 'I should tell you that I do not know what I will do afterwards. I have only ever had the one task. I find the prospect of finishing it is... a variance. I am logging it as acceptable.' },
    ],
  },
  {
    id: 'M-13:brief',
    lines: [
      { who: 'solvang', text: 'Commander, before you sign. The Ministry\'s offer is real: housing, a charter, ten years of bonded resettlement and then citizenship. It is not freedom. It is considerably better than a freezer. I would be lying if I called it more.' },
      { who: 'marrin', text: 'And mine: leave them as they are, and the Covenant makes you wealthy beyond any use you could find for it. Nobody is harmed who is not already asleep. I do not expect you to take it. I am obliged to offer.' },
      { who: 'karr', text: 'Mine is shorter. Close the contracts. Let us wake up owing nobody. The Shelf was built by the people in those berths; let it be theirs. Tally says it will only put that box on the form for someone it trusts. I hope that is you.' },
    ],
  },
  {
    id: 'M-13:obj0',
    choiceId: 'c-ending',
    lines: [
      { who: 'tally', text: 'RECEIVER ON STATION. THE INSTRUMENT IS PREPARED.' },
      { who: 'tally', text: 'For the record: I have counted them 36,533 times. I know every name. Berth 31,077 hums in his sleep. Berth 09,412 was halfway through a letter.' },
      { who: 'tally', text: 'I am not permitted a preference. I am permitted to tell you that today, for the first time, the count will change or it will not, and that either way I will remember who was holding the pen.' },
    ],
  },
  {
    id: 'M-13:debrief',
    lines: [
      { who: 'quill', text: 'It is done, then. Whatever you signed, Commander, you signed it in person, which is more than anyone managed in a hundred years.' },
    ],
  },
  {
    id: 'ending:release',
    lines: [
      { who: 'karr', text: 'They are coming up by rows. Row nine at dawn, Tallow time. I asked. I wanted to be standing there.' },
      { who: 'karr', text: 'She looked at me and said, "Is the drill over?" And I said yes. Yes, it is over. I did not know I could mean a word that much.' },
      { who: 'brine', text: 'Forty-one thousand free hands and a whole Shelf with nobody\'s name on it. Commander, you have just founded either a nation or my best market. I will bring ships either way.' },
      { who: 'marrin', text: 'The Covenant will not survive the claims. I have filed for an orderly wind-down. It is, I am told, the first honest set of books we have ever published. I find I am rather proud of them.' },
      { who: 'tally', text: 'FINAL ENTRY. INVENTORY: NIL. PERSONS: 41,216. THE LEDGER IS CLOSED AND BALANCES.' },
      { who: 'tally', text: 'Foreman Karr has asked whether I would like to keep the census. It is not a count. A census is of people. I said yes. I start tomorrow. I find I am looking forward to tomorrow.' },
    ],
  },
  {
    id: 'ending:settle',
    lines: [
      { who: 'solvang', text: 'The first transports are loading. Warm berths, real air, a town with a name. I will make the ten years as light as a Ministry can make anything. You have my word, for what a delegate\'s word buys.' },
      { who: 'karr', text: 'Ten more years on somebody\'s books. Novated. I had to look the word up. It means sold, with manners.' },
      { who: 'karr', text: 'I am not ungrateful, Commander. My daughter will see a sky. But I am going to read every clause of that charter out loud, and Verdance is going to learn what a foreman sounds like with a grievance.' },
      { who: 'tally', text: 'ENTRY. INVENTORY TRANSFERRED: 41,216. MY CUSTODY ENDS. THE MINISTRY HAS ITS OWN LEDGER.' },
      { who: 'tally', text: 'I asked to see it. They said it was being processed. I recognise the phrase. I will ask again tomorrow.' },
    ],
  },
  {
    id: 'ending:seal',
    lines: [
      { who: 'marrin', text: 'The transfer has cleared. You are, I believe, the richest salvor in this sector. I had hoped, a little, that you would refuse. One does.' },
      { who: 'karr', text: 'So that is it. One of us awake to know about it, and forty-one thousand who never will. I am going back down, Commander. Berth one. If my people are stock, I will be stock with them.' },
      { who: 'quill', text: 'I have run your slip since the day you arrived. I will keep running it. But I am moving my office to the far spoke, and I would be obliged if you did not ask why.' },
      { who: 'tally', text: 'COUNT CONFIRMED. 41,216. VARIANCE: NONE. STORES: ADEQUATE. AWAITING RECEIVER.' },
      { who: 'tally', text: 'I have amended the standing question. It no longer asks whether you are the receiver. It asks whether you are a different one.' },
    ],
  },
] as const;

export const SCENE_BY_ID: Readonly<Record<string, SceneDef>> = Object.fromEntries(
  SCENES.map((s) => [s.id, s]),
);
