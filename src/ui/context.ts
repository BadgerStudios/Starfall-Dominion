import { ACTIVITIES_BY_NODE, HULL_BY_ID, NODE_BY_ID } from '../content';
import {
  FORMATION_DEFS,
  SPACE,
  bestFormation,
  fleetOf,
  hostileAt,
  holdUsed,
  miningYield,
  nextReclaimStage,
  nodeYieldResource,
  pointDistance,
  projectEngagement,
  reclaimBlockers,
  reclaimedStage,
  shipPoint,
  shipStats,
  travelSeconds,
} from '../sim/rules';
import type { GameState, Point, ShipInstance } from '../sim/types';
import { FORMATIONS } from '../sim/types';
import { selectedFleet } from './fleets';
import { RESOURCE_NAME, duration, esc, num } from './format';
import { icon } from './icons';
import { etaFrom, shipStatus } from './panels';
import type { Host, UiState } from './state';

/**
 * The hold menu: what can be done with the thing under the finger. Every item
 * is an ordinary `data-act` button, so it runs through the same handler as the
 * panels. Only orders that make sense right now are listed; the rules still
 * have the final say and explain any refusal.
 */

/** Ships an order from the map applies to: the selected one and its group. */
export function selectedMovers(state: GameState, ui: UiState): ShipInstance[] {
  const ids = new Set<number>([...(ui.selectedShip !== null ? [ui.selectedShip] : []), ...ui.group]);
  return state.ships.filter((s) => ids.has(s.id) && s.job.kind !== 'engaged');
}

/** The icon each order wears on the radial menu and the command arc. */
const ACT_ICON: Record<string, string> = {
  go: 'speed',
  'fleet-go': 'speed',
  'move-point': 'speed',
  'fleet-move-point': 'speed',
  plan: 'contracts',
  mine: 'mining',
  'set-run': 'run',
  'clear-run': 'stop',
  survey: 'scan',
  engage: 'firepower',
  recall: 'stop',
  stop: 'stop',
  unload: 'cargo',
  repair: 'hull',
  'open-refit': 'refit',
  'select-ship': 'target',
  'group-toggle': 'fleet',
  'fleet-pick': 'fleet',
  'fleet-remove': 'fleet',
  'activities-at': 'activities',
  'node-info': 'help',
  'focus-node': 'map',
  'focus-point': 'map',
  'queue-node': 'flag',
  'queue-point': 'flag',
  'link-chat': 'shelf',
  'bookmark-add': 'flag',
  reclaim: 'station',
  recover: 'cargo',
};

export const item = (act: string, label: string, attrs: Record<string, string | number> = {}, note = '', cls = ''): string => {
  const data = Object.entries(attrs)
    .map(([k, v]) => ` data-${k}="${esc(String(v))}"`)
    .join('');
  return `<button class="ctx-item ${cls}" data-act="${act}"${data} title="${esc(note ? `${label}: ${note}` : label)}"><i class="ctx-ico">${icon(ACT_ICON[act] ?? 'target', 18)}</i><b>${esc(label)}</b>${note ? `<span>${esc(note)}</span>` : ''}</button>`;
};

export function shipItems(state: GameState, ui: UiState, ship: ShipInstance): string[] {
  const out: string[] = [];
  const primary = ui.selectedShip;
  if (primary !== ship.id) out.push(item('select-ship', 'Select', { v: ship.id }));
  if (primary !== null && primary !== ship.id) {
    out.push(item('group-toggle', ui.group.includes(ship.id) ? 'Remove from group' : 'Add to group', { v: ship.id }));
  }
  if (ship.job.kind === 'travelling') {
    out.push(item('stop', 'All stop', { v: ship.id }, 'Hold position where it is now'));
  }
  const home = fleetOf(state, ship.id);
  out.push(item('fleet-pick', 'Add to fleet…', { v: ship.id }, home ? `Now in ${home.fleet.name}` : 'Or form a new one'));
  if (home) out.push(item('fleet-remove', `Remove from ${home.fleet.name}`, { v: ship.id }));

  const idle = ship.job.kind === 'idle';
  const atNode = ship.job.kind !== 'travelling' && ship.node !== SPACE;
  if (atNode) {
    const def = NODE_BY_ID[ship.node];
    const live = state.nodes[ship.node];
    const force = hostileAt(state, ship.node);
    if (force && idle) {
      const pick = bestFormation(state, ship, force.strength);
      for (const f of FORMATIONS) {
        const p = projectEngagement(state, ship, force.strength, f);
        out.push(
          item(
            'engage',
            `Engage · ${FORMATION_DEFS[f].name}`,
            { v: ship.id, f },
            p.win ? `Wins in about ${p.rounds} rounds, ${p.hullPct}% hull left` : `Breaks off after about ${p.rounds} rounds`,
            f === pick ? 'risk' : '',
          ),
        );
      }
    }
    if (def?.surveyable && live && !live.surveyed && idle && !force) out.push(item('survey', 'Survey site', { v: ship.id }));
    const resource = nodeYieldResource(state, ship.node);
    if (resource && idle && miningYield(state, ship) > 0 && holdUsed(ship) < shipStats(ship).cargo) {
      out.push(item('mine', `Extract ${RESOURCE_NAME[resource].toLowerCase()}`, { v: ship.id }));
    }
    if (resource && !force && shipStats(ship).mining > 0 && ship.run?.node !== ship.node && ship.node !== state.station.node) {
      out.push(item('set-run', 'Mining run here', { v: ship.node, s: ship.id }, 'Mine, unload at Tallow, come back; repeats until worked out', 'go'));
    }
    if (ship.job.kind === 'mining' || ship.job.kind === 'surveying' || ship.job.kind === 'activity') {
      out.push(item('recall', 'Stand down', { v: ship.id }, 'Abandon the current work'));
    }
    const here = (ACTIVITIES_BY_NODE[ship.node] ?? []).filter((a) => state.activities[a.id]).length;
    if (here) out.push(item('activities-at', `Activities here (${here})`, { v: ship.node }));
    if (ship.node === state.station.node) {
      if (holdUsed(ship) > 0) out.push(item('unload', `Unload ${holdUsed(ship)} units`, { v: ship.id }));
      if (ship.hp < shipStats(ship).maxHp && idle) out.push(item('repair', 'Repair hull', { v: ship.id }));
      out.push(item('open-refit', 'Refit…', { v: ship.id }));
    }
  }
  if (ship.run) {
    out.push(item('clear-run', 'Stop mining run', { v: ship.id }, `Standing order at ${NODE_BY_ID[ship.run.node]?.name ?? ship.run.node}; it finishes this leg`, 'risk'));
  }
  if (ship.node !== state.station.node || ship.job.kind === 'travelling') {
    out.push(item('go', 'Return to Tallow', { v: state.station.node, s: ship.id }, duration(etaFrom(state, ship, state.station.node))));
  }
  out.push(item('focus-ship', 'Centre camera', { v: ship.id }, '', 'aside'));
  return out;
}

function nodeItems(state: GameState, ui: UiState, id: string): string[] {
  const out: string[] = [];
  const movers = selectedMovers(state, ui).filter((s) => s.node !== id || s.job.kind === 'travelling');
  const fleet = selectedFleet(state, ui);
  if (movers.length) {
    const slowest = Math.max(...movers.map((s) => etaFrom(state, s, id)));
    out.push(
      fleet
        ? item('fleet-go', `Move ${fleet.fleet.name} here`, { v: id, fleet: fleet.id }, `${movers.length} ${movers.length === 1 ? 'ship' : 'ships'}, ${duration(slowest)}`, 'go')
        : item('go', movers.length > 1 ? `Send ${movers.length} ships here` : 'Move here', { v: id }, duration(slowest), 'go'),
      item('plan', 'Plan course…', { v: id }, 'Distance, transit and what waits there'),
    );
  }
  if (movers.some((s) => s.job.kind === 'travelling')) {
    out.push(item('queue-node', 'Add to course', { v: id }, 'After the current leg · Shift-tap'));
  }
  const miners = selectedMovers(state, ui).filter((s) => shipStats(s).mining > 0 && s.run?.node !== id);
  if (miners.length && id !== state.station.node && nodeYieldResource(state, id) && !hostileAt(state, id)) {
    out.push(
      item(
        'set-run',
        miners.length > 1 ? `Mining run here · ${miners.length} ships` : 'Mining run here',
        { v: id },
        'Mine, unload at Tallow, come back; repeats until worked out',
        'go',
      ),
    );
  }
  out.push(item('node-info', 'Details', { v: id }));
  const stage = nextReclaimStage(state, id);
  if (stage && reclaimBlockers(state, id).length === 0) {
    out.push(
      item('reclaim', `Reclaim · stage ${reclaimedStage(state, id) + 1}, ${stage.title.toLowerCase()}`, { v: id }, `${num(stage.credits)} cr, ${stage.parts} components, ${duration(stage.seconds)}`, 'risk'),
    );
  }
  const here = (ACTIVITIES_BY_NODE[id] ?? []).filter((a) => state.activities[a.id]).length;
  if (here) out.push(item('activities-at', `Activities here (${here})`, { v: id }));
  out.push(item('link-chat', 'Link in chat', { v: id }, '', 'aside'));
  out.push(item('focus-node', 'Centre camera', { v: id }, '', 'aside'));
  return out;
}

function spaceItems(state: GameState, ui: UiState, point: Point): string[] {
  const out: string[] = [];
  const movers = selectedMovers(state, ui);
  const at = { x: point.x, y: point.y, z: point.z };
  const fleet = selectedFleet(state, ui);
  if (movers.length) {
    const slowest = Math.max(...movers.map((s) => travelSeconds(s, shipPoint(s, state.time), point)));
    out.push(
      fleet
        ? item('fleet-move-point', `Move ${fleet.fleet.name} here`, { ...at, fleet: fleet.id }, `${movers.length} ${movers.length === 1 ? 'ship' : 'ships'}, ${duration(slowest)}`, 'go')
        : item('move-point', movers.length > 1 ? `Send ${movers.length} ships here` : 'Move here', at, duration(slowest), 'go'),
    );
    if (movers.some((s) => s.job.kind === 'travelling')) out.push(item('queue-point', 'Add to course', at, 'After the current leg · Shift-tap'));
  }
  out.push(item('bookmark-add', 'Bookmark this spot', at, 'Find it again with G', 'aside'));
  out.push(item('focus-point', 'Centre camera here', at, '', 'aside'));
  return out;
}

export function renderContext(host: Host, ui: UiState): string {
  const ctx = ui.ctx;
  if (!ctx) return '';
  const state = host.state();
  const t = ctx.target;
  let title = '';
  let sub = '';
  let items: string[] = [];

  if (t.kind === 'ship') {
    const ship = state.ships.find((s) => s.id === t.id);
    if (!ship) return '';
    title = ship.name;
    sub = `${HULL_BY_ID[ship.hull]?.className ?? ''} · ${shipStatus(state, ship).text}`;
    items = shipItems(state, ui, ship);
  } else if (t.kind === 'node') {
    const def = NODE_BY_ID[t.id];
    if (!def || !state.nodes[t.id]?.discovered) return '';
    title = def.name;
    const force = hostileAt(state, t.id);
    sub = force
      ? `${force.incursion ? 'Incursion: ' : ''}${force.name}, strength ${force.strength}${force.incursion && force.until ? `, leaves in ${duration(force.until - state.time)}` : ''}`
      : def.kind.charAt(0).toUpperCase() + def.kind.slice(1);
    items = nodeItems(state, ui, t.id);
  } else if (t.kind === 'space') {
    title = 'Open space';
    const from = state.ships.find((s) => s.id === ui.selectedShip);
    sub = from ? `${pointDistance(shipPoint(from, state.time), t.point)} units from ${from.name}` : 'Select a ship first to give it orders';
    items = spaceItems(state, ui, t.point);
  } else {
    return '';
  }

  // The radial menu (Homeworld): up to eight orders on a ring around the
  // thing that was held, the rest in a short list beside it.
  const ring = items.slice(0, 8);
  const more = items.slice(8);
  const step = 360 / Math.max(ring.length, 1);
  const placed = ring
    .map((html, i) => html.replace('<button class="ctx-item', `<button style="--a:${Math.round(-90 + i * step)}deg" class="ctx-item ring`))
    .join('');
  return `<div class="ctx-radial" role="menu" aria-label="${esc(title)}">
    <div class="ctx-hub" aria-hidden="true"></div>
    ${placed}
    <div class="ctx-title"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}<button class="ctx-close" data-act="close-ctx" aria-label="Close">×</button></div>
    ${more.length ? `<div class="ctx-more">${more.join('')}</div>` : ''}
  </div>`;
}
