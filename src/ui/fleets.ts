import { HULL_BY_ID } from '../content';
import {
  FORMATION_DEFS,
  SPACE,
  fleetById,
  fleetCombinedStrength,
  fleetIds,
  fleetOf,
  fleetShips,
  holdUsed,
  hostileAt,
  projectEngagement,
  shipStats,
  unassignedShips,
} from '../sim/rules';
import type { FleetState, GameState, ShipInstance } from '../sim/types';
import { FORMATIONS } from '../sim/types';
import { shipLayer } from './art';
import { bar, duration, esc, num } from './format';
import { icon, closeButton } from './icons';
import { nodeName, registration, shipStatus } from './panels';
import type { Host, UiState } from './state';

/**
 * Named fleets in the interface: the Fleet panel on the left of the map and
 * the Fleet screen on the rail. Both read the register through the rules
 * helpers and issue `fleet_*` orders; nothing here holds fleet state of its
 * own beyond which groups are folded and which row is being renamed.
 */

export interface FleetRef {
  id: number;
  fleet: FleetState;
}

export function fleetsOf(state: GameState): FleetRef[] {
  return fleetIds(state)
    .map((id) => ({ id, fleet: fleetById(state, id) }))
    .filter((f): f is FleetRef => f.fleet !== undefined);
}

/** Ship ids the selection covers: the primary and its group. */
export function selectionIds(ui: UiState): number[] {
  return [...new Set<number>([...(ui.selectedShip !== null ? [ui.selectedShip] : []), ...ui.group])];
}

/**
 * The fleet the current selection is, exactly: every member selected and
 * nothing else. Orders from the map then go out as one fleet order.
 */
export function selectedFleet(state: GameState, ui: UiState): FleetRef | null {
  const ids = selectionIds(ui);
  if (ids.length === 0) return null;
  const want = [...ids].sort((a, b) => a - b).join(',');
  return fleetsOf(state).find((f) => f.fleet.ships.join(',') === want) ?? null;
}

/** The fleet the Fleet screen's detail shows: the one picked, else the selection's, else the first. */
export function screenFleet(state: GameState, ui: UiState): FleetRef | null {
  const all = fleetsOf(state);
  return all.find((f) => f.id === ui.fleet) ?? selectedFleet(state, ui) ?? all[0] ?? null;
}

/** A suggested name for the next fleet: the first "Fleet N" not already on the register. */
export function nextFleetName(state: GameState): string {
  const used = new Set(fleetsOf(state).map((f) => f.fleet.name));
  for (let n = 1; n < 100; n += 1) if (!used.has(`Fleet ${n}`)) return `Fleet ${n}`;
  return 'Fleet';
}

const formationBadge = (fleet: FleetState): string => `<span class="fbadge" title="Fights in ${esc(FORMATION_DEFS[fleet.formation].name.toLowerCase())} formation">${esc(FORMATION_DEFS[fleet.formation].name)}</span>`;

/** Four small buttons, the fleet's current formation marked. */
function formationPicker(id: number, fleet: FleetState, size: 'small' | ''): string {
  return `<span class="fpick seg" role="group" aria-label="Formation">${FORMATIONS.map(
    (f) =>
      `<button class="${size}${fleet.formation === f ? ' on' : ''}" data-act="fleet-formation" data-v="${id}" data-f="${f}" aria-pressed="${fleet.formation === f}" title="${esc(FORMATION_DEFS[f].blurb)}">${esc(FORMATION_DEFS[f].name)}</button>`,
  ).join('')}</span>`;
}

function renameRow(id: number, fleet: FleetState): string {
  return `<div class="rename" data-key="rename-${id}">
    <input id="fleet-rename-${id}" type="text" maxlength="24" value="${esc(fleet.name)}" data-fleet="${id}" aria-label="Fleet name" autocomplete="off" />
    <button class="primary small" data-act="fleet-rename" data-v="${id}">Save</button>
    <button class="small" data-act="fleet-rename-cancel">Cancel</button>
  </div>`;
}

function shipRow(host: Host, ui: UiState, ship: ShipInstance, flagship: boolean): string {
  const state = host.state();
  const hull = HULL_BY_ID[ship.hull];
  const status = shipStatus(state, ship);
  const stats = shipStats(ship);
  const hpFrac = stats.maxHp > 0 ? ship.hp / stats.maxHp : 0;
  return `<button class="ship-row${ui.selectedShip === ship.id ? ' on' : ui.group.includes(ship.id) ? ' grouped' : ''}" data-act="select-ship" data-v="${ship.id}">
    ${shipLayer(ship.hull, host.thumb(ship.hull), 'thumb')}
    <span class="row-main">
      <b>${flagship ? '<i class="flag" title="Flagship">' + icon('flag', 13) + '</i>' : ''}${esc(ship.name)}</b>
      <span class="row-sub"><i class="rar-dot rar-${hull?.rarity ?? 'common'}"></i>${esc(hull?.className ?? ship.hull)}${ship.tow ? ' · towing' : ''}</span>
      <span class="row-status ${status.tone}">${esc(status.text)}</span>
    </span>
    ${status.progress !== null ? bar(status.progress, status.tone) : ''}
    <span class="row-hp" title="Hull ${ship.hp} of ${stats.maxHp}">${bar(hpFrac, hpFrac < 0.4 ? 'bad' : 'hp')}</span>
  </button>`;
}

/** One line summarising where a fleet is and what it is doing. */
function fleetSummary(state: GameState, fleet: FleetState): string {
  const members = fleetShips(state, fleet);
  const places = [...new Set(members.filter((s) => s.job.kind !== 'travelling').map((s) => s.node))];
  const moving = members.filter((s) => s.job.kind === 'travelling').length;
  const fighting = members.filter((s) => s.job.kind === 'engaged').length;
  const parts: string[] = [`${members.length} ${members.length === 1 ? 'ship' : 'ships'}`];
  if (fighting) parts.push(`${fighting} engaged`);
  if (moving) parts.push(`${moving} under way`);
  if (places.length === 1 && moving === 0) parts.push(places[0] === SPACE ? 'in open space' : `at ${nodeName(places[0] ?? '')}`);
  else if (places.length > 1) parts.push(`spread over ${places.length} places`);
  return parts.join(' · ');
}

/* -------------------------------------------------------------------- panel */

export function renderFleetPanel(host: Host, ui: UiState): string {
  const state = host.state();
  const fleets = fleetsOf(state);
  const selected = selectedFleet(state, ui);
  const picked = selectionIds(ui);
  const canForm = picked.length > 0 && !(selected && selected.fleet.ships.length === picked.length);

  const groups = fleets
    .map(({ id, fleet }) => {
      const folded = ui.folded.includes(id);
      const members = fleetShips(state, fleet);
      const flagName = members.find((s) => s.id === fleet.flagship)?.name ?? '';
      const selectedMember = ui.selectedShip !== null && fleet.ships.includes(ui.selectedShip) ? ui.selectedShip : null;
      const canFlag = selectedMember !== null && selectedMember !== fleet.flagship;
      const isSelected = selected?.id === id;
      const tools = folded
        ? ''
        : `<div class="fleet-actions">
            <button class="small" data-act="fleet-rename-start" data-v="${id}">Rename</button>
            <button class="small" data-act="fleet-flagship" data-v="${id}" data-s="${selectedMember ?? ''}" ${canFlag ? '' : 'disabled'} title="${canFlag ? `Make ${esc(state.ships.find((s) => s.id === selectedMember)?.name ?? '')} the flagship` : 'Select a ship of this fleet first'}">Set flagship</button>
            ${formationPicker(id, fleet, 'small')}
            <button class="small danger" data-act="fleet-disband" data-v="${id}">Disband</button>
          </div>`;
      return `<section class="fleet-group${isSelected ? ' on' : ''}${folded ? ' folded' : ''}" data-key="fleet-${id}">
        <div class="fleet-head">
          <button class="fold" data-act="fleet-fold" data-v="${id}" aria-expanded="${!folded}" aria-label="${folded ? 'Expand' : 'Collapse'} ${esc(fleet.name)}">${icon(folded ? 'chev-right' : 'chev-down', 14)}</button>
          <button class="fleet-name" data-act="fleet-select" data-v="${id}" title="Select every ship of ${esc(fleet.name)}">
            <b>${esc(fleet.name)}</b>
            <span>${esc(fleetSummary(state, fleet))}${flagName ? ` · flag ${esc(flagName)}` : ''}</span>
          </button>
          ${formationBadge(fleet)}
        </div>
        ${ui.renaming === id ? renameRow(id, fleet) : ''}
        ${tools}
        ${folded ? '' : `<div class="rows">${members.map((s) => shipRow(host, ui, s, s.id === fleet.flagship)).join('')}</div>`}
      </section>`;
    })
    .join('');

  const loose = unassignedShips(state);
  const unassignedFolded = ui.folded.includes(0);
  const unassigned = loose.length
    ? `<section class="fleet-group unassigned${unassignedFolded ? ' folded' : ''}" data-key="fleet-none">
        <div class="fleet-head">
          <button class="fold" data-act="fleet-fold" data-v="0" aria-expanded="${!unassignedFolded}" aria-label="${unassignedFolded ? 'Expand' : 'Collapse'} unassigned">${icon(unassignedFolded ? 'chev-right' : 'chev-down', 14)}</button>
          <div class="fleet-name"><b>${fleets.length ? 'Unassigned' : 'Ships'}</b><span>${loose.length} ${loose.length === 1 ? 'hull' : 'hulls'}${fleets.length ? ' in no fleet' : ''}</span></div>
        </div>
        ${unassignedFolded ? '' : `<div class="rows">${loose.map((s) => shipRow(host, ui, s, false)).join('')}</div>`}
      </section>`
    : '';

  const building = state.jobs.filter((j) => j.kind === 'ship_built' || j.kind === 'wreck_restored');
  const queue = building
    .map(
      (j) => `<div class="ship-row ghost">${shipLayer(j.hullId ?? '', host.thumb(j.hullId ?? ''), 'thumb')}
        <span class="row-main"><b>${esc(HULL_BY_ID[j.hullId ?? '']?.className ?? 'Hull')}</b>
        <span class="row-status work">In the slip, ${duration(j.dueAt - state.time)} left</span></span></div>`,
    )
    .join('');

  return `<header class="sheet-head"><span class="panel-grip" data-drag="roster" title="Drag to move this panel" aria-hidden="true">⠿</span><h2>Fleet</h2><span>${state.ships.length} ${state.ships.length === 1 ? 'hull' : 'hulls'}${fleets.length ? ` · ${fleets.length} ${fleets.length === 1 ? 'fleet' : 'fleets'}` : ''}</span>${closeButton('panel-toggle', 'Hide the fleet panel', 'roster')}</header>
    <div class="fleet-tools">
      <button class="primary small" data-act="fleet-new" ${canForm ? '' : 'disabled'} title="${canForm ? `Form a fleet from the ${picked.length} selected` : 'Select ships on the map or in this list first'}">New fleet${picked.length > 1 ? ` (${picked.length})` : ''}</button>
      <button class="small" data-act="drawer" data-v="fleet" title="Fleet screen (F)">Fleet table</button>
    </div>
    ${canForm ? '' : '<p class="fine fleet-how">To form a fleet, tap a ship below, Shift-tap more, then New fleet.</p>'}
    ${groups}${unassigned}
    ${queue ? `<div class="rows">${queue}</div>` : ''}
    <div class="howto"><p><kbd>Tap</kbd> select · tap the map to send</p><p><kbd>Hold</kbd> or right-click for orders</p><p><kbd>Shift</kbd>-tap a ship: add to group · a place: add to course</p><p><kbd>S</kbd> all stop · <kbd>.</kbd> next idle · <kbd>F</kbd> fleet table</p></div>`;
}

/* ------------------------------------------------------------------- screen */

const SPEED_FLOOR = (members: ShipInstance[]): number => (members.length ? Math.min(...members.map((s) => shipStats(s).speed)) : 0);

function fleetDetail(host: Host, ui: UiState, ref: FleetRef): string {
  const state = host.state();
  const { id, fleet } = ref;
  const members = fleetShips(state, fleet);
  const flagship = members.find((s) => s.id === fleet.flagship) ?? members[0];
  const cargoCap = members.reduce((t, s) => t + shipStats(s).cargo, 0);
  const cargoUsed = members.reduce((t, s) => t + holdUsed(s), 0);
  const hullNow = members.reduce((t, s) => t + s.hp, 0);
  const hullMax = members.reduce((t, s) => t + shipStats(s).maxHp, 0);
  const slowest = SPEED_FLOOR(members);
  const isSelected = selectedFleet(state, ui)?.id === id;

  // Where the flagship stands, is there something to fight?
  const force = flagship && flagship.node !== SPACE && flagship.job.kind !== 'travelling' ? hostileAt(state, flagship.node) : null;
  const canEngage = members.some((s) => s.node !== SPACE && s.job.kind === 'idle' && hostileAt(state, s.node));
  const canStop = members.some((s) => s.job.kind === 'travelling');
  const canRecall = members.some((s) => s.job.kind === 'mining' || s.job.kind === 'surveying' || s.job.kind === 'activity');

  const strengths = FORMATIONS.map((f) => {
    const strength = fleetCombinedStrength(state, fleet, f);
    const forecast = force && flagship && flagship.job.kind === 'idle' ? projectEngagement(state, flagship, force.strength, f) : null;
    return `<button class="fstat${fleet.formation === f ? ' on' : ''}" data-act="fleet-formation" data-v="${id}" data-f="${f}" aria-pressed="${fleet.formation === f}" title="${esc(FORMATION_DEFS[f].blurb)}">
      <span>${esc(FORMATION_DEFS[f].name)}</span><b>${num(strength)}</b>
      <small>${forecast ? (forecast.win ? `wins in ~${forecast.rounds}, ${forecast.hullPct}% hull` : `breaks off after ~${forecast.rounds}`) : 'paper strength'}</small>
    </button>`;
  }).join('');

  const rows = members
    .map((s) => {
      const hull = HULL_BY_ID[s.hull];
      const status = shipStatus(state, s);
      const stats = shipStats(s);
      const isFlag = s.id === fleet.flagship;
      return `<tr class="${ui.selectedShip === s.id ? 'on' : ''}">
        <td><button class="link" data-act="select-ship" data-v="${s.id}">${isFlag ? `<i class="flag" title="Flagship">${icon('flag', 12)}</i>` : ''}${esc(s.name)}</button><small class="fine">${registration(s)}</small></td>
        <td><i class="rar-dot rar-${hull?.rarity ?? 'common'}"></i>${esc(hull?.className ?? s.hull)}</td>
        <td class="st ${status.tone}">${esc(status.text)}</td>
        <td class="hp"><span class="hpnum">${s.hp} / ${stats.maxHp}</span>${bar(stats.maxHp ? s.hp / stats.maxHp : 0, s.hp / Math.max(1, stats.maxHp) < 0.4 ? 'bad' : 'hp')}</td>
        <td class="n">${holdUsed(s)} / ${stats.cargo}</td>
        <td class="n">${stats.speed}</td>
        <td class="acts">
          <button class="small" data-act="fleet-flagship" data-v="${id}" data-s="${s.id}" ${isFlag ? 'disabled' : ''}>${isFlag ? 'Flagship' : 'Make flagship'}</button>
          <button class="small" data-act="fleet-remove" data-v="${s.id}">Remove</button>
        </td>
      </tr>`;
    })
    .join('');

  return `<article class="fleet-detail" data-key="fd-${id}">
    <header class="fleet-title">
      <div>
        ${ui.renaming === id ? renameRow(id, fleet) : `<h2>${esc(fleet.name)} <button class="link" data-act="fleet-rename-start" data-v="${id}">Rename</button></h2>`}
        <p>${esc(fleetSummary(state, fleet))}${flagship ? ` · flagship ${esc(flagship.name)}` : ''}</p>
      </div>
      <div class="fleet-cta">
        <button class="primary" data-act="fleet-select" data-v="${id}" ${isSelected ? 'disabled' : ''}>${isSelected ? 'Selected on map' : 'Select on map'}</button>
        ${flagship ? `<button data-act="focus-ship" data-v="${flagship.id}">Centre camera</button>` : ''}
      </div>
    </header>
    <h4>Strength by formation</h4>
    <div class="fstats">${strengths}</div>
    <p class="fine">Select a formation to make it the fleet's own. The figure is the flagship's effective strength plus half of every other member's${force ? `, judged against the ${esc(force.name.toLowerCase())} at ${esc(nodeName(flagship?.node ?? ''))}` : ''}. In a fight only ships idle on station with the lead count.</p>
    <div class="stat-grid four">
      <div><span>Ships</span><b>${members.length}</b></div>
      <div><span>Hull</span><b>${num(hullNow)} / ${num(hullMax)}</b></div>
      <div><span>Cargo</span><b>${num(cargoUsed)} / ${num(cargoCap)}</b></div>
      <div><span>Slowest</span><b>${slowest}</b></div>
    </div>
    <div class="actions fleet-orders">
      <button data-act="fleet-engage" data-v="${id}" ${canEngage ? '' : 'disabled'} class="${canEngage ? 'danger' : ''}">Engage · ${esc(FORMATION_DEFS[fleet.formation].name)}</button>
      <button data-act="fleet-stop" data-v="${id}" ${canStop ? '' : 'disabled'}>All stop</button>
      <button data-act="fleet-recall" data-v="${id}" ${canRecall ? '' : 'disabled'}>Stand down</button>
      <button data-act="fleet-go" data-v="${state.station.node}" data-fleet="${id}" ${members.some((s) => s.node !== state.station.node || s.job.kind === 'travelling') ? '' : 'disabled'}>Return to Tallow</button>
      <span class="spacer"></span>
      <button class="danger" data-act="fleet-disband" data-v="${id}">Disband</button>
    </div>
    <h4>Composition</h4>
    <div class="table-wrap fleet-table"><table>
      <thead><tr><th>Ship</th><th>Hull</th><th>Status</th><th>Hull points</th><th>Cargo</th><th>Speed</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="fine">To add a ship, open the Ships tab or hold a ship on the map and choose Add to fleet. Orders from the map go to the whole fleet when every member is selected.</p>
  </article>`;
}

function fleetsTab(host: Host, ui: UiState): string {
  const state = host.state();
  const fleets = fleetsOf(state);
  const shown = screenFleet(state, ui);
  const picked = selectionIds(ui);
  const list = fleets
    .map(
      ({ id, fleet }) => `<button class="list-item${shown?.id === id ? ' on' : ''}" data-act="fleet-detail" data-v="${id}">
        <span class="item-text"><b>${esc(fleet.name)}</b><span>${esc(fleetSummary(state, fleet))}</span></span>
        ${formationBadge(fleet)}
      </button>`,
    )
    .join('');
  const loose = unassignedShips(state).length;
  return `<div class="split">
    <nav class="split-list" aria-label="Fleets">
      <h3 class="list-head">Register</h3>
      ${list || '<p class="fine">No fleets yet.</p>'}
      <button class="primary" data-act="fleet-new" ${picked.length ? '' : 'disabled'}>New fleet${picked.length ? ` from ${picked.length} selected` : ''}</button>
      ${picked.length ? '' : '<p class="fine">Select ships first: tap one in the Ships tab or on the map, Shift-tap to add more.</p>'}
      ${loose ? `<p class="fine">${loose} ${loose === 1 ? 'hull is' : 'hulls are'} in no fleet. Assign them on the Ships tab.</p>` : ''}
    </nav>
    <div class="split-detail">${
      shown
        ? fleetDetail(host, ui, shown)
        : `<div class="empty-state"><h3>No fleets on the register</h3><p>Select ships on the map (Shift adds to the selection) and choose New fleet, or assign hulls one by one on the Ships tab. A fleet moves, stops and fights on one order.</p></div>`
    }</div>
  </div>`;
}

function shipsTab(host: Host, ui: UiState): string {
  const state = host.state();
  const fleets = fleetsOf(state);
  const rows = [...state.ships]
    .sort((a, b) => a.id - b.id)
    .map((s) => {
      const hull = HULL_BY_ID[s.hull];
      const status = shipStatus(state, s);
      const home = fleetOf(state, s.id);
      const picking = ui.assignPick === s.id;
      const options = picking
        ? `<div class="assign-pick" data-key="ap-${s.id}">
            ${fleets
              .filter((f) => f.id !== home?.id)
              .map((f) => `<button class="small" data-act="fleet-assign" data-v="${f.id}" data-s="${s.id}">${esc(f.fleet.name)}</button>`)
              .join('')}
            <button class="small" data-act="fleet-new-with" data-s="${s.id}">New fleet</button>
            ${home ? `<button class="small" data-act="fleet-remove" data-v="${s.id}">Unassigned</button>` : ''}
            <button class="small link" data-act="fleet-assign-pick" data-v="">Cancel</button>
          </div>`
        : '';
      return `<tr class="${ui.selectedShip === s.id ? 'on' : ''}">
        <td><button class="link" data-act="select-ship" data-v="${s.id}">${home && home.fleet.flagship === s.id ? `<i class="flag" title="Flagship">${icon('flag', 12)}</i>` : ''}${esc(s.name)}</button><small class="fine">${registration(s)}</small></td>
        <td><i class="rar-dot rar-${hull?.rarity ?? 'common'}"></i>${esc(hull?.className ?? s.hull)}</td>
        <td class="st ${status.tone}">${esc(status.text)}</td>
        <td>${home ? `<button class="link" data-act="fleet-detail" data-v="${home.id}">${esc(home.fleet.name)}</button>` : '<span class="fine">Unassigned</span>'}</td>
        <td class="acts"><button class="small${picking ? ' on' : ''}" data-act="fleet-assign-pick" data-v="${picking ? '' : s.id}">Assign to…</button>${options}</td>
      </tr>`;
    })
    .join('');
  return `<p class="lede">Every hull on the register and the fleet it sails with. A ship is in at most one fleet; assigning it moves it, and a fleet left empty is struck off.</p>
    <div class="table-wrap fleet-table"><table>
      <thead><tr><th>Ship</th><th>Hull</th><th>Status</th><th>Fleet</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

export function renderFleetScreen(host: Host, ui: UiState, tab: string): string {
  return tab === 'ships' ? shipsTab(host, ui) : fleetsTab(host, ui);
}

export function fleetHead(host: Host): string {
  const state = host.state();
  const fleets = fleetsOf(state);
  const moving = state.ships.filter((s) => s.job.kind === 'travelling').length;
  const fighting = state.ships.filter((s) => s.job.kind === 'engaged').length;
  const loose = unassignedShips(state).length;
  const stat = (label: string, value: string, tone = ''): string => `<div class="head-stat ${tone}"><span>${esc(label)}</span><b>${value}</b></div>`;
  return (
    stat('Hulls', String(state.ships.length)) +
    stat('Fleets', String(fleets.length)) +
    stat('Under way', String(moving)) +
    stat('Engaged', String(fighting), fighting ? 'warn' : '') +
    stat('Unassigned', String(loose), loose && fleets.length ? 'warn' : '')
  );
}
