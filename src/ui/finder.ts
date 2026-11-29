/**
 * The finder: one box that searches everything you might want to go to
 * (places, ships, bookmarks, screens) and puts its main verb on every row,
 * which is what Elite's players asked for when list entries could not plot a
 * route. Bookmarks are named points in open space, kept on this device.
 */
import { NODES } from '../content';
import type { Point } from '../sim/types';
import { SCREENS } from './drawers';
import { esc } from './format';
import { icon } from './icons';
import { shipStatus } from './panels';
import type { Host, UiState } from './state';

export interface Bookmark {
  id: number;
  name: string;
  point: Point;
}

interface Hit {
  kind: 'place' | 'ship' | 'bookmark' | 'screen';
  label: string;
  sub: string;
  icon: string;
  go: { act: string; v: string; attrs?: Record<string, string | number> };
  send?: { act: string; v: string; attrs?: Record<string, string | number> };
  score: number;
}

function score(q: string, text: string): number {
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 3;
  if (t.split(/[\s'-]+/).some((w) => w.startsWith(q))) return 2;
  return t.includes(q) ? 1 : 0;
}

export function finderHits(host: Host, ui: UiState): Hit[] {
  const state = host.state();
  const q = ui.finder.query.trim().toLowerCase();
  const hits: Hit[] = [];
  for (const n of NODES) {
    if (!state.nodes[n.id]?.discovered) continue;
    const sc = score(q, n.name);
    if (sc) {
      hits.push({
        kind: 'place',
        label: n.name,
        sub: n.kind,
        icon: 'target',
        go: { act: 'focus-node', v: n.id },
        send: { act: 'go', v: n.id },
        score: sc + 0.3,
      });
    }
  }
  for (const s of state.ships) {
    const sc = score(q, s.name);
    if (sc) hits.push({ kind: 'ship', label: s.name, sub: shipStatus(state, s).text, icon: 'fleet', go: { act: 'need-ship', v: String(s.id) }, score: sc + 0.2 });
  }
  for (const b of ui.bookmarks) {
    const sc = score(q, b.name);
    if (sc) {
      const at = { x: b.point.x, y: b.point.y, z: b.point.z };
      hits.push({
        kind: 'bookmark',
        label: b.name,
        sub: 'bookmark',
        icon: 'flag',
        go: { act: 'focus-point', v: '', attrs: at },
        send: { act: 'move-point', v: '', attrs: at },
        score: sc + 0.25,
      });
    }
  }
  for (const sc of SCREENS) {
    const s = score(q, sc.title);
    if (s && q) hits.push({ kind: 'screen', label: sc.title, sub: `screen · ${sc.key}`, icon: sc.id, go: { act: 'drawer', v: sc.id }, score: s });
  }
  return hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, 12);
}

const attrs = (a?: Record<string, string | number>): string =>
  a ? Object.entries(a).map(([k, v]) => ` data-${k}="${esc(String(v))}"`).join('') : '';

export function renderFinder(host: Host, ui: UiState): string {
  if (!ui.finder.open) return '';
  const hits = finderHits(host, ui);
  const sel = Math.min(ui.finder.index, Math.max(0, hits.length - 1));
  const movers = ui.selectedShip !== null;
  const rows = hits.length
    ? hits
        .map(
          (h, i) => `<li class="find-row${i === sel ? ' on' : ''}">
            <button class="find-go" data-act="finder-go" data-goact="${h.go.act}" data-v="${esc(h.go.v)}"${attrs(h.go.attrs)}>${icon(h.icon, 16)}<span><b>${esc(h.label)}</b><small>${esc(h.sub)}</small></span></button>
            ${h.send && movers ? `<button class="small find-send" data-act="finder-go" data-goact="${h.send.act}" data-v="${esc(h.send.v)}"${attrs(h.send.attrs)}>Send selection</button>` : ''}
            ${h.kind === 'bookmark' ? `<button class="link find-del" data-act="bookmark-delete" data-v="${esc(h.label)}" aria-label="Delete bookmark">${icon('close', 12)}</button>` : ''}
          </li>`,
        )
        .join('')
    : `<li class="find-empty">Nothing matches “${esc(ui.finder.query)}”.</li>`;
  return `<div class="finder" role="dialog" aria-label="Find">
    <div class="find-head">${icon('scan', 18)}<input id="finder-input" type="search" data-field="finderQuery" placeholder="Find a place, ship, bookmark or screen" value="${esc(ui.finder.query)}" autocomplete="off" aria-label="Find" />
      <button class="link" data-act="finder-close" aria-label="Close">${icon('close', 14)}<kbd>Esc</kbd></button></div>
    <ul class="find-list">${rows}</ul>
    <p class="fine find-foot">↑ ↓ to choose · Enter to fly the camera there${movers ? ' · Shift+Enter to send the selection' : ''} · hold open space on the map to bookmark it</p>
  </div>`;
}
