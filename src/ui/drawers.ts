import { emblem } from '../assets/portraits';
import {
  ACTIVITIES,
  ACTIVITIES_BY_NODE,
  ACTIVITY_TYPE_COUNT,
  FACTIONS,
  HULLS,
  HULL_BY_ID,
  MISSIONS,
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
  fabricationBlockers,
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
  shipStats,
  stationUpgradeBlockers,
  stationUpgradeSeconds,
} from '../sim/rules';
import type { GameState, ShipInstance, SlotId } from '../sim/types';
import { REFINED, RESOURCES } from '../sim/types';
import { DAMAGE_NAME, RANGE_NAME, REFINED_NAME, RESOURCE_NAME, bar, clock, costChips, duration, esc, num, pips, rarityTag } from './format';
import { currentObjective, roleLabel } from './panels';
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

const DRAWER_TITLE: Record<DrawerId, string> = {
  contracts: 'Contracts',
  activities: 'Activities',
  station: 'Tallow Station',
  shipyard: 'Shipyard',
  refit: 'Refit and fabrication',
  ledger: 'Ledger',
};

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

function missionCard(state: GameState, def: MissionDef): string {
  const live = state.missions[def.id];
  if (!live) return '';
  const faction = FACTIONS.find((f) => f.id === def.faction);
  const current = currentObjective(state, def);

  if (live.phase === 'locked') {
    const needs: string[] = [];
    for (const id of def.prereq) {
      if (state.missions[id]?.phase !== 'completed') {
        needs.push(`Complete ${MISSIONS.find((m) => m.id === id)?.name ?? id}`);
      }
    }
    for (const req of def.stationPrereq ?? []) {
      const have = state.station.modules[req.key]?.level ?? 0;
      if (have < req.level) {
        needs.push(`${STATION_MODULE_BY_KEY[req.key]?.name ?? req.key} level ${req.level} (now ${have})`);
      }
    }
    return `<article class="mission locked">
      <header><h3>${esc(def.name)}</h3><span class="tag">${def.type === 'main' ? 'Main' : 'Side'} · Locked</span></header>
      <p class="fine">Requires: ${esc(needs.join('; ') || 'earlier contracts')}.</p>
    </article>`;
  }

  const objectives = def.objectives
    .map((obj, i) => {
      const target = objectiveTarget(def, i);
      const done = Math.min(target, live.progress[i] ?? 0);
      const complete = done >= target || live.phase === 'completed' || live.phase === 'objectives_complete';
      const isCurrent = live.phase === 'active' && i === current;
      const count = obj.kind === 'deliver' && !complete ? ` <em>${num(done)}/${num(target)}</em>` : '';
      const decide =
        obj.kind === 'decide' && isCurrent
          ? ` <button class="primary small" data-act="decide" data-v="${obj.choiceId}">Decide</button>`
          : '';
      return `<li class="${complete ? 'done' : isCurrent ? 'current' : ''}">
        <span class="mark">${complete ? 'Done' : isCurrent ? 'Now' : 'Next'}</span>${esc(obj.text)}${count}${decide}</li>`;
    })
    .join('');

  const action =
    live.phase === 'available'
      ? `<button class="primary" data-act="accept" data-v="${def.id}">Accept contract</button>`
      : live.phase === 'objectives_complete'
        ? `<button class="primary" data-act="claim" data-v="${def.id}">Settle and collect</button>`
        : live.phase === 'active'
          ? '<span class="tag on">In progress</span>'
          : '<span class="tag">Settled</span>';

  return `<article class="mission ${live.phase}">
    <header><div><h3>${faction ? emblem(faction.id, 18) : ''}${esc(def.name)}</h3>
      <p>${def.type === 'main' ? 'Main contract' : 'Side contract'}${faction ? ` · ${esc(faction.name)}` : ''} · about ${def.estimateMinutes} min</p></div>
      ${action}</header>
    <p class="blurb">${esc(live.phase === 'completed' ? def.debrief : def.briefing)}</p>
    <ol class="objectives">${objectives}</ol>
    ${live.phase !== 'completed' ? `<h4>On settlement</h4>${rewardList(def)}` : ''}
  </article>`;
}

function renderContracts(state: GameState): string {
  const order = ['objectives_complete', 'active', 'available', 'locked', 'completed'];
  const sorted = [...MISSIONS].sort(
    (a, b) => order.indexOf(state.missions[a.id]?.phase ?? '') - order.indexOf(state.missions[b.id]?.phase ?? ''),
  );
  const titles: Record<number, string> = {
    1: 'Chapter one · Cold Inventory',
    2: 'Chapter two · Standing Count',
    3: 'Chapter three · Receipt in Full',
  };
  let html = '<p class="lede">Contracts run concurrently; objectives within a contract resolve in order. Main contracts carry the story. Side contracts are optional.</p>';
  for (const chapter of [1, 2, 3]) {
    const list = sorted.filter((m) => m.chapter === chapter);
    // Later chapters stay off the board until something in them is reachable.
    if (chapter > 1 && list.every((m) => state.missions[m.id]?.phase === 'locked')) continue;
    html += `<h2 class="section">${titles[chapter] ?? ''}</h2>${list.map((m) => missionCard(state, m)).join('')}`;
  }
  return html;
}

/* ------------------------------------------------------------------ station */

function renderStation(state: GameState): string {
  const power = stationPower(state);
  const cap = storageCap(state);

  const modules = STATION_MODULES.map((def) => {
    const live = state.station.modules[def.key];
    if (!live) return '';
    const next = live.level + 1;
    const spec = def.levels[next - 1];
    const blockers = stationUpgradeBlockers(state, def.key);

    let body: string;
    if (live.upgradingJob !== null) {
      const job = state.jobs.find((j) => j.id === live.upgradingJob);
      const total = Math.max(1, stationUpgradeSeconds(def.key, next));
      const left = job ? job.dueAt - state.time : 0;
      body = `<p class="status work">Work under way · ${duration(left)} remaining</p>${bar(1 - left / total, 'work')}`;
    } else if (!spec || next > def.maxLevel) {
      body = '<p class="fine">At maximum level.</p>';
    } else {
      const now = stationPower(state);
      const then = stationPowerIf(state, def.key, next);
      const powerLine =
        spec.power < 0
          ? `Supply ${now.supply} → ${then.supply}`
          : `Station draw ${now.draw} → ${then.draw} of ${then.supply}`;
      const reasons = blockers
        .filter((b) => b.code !== 'cost')
        .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
        .join('');
      body = `<div class="upgrade">
        <div><h4>${live.level === 0 ? 'Construct' : `Level ${next}`}</h4>
          <div class="chips">${costChips(state, spec.cost)}<span class="chip quiet">${duration(spec.seconds)}</span><span class="chip quiet">${powerLine}</span></div>
          ${reasons}</div>
        <button class="primary" data-act="upgrade" data-v="${def.key}" ${blockers.length ? 'disabled' : ''}>${live.level === 0 ? 'Build' : 'Upgrade'}</button>
      </div>`;
    }

    return `<article class="facility">
      <header><div><h3>${esc(def.name)}</h3><p>${live.level === 0 ? 'Not built' : `Level ${live.level} of ${def.maxLevel}`}</p></div>${pips(live.level, def.maxLevel)}</header>
      <p class="blurb">${esc(def.effect)}</p>
      ${body}
    </article>`;
  }).join('');

  const market = RESOURCES.map((r) => {
    const stock = state.stock[r];
    const price = RESOURCE_PRICES[r] ?? 0;
    const lot = Math.min(100, stock);
    return `<div class="market-row">
      <div><b>${RESOURCE_NAME[r]}</b><span>${num(stock)} / ${num(cap)} in store · ${price} cr per unit</span>${bar(cap > 0 ? stock / cap : 0, stock >= cap ? 'bad' : 'hp')}</div>
      <button data-act="sell" data-v="${r}" data-n="${lot}" ${lot > 0 ? '' : 'disabled'}>Sell ${lot || 100}</button>
      <button data-act="sell" data-v="${r}" data-n="${stock}" ${stock > 0 ? '' : 'disabled'}>Sell all · ${num(stock * price)} cr</button>
    </div>`;
  }).join('');

  // Step two of the chain: raw stock into refined materials.
  const refLevel = refineryLevel(state);
  const refFree = refLevel - refineRuns(state);
  const refine = RESOURCES.map((r) => {
    const out = REFINE_OUTPUT[r];
    const most = Math.min(REFINE_MAX_BATCHES, Math.floor(state.stock[r] / REFINE_INPUT));
    const lot = Math.min(25, most);
    const reason = refineBlockers(state, r, Math.max(1, lot))[0]?.message ?? '';
    const ok = refFree > 0 && most > 0;
    return `<div class="market-row">
      <div><b>${REFINED_NAME[out]}</b><span>${num(state.refined[out])} in store · ${REFINE_INPUT} ${RESOURCE_NAME[r].toLowerCase()} makes 1${ok || !reason ? '' : ` · ${esc(reason)}`}</span></div>
      <button data-act="refine" data-v="${r}" data-n="${Math.max(1, lot)}" ${ok ? '' : 'disabled'}>Refine ${Math.max(1, lot)} · ${duration(refineSeconds(state, Math.max(1, lot)))}</button>
      <button data-act="refine" data-v="${r}" data-n="${Math.max(1, most)}" ${ok && most > lot ? '' : 'disabled'}>Refine ${Math.max(1, most)} · ${duration(refineSeconds(state, Math.max(1, most)))}</button>
    </div>`;
  }).join('');

  // Step three: refined materials into hull components.
  const one = partsCost(1);
  const fabFree = fabricatorLevel(state) - partsRuns(state);
  const maxCraft = Math.min(PARTS_MAX_RUN, ...REFINED.map((r) => Math.floor(state.refined[r] / PARTS_RECIPE[r])));
  const fabReason = partsBlockers(state, 1)[0]?.message ?? '';
  const onLine = partsIncoming(state);
  const craft = `<div class="market-row">
      <div><b>Hull components</b><span>${num(state.parts)} in store${onLine ? ` · ${onLine} on the line` : ''} · one takes ${one.plating} plating, ${one.ceramic} ceramic, ${one.reagent} reagent${fabReason ? ` · ${esc(fabReason)}` : ''}</span></div>
      <button data-act="craft" data-v="1" ${fabFree > 0 && maxCraft >= 1 ? '' : 'disabled'}>Fabricate 1 · ${duration(partsSeconds(state, 1))}</button>
      <button data-act="craft" data-v="${Math.max(1, maxCraft)}" ${fabFree > 0 && maxCraft > 1 ? '' : 'disabled'}>Fabricate ${Math.max(1, maxCraft)} · ${duration(partsSeconds(state, Math.max(1, maxCraft)))}</button>
    </div>`;

  const runs = state.jobs
    .filter((j) => j.kind === 'refine_done' || j.kind === 'parts_done')
    .map((j) => {
      const what =
        j.kind === 'refine_done'
          ? `Refinery: ${j.count ?? 0} ${REFINED_NAME[j.refined ?? 'plating'].toLowerCase()}`
          : `Fabricator: ${j.count ?? 0} hull component${j.count === 1 ? '' : 's'}`;
      return `<div class="market-row"><div><b>${what}</b><span>Done in ${duration(Math.max(0, j.dueAt - state.time))}</span></div></div>`;
    })
    .join('');

  const slots = droneSlots(state);
  const working = state.drones
    .map((d) => {
      const res = nodeYieldResource(state, d.node);
      const left = res ? (state.nodes[d.node]?.deposit[res] ?? 0) : 0;
      return `<div class="market-row"><div><b>${esc(NODE_BY_ID[d.node]?.name ?? d.node)}</b><span>${res ? `${droneYield(state)} ${RESOURCE_NAME[res].toLowerCase()} a minute · ${num(left)} left on site` : 'Site exhausted'}</span></div>
        <button data-act="drone-recall" data-v="${d.node}">Recall</button></div>`;
    })
    .join('');
  const sites = NODES.filter((n) => n.deposit && !state.drones.some((d) => d.node === n.id) && state.nodes[n.id]?.discovered)
    .map((n) => {
      const blockers = droneBlockers(state, n.id);
      const res = nodeYieldResource(state, n.id);
      return `<div class="market-row"><div><b>${esc(n.name)}</b><span>${blockers[0] ? esc(blockers[0].message) : `${res ? RESOURCE_NAME[res] : ''} · ${num(res ? (state.nodes[n.id]?.deposit[res] ?? 0) : 0)} on site`}</span></div>
        <button data-act="drone" data-v="${n.id}" ${blockers.length ? 'disabled' : ''}>Assign drone</button></div>`;
    })
    .join('');
  const drones = `<p class="lede">${slots > 0 ? `${state.drones.length} of ${slots} drones assigned. Drones gather on their own and deliver straight to the warehouse.` : 'Build a Drone Bay to field gathering drones. They work a surveyed site on their own and deliver straight to the warehouse.'}</p>
    <div class="market">${working}${sites}</div>`;

  return `<div class="summary">
      <div><span>Power</span><b>${power.draw} / ${power.supply}</b>${bar(power.supply > 0 ? power.draw / power.supply : 0, power.net < 20 ? 'bad' : 'work')}<small>${power.net} spare. Every facility draws against the Fusion Plant.</small></div>
      <div><span>Storage ceiling</span><b>${num(cap)} per resource</b><small>Deliveries above the ceiling are lost. Raise it with the Warehouse.</small></div>
    </div>
    <h2 class="section">Facilities</h2>
    <div class="grid two">${modules}</div>
    <h2 class="section">Gathering drones</h2>
    ${drones}
    <h2 class="section">Refinery</h2>
    <p class="lede">Raw stock becomes refined material here. ${refLevel > 0 ? `${Math.max(0, refFree)} of ${refLevel} ${refLevel === 1 ? 'line' : 'lines'} free. Raise the Refinery for more lines and faster batches.` : 'Build a Refinery first.'}</p>
    <div class="market">${refine}</div>
    <h2 class="section">Fabricator</h2>
    <p class="lede">Refined material becomes hull components. Epic and legendary hulls need them, new or restored.</p>
    <div class="market">${craft}${runs}</div>
    <h2 class="section">Standing order</h2>
    <p class="lede">Tallow buys industrial stock at a fixed rate. It is the only way to turn extraction into credits.</p>
    <div class="market">${market}</div>`;
}

/* ------------------------------------------------------------------- wrecks */

const CONDITION_LABEL: Record<string, string> = {
  abandoned: 'Abandoned, intact',
  damaged: 'Damaged',
  dead: 'Dead hull',
};

function renderWrecks(host: Host): string {
  const state = host.state();
  const known = WRECKS.filter((w) => {
    const st = state.wrecks[w.id];
    return st === 'found' || st === 'towed' || st === 'yard';
  });
  const restored = WRECKS.filter((w) => state.wrecks[w.id] === 'restored').length;
  const head = `<h2 class="section">Recovered wrecks</h2>`;
  if (known.length === 0) {
    return `${head}<p class="fine">No wrecks located${restored ? `, ${restored} restored so far` : ''}. Survey sites across the Shelf to find derelict hulls, then tow them home with any idle ship.</p>`;
  }
  const rows = known
    .map((w) => {
      const hull = HULL_BY_ID[w.hull];
      const st = state.wrecks[w.id];
      const thumb = host.thumb(w.hull);
      const blockers = st === 'yard' ? restoreBlockers(state, w.id) : [];
      const where =
        st === 'found'
          ? `Drifting at ${esc(NODE_BY_ID[w.node]?.name ?? w.node)}. Send a ship to tow it home.`
          : st === 'towed'
            ? 'Under tow to Tallow.'
            : 'In the fleet yard.';
      const reasons = blockers
        .filter((b) => b.code !== 'cost')
        .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
        .join('');
      return `<article class="hull wreck rar-edge-${hull?.rarity ?? 'common'}">
        <div class="plate">${thumb ? `<img src="${thumb}" alt="" />` : ''}<span class="reg">${esc(CONDITION_LABEL[w.condition] ?? w.condition)}</span>
          ${rarityTag(hull?.rarity ?? 'common')}</div>
        <header><div><h3>${esc(w.name)}</h3><p>${esc(hull?.className ?? w.hull)} · ${where}</p></div></header>
        <p class="blurb">${esc(w.blurb)}</p>
        <div class="upgrade">
          <div><div class="chips">${costChips(state, restoreCost(w.id))}${restoreParts(w.id) ? `<span class="chip${restoreParts(w.id) > state.parts ? ' short' : ''}">${restoreParts(w.id)} components</span>` : ''}<span class="chip quiet">${duration(restoreSeconds(state, w.id))}</span><span class="chip quiet">${RESTORE_PCT[w.condition]}% of a new build</span></div>${reasons}</div>
          <button class="primary" data-act="restore" data-v="${w.id}" ${st === 'yard' && blockers.length === 0 ? '' : 'disabled'}>Restore</button>
        </div>
      </article>`;
    })
    .join('');
  return `${head}<div class="grid two">${rows}</div>`;
}

/* ----------------------------------------------------------------- research */

function renderResearch(state: GameState): string {
  const makers = [...new Set(HULLS.map((h) => h.manufacturer))];
  const rows = makers
    .map((maker) => {
      const pool = researchPool(state, maker);
      const blockers = researchBlockers(state, maker);
      const tiers = [...new Set(pool.map((id) => HULL_BY_ID[id]?.rarity ?? 'common'))]
        .map((r) => rarityTag(r))
        .join(' ');
      return `<div class="market-row"><div><b>${esc(maker)}</b><span>${pool.length ? `${pool.length} blueprint${pool.length === 1 ? '' : 's'} left to find ${tiers}` : 'Every blueprint from this yard is held.'}${blockers[0] && pool.length ? ` · ${esc(blockers[0].message)}` : ''}</span></div>
        <button data-act="research" data-v="${esc(maker)}" ${blockers.length ? 'disabled' : ''}>Research · ${RESEARCH_COST} pts</button></div>`;
    })
    .join('');
  return `<h2 class="section">Blueprint research</h2>
    <p class="lede">${num(state.research)} research points. Surveys, won engagements and restored wrecks earn them. Pick a yard: each run yields a blueprint you do not hold yet. Legendary hulls have no drawings and can only be recovered.</p>
    <div class="market">${rows}</div>`;
}

/* ----------------------------------------------------------------- shipyard */

function renderShipyard(host: Host): string {
  const state = host.state();
  const queue = state.jobs.filter((j) => j.kind === 'ship_built' || j.kind === 'wreck_restored');
  const queueHtml = queue.length
    ? `<h2 class="section">In the slip</h2>${queue
        .map((j) => {
          const total = Math.max(1, j.wreckId ? restoreSeconds(state, j.wreckId) : buildSeconds(state, j.hullId ?? ''));
          const left = j.dueAt - state.time;
          return `<div class="queue-row"><b>${esc(HULL_BY_ID[j.hullId ?? '']?.className ?? '')}</b><span>${duration(left)} remaining</span>${bar(1 - left / total, 'work')}</div>`;
        })
        .join('')}`
    : '';

  const cards = HULLS.map((hull) => {
    const blockers = hullBlockers(state, hull.id);
    const locked = blockers.some((b) => b.code === 'not_unlocked');
    const reasons = blockers
      .filter((b) => b.code !== 'cost')
      .map((b) => `<p class="fine reason">${esc(b.message)}</p>`)
      .join('');
    const stat = (label: string, value: number | string): string =>
      typeof value === 'string' || value > 0 ? `<div><span>${label}</span><b>${value}</b></div>` : `<div><span>${label}</span><b>—</b></div>`;
    const thumb = host.thumb(hull.id);
    const owned = state.flags.includes(`hull:${hull.id}`);
    const how = hull.storeOnly
      ? 'Store only'
      : owned
        ? 'Blueprint held'
        : WRECKS.some((w) => w.hull === hull.id)
          ? 'No blueprint. Recover a wreck.'
          : 'No blueprint';
    return `<article class="hull rar-edge-${hull.rarity}${locked || hull.storeOnly ? ' locked' : ''}">
      <div class="plate">${thumb ? `<img src="${thumb}" alt="" />` : ''}<span class="reg">${esc(hull.manufacturer)}</span>
        ${rarityTag(hull.rarity)}
        <span class="tag">${esc(roleLabel(hull.role))}</span></div>
      <header><div><h3>${esc(hull.className)}</h3><p>${hull.slots.length} component slots, crew of ${hull.crew} · ${how}</p></div></header>
      <p class="blurb">${esc(hull.blurb)}</p>
      <div class="stat-grid">
        ${stat('Hull', hull.base.maxHp)}${stat('Shield', hull.base.shield)}${stat('Speed', hull.base.speed)}${stat('Firepower', hull.base.firepower)}${stat('Battery', `${DAMAGE_NAME[hull.battery.damage]}, ${RANGE_NAME[hull.battery.range].replace(' range', '')}`)}
        ${stat('Cargo', hull.base.cargo)}${stat('Extraction', hull.base.mining)}${stat('Scan', hull.base.scan)}${stat('Power', hull.base.power)}
      </div>
      <div class="upgrade">
        <div>${hull.storeOnly ? '' : `<div class="chips">${costChips(state, hull.cost)}${hull.parts ? `<span class="chip${hull.parts > state.parts ? ' short' : ''}">${hull.parts} components</span>` : ''}<span class="chip quiet">${duration(buildSeconds(state, hull.id))}</span></div>`}${reasons}</div>
        <button class="primary" data-act="build" data-v="${hull.id}" ${blockers.length ? 'disabled' : ''}>${hull.storeOnly ? 'Store only' : 'Lay down'}</button>
      </div>
    </article>`;
  }).join('');

  const level = state.station.modules['shipyard']?.level ?? 0;
  return `<p class="lede">Shipyard level ${level}. Higher levels open heavier hulls and cut build time. New ships commission at Tallow.</p>
    ${queueHtml}
    ${renderWrecks(host)}
    ${renderResearch(state)}
    <h2 class="section">Blueprints</h2>
    <div class="grid two">${cards}</div>`;
}

/* -------------------------------------------------------------------- refit */

function moduleLine(m: ModuleDef): string {
  return `<b class="rarity r${m.rarity}">${esc(m.name)}</b>
    <span>${RARITY_NAMES[m.rarity]} · +${m.bonusPct}% ${STAT_LABEL[m.stat].toLowerCase()}${m.powerDraw ? ` · ${m.powerDraw} power` : ''}${m.battery ? ` · ${DAMAGE_NAME[m.battery.damage].toLowerCase()}, ${RANGE_NAME[m.battery.range]}` : ''}</span>`;
}

function renderRefit(state: GameState, ui: UiState): string {
  const ship: ShipInstance | undefined =
    state.ships.find((s) => s.id === ui.refitShip) ?? state.ships.find((s) => s.id === ui.selectedShip) ?? state.ships[0];
  if (!ship) return '<p class="lede">No ships in the fleet.</p>';
  const hull = HULL_BY_ID[ship.hull];
  const docked = ship.node === state.station.node && ship.job.kind === 'idle';
  const budget = shipPowerBudget(ship);
  const stats = shipStats(ship);

  const tabs = state.ships
    .map(
      (s) =>
        `<button data-act="refit-ship" data-v="${s.id}" class="${s.id === ship.id ? 'on' : ''}">${esc(s.name)}</button>`,
    )
    .join('');

  const slots = (hull?.slots ?? [])
    .map((slot) => {
      const fitted = ship.equip[slot];
      const def = fitted ? MODULE_BY_ID[fitted] : undefined;
      return `<div class="slot${def ? ' filled' : ''}">
        <span class="slot-name">${SLOT_LABEL[slot]}</span>
        <div class="slot-body">${def ? moduleLine(def) : '<span class="fine">Empty</span>'}</div>
        ${def ? `<button data-act="unfit" data-v="${ship.id}" data-slot="${slot}" ${docked ? '' : 'disabled'}>Remove</button>` : ''}
      </div>`;
    })
    .join('');

  const stock = Object.entries(state.inventory)
    .filter(([, count]) => count > 0)
    .map(([id, count]) => ({ def: MODULE_BY_ID[id], count }))
    .filter((e): e is { def: ModuleDef; count: number } => e.def !== undefined)
    .sort((a, b) => a.def.slot.localeCompare(b.def.slot) || b.def.rarity - a.def.rarity);

  const inventory = stock.length
    ? stock
        .map(({ def, count }) => {
          const blockers = fitBlockers(state, ship, def.slot, def.id);
          const fits = hull?.slots.includes(def.slot) ?? false;
          return `<div class="inv-row">
            <div>${moduleLine(def)}<span class="fine">${SLOT_LABEL[def.slot]} slot · ${count} in store</span>
              ${blockers[0] && fits ? `<p class="fine reason">${esc(blockers[0].message)}</p>` : ''}
              ${fits ? '' : `<p class="fine reason">${esc(hull?.name ?? 'This hull')} has no ${SLOT_LABEL[def.slot].toLowerCase()} slot.</p>`}</div>
            <button class="primary" data-act="fit" data-v="${ship.id}" data-slot="${def.slot}" data-m="${def.id}" ${blockers.length ? 'disabled' : ''}>Fit</button>
          </div>`;
        })
        .join('')
    : '<p class="fine">Station inventory is empty. Fabricate components below, or earn recovered hardware from contracts.</p>';

  const refinery = state.station.modules['refinery']?.level ?? 0;
  const catalogue = MODULES.filter((m) => m.source === 'fabricate')
    .map((m) => {
      const blockers = fabricationBlockers(state, m.id);
      const gate = blockers.find((b) => b.code === 'refinery_level');
      return `<div class="inv-row${gate ? ' locked' : ''}">
        <div>${moduleLine(m)}<span class="fine">${SLOT_LABEL[m.slot]} slot</span>
          <div class="chips">${costChips(state, m.cost)}</div>
          ${gate ? `<p class="fine reason">${esc(gate.message)}</p>` : ''}</div>
        <button data-act="fabricate" data-v="${m.id}" ${blockers.length ? 'disabled' : ''}>Fabricate</button>
      </div>`;
    })
    .join('');

  return `<div class="seg wrap">${tabs}</div>
    <div class="refit-head">
      <div><h3>${esc(ship.name)}</h3><p>${esc(hull?.className ?? '')}</p>
        ${docked ? '' : '<p class="warn">Must be idle and docked at Tallow Station to change fittings.</p>'}</div>
      <div class="power"><span>Power budget</span><b>${budget.draw} / ${budget.capacity}</b>${bar(budget.capacity > 0 ? budget.draw / budget.capacity : 0, budget.draw > budget.capacity * 0.9 ? 'bad' : 'work')}</div>
    </div>
    <div class="stat-grid">
      ${(Object.keys(STAT_LABEL) as StatId[]).map((k) => `<div><span>${STAT_LABEL[k]}</span><b>${stats[k] || '—'}</b></div>`).join('')}
    </div>
    <h2 class="section">Slots</h2>
    <div class="slots">${slots}</div>
    <h2 class="section">Station inventory</h2>
    <div class="inv">${inventory}</div>
    <h2 class="section">Fabricator <small>Refinery level ${refinery}</small></h2>
    <p class="lede">Standard, Refined and Marked components are fabricated here. Sovereign and Relic hardware is pre-Quietus and can only be recovered.</p>
    <div class="inv">${catalogue}</div>`;
}

/* ------------------------------------------------------------------- ledger */

function renderLedger(state: GameState): string {
  const factions = FACTIONS.map((f) => {
    const rep = state.reputation[f.id];
    const band = rep >= 25 ? 'Trusted' : rep >= 8 ? 'Favourable' : rep <= -25 ? 'Hostile' : rep <= -8 ? 'Wary' : 'Neutral';
    return `<article class="faction">
      <header><div><h3>${emblem(f.id, 20)}${esc(f.name)}</h3><p>${band} · standing ${rep > 0 ? '+' : ''}${rep}</p></div></header>
      ${bar((rep + 100) / 200, rep < -7 ? 'bad' : 'hp')}
      <p class="blurb">${esc(f.blurb)}</p>
    </article>`;
  }).join('');

  const entries = state.ledger
    .slice(-40)
    .reverse()
    .map(
      (e) =>
        `<tr><td>${e.seq}</td><td>${clock(e.at).split(' · ')[1] ?? ''}</td><td>${e.account}</td>
         <td class="${e.delta < 0 ? 'neg' : 'pos'}">${e.delta > 0 ? '+' : ''}${num(e.delta)}</td><td>${esc(e.reason)}</td></tr>`,
    )
    .join('');

  const log = state.log
    .slice(0, 40)
    .map((e) => `<p class="${e.tone}"><time>${clock(e.at)}</time>${esc(e.text)}</p>`)
    .join('');

  return `<h2 class="section">Standing</h2>
    <div class="grid three">${factions}</div>
    <h2 class="section">Account entries <small>latest 40 of ${state.ledger.length}</small></h2>
    <p class="lede">Every credit and every unit of stock enters or leaves through this ledger. The balances above are its exact sum.</p>
    <div class="table-wrap"><table>
      <thead><tr><th>#</th><th>Time</th><th>Account</th><th>Change</th><th>Reason</th></tr></thead>
      <tbody>${entries}</tbody></table></div>
    <h2 class="section">Station log</h2>
    <div class="log">${log}</div>`;
}

/* --------------------------------------------------------------- activities */

function activityRow(state: GameState, def: ActivityDef): string {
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
        .map(
          (s) =>
            `<button class="primary small" data-act="activity" data-v="${s.id}" data-a="${def.id}">Send ${esc(s.name)}</button>`,
        )
        .join('')}</div>`;
    } else if (onStation.length) {
      status = `<p class="fine reason">No idle ship on station meets ${STAT_LABEL[def.stat].toLowerCase()} ${def.min}.</p>`;
    } else {
      status = `<p class="fine">Move a ship to ${esc(NODE_BY_ID[def.node]?.name ?? def.node)} to take this on.</p>`;
    }
  }

  const rewards = [`${num(def.credits)} cr`];
  if (def.resource) rewards.push(`${def.resource.amount} ${RESOURCE_NAME[def.resource.id].toLowerCase()}`);
  if (def.reputation) rewards.push(`standing with ${FACTIONS.find((f) => f.id === def.reputation?.faction)?.name ?? ''}`);
  if (def.salvageChance) rewards.push(`${def.salvageChance}% component find`);

  return `<article class="activity${cooling && !running ? ' cooling' : ''}">
    <header><div><h3>${esc(def.name)}</h3>
      <p>${esc(NODE_BY_ID[def.node]?.name ?? '')} · tier ${def.tier} · ${duration(def.seconds)} · done ${live.done}×</p></div>${pips(def.tier, 5)}</header>
    <p class="blurb">${esc(def.blurb)}</p>
    <div class="chips"><span class="chip quiet">Needs ${STAT_LABEL[def.stat].toLowerCase()} ${def.min}</span>${rewards
      .map((r) => `<span class="chip">${esc(r)}</span>`)
      .join('')}${def.risk ? `<span class="chip short-plain">${def.risk.chance}% hull damage risk</span>` : ''}</div>
    ${status}
  </article>`;
}

function renderActivities(state: GameState, ui: UiState): string {
  const found = ACTIVITIES.filter((a) => state.activities[a.id]);
  const runs = found.reduce((sum, a) => sum + (state.activities[a.id]?.done ?? 0), 0);
  const nodes = NODES.filter((n) => (ACTIVITIES_BY_NODE[n.id] ?? []).some((a) => state.activities[a.id]));

  const chip = (id: string, label: string, count: number): string =>
    `<button data-act="activity-node" data-v="${id}" class="${ui.activityNode === id ? 'on' : ''}">${esc(label)} <i class="count">${count}</i></button>`;
  const filters =
    chip('', 'Everywhere', found.length) +
    nodes
      .map((n) => chip(n.id, n.name, (ACTIVITIES_BY_NODE[n.id] ?? []).filter((a) => state.activities[a.id]).length))
      .join('');

  let list = ui.activityNode ? found.filter((a) => a.node === ui.activityNode) : found;
  if (ui.activityReadyOnly) {
    list = list.filter((a) => (state.activities[a.id]?.readyAt ?? 0) <= state.time);
  }
  // Ready first, then by location and tier.
  list = [...list].sort((a, b) => {
    const ra = (state.activities[a.id]?.readyAt ?? 0) > state.time ? 1 : 0;
    const rb = (state.activities[b.id]?.readyAt ?? 0) > state.time ? 1 : 0;
    return ra - rb || a.node.localeCompare(b.node) || a.tier - b.tier || a.id.localeCompare(b.id);
  });
  const shown = list.slice(0, 40);

  return `<div class="summary">
      <div><span>Discovered</span><b>${found.length} / ${ACTIVITIES.length}</b>${bar(found.length / ACTIVITIES.length, 'move')}
        <small>${ACTIVITY_TYPE_COUNT} kinds of work across the Shelf. Arrive somewhere new, survey a site, finish a job or settle a contract to turn up more.</small></div>
      <div><span>Runs completed</span><b>${num(runs)}</b><small>Every activity can be repeated once its cooldown passes. Higher tiers ask more of the ship and pay more.</small></div>
    </div>
    <div class="seg wrap filters">${filters}
      <button data-act="activity-ready" class="${ui.activityReadyOnly ? 'on' : ''}">Ready only</button></div>
    <div class="grid two">${shown.map((a) => activityRow(state, a)).join('')}</div>
    ${list.length > shown.length ? `<p class="fine">Showing ${shown.length} of ${list.length}. Filter by location to narrow the list.</p>` : ''}
    ${list.length === 0 ? '<p class="fine">Nothing matches. Clear the filters, or go and look somewhere new.</p>' : ''}`;
}

/* ------------------------------------------------------------------- shell */

export function renderDrawer(host: Host, ui: UiState): string {
  if (!ui.drawer) return '';
  const state = host.state();
  let body = '';
  switch (ui.drawer) {
    case 'contracts':
      body = renderContracts(state);
      break;
    case 'activities':
      body = renderActivities(state, ui);
      break;
    case 'station':
      body = renderStation(state);
      break;
    case 'shipyard':
      body = renderShipyard(host);
      break;
    case 'refit':
      body = renderRefit(state, ui);
      break;
    case 'ledger':
      body = renderLedger(state);
      break;
  }
  return `<div class="drawer-panel" role="dialog" aria-label="${DRAWER_TITLE[ui.drawer]}">
    <header class="drawer-head"><h1>${DRAWER_TITLE[ui.drawer]}</h1><button data-act="close-drawer" aria-label="Close">Close</button></header>
    <div class="drawer-body" data-scroll="drawer">${body}</div>
  </div>`;
}
