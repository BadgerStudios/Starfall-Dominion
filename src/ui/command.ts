/**
 * The command arc: a curved console along the bottom of the map (round 3,
 * Lattice), carrying the selected ship's main orders as big buttons on the
 * curve. The Next plaque sits on its crest. The orders are the same ones the
 * radial menu offers, so both always agree.
 */
import { HULL_BY_ID, NODE_BY_ID } from '../content';
import { holdUsed, nodeYieldResource, shipStats } from '../sim/rules';
import { item, shipItems } from './context';
import { esc } from './format';
import { shipStatus } from './panels';
import type { Host, UiState } from './state';

/** Orders that belong in a menu, not on the console. */
const SKIP = new Set(['select-ship', 'group-toggle', 'fleet-remove', 'link-chat', 'focus-node', 'plan', 'activities-at']);

/** Which orders lead the console: the things a commander actually does. */
const RANK = ['engage', 'set-run', 'mine', 'survey', 'goal-survey', 'unload', 'repair', 'go', 'stop', 'clear-run', 'recall', 'open-refit', 'fleet-pick'];
const rank = (html: string): number => {
  const act = /data-act="([^"]+)"/.exec(html)?.[1] ?? '';
  const i = RANK.indexOf(act);
  return i < 0 ? RANK.length : i;
};

export function renderCommand(host: Host, ui: UiState): string {
  if (ui.title) return '';
  const state = host.state();
  const ship = state.ships.find((s) => s.id === ui.selectedShip);
  let orders: string[] = [];
  if (ship) {
    orders = shipItems(state, ui, ship).filter((html) => !SKIP.has(/data-act="([^"]+)"/.exec(html)?.[1] ?? ''));
    const has = (act: string): boolean => orders.some((h) => h.includes(`data-act="${act}"`));
    // A miner with no standing order gets a one-tap mining run to the nearest charted site with ore.
    if (shipStats(ship).mining > 0 && !ship.run && !has('set-run')) {
      const here = state.station.node;
      const site = Object.keys(state.nodes)
        .filter((id) => state.nodes[id]?.discovered && id !== here && nodeYieldResource(state, id) && !state.hostiles[id])
        .map((id) => ({ id, d: Math.hypot((NODE_BY_ID[id]?.x ?? 0) - (NODE_BY_ID[ship.node]?.x ?? 0), (NODE_BY_ID[id]?.z ?? 0) - (NODE_BY_ID[ship.node]?.z ?? 0)) }))
        .sort((a, b) => a.d - b.d)[0];
      if (site) orders.push(item('set-run', 'Mining run', { v: site.id, s: ship.id }, `Mine ${NODE_BY_ID[site.id]?.name ?? ''} on repeat`, 'go'));
    }
    // A ship that can scan and has a site to read gets a one-tap survey.
    if (shipStats(ship).scan >= 50 && !has('survey') && Object.keys(state.nodes).some((id) => state.nodes[id]?.discovered && !state.nodes[id]?.surveyed && NODE_BY_ID[id]?.surveyable)) {
      orders.push(item('goal-survey', 'Survey', {}, 'Send it to the nearest unsurveyed site'));
    }
    if (holdUsed(ship) > 0 && ship.node !== state.station.node && !has('go')) {
      orders.push(item('go', 'Unload home', { v: state.station.node, s: ship.id }, 'Fly to Tallow to unload'));
    }
    orders = orders.sort((a, b) => rank(a) - rank(b)).slice(0, 7);
  }
  const n = orders.length;
  const buttons = orders
    .map((html, i) => {
      // Lift each button onto the curve: the middle ones sit highest.
      const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      const lift = Math.round((1 - t * t) * 16);
      return html.replace('<button class="ctx-item', `<button style="--lift:${lift}px" class="ctx-item arc-btn`);
    })
    .join('');
  const who = ship
    ? `<div class="arc-who"><b>${esc(ship.name)}</b><span>${esc(HULL_BY_ID[ship.hull]?.className ?? '')} · ${esc(shipStatus(state, ship).text)}${ui.group.length ? ` · +${ui.group.length} in group` : ''}</span></div>`
    : `<div class="arc-who quiet"><span>Select a ship to command it · tap the map to send it · hold anything for every order</span></div>`;
  return `<svg class="arc-shape" viewBox="0 0 900 132" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="arcFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(20,18,13,0.88)"/><stop offset="1" stop-color="rgba(6,6,5,0.97)"/></linearGradient>
      <linearGradient id="arcEdge" x1="0" x2="1"><stop offset="0" stop-color="#7d5a24" stop-opacity="0"/><stop offset="0.2" stop-color="#a07a38"/><stop offset="0.5" stop-color="#fbe5ae"/><stop offset="0.8" stop-color="#a07a38"/><stop offset="1" stop-color="#7d5a24" stop-opacity="0"/></linearGradient></defs>
      <path d="M0 132 Q 450 0 900 132 Z" fill="url(#arcFill)"/>
      <path d="M0 132 Q 450 0 900 132" fill="none" stroke="url(#arcEdge)" stroke-width="1.6"/>
      <path d="M40 132 Q 450 20 860 132" fill="none" stroke="rgba(115,224,240,0.22)" stroke-width="1"/>
    </svg>
    ${who}
    <div class="arc-orders" role="toolbar" aria-label="Orders">${buttons}</div>`;
}
