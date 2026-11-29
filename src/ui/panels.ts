import { ACTIVITIES, ACTIVITIES_BY_NODE, HULL_BY_ID, MISSIONS, NODES, NODE_BY_ID, WRECK_BY_ID } from '../content';
import type { MissionDef } from '../content/types';
import { storageCap, stationPower } from '../sim/ledger';
import {
  MINE_INTERVAL_SECONDS,
  XP_PER_LEVEL,
  activeIncursions,
  activityBlockers,
  FORMATION_DEFS,
  bestFormation,
  doctrineAt,
  projectEngagement,
  fleetStrength,
  hostileAt,
  shipBattery,
  holdUsed,
  miningYield,
  SPACE,
  nodePoint,
  nodeYieldResource,
  objectiveTarget,
  pointDistance,
  repairCost,
  shipPowerBudget,
  shipPoint,
  shipStats,
  surveySeconds,
  travelSeconds,
  wrecksAt,
} from '../sim/rules';
import type { GameState, ShipInstance } from '../sim/types';
import { FORMATIONS, RESOURCES } from '../sim/types';
import { DAMAGE_NAME, RANGE_NAME, RESOURCE_NAME, bar, clock, costChips, duration, esc, num } from './format';
import { artLayer, shipLayer } from './art';
import { emblemGlyph } from './emblems';
import { icon } from './icons';
import { nextGoal } from './goals';
import { lastHour, needs } from './overview';
import type { Host, UiState } from './state';

export function nodeName(id: string): string {
  return id === SPACE ? 'open space' : (NODE_BY_ID[id]?.name ?? id);
}

/** Transit time from wherever the ship is now. */
export function etaFrom(state: GameState, ship: ShipInstance, to: string): number {
  return travelSeconds(ship, shipPoint(ship, state.time), to);
}

const ROLE_LABEL: Record<string, string> = {
  exploration: 'Exploration',
  cargo: 'Logistics',
  mining: 'Extraction',
  escort: 'Escort',
  line: 'Line combat',
  support: 'Support',
};

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] ?? role;
}

/** Index of the objective currently in play for a mission, or -1 if all done. */
export function currentObjective(state: GameState, def: MissionDef): number {
  const live = state.missions[def.id];
  if (!live) return -1;
  for (let i = 0; i < def.objectives.length; i += 1) {
    if ((live.progress[i] ?? 0) < objectiveTarget(def, i)) return i;
  }
  return -1;
}

interface Status {
  text: string;
  tone: 'idle' | 'move' | 'work' | 'fight';
  /** 0..1 progress of the current task, when it has a known end. */
  progress: number | null;
}

export function shipStatus(state: GameState, ship: ShipInstance): Status {
  const base = jobStatus(state, ship);
  return ship.run ? { ...base, text: `${base.text} · mining run, ${nodeName(ship.run.node)}` } : base;
}

function jobStatus(state: GameState, ship: ShipInstance): Status {
  const job = ship.job;
  switch (job.kind) {
    case 'idle':
      return {
        text:
          ship.node === state.station.node
            ? 'Docked at Tallow Station'
            : ship.node === SPACE
              ? 'Holding in open space'
              : `On station · ${nodeName(ship.node)}`,
        tone: 'idle',
        progress: null,
      };
    case 'travelling': {
      const span = Math.max(1, job.arrivesAt - job.departedAt);
      return {
        text: `En route to ${nodeName(job.to)} · ${duration(job.arrivesAt - state.time)}`,
        tone: 'move',
        progress: (state.time - job.departedAt) / span,
      };
    }
    case 'mining': {
      const cargo = shipStats(ship).cargo;
      return {
        text: `Extracting at ${nodeName(job.node)} · hold ${holdUsed(ship)}/${cargo}`,
        tone: 'work',
        progress: cargo > 0 ? holdUsed(ship) / cargo : null,
      };
    }
    case 'surveying': {
      const total = Math.max(1, surveySeconds(state, ship, job.node));
      const left = job.completesAt - state.time;
      return {
        text: `Surveying ${nodeName(job.node)} · ${duration(left)}`,
        tone: 'work',
        progress: 1 - left / total,
      };
    }
    case 'engaged':
      return {
        text: `Engaged at ${nodeName(job.node)}, round ${job.round}. ${state.hostiles[job.node]?.strength ?? 0} hostile strength left`,
        tone: 'fight',
        progress: (() => {
          const force = state.hostiles[job.node];
          return force ? 1 - force.strength / Math.max(1, force.full ?? force.strength) : 1;
        })(),
      };
    case 'activity': {
      const span = Math.max(1, job.completesAt - job.startedAt);
      const name = ACTIVITIES.find((a) => a.id === job.activityId)?.name ?? 'Activity';
      return {
        text: `${name} · ${duration(job.completesAt - state.time)}`,
        tone: 'work',
        progress: (state.time - job.startedAt) / span,
      };
    }
  }
}

/* ------------------------------------------------------------------ top bar */

export function renderTopbar(host: Host, ui: UiState): string {
  const state = host.state();
  const cap = storageCap(state);
  const power = stationPower(state);

  const gauge = (
    key: string,
    label: string,
    value: number,
    max: number | null,
    warn: boolean,
    title: string,
  ): string =>
    `<div class="gauge ${key}${warn ? ' warn' : ''}" title="${esc(title)}">
      ${icon(key, 20)}
      <div><b>${num(value)}</b><span>${label}${warn ? ', full' : ''}</span></div>
      ${max !== null ? `<i class="meter"><u style="width:${Math.min(100, Math.round((value / Math.max(1, max)) * 100))}%"></u></i>` : ''}
    </div>`;

  const res = RESOURCES.map((r) =>
    gauge(r, RESOURCE_NAME[r], state.stock[r], cap, state.stock[r] >= cap, `${RESOURCE_NAME[r]}: ${num(state.stock[r])} of ${num(cap)} storage. ${lastHour(state, r)}`),
  ).join('');

  const speedIcon: Record<number, string> = { 0: 'pause', 1: 'play', 5: 'fast', 20: 'faster' };
  const speeds = [0, 1, 5, 20]
    .map(
      (s) =>
        `<button data-act="${s === 0 ? 'pause' : 'speed'}" data-v="${s}" class="${host.speed() === s ? 'on' : ''}" aria-pressed="${host.speed() === s}" title="${s === 0 ? 'Pause menu (Space)' : `${s}× speed`}" aria-label="${s === 0 ? 'Pause' : `${s} times speed`}">${icon(speedIcon[s] ?? 'play', 16)}</button>`,
    )
    .join('');
  const [day, time] = clock(state.time).split(' · ');

  return `
    <div class="brand">${BRAND_MARK}<div><b>Starfall: Dominion</b><span>The Vantor Shelf</span></div></div>
    <div class="gauges">
      ${gauge('credits', 'Credits', state.credits, null, false, `Credits. ${lastHour(state, 'credits')}`)}
      ${res}
      <div class="gauge power${power.net < 0 ? ' warn' : ''}" title="Station power: ${power.draw} drawn of ${power.supply} supplied">
        ${icon('power', 20)}<div><b>${power.draw}<small> / ${power.supply}</small></b><span>Power</span></div>
        <i class="meter"><u style="width:${Math.min(100, Math.round((power.draw / Math.max(1, power.supply)) * 100))}%"></u></i>
      </div>
    </div>
    <div class="transport">
      <div class="when"><b>${time ?? ''}</b><span>${day ?? ''}${host.speed() === 0 ? ', paused' : ''}</span></div>
      <div class="seg">${speeds}</div>
    </div>
    ${renderAccount(host, ui)}`;
}

/** Avatar, name and tag at the top right, with the account menu under it. */
function renderAccount(host: Host, ui: UiState): string {
  const on = host.online();
  const me = host.social.me;
  const tag = host.social.alliance?.tag;
  const avatar = on.signedIn ? emblemGlyph(me?.emblem ?? 'anchor', 22) : icon('menu', 20);
  const item = (act: string, label: string, v = ''): string => `<button data-act="${act}"${v ? ` data-v="${v}"` : ''}>${esc(label)}</button>`;
  const menu = ui.account
    ? `<div class="account-menu" role="menu">
        ${
          on.signedIn
            ? `${item('profile-edit', 'My profile')}${item('open-friends', 'Friends')}${item('chatbar', 'Chat')}<hr />`
            : on.available
              ? `${item('online-open', 'Sign in to the Shelf online')}<hr />`
              : ''
        }
        ${item('settings', 'Settings')}${item('help', 'Help and controls')}
        ${on.signedIn ? '' : item('save', 'Save now')}
        ${item('about', 'About this build')}<hr />
        ${item('to-title', 'Title screen')}
        ${on.signedIn ? item('online-out', 'Sign out') : ''}
      </div>`
    : '';
  return `<div class="account">
    <button class="account-chip${ui.account ? ' on' : ''}" data-act="account" aria-expanded="${ui.account}" aria-haspopup="menu" title="Account">
      <span class="avatar${on.signedIn ? '' : ' offline'}">${avatar}</span>
      <span class="who"><b>${on.signedIn ? esc(on.name) : 'Campaign'}</b><small>${on.signedIn ? (tag ? `[${esc(tag)}]` : 'The Shelf online') : 'offline, this device'}</small></span>
      ${icon('caret', 14)}
    </button>${menu}</div>`;
}

const BRAND_MARK = `<svg class="mark" viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
  <ellipse cx="24" cy="26" rx="19" ry="7" fill="none" stroke="currentColor" stroke-width="2"/>
  <rect x="22" y="13" width="4" height="26" rx="1.6" fill="currentColor"/>
  <path d="M24 5l5 10-5-2.6-5 2.6z" fill="var(--brass)"/>
</svg>`;

/* --------------------------------------------------------------------- rail */

export function renderRail(host: Host, ui: UiState): string {
  const state = host.state();
  const needCount = needs(state).filter((n) => n.tone === 'red' || n.tone === 'go').length;
  const claimable = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'objectives_complete').length;
  const fresh = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'available').length;
  const badge = claimable
    ? `<i class="badge good" title="${claimable} ready to settle">${claimable}</i>`
    : fresh
      ? `<i class="badge" title="${fresh} available">${fresh}</i>`
      : '';
  // Screens that are not useful yet stay on the rail but dimmed, saying what
  // opens them; once useful and not yet visited, they carry a New dot.
  const dormant: Record<string, string> = {};
  if (!Object.values(state.inventory).some((n) => n > 0) && !state.ships.some((s) => Object.keys(s.equip).length)) {
    dormant['refit'] = 'Opens properly once you hold a module: fabricate one (refinery) or earn one from contracts.';
  }
  if (!MISSIONS.some((m) => state.missions[m.id]?.phase === 'completed')) {
    dormant['ledger'] = 'Fills in once you settle your first contract: standing with each faction, every credit in and out.';
  }
  const tab = (id: string, label: string, key: string, extra = ''): string => {
    const why = dormant[id];
    const fresh = !why && (id === 'refit' || id === 'ledger') && !ui.visited.includes(id);
    return `<button data-act="drawer" data-v="${id}" class="${ui.drawer === id ? 'on' : ''}${why ? ' dormant' : ''}" aria-pressed="${ui.drawer === id}" title="${label} (${key})${why ? `. ${why}` : ''}">${icon(id, 24)}<span>${label}</span><kbd>${key}</kbd>${extra}${fresh && !extra ? '<i class="badge new" title="Newly useful">New</i>' : ''}</button>`;
  };
  const unread = host.online().signedIn && ui.drawer !== 'shelf' ? host.social.unread : 0;
  const chatBadge = unread ? `<i class="badge" title="${unread} unread chat ${unread === 1 ? 'line' : 'lines'}">${unread > 99 ? '99+' : unread}</i>` : '';
  return `
    ${tab('overview', 'Overview', 'O', needCount ? `<i class="badge" title="${needCount} need you now">${needCount}</i>` : '')}
    ${tab('fleet', 'Fleet', 'F')}
    ${tab('contracts', 'Contracts', 'C', badge)}
    ${tab('activities', 'Activities', 'A')}
    ${tab('station', 'Station', 'T')}
    ${tab('shipyard', 'Shipyard', 'Y')}
    ${tab('refit', 'Refit', 'R')}
    ${tab('ledger', 'Ledger', 'L')}
    ${tab('shelf', 'Shelf', 'H', chatBadge)}
    <span class="spacer"></span>
    <button data-act="menu" class="${ui.menuOpen ? 'on' : ''}" aria-expanded="${ui.menuOpen}">${icon('menu', 24)}<span>Menu</span></button>
    ${
      ui.menuOpen
        ? `<div class="menu">
            <button data-act="settings">Settings</button>
            <button data-act="save">Save now</button>
            <button data-act="about">About this build</button>
            <button data-act="to-title">Title screen</button>
            <button data-act="ask-new" class="danger">New campaign</button>
          </div>`
        : ''
    }`;
}

/* ------------------------------------------------------------------- roster */

export function registration(ship: ShipInstance): string {
  return `TS-${String(ship.id).padStart(4, '0')}`;
}

// The roster is now the Fleet panel: see `renderFleetPanel` in fleets.ts.

/* ---------------------------------------------------------------- inspector */

/** Full-scale values for the stat bars, so ships compare at a glance. */
const STAT_SCALE = { maxHp: 1300, shield: 520, speed: 140, firepower: 460, cargo: 1100, mining: 40, scan: 150, power: 300 };

function statGrid(ship: ShipInstance): string {
  const s = shipStats(ship);
  const power = shipPowerBudget(ship);
  const row = (key: string, label: string, text: string, fraction: number): string =>
    `<div class="stat">${icon(key, 16)}<span>${label}</span><b>${text}</b>${bar(fraction, 'stat')}</div>`;
  return `<div class="stats">
    ${row('hull', 'Hull', `${ship.hp} / ${s.maxHp}`, s.maxHp / STAT_SCALE.maxHp)}
    ${row('shield', 'Shield', String(s.shield), s.shield / STAT_SCALE.shield)}
    ${row('firepower', 'Firepower', String(s.firepower), s.firepower / STAT_SCALE.firepower)}
    ${row('firepower', 'Battery', `${DAMAGE_NAME[shipBattery(ship).damage]}, ${RANGE_NAME[shipBattery(ship).range].replace(' range', '')}`, 0)}
    ${row('speed', 'Speed', String(s.speed), s.speed / STAT_SCALE.speed)}
    ${row('scan', 'Scan', String(s.scan), s.scan / STAT_SCALE.scan)}
    ${row('cargo', 'Cargo', `${holdUsed(ship)} / ${s.cargo}`, s.cargo / STAT_SCALE.cargo)}
    ${row('mining', 'Extraction', s.mining > 0 ? String(s.mining) : 'None', s.mining / STAT_SCALE.mining)}
    ${row('power', 'Power', `${power.draw} / ${power.capacity}`, power.capacity / STAT_SCALE.power)}
  </div>`;
}

function arrivalNotes(state: GameState, ship: ShipInstance, to: string): string {
  const def = NODE_BY_ID[to];
  const live = state.nodes[to];
  if (!def || !live) return '';
  const notes: string[] = [];

  if (to === state.station.node) notes.push('Dock at Tallow: unload cargo, repair and refit.');

  const resource = nodeYieldResource(state, to);
  if (resource) {
    const rate = miningYield(state, ship);
    notes.push(
      rate > 0
        ? `Extraction available: ${RESOURCE_NAME[resource].toLowerCase()}, ${rate} units every ${MINE_INTERVAL_SECONDS}s into a ${shipStats(ship).cargo}-unit hold.`
        : `${RESOURCE_NAME[resource]} deposit here, but this hull cannot extract.`,
    );
  }
  if (def.surveyable && !live.surveyed) {
    const lab = state.station.modules['surveylab']?.level ?? 0;
    notes.push(
      def.kind === 'derelict' && lab < 1
        ? 'Survey available, but reading a derelict archive needs a Survey Lab at Tallow first.'
        : `Survey available: about ${duration(surveySeconds(state, ship, to))} with this ship.`,
    );
  }
  const force = hostileAt(state, to);
  if (force) {
    notes.push(
      `${force.name}, strength ${force.strength}${(() => { const d = doctrineAt(state, to); return d ? ` (${d.name.toLowerCase()}: weak to ${DAMAGE_NAME[d.weak].toLowerCase()}, prefers ${RANGE_NAME[d.range]})` : ''; })()}. Other ships of yours on station add half their strength.`,
    );
  }
  const jobs = (ACTIVITIES_BY_NODE[to] ?? []).filter((a) => state.activities[a.id]).length;
  if (jobs) notes.push(`${jobs} discovered ${jobs === 1 ? 'activity' : 'activities'} here.`);
  if (!notes.length) notes.push('Nothing of note is charted here.');
  return `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`;
}

/** Ships that would actually move if the pending course were confirmed. */
export function groupFor(state: GameState, ui: UiState, to: string): ShipInstance[] {
  const ids = new Set<number>([...(ui.selectedShip !== null ? [ui.selectedShip] : []), ...ui.group]);
  return state.ships.filter(
    (s) => ids.has(s.id) && s.job.kind !== 'engaged' && (s.node !== to || s.job.kind === 'travelling'),
  );
}

function orderPreview(state: GameState, ship: ShipInstance, to: string, movers: ShipInstance[]): string {
  const busy = ship.job.kind === 'engaged' ? 'Cannot break off a committed engagement.' : null;
  const origin = ship.job.kind === 'travelling' ? SPACE : ship.node;
  const grouped = movers.length > 1;
  // A group arrives when its slowest member does.
  const seconds = grouped ? Math.max(...movers.map((s) => etaFrom(state, s, to))) : etaFrom(state, ship, to);
  const abandons = (grouped ? movers : [ship]).some((s) => s.job.kind === 'mining' || s.job.kind === 'surveying' || s.job.kind === 'activity');

  return `<section class="card preview">
    <h3>${grouped ? `Group course, ${movers.length} ships` : 'Course preview'}</h3>
    <div class="route"><b>${esc(grouped ? 'Group' : nodeName(origin))}</b><span>to</span><b>${esc(nodeName(to))}</b></div>
    ${grouped ? `<div class="chips">${movers.map((s) => `<span class="chip quiet">${esc(s.name)}, ${duration(etaFrom(state, s, to))}</span>`).join('')}</div>` : ''}
    <div class="stat-grid three">
      <div><span>Distance</span><b>${pointDistance(shipPoint(ship, state.time), nodePoint(to))}</b></div>
      <div><span>${grouped ? 'Slowest transit' : 'Transit'}</span><b>${duration(seconds)}</b></div>
      <div><span>Arrives</span><b>${clock(state.time + seconds).split(' · ')[1] ?? ''}</b></div>
    </div>
    <h4>On arrival</h4>
    ${arrivalNotes(state, ship, to)}
    ${abandons ? '<p class="warn">Work in progress will be abandoned.</p>' : ''}
    ${busy ? `<p class="warn">${busy}</p>` : ''}
    <div class="actions">
      <button class="primary" data-act="confirm-order" ${busy && !grouped ? 'disabled' : ''}>${grouped ? `Send ${movers.length} ships` : 'Confirm course'}</button>
      <button data-act="cancel-order">Cancel</button>
    </div>
  </section>`;
}

/** Destinations by name, for when a location is off screen or behind a panel. */
function courseList(state: GameState, ship: ShipInstance): string {
  const underWay = ship.job.kind === 'travelling';
  const places = NODES.filter((n) => state.nodes[n.id]?.discovered && (n.id !== ship.node || underWay))
    .map((n) => ({ n, seconds: etaFrom(state, ship, n.id) }))
    .sort((a, b) => a.seconds - b.seconds)
    .map(
      ({ n, seconds }) =>
        `<button class="place" data-act="course" data-v="${n.id}"><b>${esc(n.name)}</b><span>${duration(seconds)}${hostileAt(state, n.id) ? ', hostile' : ''}</span></button>`,
    )
    .join('');
  return `<h4>${underWay ? 'Change course' : 'Plot a course'}</h4><div class="places">${places}</div>
    <p class="fine">Or select a spot on the map: tap to fly there, hold for more orders.</p>`;
}

/** The standing order a ship is on, with the way to end it. */
function runCard(ship: ShipInstance): string {
  if (!ship.run) return '';
  return `<div class="standing-order"><b>Standing order</b><span>Mining run at ${esc(nodeName(ship.run.node))}: mine, unload at Tallow, come back. Ends when the site is worked out or hostiles take it.</span>
    <button data-act="clear-run" data-v="${ship.id}">Stop the run</button></div>`;
}

/** The legs queued after the current one, with the way to drop them. */
function queueCard(ship: ShipInstance): string {
  if (!ship.queue?.length || ship.job.kind !== 'travelling') return '';
  const legs = [ship.job.to === SPACE ? 'open space' : nodeName(ship.job.to), ...ship.queue.map((w) => ('to' in w ? nodeName(w.to) : 'open space'))];
  return `<div class="course-card"><b>Course</b><ol>${legs.map((l, i) => `<li class="${i === 0 ? 'now' : ''}">${esc(l)}</li>`).join('')}</ol>
    <button class="small" data-act="clear-queue" data-v="${ship.id}">Clear the queued legs</button></div>`;
}

function shipActions(state: GameState, ship: ShipInstance): string {
  if (ship.job.kind === 'travelling') {
    // Under way: the ship is between places, so only course orders apply.
    return `<div class="actions col">${runCard(ship)}${queueCard(ship)}<button class="primary" data-act="stop" data-v="${ship.id}">All stop</button>${courseList(state, ship)}</div>`;
  }
  const def = NODE_BY_ID[ship.node];
  const live = state.nodes[ship.node];
  const out: string[] = [];
  const idle = ship.job.kind === 'idle';
  const stats = shipStats(ship);
  const docked = ship.node === state.station.node;

  const button = (act: string, label: string, enabled: boolean, reason = '', cls = ''): string =>
    `<button class="${cls}" data-act="${act}" data-v="${ship.id}" ${enabled ? '' : 'disabled'}>${label}</button>${
      !enabled && reason ? `<p class="fine reason">${esc(reason)}</p>` : ''
    }`;

  const force = hostileAt(state, ship.node);
  if (def && force) {
    const doctrine = doctrineAt(state, ship.node);
    const battery = shipBattery(ship);
    const pick = bestFormation(state, ship, force.strength);
    const rows = FORMATIONS.map((f) => {
      const fd = FORMATION_DEFS[f];
      const p = projectEngagement(state, ship, force.strength, f);
      const forecast = p.win
        ? `Wins in about ${p.rounds} rounds, ${p.hullPct}% hull left.`
        : `Breaks off after about ${p.rounds} rounds, leaving ${p.hostileLeft} of ${force.strength}.`;
      return `<button class="${f === pick ? 'danger' : ''}" data-act="engage" data-v="${ship.id}" data-f="${f}" ${idle ? '' : 'disabled'}>${fd.name}${f === pick ? ' · best forecast' : ''}</button>
        <p class="fine ${p.win ? '' : 'reason'}">${esc(fd.blurb)} Strength ${fleetStrength(state, ship, f)}. ${forecast}</p>`;
    }).join('');
    out.push(
      `<p class="fine"><b>Engage ${esc(force.name.toLowerCase())}</b>, strength ${force.strength}. ${
        doctrine
          ? `${esc(doctrine.name)}: fires ${DAMAGE_NAME[doctrine.damage].toLowerCase()} at ${RANGE_NAME[doctrine.range]}. Weak to ${DAMAGE_NAME[doctrine.weak].toLowerCase()}, resists ${DAMAGE_NAME[doctrine.resist].toLowerCase()}.`
          : 'No known doctrine.'
      } This ship fires ${DAMAGE_NAME[battery.damage].toLowerCase()} at ${RANGE_NAME[battery.range]}.</p>`,
      rows,
      `<p class="fine">${idle ? '' : 'Ship is busy. '}Guns lose a quarter of their effect for each range band away from the one they are built for. Each other idle ship of yours on station adds half its strength. A ship breaks off below 20% hull, and damage you do is kept for the next sortie.</p>`,
    );
  }

  if (def?.surveyable && live && !live.surveyed) {
    const lab = state.station.modules['surveylab']?.level ?? 0;
    const needLab = def.kind === 'derelict' && lab < 1;
    out.push(
      button(
        'survey',
        `Survey site · ${duration(surveySeconds(state, ship, ship.node))}`,
        idle && !needLab && !force,
        needLab
          ? 'Requires a Survey Lab at Tallow Station.'
          : force
            ? 'Hostiles hold this site. Clear them first.'
            : 'Ship is busy.',
        'primary',
      ),
    );
  }

  for (const wreckId of wrecksAt(state, ship.node)) {
    const wreck = WRECK_BY_ID[wreckId];
    const hull = wreck ? HULL_BY_ID[wreck.hull] : undefined;
    if (!wreck) continue;
    const can = idle && !force && !ship.tow;
    out.push(
      `<button class="primary" data-act="recover" data-v="${wreck.id}" ${can ? '' : 'disabled'}>Tow wreck: ${esc(wreck.name)}</button>
       <p class="fine${can ? '' : ' reason'}">${
         force
           ? 'Hostiles hold this site. Clear them first.'
           : ship.tow
             ? 'Already towing a wreck. Deliver it to Tallow first.'
             : !idle
               ? 'Ship is busy.'
               : `<span class="rar rar-${hull?.rarity ?? 'common'}">${esc(hull?.className ?? '')}</span> Tow it to Tallow, then restore it in the shipyard.`
       }</p>`,
    );
  }
  if (ship.tow) {
    out.push(`<p class="fine">Towing ${esc(WRECK_BY_ID[ship.tow]?.name ?? 'a wreck')}. Dock at Tallow to deliver it to the fleet yard.</p>`);
  }

  if (ship.run) out.push(runCard(ship));
  const resource = nodeYieldResource(state, ship.node);
  if (resource && !ship.run && stats.mining > 0 && ship.node !== state.station.node && !hostileAt(state, ship.node)) {
    out.push(
      `<button data-act="set-run" data-v="${esc(ship.node)}" data-s="${ship.id}">Mining run here</button><p class="fine">Repeats on its own: mine until full, unload at Tallow, return.</p>`,
    );
  }
  if (resource) {
    const rate = miningYield(state, ship);
    const full = holdUsed(ship) >= stats.cargo;
    if (ship.job.kind === 'mining') {
      out.push(button('recall', 'Halt extraction', true));
    } else {
      out.push(
        button(
          'mine',
          `Extract ${RESOURCE_NAME[resource].toLowerCase()}${rate > 0 ? ` · ${rate}/${MINE_INTERVAL_SECONDS}s` : ''}`,
          idle && rate > 0 && !full,
          rate <= 0 ? 'This hull has no extraction capability.' : full ? 'Hold is full. Unload at Tallow.' : 'Ship is busy.',
          'primary',
        ),
      );
    }
  }
  if (ship.job.kind === 'surveying') out.push(button('recall', 'Abandon survey', true));
  if (ship.job.kind === 'activity') out.push(button('recall', 'Abandon activity', true));

  // Side activities this ship could take on right here.
  const here = (ACTIVITIES_BY_NODE[ship.node] ?? []).filter((a) => state.activities[a.id]);
  if (here.length) {
    const ready = here.filter((a) => activityBlockers(state, ship, a).length === 0).slice(0, 3);
    const rows = ready
      .map(
        (a) =>
          `<button class="activity-row" data-act="activity" data-v="${ship.id}" data-a="${a.id}">
            <b>${esc(a.name)}</b><span>${duration(a.seconds)} · ${a.credits} cr${a.resource ? ` · ${a.resource.amount} ${a.resource.id}` : ''}</span></button>`,
      )
      .join('');
    out.push(
      `<h4>Activities here</h4>${rows || '<p class="fine">None this ship can start right now.</p>'}
       <button class="link" data-act="activities-at" data-v="${ship.node}">All ${here.length} discovered here</button>`,
    );
  }

  if (docked) {
    if (holdUsed(ship) > 0) out.push(button('unload', `Unload ${holdUsed(ship)} units`, true, '', 'primary'));
    if (ship.hp < stats.maxHp) {
      const cost = repairCost(ship, state.station.modules['repairdock']?.level ?? 1);
      const can = (cost.credits ?? 0) <= state.credits && (cost.alloy ?? 0) <= state.stock.alloy;
      out.push(
        `<button data-act="repair" data-v="${ship.id}" ${idle && can ? '' : 'disabled'}>Repair hull</button>
         <div class="chips">${costChips(state, cost)}</div>`,
      );
      if (!can) out.push('<p class="fine reason">Short on funds: extract and sell ore on the standing order (Station).</p>');
    }
    out.push(button('open-refit', 'Refit…', true));
  }

  if (ship.job.kind !== 'engaged') out.push(courseList(state, ship));

  return out.length ? `<div class="actions col">${out.join('')}</div>` : '<p class="fine">No actions available here.</p>';
}

function shipCard(host: Host, ship: ShipInstance, ui: UiState): string {
  const state = host.state();
  const companions = state.ships.filter((s) => ui.group.includes(s.id) && s.id !== ship.id);
  const neighbours = state.ships.filter((s) => s.id !== ship.id && s.node === ship.node && s.job.kind !== 'travelling');
  const hull = HULL_BY_ID[ship.hull];
  const status = shipStatus(state, ship);
  const hold = RESOURCES.filter((r) => (ship.hold[r] ?? 0) > 0)
    .map((r) => `${ship.hold[r]} ${RESOURCE_NAME[r].toLowerCase()}`)
    .join(', ');
  const fitted = Object.values(ship.equip).filter(Boolean).length;
  return `<section class="card ship-card">
    <div class="plate rar-${hull?.rarity ?? 'common'}">${shipLayer(ship.hull, host.thumb(ship.hull), 'plate-ship')}
      <span class="reg">Reg. ${registration(ship)}</span><span class="tag">${esc(roleLabel(hull?.role ?? ''))}</span></div>
    <header><div><h3>${esc(ship.name)}</h3><p>${esc(hull?.className ?? '')}, ${esc(hull?.manufacturer ?? '')}</p></div></header>
    <p class="status ${status.tone}">${esc(status.text)}</p>
    ${status.progress !== null ? bar(status.progress, status.tone) : ''}
    <div class="xp"><span>Level ${ship.level}</span>${bar((ship.xp % XP_PER_LEVEL) / XP_PER_LEVEL, 'xp')}<span>${ship.xp % XP_PER_LEVEL} / ${XP_PER_LEVEL} xp</span></div>
    ${statGrid(ship)}
    <p class="fine">${fitted} of ${hull?.slots.length ?? 0} slots fitted${hold ? `. Carrying ${esc(hold)}` : ''}.</p>
    ${
      companions.length
        ? `<div class="group"><span>Group of ${companions.length + 1}: ${esc(companions.map((s) => s.name).join(', '))}</span>
            <button class="link" data-act="group-clear">Clear group</button></div>`
        : neighbours.length
          ? `<div class="group"><span>${neighbours.length} other ${neighbours.length === 1 ? 'ship' : 'ships'} here</span>
              <button class="link" data-act="group-here" data-v="${ship.id}">Select all here</button></div>`
          : ''
    }
    ${shipActions(state, ship)}
  </section>`;
}

function nodeCard(state: GameState, id: string): string {
  const def = NODE_BY_ID[id];
  const live = state.nodes[id];
  if (!def || !live) return '';
  const deposits = RESOURCES.filter((r) => (live.deposit[r] ?? 0) > 0)
    .map((r) => `<div><span>${RESOURCE_NAME[r]}</span><b>${num(live.deposit[r] ?? 0)}</b></div>`)
    .join('');
  const here = state.ships.filter((s) => s.node === id && s.job.kind !== 'travelling');
  const force = hostileAt(state, id);
  const jobs = (ACTIVITIES_BY_NODE[id] ?? []).filter((a) => state.activities[a.id]).length;
  return `<section class="card node-card">
    <div class="plate place">${artLayer('locations', id, 'plate-art')}<div class="plate-shade"></div>
      ${force ? `<span class="tag danger">Hostile · ${force.strength}</span>` : ''}</div>
    <header><div><h3>${esc(def.name)}</h3><p>${esc(def.kind.charAt(0).toUpperCase() + def.kind.slice(1))}${live.surveyed ? ' · surveyed' : def.surveyable ? ' · unsurveyed' : ''}</p></div>
      <button class="link" data-act="focus-node" data-v="${id}">Centre</button></header>
    <p class="blurb">${esc(def.blurb)}</p>
    ${deposits ? `<h4>Recoverable deposit</h4><div class="stat-grid three">${deposits}</div>` : ''}
    ${force ? `<p class="warn">${esc(force.name)} on station, strength ${force.strength}.</p>` : ''}
    ${jobs ? `<p class="fine"><button class="link" data-act="activities-at" data-v="${id}">${jobs} discovered ${jobs === 1 ? 'activity' : 'activities'} here</button></p>` : ''}
    ${
      here.length
        ? `<h4>Ships on station</h4><div class="chips">${here
            .map((s) => `<button class="chip link" data-act="select-ship" data-v="${s.id}">${esc(s.name)}</button>`)
            .join('')}</div>`
        : ''
    }
  </section>`;
}

export function renderInspector(host: Host, ui: UiState): string {
  const state = host.state();
  const ship = state.ships.find((s) => s.id === ui.selectedShip);
  const parts: string[] = [
    `<span class="panel-grip floating" data-drag="inspector" title="Drag to move this panel" aria-hidden="true">⠿</span><button class="panel-fold" data-act="panel-toggle" data-v="inspector" aria-label="Fold the selection panel" title="Fold away">${icon('minimize', 16)}</button>`,
  ];

  if (ship && ui.pending && ui.pending.shipId === ship.id) {
    parts.push(orderPreview(state, ship, ui.pending.to, groupFor(state, ui, ui.pending.to)));
  }
  if (ship) parts.push(shipCard(host, ship, ui));
  if (ui.selectedNode && (!ui.pending || !ship)) parts.push(nodeCard(state, ui.selectedNode));
  else if (ui.pending) parts.push(nodeCard(state, ui.pending.to));

  if (!parts.length) {
    parts.push(`<section class="card empty">
      <h3>Nothing selected</h3>
      <p class="blurb">Select a ship from the fleet list or the map to see its orders. Select a location to see what is charted there.</p>
    </section>`);
  }
  return parts.join('');
}

/* --------------------------------------------------------------- hint line */

/** One line telling the player what would move the campaign forward. */
export function renderHint(host: Host, ui: UiState): string {
  const active = MISSIONS.filter((m) => {
    const phase = host.state().missions[m.id]?.phase;
    return phase === 'active' || phase === 'objectives_complete';
  }).length;
  const toggle = active
    ? `<button class="hint-list${ui.tracker ? ' on' : ''}" data-act="tracker" aria-expanded="${ui.tracker}" title="Every objective of every contract under way">${icon('contracts', 16)}<b>${active}</b></button>`
    : '';
  return hintBody(host, ui.goalsDone) + toggle;
}

function hintBody(host: Host, goalsDone: readonly string[]): string {
  const state = host.state();
  const claim = MISSIONS.find((m) => state.missions[m.id]?.phase === 'objectives_complete');
  if (claim) {
    return `<b>${esc(claim.name)}</b><span>Objectives complete. Settle the contract.</span>
      <button data-act="drawer" data-v="contracts">Open contracts</button>`;
  }

  const active = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'active').sort(
    (a, b) => (a.type === 'main' ? 0 : 1) - (b.type === 'main' ? 0 : 1),
  )[0];
  if (active) {
    const index = currentObjective(state, active);
    const obj = active.objectives[index];
    let text = obj?.text ?? '';
    if (obj && (obj.kind === 'survey' || obj.kind === 'travel')) {
      const node = NODE_BY_ID[obj.node];
      const lab = state.station.modules['surveylab']?.level ?? 0;
      if (obj.kind === 'survey' && node?.kind === 'derelict' && lab < 1) {
        const building = state.station.modules['surveylab']?.upgradingJob !== null;
        text = building
          ? 'Survey Lab under construction. The survey can begin when it completes.'
          : 'Build a Survey Lab at Tallow (Station) before the archive can be read.';
      }
    }
    if (obj?.kind === 'deliver') {
      const done = state.missions[active.id]?.progress[index] ?? 0;
      text = `${obj.text} (${done}/${obj.amount})`;
    }
    if (obj?.kind === 'decide') {
      return `<b>${esc(active.name)}</b><span>A decision is waiting on you.</span>
        <button data-act="decide" data-v="${obj.choiceId}">Decide</button>`;
    }
    if (obj?.kind === 'engage' && hostileAt(state, obj.node)) {
      text = `${obj.text} (strength ${hostileAt(state, obj.node)?.strength ?? 0})`;
    }
    const where = obj && 'node' in obj && typeof obj.node === 'string' && state.nodes[obj.node]?.discovered ? obj.node : '';
    return `<b>${esc(active.name)}</b><span>${esc(text)}</span>${where ? `<button data-act="focus-node" data-v="${where}">Show</button>` : ''}`;
  }

  const incursion = activeIncursions(state)[0];
  if (incursion) {
    const left = (incursion.force.until ?? state.time) - state.time;
    return `<b>Incursion at ${esc(nodeName(incursion.node))}</b><span>${esc(incursion.force.name)}, strength ${incursion.force.strength}. The site is closed; they leave in ${duration(left)} if unanswered.</span>
      <button data-act="focus-node" data-v="${incursion.node}">Show</button>`;
  }
  const open = MISSIONS.find((m) => state.missions[m.id]?.phase === 'available');
  if (open) {
    return `<b>Contract available</b><span>${esc(open.name)} is waiting at Tallow.</span>
      <button data-act="drawer" data-v="contracts">Open contracts</button>`;
  }
  if (state.flags.includes('shelf_reclaimed')) {
    return `<b>The Shelf is whole</b><span>Every derelict is a working outpost. Incursions and ${ACTIVITIES.length} activities remain.</span>
      <button data-act="drawer" data-v="activities">Activities</button>`;
  }
  if (state.flags.includes('chapter_3_complete')) {
    return `<b>The ledger is settled</b><span>The story is complete. The derelicts can now be reclaimed as outposts (Station, Reclamation).</span>
      <button data-act="drawer" data-v="station">Station</button>`;
  }
  const locked = MISSIONS.filter((m) => m.type === 'main').find((m) => state.missions[m.id]?.phase === 'locked');
  if (locked?.stationPrereq) {
    return `<b>${esc(locked.name)}</b><span>Locked until the station meets its requirements. See Contracts.</span>
      <button data-act="drawer" data-v="contracts">Open contracts</button>`;
  }
  const goal = nextGoal(state, goalsDone);
  if (goal) {
    return `<b>Next goal</b><span>${esc(goal.title)}</span><button data-act="${goal.go.act}" data-v="${esc(goal.go.v)}">Go</button>`;
  }
  return '<b>Standing by</b><span>No contracts outstanding.</span>';
}

export function renderTicker(host: Host): string {
  const log = host
    .state()
    .log.slice(0, 4)
    .map((e) => `<p class="${e.tone}"><time>${clock(e.at).split(' · ')[1] ?? ''}</time>${esc(e.text)}</p>`);
  // The two newest chat lines ride with the game's own messages, nearest the bottom.
  const social = host.social;
  const chat = host.online().signedIn
    ? [...(social.messages.get('shelf') ?? []), ...(social.messages.get(social.allianceChannel() ?? '') ?? [])]
        .sort((a, b) => b.at - a.at)
        .slice(0, 2)
        .map((m) => `<p class="said"><b>${esc(m.from)}</b>${esc(m.text)}</p>`)
    : [];
  return [...chat, ...log].join('');
}
