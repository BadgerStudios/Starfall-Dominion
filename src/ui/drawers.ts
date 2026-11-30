import { emblem, portrait } from '../assets/portraits';
import { objectivePlan } from './objective';
import { overviewHead, renderOverview, renderTip } from './overview';
import {
  ACTIVITIES,
  ACTIVITIES_BY_NODE,
  ACTIVITY_TYPE_COUNT,
  CHARACTER_BY_ID,
  FACTIONS,
  HULLS,
  HULL_BY_ID,
  MISSIONS,
  MISSION_BY_ID,
  MODULES,
  MODULE_BY_ID,
  NODES,
  NODE_BY_ID,
  PARTS_MAX_RUN,
  PARTS_RECIPE,
  REFINE_INPUT,
  REFINE_MAX_BATCHES,
  REFINE_OUTPUT,
  RARITY_NAMES,
  RECLAMATION_SITES,
  RESEARCH_COST,
  RESTORE_PCT,
  WRECKS,
  RESOURCE_PRICES,
  STATION_MODULES,
  STATION_MODULE_BY_KEY,
} from '../content';
import type { ActivityDef, MissionDef, ModuleDef, StatId } from '../content/types';
import { stationPower, stationPowerIf, storageCap } from '../sim/ledger';
import {
  activityBlockers,
  buildSeconds,
  buyBlockers,
  buyCost,
  buyPricePct,
  buyRoom,
  fabricationBlockers,
  nextReclaimStage,
  reclaimBlockers,
  reclaimedStage,
  refineLines,
  fitBlockers,
  hullBlockers,
  restoreBlockers,
  restoreCost,
  restoreParts,
  restoreSeconds,
  droneBlockers,
  droneSlots,
  droneYield,
  nodeYieldResource,
  fabricatorLevel,
  partsBlockers,
  partsCost,
  partsIncoming,
  partsRuns,
  partsSeconds,
  refineBlockers,
  refineRuns,
  refineSeconds,
  refineryLevel,
  researchBlockers,
  researchPool,
  objectiveTarget,
  shipPowerBudget,
  fleetScanBonus,
  hostileAt,
  shipStats,
  stationUpgradeBlockers,
  stationUpgradeSeconds, shipPowerDraw } from '../sim/rules';
import type { GameState, ShipInstance, SlotId } from '../sim/types';
import { REFINED, RESOURCES } from '../sim/types';
import { artLayer, missionGiver, missionPlace, portraitLayer, shipLayer, type ArtGroup } from './art';
import { DAMAGE_NAME, RANGE_NAME, REFINED_NAME, RESOURCE_NAME, bar, clock, costChips, duration, esc, num, pips, rarityTag, shortLine } from './format';
import { fleetHead, renderFleetScreen } from './fleets';
import { icon } from './icons';
import { currentObjective, roleLabel, shipStatus } from './panels';
import { SHELF_TABS, renderShelf, shelfHead } from './shelf';
import { STORE_TABS, renderStore, storeHead, tokenButton } from './store';
import type { DrawerId, Host, UiState } from './state';

const STAT_LABEL: Record<StatId, string> = {
  maxHp: 'Hull',
  shield: 'Shield',
  power: 'Power',
  speed: 'Speed',
  cargo: 'Cargo',
  mining: 'Extraction',
  scan: 'Scan',
  firepower: 'Firepower',
};

const SLOT_LABEL: Record<SlotId, string> = {
  reactor: 'Reactor',
  engine: 'Engine',
  armor: 'Armour',
  shield: 'Shield',
  weapon: 'Weapon',
  sensor: 'Sensor',
  cargo: 'Cargo',
  utility: 'Utility',
};

/** The seven screens, in rail order, with their keyboard shortcut. */
export const SCREENS: readonly { id: DrawerId; title: string; key: string }[] = [
  { id: 'overview', title: 'Overview', key: 'O' },
  { id: 'fleet', title: 'Fleet', key: 'F' },
  { id: 'contracts', title: 'Contracts', key: 'C' },
  { id: 'activities', title: 'Activities', key: 'A' },
  { id: 'station', title: 'Tallow Station', key: 'T' },
  { id: 'shipyard', title: 'Shipyard', key: 'Y' },
  { id: 'refit', title: 'Refit', key: 'R' },
  { id: 'ledger', title: 'Ledger', key: 'L' },
  { id: 'shelf', title: 'The Shelf', key: 'H' },
  { id: 'store', title: 'Store', key: 'K' },
];

/**
 * Six destinations on the spine, each holding one or more screens (two levels
 * at most): Station holds the shipyard and refit, Work holds contracts and
 * activities, Records holds the overview and the ledger.
 */
export const GROUPS: readonly { id: string; title: string; icon: string; screens: readonly DrawerId[]; offRail?: boolean }[] = [
  { id: 'map', title: 'Map', icon: 'map', screens: [] },
  { id: 'fleet', title: 'Fleet', icon: 'fleet', screens: ['fleet'] },
  { id: 'station', title: 'Station', icon: 'station', screens: ['station', 'shipyard', 'refit'] },
  { id: 'work', title: 'Work', icon: 'contracts', screens: ['contracts', 'activities'] },
  { id: 'shelf', title: 'Shelf', icon: 'shelf', screens: ['shelf'] },
  { id: 'records', title: 'Records', icon: 'ledger', screens: ['overview', 'ledger'] },
  // Reached from the Menu and the account menu, not the rail.
  { id: 'store', title: 'Store', icon: 'credits', screens: ['store'], offRail: true },
];

export function groupOf(id: DrawerId | null): (typeof GROUPS)[number] {
  return GROUPS.find((g) => id !== null && g.screens.includes(id)) ?? GROUPS[0]!;
}

/** Sub-sections of each screen. The first is the default. */
export const TABS: Partial<Record<DrawerId, readonly { id: string; label: string }[]>> = {
  overview: [
    { id: 'now', label: 'Now' },
    { id: 'goals', label: 'Goals' },
    { id: 'reports', label: 'Reports' },
    { id: 'stats', label: 'Statistics' },
    { id: 'codex', label: 'Codex' },
    { id: 'peoples', label: 'Peoples' },
  ],
  fleet: [
    { id: 'fleets', label: 'Fleets' },
    { id: 'ships', label: 'Ships' },
  ],
  station: [
    { id: 'facilities', label: 'Facilities' },
    { id: 'production', label: 'Production' },
    { id: 'drones', label: 'Drones' },
    { id: 'market', label: 'Market' },
    { id: 'reclamation', label: 'Reclamation' },
  ],
  shipyard: [
    { id: 'blueprints', label: 'Blueprints' },
    { id: 'wrecks', label: 'Wrecks' },
    { id: 'research', label: 'Research' },
  ],
  refit: [
    { id: 'fit', label: 'Fittings' },
    { id: 'fabricate', label: 'Fabricate' },
  ],
  ledger: [
    { id: 'standing', label: 'Standing' },
    { id: 'accounts', label: 'Accounts' },
    { id: 'log', label: 'Station log' },
  ],
  shelf: SHELF_TABS,
  store: STORE_TABS,
};

function tabOf(ui: UiState, id: DrawerId): string {
  const tabs = TABS[id];
  const want = ui.tabs[id];
  return tabs?.some((t) => t.id === want) ? (want ?? '') : (tabs?.[0]?.id ?? '');
}

/** A headline number in a screen's header. */
const stat = (label: string, value: string, tone = ''): string =>
  `<div class="head-stat ${tone}"><span>${esc(label)}</span><b>${value}</b></div>`;

/** An empty state with a reason and, where it helps, the next step. */
const empty = (title: string, text: string): string =>
  `<div class="empty-state"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;

/**
 * A drifting wreck: tow it with an idle ship already on site, or send the
 * best free ship there. Never a dead disabled button.
 */
function towButton(state: GameState, wreckId: string, node: string): string {
  const place = esc(NODE_BY_ID[node]?.name ?? node);
  if (hostileAt(state, node)) return `<p class="fine reason">Hostiles hold ${place}. Clear them first.</p>`;
  const free = state.ships.filter((s) => s.job.kind === 'idle' && !s.run && !s.tow);
  const there = free.find((s) => s.node === node);
  if (there) return `<button class="primary" data-act="recover" data-v="${wreckId}" data-ship="${there.id}">Tow with ${esc(there.name)}</button>`;
  const going = state.ships.find((s) => s.job.kind === 'travelling' && s.job.to === node);
  if (going) return `<span class="pill">${esc(going.name)} on the way</span>`;
  const ship = free.sort((a, b) => shipStats(b).speed - shipStats(a).speed)[0];
  if (!ship) return '<p class="fine reason">Every ship is busy. Free one to fetch it.</p>';
  return `<button class="primary" data-act="send-to" data-v="${ship.id}" data-node="${node}">Send ${esc(ship.name)} to ${place}</button>`;
}

function towedLine(state: GameState, wreckId: string): string {
  const ship = state.ships.find((s) => s.tow === wreckId);
  if (!ship) return '<span class="pill">Under tow</span>';
  if (ship.job.kind === 'idle' && ship.node !== state.station.node) return `<button class="primary" data-act="go-home" data-v="${ship.id}">Bring ${esc(ship.name)} home</button>`;
  return `<span class="pill">${esc(ship.name)} towing it home</span>`;
}

/* ---------------------------------------------------------------- contracts */

export function rewardList(def: MissionDef): string {
  const r = def.rewards;
  const items: string[] = [];
  if (r.credits) items.push(`${num(r.credits)} credits`);
  for (const res of RESOURCES) if (r[res]) items.push(`${num(r[res] ?? 0)} ${RESOURCE_NAME[res].toLowerCase()}`);
  for (const id of r.modules ?? []) {
    const m = MODULE_BY_ID[id];
    if (m) items.push(`${m.name} (${RARITY_NAMES[m.rarity]})`);
  }
  for (const id of r.hulls ?? []) items.push(`Blueprint: ${HULL_BY_ID[id]?.className ?? id}`);
  for (const id of r.discovers ?? []) items.push(`Chart: ${NODE_BY_ID[id]?.name ?? id}`);
  return `<ul class="rewards">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
}

/** Rewards as tiles with icons, for the contract detail. */
function rewardTiles(def: MissionDef): string {
  const r = def.rewards;
  const tiles: string[] = [];
  const tile = (ico: string, value: string, label: string, cls = ''): string =>
    `<div class="reward ${cls}">${ico}<b>${value}</b><span>${esc(label)}</span></div>`;
  if (r.credits) tiles.push(tile(icon('credits', 22), num(r.credits), 'Credits', 'credits'));
  for (const res of RESOURCES) if (r[res]) tiles.push(tile(icon(res, 22), num(r[res] ?? 0), RESOURCE_NAME[res]));
  for (const id of r.modules ?? []) {
    const m = MODULE_BY_ID[id];
    if (m) tiles.push(tile(icon('refit', 22), esc(m.name), `${RARITY_NAMES[m.rarity]} component`, `r${m.rarity}`));
  }
  for (const id of r.hulls ?? []) tiles.push(tile(icon('shipyard', 22), esc(HULL_BY_ID[id]?.className ?? id), 'Blueprint', 'blueprint'));
  for (const id of r.discovers ?? []) tiles.push(tile(icon('activities', 22), esc(NODE_BY_ID[id]?.name ?? id), 'New chart'));
  for (const [faction, delta] of Object.entries(r.reputation ?? {})) {
    if (typeof delta !== 'number' || delta === 0) continue;
    const f = FACTIONS.find((x) => x.id === faction);
    tiles.push(tile(emblem(faction, 22), `${delta > 0 ? '+' : ''}${delta}`, `Standing, ${f?.name ?? faction}`, delta < 0 ? 'neg' : ''));
  }
  return tiles.length ? `<div class="rewards-grid">${tiles.join('')}</div>` : '<p class="fine">No material reward.</p>';
}

const PHASE_LABEL: Record<string, string> = {
  objectives_complete: 'Ready to settle',
  active: 'In progress',
  available: 'Available',
  locked: 'Locked',
  completed: 'Settled',
};

const PHASE_ORDER = ['objectives_complete', 'active', 'available', 'locked', 'completed'];

const CHAPTER_TITLE: Record<number, string> = {
  1: 'Chapter one · Cold Inventory',
  2: 'Chapter two · Standing Count',
  3: 'Chapter three · Receipt in Full',
};

/** Contracts the board shows: later chapters stay hidden until something in them opens. */
function visibleMissions(state: GameState): MissionDef[] {
  return MISSIONS.filter((m) => m.chapter === 1 || MISSIONS.some((o) => o.chapter === m.chapter && state.missions[o.id]?.phase !== 'locked'));
}

/** The contract the detail pane shows: the one picked, else the most pressing. */
function pickedMission(state: GameState, ui: UiState): MissionDef | undefined {
  const list = visibleMissions(state);
  const chosen = list.find((m) => m.id === ui.mission);
  if (chosen) return chosen;
  return [...list].sort(
    (a, b) => PHASE_ORDER.indexOf(state.missions[a.id]?.phase ?? '') - PHASE_ORDER.indexOf(state.missions[b.id]?.phase ?? ''),
  )[0];
}

function missionRequirements(state: GameState, def: MissionDef): string[] {
  const needs: string[] = [];
  for (const id of def.prereq) {
    if (state.missions[id]?.phase !== 'completed') needs.push(`Settle ${MISSION_BY_ID[id]?.name ?? id}`);
  }
  for (const req of def.stationPrereq ?? []) {
    const have = state.station.modules[req.key]?.level ?? 0;
    if (have < req.level) needs.push(`${STATION_MODULE_BY_KEY[req.key]?.name ?? req.key} level ${req.level} (now ${have})`);
  }
  return needs;
}

function missionDetail(state: GameState, def: MissionDef): string {
  const live = state.missions[def.id];
  if (!live) return '';
  const faction = FACTIONS.find((f) => f.id === def.faction);
  const place = missionPlace(def.id);
  const giverId = missionGiver(def.id);
  const giver = giverId ? CHARACTER_BY_ID[giverId] : undefined;
  const current = currentObjective(state, def);
  const locked = live.phase === 'locked';

  const steps = def.objectives
    .map((obj, i) => {
      const target = objectiveTarget(def, i);
      const done = Math.min(target, live.progress[i] ?? 0);
      const complete = done >= target || live.phase === 'completed' || live.phase === 'objectives_complete';
      const now = live.phase === 'active' && i === current;
      const count = obj.kind === 'deliver' && !complete ? `<em>${num(done)} / ${num(target)}</em>${bar(done / Math.max(1, target), 'move')}` : '';
      const decide = obj.kind === 'decide' && now ? `<button class="primary small" data-act="decide" data-v="${obj.choiceId}">Decide now</button>` : '';
      const plan = now && obj.kind !== 'decide' ? objectivePlan(state, def) : null;
      const doIt = plan
        ? `<div class="step-do">${plan.label ? `<button class="primary small" data-act="objective" data-v="${def.id}">${esc(plan.label)}</button>` : ''}<span class="fine">${esc(plan.note)}</span>${'node' in obj && state.nodes[obj.node]?.discovered ? `<button class="small" data-act="focus-node" data-v="${esc(obj.node)}">Show on map</button>` : ''}</div>`
        : '';
      return `<li class="${complete ? 'done' : now ? 'current' : ''}"><i class="step">${complete ? '✓' : i + 1}</i>
        <div><p>${esc(obj.text)}</p>${count}${decide}${doIt}</div></li>`;
    })
    .join('');

  const cta =
    live.phase === 'available'
      ? `<button class="primary big" data-act="accept" data-v="${def.id}">Accept contract</button>`
      : live.phase === 'objectives_complete'
        ? `<button class="primary big" data-act="claim" data-v="${def.id}">Settle and collect</button>`
        : live.phase === 'active'
          ? `<span class="pill on">In progress</span>${(() => { const plan = objectivePlan(state, def); return plan?.label ? `<button class="primary" data-act="objective" data-v="${def.id}">${esc(plan.label)}</button>` : ''; })()}<button data-act="focus-node" data-v="${esc(place)}">Show on map</button>`
          : live.phase === 'completed'
            ? '<span class="pill">Settled</span>'
            : '<span class="pill">Locked</span>';

  return `<article class="contract-detail phase-${live.phase}" data-key="md-${def.id}">
    <div class="hero">
      ${artLayer('locations', place, 'hero-art')}
      <div class="hero-shade"></div>
      ${giver ? portraitLayer(giver.id, portrait(giver), 'hero-portrait') : ''}
      <div class="hero-text">
        <p class="kicker">${def.type === 'main' ? 'Main contract' : 'Side contract'}${faction ? ` · ${emblem(faction.id, 16)}${esc(faction.name)}` : ''}</p>
        <h2>${esc(def.name)}</h2>
        <p class="hero-meta">${esc(NODE_BY_ID[place]?.name ?? '')} · about ${def.estimateMinutes} min${giver ? ` · from ${esc(giver.name)}` : ''}</p>
      </div>
    </div>
    <div class="detail-body">
      <p class="briefing">${esc(live.phase === 'completed' ? def.debrief : def.briefing)}</p>
      ${locked ? `<div class="callout"><b>Not yet open</b><ul>${missionRequirements(state, def).map((n) => `<li>${esc(n)}</li>`).join('') || '<li>Earlier contracts</li>'}</ul></div>` : ''}
      ${locked ? '' : `<h4>Objectives</h4><ol class="steps">${steps}</ol>`}
      ${live.phase !== 'completed' ? `<h4>On settlement</h4>${rewardTiles(def)}` : ''}
      <div class="detail-cta">${cta}</div>
    </div>
  </article>`;
}

function renderContracts(state: GameState, ui: UiState): string {
  const list = visibleMissions(state);
  const picked = pickedMission(state, ui);
  const rows = [1, 2, 3]
    .map((chapter) => {
      const items = list
        .filter((m) => m.chapter === chapter)
        .sort((a, b) => PHASE_ORDER.indexOf(state.missions[a.id]?.phase ?? '') - PHASE_ORDER.indexOf(state.missions[b.id]?.phase ?? ''));
      if (!items.length) return '';
      return `<h3 class="list-head">${CHAPTER_TITLE[chapter] ?? ''}</h3>${items
        .map((m) => {
          const phase = state.missions[m.id]?.phase ?? 'locked';
          return `<button class="list-item phase-${phase}${m.id === picked?.id ? ' on' : ''}" data-act="mission-pick" data-v="${m.id}">
            ${artLayer('locations', missionPlace(m.id), 'item-art')}
            <span class="item-text"><b>${m.faction ? emblem(m.faction, 15) : ''}${esc(m.name)}</b>
              <span>${m.type === 'main' ? 'Main' : 'Side'} · ${PHASE_LABEL[phase] ?? phase}</span></span>
            <i class="dot phase-${phase}"></i>
          </button>`;
        })
        .join('')}`;
    })
    .join('');
  return `<div class="split">
    <nav class="split-list" aria-label="Contracts">${rows}</nav>
    <div class="split-detail">${picked ? missionDetail(state, picked) : empty('No contracts yet', 'New work appears here as the story moves.')}</div>
  </div>`;
}

function contractsHead(state: GameState): string {
  const count = (phase: string): number => MISSIONS.filter((m) => state.missions[m.id]?.phase === phase).length;
  return (
    stat('Ready to settle', String(count('objectives_complete')), count('objectives_complete') ? 'good' : '') +
    stat('In progress', String(count('active'))) +
    stat('Available', String(count('available'))) +
    stat('Settled', `${count('completed')} / ${MISSIONS.length}`)
  );
}

/* ------------------------------------------------------------------ station */

function facilityCard(state: GameState, key: string): string {
  const def = STATION_MODULE_BY_KEY[key];
  const live = state.station.modules[key];
  if (!def || !live) return '';
  const next = live.level + 1;
  const spec = def.levels[next - 1];
  const blockers = stationUpgradeBlockers(state, def.key);

  let body: string;
  if (live.upgradingJob !== null) {
    const job = state.jobs.find((j) => j.id === live.upgradingJob);
    const total = Math.max(1, stationUpgradeSeconds(def.key, next));
    const left = job ? job.dueAt - state.time : 0;
    body = `<div class="works"><span class="status work">Crews at work · ${duration(left)}</span>${bar(1 - left / total, 'work')}${tokenButton(state, job, signedIn)}</div>`;
  } else if (!spec || next > def.maxLevel) {
    body = '<div class="works"><span class="pill good">Fully built</span></div>';
  } else {
    const now = stationPower(state);
    const then = stationPowerIf(state, def.key, next);
    const powerLine = spec.power < 0 ? `Supply ${now.supply} → ${then.supply}` : `Draw ${now.draw} → ${then.draw} of ${then.supply}`;
    const reasons =
      blockers
        .filter((b) => b.code !== 'cost')
        .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
        .join('') + (blockers.some((b) => b.code === 'cost') ? shortLine(state, spec.cost) : '');
    body = `<div class="upgrade">
      <div><div class="chips">${costChips(state, spec.cost)}<span class="chip quiet">${duration(spec.seconds)}</span><span class="chip quiet">${powerLine}</span></div>${reasons}</div>
      <button class="primary" data-act="upgrade" data-v="${def.key}" ${blockers.length ? 'disabled' : ''}>${live.level === 0 ? 'Build' : `Upgrade to ${next}`}</button>
    </div>`;
  }

  return `<article class="facility${live.level === 0 ? ' unbuilt' : ''}">
    <div class="card-art">${artLayer('facilities', def.key, 'card-img')}<div class="card-shade"></div>
      <div class="card-title"><h3>${esc(def.name)}</h3><p>${live.level === 0 ? 'Not built' : `Level ${live.level} of ${def.maxLevel}`}</p></div>
      ${pips(live.level, def.maxLevel)}</div>
    <div class="card-body"><p class="blurb">${esc(def.effect)}</p><p class="flavour">${esc(def.blurb)}</p>${body}</div>
  </article>`;
}

function stationProduction(state: GameState): string {
  const refLevel = refineLines(state);
  const refFree = refLevel - refineRuns(state);
  const refine = RESOURCES.map((r) => {
    const out = REFINE_OUTPUT[r];
    const most = Math.min(REFINE_MAX_BATCHES, Math.floor(state.stock[r] / REFINE_INPUT));
    const lot = Math.min(25, most);
    const reason = refineBlockers(state, r, Math.max(1, lot))[0]?.message ?? '';
    const ok = refFree > 0 && most > 0;
    return `<div class="line-row">
      <div class="line-io">${icon(r, 20)}<span>${REFINE_INPUT} ${esc(RESOURCE_NAME[r].toLowerCase())}</span><i>→</i><b>1 ${esc(REFINED_NAME[out].toLowerCase())}</b></div>
      <div class="line-stock"><b>${num(state.refined[out])}</b><span>in store</span></div>
      <div class="line-act">
        <button data-act="refine" data-v="${r}" data-n="${Math.max(1, lot)}" ${ok ? '' : 'disabled'}>Refine ${Math.max(1, lot)} · ${duration(refineSeconds(state, Math.max(1, lot)))}</button>
        ${most > lot ? `<button data-act="refine" data-v="${r}" data-n="${most}" ${ok ? '' : 'disabled'}>All ${most}</button>` : ''}
      </div>
      ${!ok && reason ? `<p class="fine reason">${esc(reason)}</p>` : ''}
    </div>`;
  }).join('');

  const one = partsCost(1);
  const fabFree = fabricatorLevel(state) - partsRuns(state);
  const maxCraft = Math.min(PARTS_MAX_RUN, ...REFINED.map((r) => Math.floor(state.refined[r] / PARTS_RECIPE[r])));
  const fabBlock = partsBlockers(state, 1)[0];
  const lacking = REFINED.filter((r) => state.refined[r] < one[r]).map((r) => `${num(one[r] - state.refined[r])} ${REFINED_NAME[r].toLowerCase()}`);
  const fabReason = fabBlock?.code === 'cost' && lacking.length ? `Short of ${lacking.join(', ')}. Refine raw stock in the Refinery first.` : (fabBlock?.message ?? '');
  const onLine = partsIncoming(state);

  const runs = state.jobs
    .filter((j) => j.kind === 'refine_done' || j.kind === 'parts_done')
    .map((j) => {
      const what =
        j.kind === 'refine_done'
          ? `${j.count ?? 0} ${REFINED_NAME[j.refined ?? 'plating'].toLowerCase()}`
          : `${j.count ?? 0} hull component${j.count === 1 ? '' : 's'}`;
      return `<div class="queue-row"><b>${j.kind === 'refine_done' ? 'Refinery' : 'Fabricator'}: ${what}</b><span>${duration(Math.max(0, j.dueAt - state.time))}</span>${tokenButton(state, j, signedIn)}</div>`;
    })
    .join('');

  return `<div class="chain">
      <div class="chain-step"><b>1</b><span>Gather raw stock</span></div><i>→</i>
      <div class="chain-step"><b>2</b><span>Refine it here</span></div><i>→</i>
      <div class="chain-step"><b>3</b><span>Fabricate components</span></div><i>→</i>
      <div class="chain-step"><b>4</b><span>Build hulls at the yard</span></div>
    </div>
    <div class="two-col">
      <section class="panel">
        <header class="panel-head"><h3>Refinery</h3><span>${refLevel > 0 ? `${Math.max(0, refFree)} of ${refLevel} ${refLevel === 1 ? 'line' : 'lines'} free${refLevel > refineryLevel(state) ? ' · one at Deepwell' : ''}` : 'Not built'}</span></header>
        ${refLevel > 0 ? refine : empty('No refinery', 'Build a Refinery under Facilities to turn raw stock into refined material.')}
      </section>
      <section class="panel">
        <header class="panel-head"><h3>Fabricator</h3><span>${Math.max(0, fabFree)} free · ${num(state.parts)} components in store${onLine ? ` · ${onLine} on the line` : ''}</span></header>
        <div class="recipe">${REFINED.map((r) => `<div><b>${PARTS_RECIPE[r]}</b><span>${esc(REFINED_NAME[r])}</span><small>${num(state.refined[r])} held</small></div>`).join('<i>+</i>')}<i>=</i><div class="out"><b>1</b><span>Hull component</span></div></div>
        <div class="line-act wide">
          <button class="primary" data-act="craft" data-v="1" ${fabFree > 0 && maxCraft >= 1 ? '' : 'disabled'}>Fabricate 1 · ${duration(partsSeconds(state, 1))}</button>
          ${maxCraft > 1 ? `<button data-act="craft" data-v="${maxCraft}" ${fabFree > 0 ? '' : 'disabled'}>Fabricate ${maxCraft} · ${duration(partsSeconds(state, maxCraft))}</button>` : ''}
        </div>
        ${fabReason && !(fabFree > 0 && maxCraft >= 1) ? `<p class="fine reason">${esc(fabReason)}</p>` : ''}
        <p class="fine">One component takes ${one.plating} plating, ${one.ceramic} ceramic and ${one.reagent} reagent.</p>
      </section>
    </div>
    ${runs ? `<h4>On the lines</h4><div class="queue">${runs}</div>` : ''}`;
}

function stationDrones(state: GameState): string {
  const slots = droneSlots(state);
  const bays = Array.from({ length: Math.max(slots, 1) }, (_, i) => `<i class="${i < state.drones.length ? 'on' : ''}${i >= slots ? ' none' : ''}"></i>`).join('');
  const working = state.drones
    .map((d) => {
      const res = nodeYieldResource(state, d.node);
      const left = res ? (state.nodes[d.node]?.deposit[res] ?? 0) : 0;
      return `<div class="site on">${artLayer('locations', d.node, 'site-art')}<div class="site-text"><b>${esc(NODE_BY_ID[d.node]?.name ?? d.node)}</b>
        <span>${res ? `${droneYield(state)} ${RESOURCE_NAME[res].toLowerCase()} a minute · ${num(left)} left` : 'Site exhausted'}</span></div>
        <button data-act="drone-recall" data-v="${d.node}">Recall</button></div>`;
    })
    .join('');
  const sites = NODES.filter((n) => n.deposit && !state.drones.some((d) => d.node === n.id) && state.nodes[n.id]?.discovered)
    .map((n) => {
      const blockers = droneBlockers(state, n.id);
      const res = nodeYieldResource(state, n.id);
      return `<div class="site">${artLayer('locations', n.id, 'site-art')}<div class="site-text"><b>${esc(n.name)}</b>
        <span>${blockers[0] ? esc(blockers[0].message) : `${res ? RESOURCE_NAME[res] : ''} · ${num(res ? (state.nodes[n.id]?.deposit[res] ?? 0) : 0)} on site`}</span></div>
        <button class="primary" data-act="drone" data-v="${n.id}" ${blockers.length ? 'disabled' : ''}>Assign drone</button></div>`;
    })
    .join('');
  return `<div class="bays-line"><div class="bays">${bays}</div><p>${
    slots > 0
      ? `${state.drones.length} of ${slots} drones working. Drones gather on their own and deliver straight to the warehouse.`
      : (state.station.modules['dronebay']?.upgradingJob ?? null) !== null
        ? 'The Drone Bay is under construction. Drones can be assigned when it completes.'
        : 'Build a Drone Bay to field gathering drones. They work a surveyed site on their own. <button class="link" data-act="tab" data-v="facilities">Build it under Facilities</button>'
  }</p></div>
    <div class="sites">${working}${sites || (working ? '' : empty('No sites yet', 'Survey deposits across the Shelf to open them to drones.'))}</div>`;
}

function stationMarket(state: GameState): string {
  const cap = storageCap(state);
  const pct = buyPricePct(state);
  const hollows = reclaimedStage(state, 'hollows') >= 3;
  const tiles = RESOURCES.map((r) => {
    const stock = state.stock[r];
    const price = RESOURCE_PRICES[r] ?? 0;
    const lot = Math.min(100, stock);
    const buyLot = Math.min(100, buyRoom(state, r));
    const buyBlock = buyBlockers(state, r, Math.max(1, buyLot))[0];
    return `<article class="market-tile">
      <header>${icon(r, 26)}<div><h3>${RESOURCE_NAME[r]}</h3><p>Sells ${price} cr · buys ${buyCost(state, r, 1)} cr per unit</p></div></header>
      <div class="big-num"><b>${num(stock)}</b><span>/ ${num(cap)}</span></div>
      ${bar(cap > 0 ? stock / cap : 0, stock >= cap ? 'bad' : 'hp')}
      ${stock >= cap ? '<p class="fine reason">Store full: new deliveries are lost.</p>' : ''}
      <div class="line-act wide">
        <button data-act="sell" data-v="${r}" data-n="${lot}" ${lot > 0 ? '' : 'disabled'}>Sell ${lot || 100}</button>
        <button class="primary" data-act="sell" data-v="${r}" data-n="${stock}" ${stock > 0 ? '' : 'disabled'}>Sell all · ${num(stock * price)} cr</button>
      </div>
      <div class="line-act wide">
        <button data-act="buy" data-v="${r}" data-n="${Math.max(1, buyLot)}" ${buyBlock ? 'disabled' : ''}>Buy ${buyLot || 100} · ${num(buyCost(state, r, buyLot || 100))} cr</button>
      </div>
      ${buyBlock ? `<p class="fine reason">${esc(buyBlock.message)}</p>` : ''}
    </article>`;
  }).join('');
  return `<p class="lede">Tallow buys industrial stock at a fixed rate, and sells it back at ${pct / 100}x${hollows ? ' through the Hollows Exchange' : ''}. Buying fills the warehouse without waiting on the belts.</p>
    <div class="grid three">${tiles}</div>`;
}

const FACTION_NAME: Record<string, string> = Object.fromEntries(FACTIONS.map((f) => [f.id, f.name]));

function reclamationCard(state: GameState, node: string): string {
  const site = RECLAMATION_SITES.find((s) => s.node === node);
  const live = state.reclamation[node];
  if (!site) return '';
  const done = reclaimedStage(state, node);
  const stage = nextReclaimStage(state, node);
  const blockers = reclaimBlockers(state, node);
  const job = live?.job !== null && live?.job !== undefined ? state.jobs.find((j) => j.id === live.job) : undefined;
  const def = NODE_BY_ID[node];

  let body: string;
  if (job && stage) {
    const left = Math.max(0, job.dueAt - state.time);
    body = `<div class="works"><span class="status work">Stage ${done + 1}, ${esc(stage.title.toLowerCase())} · ${duration(left)}</span>${bar(1 - left / Math.max(1, stage.seconds), 'work')}</div>`;
  } else if (!stage) {
    body = `<div class="works"><span class="pill good">${esc(site.outpost)} is open</span><p class="fine">${esc(site.perk)}</p></div>`;
  } else {
    const chips =
      `<span class="chip${stage.credits > state.credits ? ' short' : ''}">${num(stage.credits)} cr</span>` +
      REFINED.map((r) => `<span class="chip${stage.refined[r] > state.refined[r] ? ' short' : ''}">${num(stage.refined[r])} ${REFINED_NAME[r].toLowerCase()}</span>`).join('') +
      `<span class="chip${stage.parts > state.parts ? ' short' : ''}">${stage.parts} components</span>` +
      `<span class="chip quiet">${duration(stage.seconds)}</span>`;
    const reasons = blockers
      .filter((b) => b.code !== 'cost' && b.code !== 'refined' && b.code !== 'parts')
      .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
      .join('') + shortLine(state, { credits: stage.credits }, { parts: stage.parts, refined: stage.refined });
    body = `<h4>Stage ${done + 1} of 3 · ${esc(stage.title)}</h4><p class="blurb">${esc(stage.text)}</p>
      <div class="upgrade"><div><div class="chips">${chips}</div><p class="fine">Pays +${stage.standing} standing with ${esc(FACTION_NAME[site.faction] ?? site.faction)} and ${stage.research} research.</p>${reasons}</div>
        <button class="primary" data-act="reclaim" data-v="${node}" ${blockers.length ? 'disabled' : ''}>Begin stage ${done + 1}</button></div>
      ${done < 2 ? `<p class="fine">On completion: ${esc(site.perk)}</p>` : ''}`;
  }

  return `<article class="facility${done === 0 ? ' unbuilt' : ''}">
    <div class="card-art">${artLayer('locations', node, 'card-img')}<div class="card-shade"></div>
      <div class="card-title"><h3>${esc(def?.name ?? node)}</h3><p>${done >= 3 ? esc(site.outpost) : done === 0 ? 'Derelict' : `Stage ${done} of 3`}${site.capstone ? ' · capstone' : ''}</p></div>
      ${pips(done, 3)}</div>
    <div class="card-body">${body}</div>
  </article>`;
}

function stationReclamation(state: GameState): string {
  const total = RECLAMATION_SITES.length * 3;
  const done = RECLAMATION_SITES.reduce((n, s) => n + reclaimedStage(state, s.node), 0);
  return `<p class="lede">Bring the Shelf's derelicts back as working outposts, three stages each. A stage needs the site surveyed and clear, an idle ship of yours on station to land the crews, and a large bill in credits, refined materials and hull components. Each pays standing and research; the third grants a permanent perk. ${done} of ${total} stages done.</p>
    <div class="grid cards">${RECLAMATION_SITES.map((s) => reclamationCard(state, s.node)).join('')}</div>`;
}

function renderStation(state: GameState, tab: string): string {
  switch (tab) {
    case 'production':
      return stationProduction(state);
    case 'drones':
      return stationDrones(state);
    case 'market':
      return stationMarket(state);
    case 'reclamation':
      return stationReclamation(state);
    default:
      return `<div class="grid cards">${STATION_MODULES.map((m) => facilityCard(state, m.key)).join('')}</div>`;
  }
}

function stationHead(state: GameState): string {
  const power = stationPower(state);
  const cap = storageCap(state);
  const busy = STATION_MODULES.filter((m) => state.station.modules[m.key]?.upgradingJob !== null).length;
  const reclaimed = RECLAMATION_SITES.reduce((n, s) => n + reclaimedStage(state, s.node), 0);
  return (
    stat('Power', `${power.draw} / ${power.supply}`, power.net < 20 ? 'warn' : '') +
    stat('Storage', `${num(cap)} each`) +
    stat('Credits', num(state.credits), 'credits') +
    stat('Works under way', String(busy)) +
    stat('Reclaimed', `${reclaimed} / ${RECLAMATION_SITES.length * 3}`, reclaimed ? 'good' : '')
  );
}

/* ----------------------------------------------------------------- shipyard */

const CONDITION_LABEL: Record<string, string> = {
  abandoned: 'Abandoned, intact',
  damaged: 'Damaged',
  dead: 'Dead hull',
};

function slipBanner(state: GameState): string {
  const queue = state.jobs.filter((j) => j.kind === 'ship_built' || j.kind === 'wreck_restored');
  if (!queue.length) return '';
  return `<div class="slip">${queue
    .map((j) => {
      const total = Math.max(1, j.wreckId ? restoreSeconds(state, j.wreckId) : buildSeconds(state, j.hullId ?? ''));
      const left = j.dueAt - state.time;
      return `<div class="slip-row"><span class="kicker">In the slip</span><b>${esc(HULL_BY_ID[j.hullId ?? '']?.className ?? '')}</b><span>${duration(left)}</span>${bar(1 - left / total, 'work')}${tokenButton(state, j, signedIn)}</div>`;
    })
    .join('')}</div>`;
}

function shipyardWrecks(host: Host): string {
  const state = host.state();
  const known = WRECKS.filter((w) => ['found', 'towed', 'yard'].includes(state.wrecks[w.id] ?? ''));
  const restored = WRECKS.filter((w) => state.wrecks[w.id] === 'restored').length;
  if (known.length === 0) {
    return empty(
      'No wrecks located',
      `${restored ? `${restored} restored so far. ` : ''}Survey sites across the Shelf to find derelict hulls, then tow them home with any idle ship.`,
    );
  }
  return `<div class="grid cards">${known
    .map((w) => {
      const hull = HULL_BY_ID[w.hull];
      const st = state.wrecks[w.id];
      const blockers = st === 'yard' ? restoreBlockers(state, w.id) : [];
      const where =
        st === 'found' ? `Drifting at ${esc(NODE_BY_ID[w.node]?.name ?? w.node)}. Send a ship to tow it home.` : st === 'towed' ? 'Under tow to Tallow.' : 'In the fleet yard.';
      const reasons =
        blockers
          .filter((b) => b.code !== 'cost' && b.code !== 'parts')
          .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
          .join('') + (blockers.some((b) => b.code === 'cost' || b.code === 'parts') ? shortLine(state, restoreCost(w.id), { parts: restoreParts(w.id) }) : '');
      return `<article class="hull wreck tier-${hull?.rarity ?? 'common'}">
        <div class="hull-stage">${shipLayer(w.hull, host.thumb(w.hull), 'stage-ship wrecked')}${rarityTag(hull?.rarity ?? 'common')}<span class="cond">${esc(CONDITION_LABEL[w.condition] ?? w.condition)}</span></div>
        <div class="card-body"><h3>${esc(w.name)}</h3><p class="sub">${esc(hull?.className ?? w.hull)} · ${where}</p>
          <p class="blurb">${esc(w.blurb)}</p>
          <div class="upgrade"><div><div class="chips">${costChips(state, restoreCost(w.id))}${restoreParts(w.id) ? `<span class="chip${restoreParts(w.id) > state.parts ? ' short' : ''}">${restoreParts(w.id)} components</span>` : ''}<span class="chip quiet">${duration(restoreSeconds(state, w.id))}</span><span class="chip quiet">${RESTORE_PCT[w.condition]}% of a new build</span></div>${reasons}</div>
            ${st === 'found' ? towButton(state, w.id, w.node) : st === 'towed' ? towedLine(state, w.id) : `<button class="primary" data-act="restore" data-v="${w.id}" ${blockers.length === 0 ? '' : 'disabled'}>Restore</button>`}</div>
        </div>
      </article>`;
    })
    .join('')}</div>`;
}

function shipyardResearch(state: GameState): string {
  const makers = [...new Set(HULLS.map((h) => h.manufacturer))];
  return `<div class="points"><b>${num(state.research)}</b><span>research points · ${RESEARCH_COST} per run. Surveys, won engagements and restored wrecks earn them. Legendary hulls have no drawings and can only be recovered.</span></div>
    <div class="grid three">${makers
      .map((maker) => {
        const pool = researchPool(state, maker);
        const blockers = researchBlockers(state, maker);
        const hulls = HULLS.filter((h) => h.manufacturer === maker);
        return `<article class="maker">
          <h3>${esc(maker)}</h3>
          <div class="maker-hulls">${hulls
            .map((h) => `<span class="${state.flags.includes(`hull:${h.id}`) ? 'held' : pool.includes(h.id) ? 'open' : 'none'} rar-${h.rarity}" title="${esc(h.className)}">${esc(h.className)}</span>`)
            .join('')}</div>
          <p class="fine">${pool.length ? `${pool.length} blueprint${pool.length === 1 ? '' : 's'} left to find` : 'Every blueprint from this yard is held.'}</p>
          <button class="primary" data-act="research" data-v="${esc(maker)}" ${blockers.length ? 'disabled' : ''}>Research · ${RESEARCH_COST} pts</button>
          ${blockers[0] && pool.length ? `<p class="fine reason">${esc(blockers[0].message)}</p>` : ''}
        </article>`;
      })
      .join('')}</div>`;
}

function shipyardBlueprints(host: Host): string {
  const state = host.state();
  const order = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'ultra'];
  const sorted = [...HULLS].sort((a, b) => {
    const ha = state.flags.includes(`hull:${a.id}`) ? 0 : 1;
    const hb = state.flags.includes(`hull:${b.id}`) ? 0 : 1;
    return ha - hb || order.indexOf(a.rarity) - order.indexOf(b.rarity);
  });
  return `<div class="grid cards">${sorted
    .map((hull) => {
      const blockers = hullBlockers(state, hull.id);
      const locked = blockers.some((b) => b.code === 'not_unlocked');
      const reasons =
        blockers
          .filter((b) => b.code !== 'cost' && b.code !== 'parts')
          .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
          .join('') + (!locked && blockers.some((b) => b.code === 'cost' || b.code === 'parts') ? shortLine(state, hull.cost, { parts: hull.parts }) : '');
      const owned = state.flags.includes(`hull:${hull.id}`);
      const how = hull.storeOnly ? 'Store only' : owned ? 'Blueprint held' : WRECKS.some((w) => w.hull === hull.id) ? 'Recover a wreck to build' : 'No blueprint yet';
      const s = (label: string, value: number): string => `<div><span>${label}</span><b>${value > 0 ? value : '—'}</b></div>`;
      return `<article class="hull tier-${hull.rarity}${locked || hull.storeOnly ? ' locked' : ''}">
        <div class="hull-stage">${shipLayer(hull.id, host.thumb(hull.id), 'stage-ship')}${rarityTag(hull.rarity)}<span class="cond">${esc(roleLabel(hull.role))}</span></div>
        <div class="card-body">
          <h3>${esc(hull.className)}</h3><p class="sub">${esc(hull.manufacturer)} · ${hull.slots.length} slots · crew ${hull.crew} · ${how}</p>
          <p class="blurb">${esc(hull.blurb)}</p>
          <div class="stat-grid">${s('Hull', hull.base.maxHp)}${s('Shield', hull.base.shield)}${s('Speed', hull.base.speed)}${s('Firepower', hull.base.firepower)}${s('Cargo', hull.base.cargo)}${s('Extraction', hull.base.mining)}${s('Scan', hull.base.scan)}${s('Power', hull.base.power)}</div>
          <p class="fine">${esc(DAMAGE_NAME[hull.battery.damage])} battery, ${esc(RANGE_NAME[hull.battery.range])}</p>
          ${hullDelta(state, hull)}
          <div class="upgrade">
            <div>${hull.storeOnly ? '' : `<div class="chips">${costChips(state, hull.cost)}${hull.parts ? `<span class="chip${hull.parts > state.parts ? ' short' : ''}">${hull.parts} components</span>` : ''}<span class="chip quiet">${duration(buildSeconds(state, hull.id))}</span></div>`}${reasons}</div>
            <button class="primary" data-act="build" data-v="${hull.id}" ${blockers.length ? 'disabled' : ''}>${hull.storeOnly ? 'Store only' : 'Lay down'}</button>
          </div>
        </div>
      </article>`;
    })
    .join('')}</div>`;
}

function renderShipyard(host: Host, tab: string): string {
  const state = host.state();
  const body = tab === 'wrecks' ? shipyardWrecks(host) : tab === 'research' ? shipyardResearch(state) : shipyardBlueprints(host);
  return slipBanner(state) + body;
}

function shipyardHead(state: GameState): string {
  const held = HULLS.filter((h) => state.flags.includes(`hull:${h.id}`)).length;
  const wrecks = WRECKS.filter((w) => ['found', 'towed', 'yard'].includes(state.wrecks[w.id] ?? '')).length;
  return (
    stat('Yard level', String(state.station.modules['shipyard']?.level ?? 0)) +
    stat('Blueprints', `${held} / ${HULLS.length}`) +
    stat('Components', num(state.parts)) +
    stat('Research', num(state.research)) +
    stat('Wrecks to restore', String(wrecks), wrecks ? 'good' : '')
  );
}

/* -------------------------------------------------------------------- refit */

function moduleLine(m: ModuleDef): string {
  return `<b class="rarity r${m.rarity}">${esc(m.name)}</b>
    <span>${RARITY_NAMES[m.rarity]} · +${m.bonusPct}% ${STAT_LABEL[m.stat].toLowerCase()}${m.malus ? ` · −${m.malus.pct}% ${STAT_LABEL[m.malus.stat].toLowerCase()}` : ''}${m.powerDraw ? ` · ${m.powerDraw} power` : ''}${m.battery ? ` · ${DAMAGE_NAME[m.battery.damage].toLowerCase()}, ${RANGE_NAME[m.battery.range]}` : ''}</span>`;
}

/**
 * What fitting `moduleId` in its slot would change on `ship`, against what is
 * fitted there now: one chip per stat that moves, green up and red down, and
 * the power draw. Tooltip compare, the way MMOs show it.
 */
function fitDelta(ship: ShipInstance, moduleId: string): string {
  const def = MODULE_BY_ID[moduleId];
  if (!def) return '';
  const now = shipStats(ship);
  const trial: ShipInstance = { ...ship, equip: { ...ship.equip, [def.slot]: moduleId } };
  const next = shipStats(trial);
  const chips: string[] = [];
  for (const k of Object.keys(STAT_LABEL) as StatId[]) {
    const d = next[k] - now[k];
    if (d) chips.push(`<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲ +' : '▼ −'}${num(Math.abs(d))} ${esc(STAT_LABEL[k].toLowerCase())}</span>`);
  }
  const dp = shipPowerDraw(trial) - shipPowerDraw(ship);
  if (dp) chips.push(`<span class="delta ${dp > 0 ? 'cost' : 'up'}">${dp > 0 ? '+' : '−'}${Math.abs(dp)} power</span>`);
  const replaced = ship.equip[def.slot];
  const vs = replaced ? `vs ${esc(MODULE_BY_ID[replaced]?.name ?? 'fitted')}` : 'vs empty slot';
  return chips.length ? `<div class="deltas"><small>${vs}</small>${chips.join('')}</div>` : `<div class="deltas"><small>${vs}</small><span class="delta same">no change</span></div>`;
}

/** A hull's base stats against the best ship you own in the same role. */
function hullDelta(state: GameState, hull: (typeof HULLS)[number]): string {
  const peers = state.ships.filter((s) => HULL_BY_ID[s.hull]?.role === hull.role && s.hull !== hull.id);
  if (!peers.length) return '';
  const score = (s: ShipInstance): number => {
    const st = shipStats(s);
    return st.maxHp + st.shield * 2 + st.firepower * 3 + st.cargo + st.mining * 20 + st.scan * 3 + st.speed * 2;
  };
  const best = peers.reduce((a, b) => (score(b) > score(a) ? b : a));
  const have = shipStats(best);
  const chips: string[] = [];
  for (const k of ['maxHp', 'shield', 'speed', 'firepower', 'cargo', 'mining', 'scan'] as StatId[]) {
    const d = hull.base[k] - have[k];
    if (Math.abs(d) >= Math.max(1, Math.round(have[k] * 0.05))) chips.push(`<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲ +' : '▼ −'}${num(Math.abs(d))} ${esc(STAT_LABEL[k].toLowerCase())}</span>`);
  }
  return chips.length ? `<div class="deltas"><small>vs your ${esc(best.name)}</small>${chips.join('')}</div>` : '';
}

function refitShip(state: GameState, ui: UiState): ShipInstance | undefined {
  return state.ships.find((s) => s.id === ui.refitShip) ?? state.ships.find((s) => s.id === ui.selectedShip) ?? state.ships[0];
}

/** Full-scale values for the stat bars, so ships compare at a glance. */
const STAT_SCALE: Record<StatId, number> = { maxHp: 1300, shield: 520, speed: 140, firepower: 460, cargo: 1100, mining: 40, scan: 150, power: 300 };

function renderRefit(host: Host, ui: UiState, tab: string): string {
  const state = host.state();
  const ship = refitShip(state, ui);
  if (!ship) return empty('No ships in the fleet', 'Lay down a hull at the Shipyard.');
  const hull = HULL_BY_ID[ship.hull];
  const docked = ship.node === state.station.node && ship.job.kind === 'idle';
  const budget = shipPowerBudget(ship);
  const stats = shipStats(ship);

  const picker = state.ships
    .map((s) => {
      const h = HULL_BY_ID[s.hull];
      return `<button class="pick-ship${s.id === ship.id ? ' on' : ''}" data-act="refit-ship" data-v="${s.id}">
        ${shipLayer(s.hull, host.thumb(s.hull), 'pick-art')}<span><b>${esc(s.name)}</b><small><i class="rar-dot rar-${h?.rarity ?? 'common'}"></i>${esc(h?.className ?? '')}</small></span></button>`;
    })
    .join('');

  if (tab === 'fabricate') {
    const refinery = state.station.modules['refinery']?.level ?? 0;
    const catalogue = MODULES.filter((m) => m.source === 'fabricate')
      .map((m) => {
        const blockers = fabricationBlockers(state, m.id);
        const gate = blockers.find((b) => b.code === 'refinery_level');
        return `<div class="inv-row${gate ? ' locked' : ''}"><div>${moduleLine(m)}<span class="fine">${SLOT_LABEL[m.slot]} slot · ${num(state.inventory[m.id] ?? 0)} in store</span>
          <div class="chips">${costChips(state, m.cost)}</div>${gate ? `<p class="fine reason">${esc(gate.message)}</p>` : blockers.some((b) => b.code === 'cost') ? shortLine(state, m.cost) : blockers[0] ? `<p class="fine reason">${esc(blockers[0].message)}</p>` : ''}</div>
          <button class="primary" data-act="fabricate" data-v="${m.id}" ${blockers.length ? 'disabled' : ''}>Fabricate</button></div>`;
      })
      .join('');
    return `<p class="lede">Refinery level ${refinery}. Standard, Refined and Marked components are fabricated here. Sovereign and Relic hardware is pre-Quietus and can only be recovered.</p>
      <div class="inv">${catalogue}</div>`;
  }

  const slotFilter = ui.refitSlot && hull?.slots.includes(ui.refitSlot) ? ui.refitSlot : null;
  const slots = (hull?.slots ?? [])
    .map((slot) => {
      const fitted = ship.equip[slot];
      const def = fitted ? MODULE_BY_ID[fitted] : undefined;
      return `<div class="slot-card${def ? ' filled' : ''}${slotFilter === slot ? ' on' : ''}">
        <button class="slot-pick" data-act="refit-slot" data-v="${slot}"><span class="slot-name">${SLOT_LABEL[slot]}</span>
          <span class="slot-body">${def ? moduleLine(def) : '<span class="fine">Empty: select to see what fits</span>'}</span></button>
        ${def ? `<button class="small" data-act="unfit" data-v="${ship.id}" data-slot="${slot}" ${docked ? '' : 'disabled'}>Remove</button>` : ''}
      </div>`;
    })
    .join('');

  const stock = Object.entries(state.inventory)
    .filter(([, count]) => count > 0)
    .map(([id, count]) => ({ def: MODULE_BY_ID[id], count }))
    .filter((e): e is { def: ModuleDef; count: number } => e.def !== undefined)
    .filter((e) => !slotFilter || e.def.slot === slotFilter)
    .sort((a, b) => a.def.slot.localeCompare(b.def.slot) || b.def.rarity - a.def.rarity);
  const inventory = stock.length
    ? stock
        .map(({ def, count }) => {
          const blockers = fitBlockers(state, ship, def.slot, def.id);
          const fits = hull?.slots.includes(def.slot) ?? false;
          return `<div class="inv-row${fits ? '' : ' locked'}"><div>${moduleLine(def)}<span class="fine">${SLOT_LABEL[def.slot]} slot · ${count} in store</span>${fits ? fitDelta(ship, def.id) : ''}
            ${blockers[0] && fits ? `<p class="fine reason">${esc(blockers[0].message)}</p>` : ''}
            ${fits ? '' : `<p class="fine reason">${esc(hull?.name ?? 'This hull')} has no ${SLOT_LABEL[def.slot].toLowerCase()} slot.</p>`}</div>
            <button class="primary" data-act="fit" data-v="${ship.id}" data-slot="${def.slot}" data-m="${def.id}" ${blockers.length ? 'disabled' : ''}>Fit</button></div>`;
        })
        .join('')
    : `${empty(
        slotFilter ? `Nothing for the ${SLOT_LABEL[slotFilter].toLowerCase()} slot` : 'Station inventory is empty',
        'Fabricate a module, then fit it here. Contracts and activities also pay out recovered hardware.',
      )}<div class="empty-go"><button class="primary" data-act="tab" data-v="fabricate">Fabricate a module</button></div>`;

  const statBars = (Object.keys(STAT_LABEL) as StatId[])
    .map(
      (k) =>
        `<div class="stat"><span class="ico">${icon(k === 'maxHp' ? 'hull' : k, 15)}</span><span>${STAT_LABEL[k]}</span><b>${stats[k] || '—'}</b>${bar(Math.min(1, stats[k] / STAT_SCALE[k]), 'stat')}</div>`,
    )
    .join('');

  return `<div class="refit">
    <nav class="refit-pick" aria-label="Ships">${picker}</nav>
    <section class="refit-stage">
      <div class="stage-hero">${shipLayer(ship.hull, host.thumb(ship.hull), 'stage-ship big')}
        <div class="stage-title"><h2>${esc(ship.name)}</h2><p>${esc(hull?.className ?? '')} · ${esc(shipStatus(state, ship).text)}</p></div>
        <div class="stage-power"><span>Power</span><b>${budget.draw} / ${budget.capacity}</b>${bar(budget.capacity > 0 ? budget.draw / budget.capacity : 0, budget.draw > budget.capacity * 0.9 ? 'bad' : 'work')}</div>
      </div>
      ${docked ? '' : `<div class="callout warn"><b>Not docked</b><p>Fittings can only change while the ship is idle at Tallow Station.</p>${ship.job.kind === 'travelling' && ship.job.to === state.station.node ? '<p class="fine">On the way home now.</p>' : `<button class="primary small" data-act="go-home" data-v="${ship.id}">Return to Tallow</button>`}</div>`}
      <div class="stats">${statBars}</div>
      <h4>Slots</h4><div class="slot-grid">${slots}</div>
    </section>
    <section class="refit-inv">
      <header class="panel-head"><h3>${slotFilter ? `${SLOT_LABEL[slotFilter]} components` : 'Station inventory'}</h3>${slotFilter ? '<button class="link" data-act="refit-slot" data-v="">Show all</button>' : ''}</header>
      <div class="inv">${inventory}</div>
    </section>
  </div>`;
}

function refitHead(host: Host, ui: UiState): string {
  const state = host.state();
  const ship = refitShip(state, ui);
  const hull = ship ? HULL_BY_ID[ship.hull] : undefined;
  const fitted = ship ? Object.values(ship.equip).filter(Boolean).length : 0;
  const stored = Object.values(state.inventory).reduce((a, b) => a + (b > 0 ? b : 0), 0);
  return (
    stat('Ship', ship ? esc(ship.name) : '—') +
    stat('Slots fitted', `${fitted} / ${hull?.slots.length ?? 0}`) +
    stat('Components in store', String(stored))
  );
}

/* ------------------------------------------------------------------- ledger */

function renderLedger(state: GameState, tab: string): string {
  if (tab === 'accounts') {
    const entries = state.ledger
      .slice(-60)
      .reverse()
      .map(
        (e) =>
          `<tr><td>${e.seq}</td><td>${clock(e.at).split(' · ')[1] ?? ''}</td><td>${e.account}</td>
           <td class="${e.delta < 0 ? 'neg' : 'pos'}">${e.delta > 0 ? '+' : ''}${num(e.delta)}</td><td>${esc(e.reason)}</td></tr>`,
      )
      .join('');
    return `<p class="lede">Every credit and every unit of stock enters or leaves through this ledger. Your balances are its exact sum. Latest 60 of ${num(state.ledger.length)} entries.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>#</th><th>Time</th><th>Account</th><th>Change</th><th>Reason</th></tr></thead>
        <tbody>${entries}</tbody></table></div>`;
  }
  if (tab === 'log') {
    return `<div class="log">${state.log
      .slice(0, 80)
      .map((e) => `<p class="${e.tone}"><time>${clock(e.at)}</time>${esc(e.text)}</p>`)
      .join('')}</div>`;
  }
  return `<div class="grid three">${FACTIONS.map((f) => {
    const rep = state.reputation[f.id];
    const band = rep >= 25 ? 'Trusted' : rep >= 8 ? 'Favourable' : rep <= -25 ? 'Hostile' : rep <= -8 ? 'Wary' : 'Neutral';
    return `<article class="faction" style="--faction:${f.accent}">
      <div class="faction-mark">${emblem(f.id, 54)}</div>
      <h3>${esc(f.name)}</h3>
      <p class="band">${band} · ${rep > 0 ? '+' : ''}${rep}</p>
      <div class="rep-scale"><i style="left:${(rep + 100) / 2}%"></i></div>
      <p class="blurb">${esc(f.blurb)}</p>
    </article>`;
  }).join('')}</div>`;
}

function ledgerHead(state: GameState): string {
  return stat('Credits', num(state.credits), 'credits') + stat('Entries', num(state.ledger.length)) + stat('Campaign time', esc(clock(state.time)));
}

/* --------------------------------------------------------------- activities */

function activityCard(state: GameState, def: ActivityDef): string {
  const live = state.activities[def.id];
  if (!live) return '';
  const running = state.ships.find((s) => s.job.kind === 'activity' && s.job.activityId === def.id);
  const cooling = live.readyAt > state.time;

  let status: string;
  if (running && running.job.kind === 'activity') {
    const span = Math.max(1, running.job.completesAt - running.job.startedAt);
    status = `<p class="status work">${esc(running.name)} on it · ${duration(running.job.completesAt - state.time)}</p>${bar((state.time - running.job.startedAt) / span, 'work')}`;
  } else if (cooling) {
    status = `<p class="fine">Available again in ${duration(live.readyAt - state.time)}</p>`;
  } else {
    const onStation = state.ships.filter((s) => s.node === def.node && s.job.kind !== 'travelling');
    const able = onStation.filter((s) => activityBlockers(state, s, def).length === 0).slice(0, 3);
    if (able.length) {
      status = `<div class="actions">${able
        .map((s) => `<button class="primary small" data-act="activity" data-v="${s.id}" data-a="${def.id}">Send ${esc(s.name)}</button>`)
        .join('')}</div>`;
    } else {
      // Nobody able is on site: offer to send the best free ship that qualifies.
      const place = esc(NODE_BY_ID[def.node]?.name ?? def.node);
      const show = `<button class="small" data-act="focus-node" data-v="${def.node}">Show ${place}</button>`;
      const meets = (s: ShipInstance): boolean => shipStats(s)[def.stat] + (def.stat === 'scan' ? fleetScanBonus(state) : 0) >= def.min;
      const going = state.ships.find((s) => s.job.kind === 'travelling' && s.job.to === def.node && meets(s));
      const ship = state.ships
        .filter((s) => s.job.kind === 'idle' && !s.run && s.node !== def.node && meets(s))
        .sort((a, b) => shipStats(b).speed - shipStats(a).speed)[0];
      const need = `${STAT_LABEL[def.stat].toLowerCase()} ${def.min}`;
      if (going) status = `<p class="fine">${esc(going.name)} is on the way; start the run when it arrives.</p><div class="actions">${show}</div>`;
      else if (ship) status = `<div class="actions"><button class="primary small" data-act="send-to" data-v="${ship.id}" data-node="${def.node}">Send ${esc(ship.name)} to ${place}</button>${show}</div>`;
      else if (state.ships.some(meets)) status = `<p class="fine reason">Every ship with ${need} is busy. Free one to take this.</p><div class="actions">${show}</div>`;
      else status = `<p class="fine reason">No ship has ${need} yet. Fit a module at Refit or build a hull that does.</p><div class="actions">${show}</div>`;
    }
  }

  const rewards = [`<span class="chip">${icon('credits', 14)}${num(def.credits)}</span>`];
  if (def.resource) rewards.push(`<span class="chip">${icon(def.resource.id, 14)}${def.resource.amount}</span>`);
  if (def.reputation) rewards.push(`<span class="chip">${emblem(def.reputation.faction, 14)}standing</span>`);
  if (def.salvageChance) rewards.push(`<span class="chip">${def.salvageChance}% component</span>`);

  return `<article class="activity${cooling && !running ? ' cooling' : ''}${running ? ' running' : ''}">
    <header><div><h3>${esc(def.name)}</h3><p>${esc(NODE_BY_ID[def.node]?.name ?? '')} · ${duration(def.seconds)} · done ${live.done}×</p></div>${pips(def.tier, 5)}</header>
    <p class="blurb">${esc(def.blurb)}</p>
    <div class="chips"><span class="chip quiet">Needs ${STAT_LABEL[def.stat].toLowerCase()} ${def.min}</span>${rewards.join('')}${def.risk ? `<span class="chip short-plain">${def.risk.chance}% damage risk</span>` : ''}</div>
    ${status}
  </article>`;
}

function renderActivities(state: GameState, ui: UiState): string {
  const found = ACTIVITIES.filter((a) => state.activities[a.id]);
  const nodes = NODES.filter((n) => (ACTIVITIES_BY_NODE[n.id] ?? []).some((a) => state.activities[a.id]));
  const ready = (a: ActivityDef): boolean => (state.activities[a.id]?.readyAt ?? 0) <= state.time;

  const place = (id: string, label: string, count: number, readyCount: number): string =>
    `<button class="list-item${ui.activityNode === id ? ' on' : ''}" data-act="activity-node" data-v="${id}">
      ${id ? artLayer('locations', id, 'item-art') : ''}
      <span class="item-text"><b>${esc(label)}</b><span>${count} found · ${readyCount} ready</span></span></button>`;
  const places =
    place('', 'Everywhere', found.length, found.filter(ready).length) +
    nodes
      .map((n) => {
        const here = (ACTIVITIES_BY_NODE[n.id] ?? []).filter((a) => state.activities[a.id]);
        return place(n.id, n.name, here.length, here.filter(ready).length);
      })
      .join('');

  let list = ui.activityNode ? found.filter((a) => a.node === ui.activityNode) : found;
  if (ui.activityReadyOnly) list = list.filter(ready);
  list = [...list].sort((a, b) => (ready(a) ? 0 : 1) - (ready(b) ? 0 : 1) || a.node.localeCompare(b.node) || a.tier - b.tier || a.id.localeCompare(b.id));
  const shown = list.slice(0, 48);

  return `<div class="split">
    <nav class="split-list" aria-label="Locations"><h3 class="list-head">Where</h3>${places}
      <button class="toggle${ui.activityReadyOnly ? ' on' : ''}" data-act="activity-ready" aria-pressed="${ui.activityReadyOnly}"><i></i>Ready to start only</button></nav>
    <div class="split-detail">
      ${ui.activityNode ? `<div class="place-banner">${artLayer('locations', ui.activityNode, 'hero-art')}<div class="hero-shade"></div><div class="hero-text"><h2>${esc(NODE_BY_ID[ui.activityNode]?.name ?? '')}</h2><p>${esc(NODE_BY_ID[ui.activityNode]?.blurb ?? '')}</p></div></div>` : ''}
      ${shown.length ? `<div class="grid two">${shown.map((a) => activityCard(state, a)).join('')}</div>` : empty('Nothing matches', 'Clear the filters, or go and look somewhere new: arriving, surveying and settling contracts all turn up more work.')}
      ${list.length > shown.length ? `<p class="fine">Showing ${shown.length} of ${list.length}. Pick a location to narrow the list.</p>` : ''}
    </div>
  </div>`;
}

function activitiesHead(state: GameState): string {
  const found = ACTIVITIES.filter((a) => state.activities[a.id]);
  const runs = found.reduce((sum, a) => sum + (state.activities[a.id]?.done ?? 0), 0);
  const readyCount = found.filter((a) => (state.activities[a.id]?.readyAt ?? 0) <= state.time).length;
  return stat('Discovered', `${found.length} / ${ACTIVITIES.length}`) + stat('Ready now', String(readyCount), readyCount ? 'good' : '') + stat('Runs done', num(runs)) + stat('Kinds of work', String(ACTIVITY_TYPE_COUNT));
}

/* ------------------------------------------------------------------- shell */

/** Banner art behind each screen's header. */
function bannerFor(state: GameState, ui: UiState, id: DrawerId): [ArtGroup, string] {
  switch (id) {
    case 'overview':
      return ['facilities', 'command'];
    case 'fleet':
      return ['facilities', 'shipyard'];
    case 'contracts': {
      const m = pickedMission(state, ui);
      return ['locations', m ? missionPlace(m.id) : 'tallow'];
    }
    case 'activities':
      return ['locations', ui.activityNode || 'ladder'];
    case 'station':
      return ['locations', 'tallow'];
    case 'shipyard':
      return ['facilities', 'shipyard'];
    case 'refit':
      return ['facilities', 'repairdock'];
    case 'ledger':
      return ['facilities', 'command'];
    case 'shelf':
      return ['locations', 'hollows'];
    case 'store':
      return ['facilities', 'command'];
  }
}

/** Whether the player is on the Shelf, for buttons that need the server (tokens). Set per render. */
let signedIn = false;

export function renderDrawer(host: Host, ui: UiState): string {
  if (!ui.drawer) return '';
  signedIn = host.online().signedIn;
  const state = host.state();
  const id = ui.drawer;
  const tab = tabOf(ui, id);
  let body = '';
  let head = '';
  switch (id) {
    case 'overview':
      body = renderOverview(host, ui, tab);
      head = overviewHead(host);
      break;
    case 'fleet':
      body = renderFleetScreen(host, ui, tab);
      head = fleetHead(host);
      break;
    case 'contracts':
      body = renderContracts(state, ui);
      head = contractsHead(state);
      break;
    case 'activities':
      body = renderActivities(state, ui);
      head = activitiesHead(state);
      break;
    case 'station':
      body = renderStation(state, tab);
      head = stationHead(state);
      break;
    case 'shipyard':
      body = renderShipyard(host, tab);
      head = shipyardHead(state);
      break;
    case 'refit':
      body = renderRefit(host, ui, tab);
      head = refitHead(host, ui);
      break;
    case 'ledger':
      body = renderLedger(state, tab);
      head = ledgerHead(state);
      break;
    case 'shelf':
      body = renderShelf(host, ui, tab);
      head = shelfHead(host);
      break;
    case 'store':
      body = renderStore(host, tab, host.storePayments());
      head = storeHead(state);
      break;
  }
  const screen = SCREENS.find((s) => s.id === id);
  const [group, art] = bannerFor(state, ui, id);
  const tabs = TABS[id];
  const dest = groupOf(id);
  const nav = dest.screens.length > 1
    ? dest.screens
        .map((sid) => {
          const sc = SCREENS.find((x) => x.id === sid);
          return `<button class="${sid === id ? 'on' : ''}" data-act="drawer" data-v="${sid}" aria-pressed="${sid === id}" title="${esc(sc?.title ?? sid)} (${sc?.key ?? ''})">${icon(sid, 17)}<span>${esc((sc?.title ?? sid).replace('Tallow ', ''))}</span><kbd>${sc?.key ?? ''}</kbd></button>`;
        })
        .join('')
    : '';

  return `<div class="screen sheet screen-${id}" role="dialog" aria-label="${esc(screen?.title ?? '')}" data-key="screen-${id}">
    <div class="sheet-art">${artLayer(group, art, 'banner-art')}</div>
    <header class="screen-head sheet-head">
      <span class="sheet-crest" aria-hidden="true">${CREST}</span>
      <div class="screen-title"><span class="sheet-kicker">${esc(dest.title)}</span><h1>${esc(screen?.title ?? '')}</h1></div>
      ${nav ? `<nav class="screen-nav" aria-label="${esc(dest.title)} screens">${nav}</nav>` : '<span class="screen-nav-gap"></span>'}
      <div class="screen-chrome">
        <button class="screen-min" data-act="minimize-screen" aria-label="Minimise" title="Minimise: keeps its place, restore from the chip at the bottom">${icon('minimize', 18)}</button>
        <button class="screen-close" data-act="close-drawer" aria-label="Close">${icon('close', 18)}<kbd>Esc</kbd></button>
      </div>
    </header>
    <div class="sheet-sub">
      ${
        tabs
          ? `<nav class="tabs" role="tablist">${tabs
              .map((t) => `<button role="tab" class="${t.id === tab ? 'on' : ''}" aria-selected="${t.id === tab}" data-act="tab" data-v="${t.id}">${esc(t.label)}</button>`)
              .join('')}</nav>`
          : '<span></span>'
      }
      <div class="head-stats">${head}</div>
    </div>
    <div class="screen-body" data-scroll="drawer" data-key="body-${id}-${tab}">${renderTip(id, tab, ui.tipsSeen)}${body}</div>
  </div>`;
}

/** The Starfall crest, for the crown and sheet headers. */
export const CREST = `<svg viewBox="0 0 72 72" width="100%" height="100%"><defs><linearGradient id="crestGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe5ae"/><stop offset="0.5" stop-color="#c79a4b"/><stop offset="1" stop-color="#7d5a24"/></linearGradient></defs><path d="M36 2 L66 19 V53 L36 70 L6 53 V19 Z" fill="#0d0b08" stroke="url(#crestGold)" stroke-width="2.4"/><path d="M36 9 L60 23 V49 L36 63 L12 49 V23 Z" fill="none" stroke="rgba(243,212,143,0.35)" stroke-width="1"/><ellipse cx="36" cy="39" rx="17" ry="6" fill="none" stroke="#efe6d2" stroke-width="1.8"/><rect x="34" y="23" width="4" height="28" rx="1.5" fill="#efe6d2"/><path d="M36 14l5 10-5-2.6-5 2.6z" fill="url(#crestGold)"/></svg>`;
