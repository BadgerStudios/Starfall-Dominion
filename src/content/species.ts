/**
 * The peoples of the Shelf. When the salvage licences reopened, word went out
 * along every lane that a whole belt of stations stood empty and intact. Thirty
 * peoples came: traders, pilgrims, scavengers, scholars, hunters and stranger
 * things. They are not players and not factions with contracts (yet): they are
 * the life of the world. Their ships fly their own lanes between the places
 * they haunt, dock, mine, mourn and fight, and the codex records each people
 * once one of your ships has seen them.
 *
 * Every field here feeds something:
 *  - `ship` drives the Blender ship model (art/blender/species.py reads the
 *    JSON export) and the procedural stand-in when no model is loaded.
 *  - `look` is the brief for the codex portrait (one painted figure).
 *  - `haunts`, `traffic` and `stance` drive the ambient traffic on the map.
 *
 * Tone (art/ART-BIBLE.md): quiet, melancholy, used-future. Strange, never
 * cartoonish. Every people has a reason to be here that is about the Quietus,
 * the salvage, or the giant.
 */

export type SpeciesKind = 'alien' | 'post-human' | 'machine' | 'collective' | 'void-born';
export type SpeciesStance = 'friendly' | 'neutral' | 'wary' | 'hostile';
export type SpeciesRole = 'trader' | 'pilgrim' | 'scavenger' | 'scholar' | 'hunter' | 'hermit' | 'courier' | 'miner' | 'warden';

/**
 * Ship grammars: the construction families the model kit knows. Each species
 * picks one and colours it, so thirty fleets read as thirty peoples but share
 * one pipeline.
 */
export type ShipGrammar =
  | 'barge' //     long box hull, cargo pods, tug engines
  | 'needle' //    thin lance, swept fins, single bright drive
  | 'lattice' //   open truss frame, bolted modules, exposed tanks
  | 'shell' //     smooth carapace, few seams, recessed lights
  | 'ring' //      one or more rings round a spine
  | 'sail' //      membranes or foils on long spars, tiny core
  | 'grown' //     organic ribs and lobes, bioluminescent veins
  | 'cluster' //   many spheres or pods bound together
  | 'monolith' //  slab or obelisk, almost featureless
  | 'spindle' //   lathe-turned spindle, rings of fins
  | 'rock' //      hollowed asteroid with engines bolted on
  | 'swarm'; //    a cloud of tiny craft moving as one

export interface SpeciesShip {
  /** What the people call the class, shown on the map label and in the codex. */
  name: string;
  grammar: ShipGrammar;
  /** Main hull colour, trim colour, light colour (hex). */
  hull: string;
  trim: string;
  light: string;
  /** Length in world units next to a player hull of 7 to 15. */
  size: number;
  /** One-line modelling brief: what makes the silhouette theirs. */
  brief: string;
}

export interface SpeciesDef {
  id: string;
  name: string;
  /** "a Vessk barge", "Vessk traders". */
  adjective: string;
  kind: SpeciesKind;
  stance: SpeciesStance;
  role: SpeciesRole;
  /** Node ids from world.ts they fly between, most-visited first. */
  haunts: readonly string[];
  /** How many of their ships are on the Shelf at once. */
  traffic: number;
  /** Portrait brief: body, clothing, setting, light. */
  look: string;
  ship: SpeciesShip;
  /** Codex entry, two to four sentences. */
  blurb: string;
  /** One line the ticker can show when their ships are seen. */
  sighting: string;
}

export const SPECIES: readonly SpeciesDef[] = [
  {
    id: 'vessk',
    name: 'Vessk',
    adjective: 'Vessk',
    kind: 'alien',
    stance: 'friendly',
    role: 'trader',
    haunts: ['breakers', 'tallow', 'countinghouse', 'gap'],
    traffic: 4,
    look: 'A tall segmented arthropod with a lacquered ochre-and-black carapace, four slim manipulator arms folded at the chest, compound eyes like polished jet, wearing a stiff merchant sash hung with brass tally-weights.',
    ship: { name: 'Vessk tally-barge', grammar: 'barge', hull: '#8a6a3a', trim: '#1a1612', light: '#f0b860', size: 16, brief: 'Segmented box hull like a beetle abdomen, cargo pods hung beneath in two rows, four short tug engines, amber window strips along each segment.' },
    blurb: 'The Vessk count everything twice and trust anyone who does the same. They arrived within a month of the licences, bought the first salvage at fair weight, and have been the Shelf\'s quiet bankers ever since. A Vessk contract is honoured to the gram.',
    sighting: 'A Vessk tally-barge is weighing cargo at {place}.',
  },
  {
    id: 'ommun',
    name: 'Ommun Choir',
    adjective: 'Ommun',
    kind: 'collective',
    stance: 'neutral',
    role: 'pilgrim',
    haunts: ['vlow', 'gap', 'quietus'],
    traffic: 2,
    look: 'A drifting cluster of translucent bell-shaped bodies, each the size of a hand, joined by fine luminous threads into one shape roughly the height of a person, faint teal light pulsing through them in waves.',
    ship: { name: 'Ommun song-sail', grammar: 'sail', hull: '#9fd8d2', trim: '#2a4a4c', light: '#7ff0e6', size: 22, brief: 'Tiny pearl core on a long spar, three vast gossamer membranes fanned like a jellyfish bell, trailing glowing filaments behind.' },
    blurb: 'The Choir is many small lives singing as one, and its song is radio. It sings over Vantor\'s cloud tops where the old station traffic used to run, and it goes silent at the Marker. Nobody has asked it why. Nobody is sure it would understand the question.',
    sighting: 'The Ommun Choir is singing over {place}. Every receiver on the Shelf can hear it.',
  },
  {
    id: 'hesh',
    name: 'Hesh',
    adjective: 'Hesh',
    kind: 'alien',
    stance: 'wary',
    role: 'pilgrim',
    haunts: ['quietus', 'hollows', 'deepwell'],
    traffic: 2,
    look: 'A very tall, thin grey biped with an elongated hairless skull and no visible mouth, wrapped in layered charcoal mourning cloth, holding a small black stone lantern with a dim white flame.',
    ship: { name: 'Hesh grief-stone', grammar: 'monolith', hull: '#1c1c20', trim: '#3a3a40', light: '#e8e8ff', size: 18, brief: 'A tall slab of polished basalt, perfectly plain, a single cold white light at the top edge, no visible engines (a faint glow underneath).' },
    blurb: 'The Hesh come to mourn. Whatever happened at the Quietus Marker, they treat the place as a grave, and they sit their stone ships beside it for weeks without a word. They do not trade, and they do not forgive salvage taken from the Marker itself.',
    sighting: 'A Hesh grief-stone keeps vigil at {place}.',
  },
  {
    id: 'karrow',
    name: 'Karrow',
    adjective: 'Karrow',
    kind: 'alien',
    stance: 'wary',
    role: 'scavenger',
    haunts: ['cinder', 'breakers', 'ladder'],
    traffic: 3,
    look: 'A broad-shouldered reptilian with olive-green scaled skin, a heavy brow ridge, gold-flecked eyes, a cutting torch slung on a rust-stained leather harness, and clan scars painted over with red ochre.',
    ship: { name: 'Karrow scrap-claw', grammar: 'lattice', hull: '#5a4a32', trim: '#3d5a3a', light: '#ff7a3a', size: 12, brief: 'Open truss frame with two big grapple arms forward, salvaged tanks bolted on at odd angles, mismatched plates, orange work floods.' },
    blurb: 'Salvage clans who work the same wrecks the Drift Syndics do, and resent every one of them. The Karrow keep to the letter of the licences and the spirit of nothing. A Karrow crew will help you pull a hull free and then argue for half of it.',
    sighting: 'Karrow scrap-claws are cutting wreckage at {place}.',
  },
  {
    id: 'lumen',
    name: 'Lumen Wake',
    adjective: 'Lumen',
    kind: 'machine',
    stance: 'neutral',
    role: 'scholar',
    haunts: ['needle', 'lantern', 'gap'],
    traffic: 3,
    look: 'A machine presence: a slender white ceramic armature like a heron, a single round lens for a head glowing soft cyan, thin data filaments trailing from its joints, in a dark room lit only by its own light.',
    ship: { name: 'Lumen reading-spindle', grammar: 'spindle', hull: '#e8ece8', trim: '#9aa8aa', light: '#6fe6ff', size: 10, brief: 'Smooth white ceramic spindle, three rings of thin fins, a cyan lens at the bow, no visible seams.' },
    blurb: 'Fragments of a survey probe network so old it predates the Shelf. The Lumen Wake reads things: archives, hulls, the static of dead stations. It shares what it reads, freely and without context, which is less helpful than it sounds.',
    sighting: 'A Lumen reading-spindle is listening to the archives at {place}.',
  },
  {
    id: 'tamsin',
    name: 'Tamsin Free Haulers',
    adjective: 'Tamsin',
    kind: 'post-human',
    stance: 'friendly',
    role: 'courier',
    haunts: ['tallow', 'ladder', 'gap', 'lantern'],
    traffic: 4,
    look: 'A very tall, long-limbed spacer born in low gravity, pale freckled skin, cropped auburn hair, oversized brick-red hauler jacket covered in route patches, calm tired eyes.',
    ship: { name: 'Tamsin longhauler', grammar: 'barge', hull: '#8c3a2a', trim: '#e8dcc4', light: '#ffd890', size: 20, brief: 'Long spine with container racks, a tiny crew cab at the bow, a big three-bell drive aft, brick-red paint with cream stencil bands.' },
    blurb: 'Born between stars and built for it, the Tamsin haul anything anywhere for a posted rate. They were the first to come back to the Shelf after the Quietus, and the first to leave when it got strange. Now they are back again, and the rates have doubled.',
    sighting: 'A Tamsin longhauler is running cargo through {place}.',
  },
  {
    id: 'quor',
    name: 'Quor',
    adjective: 'Quor',
    kind: 'alien',
    stance: 'neutral',
    role: 'miner',
    haunts: ['cinder', 'ladder'],
    traffic: 3,
    look: 'A slow crystalline being of translucent smoky quartz facets, violet light refracting inside, roughly humanoid in outline but faceted like a geode, standing in the dark of a mine face.',
    ship: { name: 'Quor geode', grammar: 'grown', hull: '#5a4a6a', trim: '#b8a8d8', light: '#c890ff', size: 14, brief: 'A cluster of grown crystal prisms around a dark core, violet light inside the crystals, no engines visible, faceted silhouette.' },
    blurb: 'Silicon life that eats ore and grows its ships the way coral grows reefs. The Quor mine slowly and keep no schedule anyone has deciphered. They are harmless, unless you drill the seam they are growing in.',
    sighting: 'A Quor geode is growing into the seams at {place}.',
  },
  {
    id: 'ashen',
    name: 'Ashen Brethren',
    adjective: 'Ashen',
    kind: 'post-human',
    stance: 'wary',
    role: 'pilgrim',
    haunts: ['quietus', 'hollows'],
    traffic: 2,
    look: 'A human ascetic in a sealed ash-grey pressure robe with a hood and a smoked glass faceplate, a string of old station keycards worn like prayer beads, faint candle light.',
    ship: { name: 'Ashen reliquary', grammar: 'shell', hull: '#7a7672', trim: '#4a4642', light: '#ffcf8a', size: 13, brief: 'A smooth grey egg-shaped carapace with a row of small warm windows like candles, a censer-like sensor hanging below, soft engine glow.' },
    blurb: 'An order that believes the Quietus was not a disaster but a calling, and that the missing went somewhere better. They collect keycards, nametags, coffee mugs: anything the vanished touched. They are gentle, and they will not leave.',
    sighting: 'An Ashen reliquary is gathering keepsakes at {place}.',
  },
  {
    id: 'ruun',
    name: 'Ruun',
    adjective: 'Ruun',
    kind: 'alien',
    stance: 'neutral',
    role: 'hermit',
    haunts: ['ladder', 'deepwell', 'cinder'],
    traffic: 2,
    look: 'A huge slow-moving alien like a mossy boulder with a wide gentle face, small deep-set amber eyes, thick grey hide patterned with lichen, tiny brass instruments embedded in its shoulders.',
    ship: { name: 'Ruun hollowstone', grammar: 'rock', hull: '#5a5248', trim: '#8a7a5a', light: '#ffb060', size: 26, brief: 'A hollowed asteroid with a few bolted engine bells, warm lit tunnels visible in its face, a ring of lamps around the opening.' },
    blurb: 'The Ruun live a long time and travel very slowly, inside asteroids they hollow out over centuries. Several of them were already on the Shelf when the Quietus happened. They noticed. They have not yet finished deciding what to say about it.',
    sighting: 'A Ruun hollowstone is drifting through {place}, very slowly.',
  },
  {
    id: 'pell',
    name: 'Pell',
    adjective: 'Pell',
    kind: 'alien',
    stance: 'friendly',
    role: 'courier',
    haunts: ['gap', 'breakers', 'tallow', 'vlow'],
    traffic: 4,
    look: 'A small quick furred alien about the size of a child, sleek copper fur, large dark eyes, long whiskers, wearing a too-big flight jacket with the sleeves rolled up and a courier satchel.',
    ship: { name: 'Pell darter', grammar: 'needle', hull: '#c8783a', trim: '#2a2018', light: '#9ff0ff', size: 6, brief: 'A small needle with oversized swept fins and a single huge drive bell, bright copper paint, scuffed, cyan nav lights.' },
    blurb: 'Pell couriers are fast, cheap and astonishingly discreet, and their darters are mostly engine. Half the private letters on the Shelf travel in a Pell satchel. The other half should.',
    sighting: 'A Pell darter streaks through {place}.',
  },
  {
    id: 'ixari',
    name: 'Ixari Hunt',
    adjective: 'Ixari',
    kind: 'alien',
    stance: 'hostile',
    role: 'hunter',
    haunts: ['cinder', 'deepwell', 'hollows'],
    traffic: 3,
    look: 'A lean predator alien with matte black chitin, a narrow eyeless head with heat-pit sensors glowing dull red, long jointed fingers, trophies of hull plating strung across its chest.',
    ship: { name: 'Ixari stalker', grammar: 'needle', hull: '#141214', trim: '#5a1a1a', light: '#ff3a2a', size: 9, brief: 'Black barbed needle like a stinger, forward claws, swept-back blade fins, dull red slit lights, stealthy, almost no reflections.' },
    blurb: 'The Ixari hunt things that run. They came for the derelicts and stayed for the salvage crews. They never attack a ship that turns to fight, which is the only kind thing anyone has found to say about them.',
    sighting: 'Ixari stalkers are prowling {place}. Keep your crews together.',
  },
  {
    id: 'myrrhan',
    name: 'Myrrhan Archive',
    adjective: 'Myrrhan',
    kind: 'post-human',
    stance: 'friendly',
    role: 'scholar',
    haunts: ['countinghouse', 'needle', 'lantern'],
    traffic: 2,
    look: 'A monk-archivist, human, shaved head with a silver memory lattice inlaid at the temples, ivory robe with deep blue cuffs, holding a thin slate, gentle and precise expression, library light.',
    ship: { name: 'Myrrhan codex-ring', grammar: 'ring', hull: '#e8e0cc', trim: '#2a4a8a', light: '#a8c8ff', size: 15, brief: 'Three stacked ivory rings around a slim blue spine, rows of tiny lit windows like library stacks, slow rotation.' },
    blurb: 'Keepers of memory, literally: the Myrrhan store records in their own heads. They are copying every archive on the Shelf before it rots, and they will copy yours if you let them. They pay in copies of other people\'s.',
    sighting: 'A Myrrhan codex-ring is copying archives at {place}.',
  },
  {
    id: 'sedge',
    name: 'Sedge',
    adjective: 'Sedge',
    kind: 'alien',
    stance: 'friendly',
    role: 'trader',
    haunts: ['lantern', 'vlow', 'tallow'],
    traffic: 3,
    look: 'An amphibious alien with smooth blue-green skin, wide-set golden eyes, frilled gills at the neck, wearing a transparent humid breathing hood and an oilskin coat beaded with water.',
    ship: { name: 'Sedge cistern', grammar: 'cluster', hull: '#3a6a6a', trim: '#c8d8c8', light: '#8affc8', size: 14, brief: 'Several big spherical water tanks bound in a frame around a small bridge, condensation streaks, soft green lights.' },
    blurb: 'Water traders from a drowned world two jumps out, travelling with their oceans in tanks. The Sedge sell ice, buy volatile and argue about weather. They and the Ministry get on suspiciously well.',
    sighting: 'A Sedge cistern is trading ice at {place}.',
  },
  {
    id: 'veyl',
    name: 'Veyl Tollkeepers',
    adjective: 'Veyl',
    kind: 'alien',
    stance: 'wary',
    role: 'warden',
    haunts: ['gap', 'countinghouse'],
    traffic: 2,
    look: 'A stately alien with a tall crested head, smooth slate-blue skin, four eyes in a horizontal row, wearing a heavy brass-buttoned black coat of office with a chain of toll seals.',
    ship: { name: 'Veyl tollgate', grammar: 'ring', hull: '#1e2228', trim: '#c9a35c', light: '#ecca86', size: 17, brief: 'A single large black ring with brass trim, a short spine through the middle, brass beacon lights at the four compass points.' },
    blurb: 'The Veyl hold a toll charter for Shepherd\'s Gap that is older than the Shelf Authority, and they are certain it is still valid. Nobody pays it. The Veyl keep a list.',
    sighting: 'A Veyl tollgate is taking names at {place}.',
  },
  {
    id: 'unremembered',
    name: 'The Unremembered',
    adjective: 'Unremembered',
    kind: 'machine',
    stance: 'neutral',
    role: 'hermit',
    haunts: ['hollows', 'needle', 'deepwell', 'quietus'],
    traffic: 3,
    look: 'Not a person: an empty pressure suit standing upright in a dark corridor, visor faintly lit from inside by pale static, frost on the shoulders, a nametag scratched blank.',
    ship: { name: 'unregistered hull', grammar: 'shell', hull: '#d8dcdc', trim: '#8a9090', light: '#c8d8ff', size: 11, brief: 'A clean pre-Quietus civilian hull, perfectly intact, no running lights at all except one faint window, slightly translucent at the edges.' },
    blurb: 'Ships from before the Quietus, still flying their old routes with nobody aboard. They answer hails with recorded shift changes. They do not dock. They have never been caught on a sensor long enough to board.',
    sighting: 'An unregistered pre-Quietus hull was seen at {place}. It did not answer.',
  },
  {
    id: 'gorrund',
    name: 'Gorrund',
    adjective: 'Gorrund',
    kind: 'alien',
    stance: 'friendly',
    role: 'miner',
    haunts: ['ladder', 'cinder', 'tallow'],
    traffic: 4,
    look: 'A stocky heavy-gravity alien, wide as a door, slate-grey leathery skin, small tusks, ear tufts, a battered yellow mining helmet with twin lamps, dust everywhere.',
    ship: { name: 'Gorrund rockbreaker', grammar: 'barge', hull: '#c8a030', trim: '#2a2a28', light: '#fff0c0', size: 15, brief: 'Squat heavy hull with a huge rotary drill head forward, ore hoppers on the back, hazard-yellow paint worn to bare metal, floodlights.' },
    blurb: 'From a world where everything weighs three times more, the Gorrund find the Shelf restful. They mine hard, drink harder and are the best neighbours a belt crew can have. They will lend you a drill before you ask.',
    sighting: 'Gorrund rockbreakers are drilling at {place}.',
  },
  {
    id: 'siltborn',
    name: 'Siltborn',
    adjective: 'Siltborn',
    kind: 'post-human',
    stance: 'neutral',
    role: 'miner',
    haunts: ['vlow'],
    traffic: 3,
    look: 'A post-human adapted to high pressure, broad chest, smooth grey-tan skin with cloud-band patterning, nictitating membranes over pale eyes, wearing a sealed amber-visored skimming harness.',
    ship: { name: 'Siltborn scoop', grammar: 'sail', hull: '#b8a888', trim: '#6a5a48', light: '#ffd8a0', size: 12, brief: 'A wide ram-scoop intake like a manta mouth, swept wing foils, heat-scorched belly, trailing a faint vapour plume.' },
    blurb: 'Descendants of gas-skimmer crews who never came back up. The Siltborn live in Vantor\'s upper cloud and harvest it from ships that look half animal. They were down there when the Quietus happened, and they say they heard nothing at all.',
    sighting: 'Siltborn scoops are skimming the cloud tops at {place}.',
  },
  {
    id: 'kethri',
    name: 'Kethri Marauders',
    adjective: 'Kethri',
    kind: 'alien',
    stance: 'hostile',
    role: 'hunter',
    haunts: ['breakers', 'cinder', 'gap'],
    traffic: 3,
    look: 'A wiry feline-reptilian raider with mottled tan-and-black scales, a crest of quills, filed teeth, mismatched salvaged armour plates and a bandolier of breaching charges, harsh red light.',
    ship: { name: 'Kethri spike-raider', grammar: 'lattice', hull: '#3a2a22', trim: '#a83a2a', light: '#ff4a2a', size: 11, brief: 'Spiked lattice frame with ramming prow, stolen engine pods of different makes, red war-paint slashes, harsh red lights.' },
    blurb: 'Raiders who follow the salvage crews the way gulls follow a trawler. The Kethri strip what they catch and sell it at Brine\'s Breakers, where nobody asks. The Syndics claim they have a truce with them. The Kethri have not heard of it.',
    sighting: 'Kethri spike-raiders were seen near {place}. Escort your haulers.',
  },
  {
    id: 'aurel',
    name: 'Aurel',
    adjective: 'Aurel',
    kind: 'void-born',
    stance: 'neutral',
    role: 'scholar',
    haunts: ['quietus', 'lantern', 'vlow'],
    traffic: 2,
    look: 'A being of soft golden light held inside a containment frame of brass and smoked glass, the light forming the vague suggestion of a face, warm glow on the surrounding dark.',
    ship: { name: 'Aurel lantern-vessel', grammar: 'cluster', hull: '#3a3228', trim: '#c9a35c', light: '#ffd870', size: 13, brief: 'Three glowing golden spheres in brass cages joined by a slim frame, the light spilling through the bars, no visible engines.' },
    blurb: 'Light that thinks. The Aurel cannot survive outside their containment, and they spend their lives studying things they cannot touch. They are fascinated by the Quietus Marker in a way that makes the Hesh very uncomfortable.',
    sighting: 'An Aurel lantern-vessel is studying {place}.',
  },
  {
    id: 'brannoch',
    name: 'Brannoch Tinkers',
    adjective: 'Brannoch',
    kind: 'post-human',
    stance: 'friendly',
    role: 'trader',
    haunts: ['tallow', 'breakers', 'ladder'],
    traffic: 3,
    look: 'A wiry old human tinker with a white beard braided with wire, magnifier goggles, a vest of a hundred pockets full of tools, oil-black hands, a mechanical bird on the shoulder.',
    ship: { name: 'Brannoch workshop', grammar: 'cluster', hull: '#6a6a60', trim: '#c86a2a', light: '#ffc070', size: 14, brief: 'A cluster of mismatched workshop modules strung together, crane arms, hanging spare parts, warm lit windows, a patchwork of paint.' },
    blurb: 'Nomad repair families who fix anything for anyone. A Brannoch workshop docks for a week, repairs half the station, swaps stories, and leaves with something you did not realise you had traded away.',
    sighting: 'A Brannoch workshop has tied up at {place} and is taking repairs.',
  },
  {
    id: 'oth',
    name: 'Oth',
    adjective: 'Oth',
    kind: 'void-born',
    stance: 'neutral',
    role: 'pilgrim',
    haunts: ['vlow', 'gap', 'ladder'],
    traffic: 2,
    look: 'A vast void-swimming creature seen close: a whale-like flank of deep blue-grey hide with pale bioluminescent spots, a huge calm eye, tiny ships passing in front for scale.',
    ship: { name: 'Oth (living)', grammar: 'grown', hull: '#2a3448', trim: '#6a8aa8', light: '#8ad8ff', size: 60, brief: 'A huge whale-like void creature, long tapering body, broad fin-lobes, rows of pale glowing spots, no hard surfaces at all.' },
    blurb: 'The Oth are not ships. They swim the gravity currents around gas giants, and Vantor is on their migration. They are enormous, gentle and apparently curious about engines. Mining crews say an Oth passing overhead is good luck. Pilots say it is a navigation hazard.',
    sighting: 'An Oth is passing over {place}. Every crew on the Shelf has stopped to look.',
  },
  {
    id: 'saresh',
    name: 'Saresh Cartographers',
    adjective: 'Saresh',
    kind: 'alien',
    stance: 'friendly',
    role: 'scholar',
    haunts: ['gap', 'needle', 'lantern'],
    traffic: 2,
    look: 'An avian alien with a long narrow beak, sleek dark plumage shot with iridescent blue, sharp intelligent eyes behind brass sighting lenses, a cartographer\'s satchel of rolled star charts.',
    ship: { name: 'Saresh survey-kite', grammar: 'spindle', hull: '#24304a', trim: '#5aa8d8', light: '#c8f0ff', size: 9, brief: 'A slim dark-blue spindle with long swept vanes like flight feathers, sensor booms forward, iridescent blue trim.' },
    blurb: 'Map-makers who sell charts of everywhere except home. The Saresh had the Shelf mapped before the licences opened, and they are quietly updating it as the salvage crews change it. Their charts are expensive and always right.',
    sighting: 'A Saresh survey-kite is charting {place}.',
  },
  {
    id: 'morrow',
    name: 'Morrow Collections',
    adjective: 'Morrow',
    kind: 'machine',
    stance: 'wary',
    role: 'warden',
    haunts: ['countinghouse', 'tallow', 'breakers'],
    traffic: 2,
    look: 'A tall featureless machine in a black-and-gold lacquered shell like a closed coffin standing upright, a single slit of gold light where a face would be, a ledger chained to its side.',
    ship: { name: 'Morrow assessor', grammar: 'monolith', hull: '#141210', trim: '#c9a35c', light: '#ffd070', size: 12, brief: 'A black obelisk with gold seams and a single gold light slit, perfectly symmetrical, two thin gold engine lines.' },
    blurb: 'A debt-collection intelligence working for the creditors of the old Shelf Authority. A century of interest is owed on every station here, and Morrow means to collect it from whoever holds the keys. It is very polite about this.',
    sighting: 'A Morrow assessor is reviewing accounts at {place}.',
  },
  {
    id: 'hollowkin',
    name: 'Hollow-Kin',
    adjective: 'Hollow-Kin',
    kind: 'collective',
    stance: 'wary',
    role: 'hermit',
    haunts: ['hollows', 'deepwell', 'needle'],
    traffic: 2,
    look: 'A fungal colony grown over the inside of a derelict corridor, pale shelf mushrooms and threads of glowing green mycelium forming a vaguely face-like pattern, spores drifting in torchlight.',
    ship: { name: 'Hollow-Kin spore-hulk', grammar: 'grown', hull: '#4a4a3a', trim: '#a8c878', light: '#9aff7a', size: 16, brief: 'An old derelict hull overgrown with fungal lobes and shelf growths, green glowing threads across the plating, drifting spores.' },
    blurb: 'A fungus that grows on empty stations and moves derelicts from one place to another by means nobody has explained. The Hollow-Kin are not hostile. They simply want every empty hull to stay empty, so it can be theirs.',
    sighting: 'A Hollow-Kin spore-hulk has drifted into {place}.',
  },
  {
    id: 'vantine',
    name: 'Vantine Exiles',
    adjective: 'Vantine',
    kind: 'post-human',
    stance: 'wary',
    role: 'scavenger',
    haunts: ['countinghouse', 'breakers', 'hollows'],
    traffic: 2,
    look: 'A proud exiled noble, human, sharp cheekbones, powdered grey hair tied back, a faded ivory-and-gold Covenant dress coat with the insignia torn off, a duelling pistol, cold eyes.',
    ship: { name: 'Vantine yacht', grammar: 'shell', hull: '#d8d0b8', trim: '#a88a3a', light: '#ffe0a0', size: 13, brief: 'An elegant ivory yacht hull with gold filigree trim, dented and patched with plain grey plates, one gold lamp at the bow.' },
    blurb: 'Covenant families stripped of their charters after the Quietus, and still bitter. The Vantine salvage what they claim was always theirs. Some of them are right. They hate the Covenant more than they hate you, which makes them useful.',
    sighting: 'A Vantine yacht is reclaiming family property at {place}.',
  },
  {
    id: 'zhee',
    name: 'Zhee Swarm',
    adjective: 'Zhee',
    kind: 'collective',
    stance: 'neutral',
    role: 'miner',
    haunts: ['ladder', 'cinder'],
    traffic: 2,
    look: 'A swarm of small insectile drones each the size of a hand, matte green-black shells with gold wing-vanes, clustering into a single shifting shape in the light of a mining lamp.',
    ship: { name: 'Zhee swarm', grammar: 'swarm', hull: '#2a3a2a', trim: '#c8a83a', light: '#e8ff8a', size: 14, brief: 'A cloud of forty tiny beetle-like craft with gold vanes moving as one, tiny yellow-green lights, no central ship.' },
    blurb: 'An insect people whose individuals are smaller than a hand and whose swarms can strip an asteroid in a day. The Zhee do not negotiate, because there is no one to negotiate with. They will eat your claim if you leave it.',
    sighting: 'A Zhee swarm is stripping rock at {place}.',
  },
  {
    id: 'calder',
    name: 'Calder Remnant',
    adjective: 'Calder',
    kind: 'post-human',
    stance: 'wary',
    role: 'warden',
    haunts: ['deepwell', 'quietus', 'needle'],
    traffic: 2,
    look: 'A grim veteran soldier, human, weathered face with a cybernetic jaw plate, close grey hair, gunmetal armour worn smooth with age over an old blue uniform, a faded unit patch.',
    ship: { name: 'Calder picket', grammar: 'lattice', hull: '#3a4048', trim: '#4a6a8a', light: '#ff5a4a', size: 14, brief: 'A gunmetal military frame with heavy armour plates on a truss, twin turrets, faded blue unit stripes, red running lights.' },
    blurb: 'The last ships of a navy whose war ended without them. The Calder Remnant still patrol under orders nobody can countermand, and they believe the Quietus was an enemy weapon. They may be right. They are certainly armed.',
    sighting: 'A Calder picket is patrolling {place} on very old orders.',
  },
  {
    id: 'nim',
    name: 'Nim',
    adjective: 'Nim',
    kind: 'alien',
    stance: 'friendly',
    role: 'scavenger',
    haunts: ['tallow', 'breakers', 'hollows', 'ladder'],
    traffic: 4,
    look: 'A tiny round-eyed alien no bigger than a cat, soft lilac skin, big ears, standing on a stack of crates in a huge pilot seat made for someone else, wearing goggles far too large.',
    ship: { name: 'Nim borrowed hulk', grammar: 'lattice', hull: '#8a8a8a', trim: '#b88ad8', light: '#e0b0ff', size: 12, brief: 'An old human freighter far too big for its crew, covered in lilac hand-painted doodles, extra tiny cockpits glued on, string lights.' },
    blurb: 'The Nim are very small and very curious and fly ships that were never built for them. Every Nim hull was found, borrowed or adopted. They are delighted by the Shelf: so many hulls, all of them free.',
    sighting: 'A Nim crew is exploring {place} in a ship far too big for them.',
  },
  {
    id: 'orrery',
    name: 'Orrery Makers',
    adjective: 'Orrery',
    kind: 'alien',
    stance: 'neutral',
    role: 'scholar',
    haunts: ['quietus', 'countinghouse', 'gap'],
    traffic: 2,
    look: 'A slender alien artisan with porcelain-white skin, many delicate fingers, a head like a smooth mask with fine gold lines, wearing a leather apron covered in tiny brass gears.',
    ship: { name: 'Orrery gyre', grammar: 'ring', hull: '#b8902a', trim: '#e8e0cc', light: '#fff0c0', size: 16, brief: 'Nested brass gimbal rings turning around a small white core, like an astrolabe, precise and beautiful.' },
    blurb: 'Builders of instruments, and of very large instruments. The Orrery Makers believe the Quietus can be measured, and they are building something at the Marker to measure it. It is not finished. It is getting bigger.',
    sighting: 'An Orrery gyre is taking measurements at {place}.',
  },
  {
    id: 'grieve',
    name: 'Grieve',
    adjective: 'Grieve',
    kind: 'void-born',
    stance: 'hostile',
    role: 'hunter',
    haunts: ['hollows', 'deepwell', 'quietus'],
    traffic: 2,
    look: 'A thing glimpsed in a derelict corridor: a tall shape of folded black membranes and pale bone-white struts, no face, hanging in the dark, emergency lights dimming around it.',
    ship: { name: 'Grieve shroud', grammar: 'sail', hull: '#0c0c10', trim: '#d8d8d0', light: '#d0e0ff', size: 15, brief: 'Black tattered membrane sails on bone-white struts, folded like a closed umbrella, a cold pale glow at the heart, no hard hull.' },
    blurb: 'Nobody knows what the Grieve are, only that they appeared after the Quietus and that they strip the dead. Crews who meet them in a derelict lose power first. The Hesh will not speak their name.',
    sighting: 'Something was seen moving in {place}. Crews are calling it a Grieve.',
  },
  {
    id: 'tessellate',
    name: 'Tessellate',
    adjective: 'Tessellate',
    kind: 'machine',
    stance: 'neutral',
    role: 'trader',
    haunts: ['countinghouse', 'tallow', 'lantern'],
    traffic: 2,
    look: 'A machine made of hundreds of interlocking hexagonal tiles in matte white and teal, reassembling itself into a vaguely humanoid shape, tiles lifting and settling like breathing.',
    ship: { name: 'Tessellate tile-ship', grammar: 'cluster', hull: '#d8e0e0', trim: '#2a8a8a', light: '#6affe0', size: 12, brief: 'A ship built of hexagonal tiles that shift and reconfigure, teal seams of light between them, no fixed silhouette.' },
    blurb: 'A trading intelligence that is also its own currency: each tile is worth something, and the Tessellate pays in pieces of itself. It grows when business is good. Lately it has been growing.',
    sighting: 'The Tessellate is trading at {place}, a few tiles larger than last week.',
  },
];

export const SPECIES_BY_ID: Readonly<Record<string, SpeciesDef>> = Object.fromEntries(SPECIES.map((s) => [s.id, s]));
