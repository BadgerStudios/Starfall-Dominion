/**
 * Overview → Peoples: the thirty-one peoples of the Shelf. A people is
 * recorded once one of your ships (or Tallow itself) has seen their ships
 * close by; until then the entry is a rumour. Sightings live on this device
 * (`starfall.peoples`), since the traffic is the same for everyone.
 */
import { NODE_BY_ID } from '../content';
import { SPECIES } from '../content/species';
import { artLayer } from './art';
import { esc } from './format';
import type { Host } from './state';

const STANCE: Record<string, string> = { friendly: 'Friendly', neutral: 'Keeps to itself', wary: 'Wary', hostile: 'Hostile' };
const KIND: Record<string, string> = { alien: 'Alien', 'post-human': 'Post-human', machine: 'Machine', collective: 'Collective', 'void-born': 'Void-born' };
const ROLE: Record<string, string> = { trader: 'Traders', pilgrim: 'Pilgrims', scavenger: 'Scavengers', scholar: 'Scholars', hunter: 'Hunters', hermit: 'Hermits', courier: 'Couriers', miner: 'Miners', warden: 'Wardens' };

const place = (id: string): string => NODE_BY_ID[id]?.name ?? id;

export function peoplesTab(host: Host, focus: string): string {
  const { seen, where } = host.peoples();
  const count = SPECIES.filter((s) => seen.has(s.id)).length;
  const cards = SPECIES.map((s) => {
    const known = seen.has(s.id);
    const now = [...new Set(where[s.id] ?? [])].map(place);
    if (!known) {
      return `<article class="people unknown" data-key="people-${s.id}">
        <div class="people-art"><div class="people-unknown">?</div></div>
        <div class="people-body"><small>Not yet sighted</small><h3>Unknown ${esc(s.ship.grammar === 'swarm' ? 'swarm' : 'ships')}</h3>
          <p class="blurb">Crews report ${esc(s.ship.brief.split(',')[0]?.toLowerCase() ?? 'strange ships')} near ${esc(place(s.haunts[0] ?? 'tallow'))}. Take a ship there to see for yourself.</p>
          <div class="row-acts"><button class="small" data-act="focus-node" data-v="${esc(s.haunts[0] ?? 'tallow')}">Show ${esc(place(s.haunts[0] ?? 'tallow'))}</button></div></div>
      </article>`;
    }
    return `<article class="people stance-${s.stance}${focus === s.id ? ' on' : ''}" data-key="people-${s.id}" id="people-${s.id}">
      <div class="people-art">${artLayer('species', s.id, 'people-portrait')}${artLayer('species-ships', s.id, 'people-ship')}</div>
      <div class="people-body"><small>${esc(KIND[s.kind] ?? s.kind)} · ${esc(ROLE[s.role] ?? s.role)} · <span class="stance">${esc(STANCE[s.stance] ?? s.stance)}</span></small>
        <h3>${esc(s.name)}</h3>
        <p class="blurb">${esc(s.blurb)}</p>
        <p class="fine">Their ships: <b>${esc(s.ship.name)}</b>. Seen around ${s.haunts.map((h) => esc(place(h))).join(', ')}.</p>
        ${now.length ? `<p class="fine now">Now at ${now.map(esc).join(', ')}.</p>` : '<p class="fine">None in a haunt right now: under way somewhere.</p>'}
        <div class="row-acts">${(where[s.id] ?? [])[0] ? `<button class="small" data-act="focus-node" data-v="${esc((where[s.id] ?? [])[0] ?? '')}">Show where they are</button>` : ''}</div>
      </div>
    </article>`;
  }).join('');
  return `<p class="lede">${count} of ${SPECIES.length} peoples recorded. When their ships pass a place where you have a ship (or Tallow itself), they go in the record. Tap a passing ship's name on the map to open its entry.</p>
    <div class="peoples">${cards}</div>`;
}
