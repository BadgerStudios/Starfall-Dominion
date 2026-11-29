/**
 * The radar: the whole Shelf at a glance in the top right corner, from the
 * rules' own coordinates (not the 3D view), so it is cheap and always right.
 * Places are dots you can tap to bring the camera there; your ships are cyan,
 * the selection brass, hostile sites ember. Lattice's tactical half of the
 * Brass & Glass design.
 */
import { NODES } from '../content';
import { SPACE_RADIUS, shipPoint } from '../sim/rules';
import { esc } from './format';
import { icon } from './icons';
import type { Host, UiState } from './state';

const SIZE = 172;
const R = SIZE / 2 - 8;

export function renderRadar(host: Host, ui: UiState): string {
  if (ui.title) return '';
  const state = host.state();
  const scale = R / SPACE_RADIUS;
  const at = (x: number, z: number): [number, number] => [SIZE / 2 + x * scale, SIZE / 2 + z * scale];
  const places = NODES.filter((n) => state.nodes[n.id]?.discovered)
    .map((n) => {
      const [x, y] = at(n.x, n.z);
      const hostile = Boolean(state.hostiles[n.id]);
      const home = n.id === state.station.node;
      const cls = home ? 'home' : hostile ? 'hostile' : n.kind === 'belt' || n.kind === 'orbit' ? 'yield' : 'site';
      return `<button class="radar-node ${cls}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px" data-act="focus-node" data-v="${esc(n.id)}" title="${esc(n.name)}" aria-label="${esc(n.name)}"></button>`;
    })
    .join('');
  const ships = state.ships
    .map((s) => {
      const p = shipPoint(s, state.time);
      const [x, y] = at(p.x, p.z);
      const sel = s.id === ui.selectedShip || ui.group.includes(s.id);
      return `<i class="radar-ship${sel ? ' sel' : ''}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px" title="${esc(s.name)}"></i>`;
    })
    .join('');
  return `<div class="radar-disc" role="group" aria-label="System radar: tap a place to fly the camera there">
      <svg class="radar-grid" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">
        <circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R}" />
        <circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${(R * 2) / 3}" />
        <circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${R / 3}" />
        <path d="M${SIZE / 2} 8 V${SIZE - 8} M8 ${SIZE / 2} H${SIZE - 8}" />
      </svg>
      <div class="radar-sweep" aria-hidden="true"></div>
      ${places}${ships}
      <span class="radar-label">Vantor Shelf</span>
    </div>
    ${lensBar(host)}`;
}

/** Find and the map overlays, as a strip under the radar: the map tools in one place. */
function lensBar(host: Host): string {
  const lens = host.lenses();
  const btn = (k: 'yields' | 'danger' | 'routes' | 'players', label: string, ic: string, why: string): string =>
    `<button class="lens${lens[k] ? ' on' : ''}" data-act="lens" data-v="${k}" aria-pressed="${lens[k]}" title="${why}" aria-label="${label}">${icon(ic, 15)}</button>`;
  return `<div class="lens-bar radar-tools" role="group" aria-label="Map tools">
    <button class="lens" data-act="finder-open" title="Find a place, ship, bookmark or screen (G)" aria-label="Find">${icon('scan', 15)}</button>
    ${btn('yields', 'Yields', 'mining', 'Yields: what each site holds and how many ships mine it')}
    ${btn('danger', 'Danger', 'firepower', 'Danger: hostile strength and doctrine; quiet sites fade')}
    ${btn('routes', 'Routes', 'speed', 'Routes: course lines of every ship under way')}
    ${host.online().signedIn ? btn('players', 'Players', 'shelf', "Players: other players' fleets") : ''}
  </div>`;
}
