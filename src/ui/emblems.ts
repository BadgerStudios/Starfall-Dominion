/**
 * Player emblems, as inline SVG. The twelve ids live in `src/content/profiles.ts`
 * (the server checks membership, the client owns the artwork). Same 24-unit
 * grid, 1.6 stroke and round joins as `icons.ts`, so an emblem sits beside an
 * interface icon without looking borrowed.
 */
import { EMBLEMS, type EmblemId } from '../content/profiles';

const GLYPHS: Record<EmblemId, string> = {
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13"/><path d="M8.5 10h7"/><path d="M4.5 14a7.5 7.5 0 0015 0"/><path d="M4.5 14l2-1.5M19.5 14l-2-1.5"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M14.6 9.4l-1.6 4.4-4.4 1.6 1.6-4.4z" fill="currentColor"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2"/>',
  ledger: '<path d="M5 4.5h11.5a2.5 2.5 0 012.5 2.5v12.5H7.5A2.5 2.5 0 015 17z"/><path d="M5 17a2.5 2.5 0 012.5-2.5H19"/><path d="M9 8.5h6M9 11.5h4"/>',
  lantern: '<path d="M9 4.5h6"/><path d="M12 4.5v2"/><path d="M8.5 6.5h7l1 2.5v6.5l-1 2.5h-7l-1-2.5V9z"/><path d="M8.5 18v2h7v-2"/><path d="M12 10.5v3.5" stroke-width="2.4"/>',
  sextant: '<path d="M4.5 18.5a9 9 0 0115 0"/><path d="M12 18.5V6"/><path d="M12 6l6.5 12.5"/><circle cx="12" cy="5.5" r="1.3" fill="currentColor"/><path d="M7 17l1.2-1.8M10 15.5l.6-1.6"/>',
  keel: '<path d="M4 9.5c2.5 6 5.5 9 8 10 2.5-1 5.5-4 8-10"/><path d="M4 9.5h16"/><path d="M12 19.5V6"/><path d="M12 6l4-2.5"/>',
  beacon: '<path d="M12 3.5v4"/><path d="M8.5 7.5h7l2 12.5h-11z"/><path d="M9.5 12h5M9 16h6"/><path d="M4.5 10l2 1M19.5 10l-2 1"/>',
  helix: '<path d="M8 3.5c0 5.7 8 5.7 8 11.3S8 17.6 8 20.5"/><path d="M16 3.5c0 5.7-8 5.7-8 11.3S16 17.6 16 20.5"/><path d="M9.5 7.5h5M9.5 16.5h5"/>',
  quill: '<path d="M19.5 4.5c-6 0-10.5 3.5-12.5 10l-2.5 5"/><path d="M19.5 4.5c0 6-3.5 10.5-10 12.5"/><path d="M8.5 13.5l5-5"/><path d="M4.5 19.5h6"/>',
  prow: '<path d="M12 3.5l5 7.5v6l-5 3.5-5-3.5v-6z"/><path d="M12 3.5v17"/><path d="M7 11h10"/>',
  orbit: '<circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-28 12 12)"/><circle cx="18.5" cy="7.3" r="1.2" fill="currentColor"/>',
  ember: '<path d="M12 3.5c3.4 4.2 5.5 7 5.5 10a5.5 5.5 0 01-11 0c0-3 2.1-5.8 5.5-10z"/><path d="M12 11c1.5 1.8 2.3 3 2.3 4.2a2.3 2.3 0 01-4.6 0c0-1.2.8-2.4 2.3-4.2z" fill="currentColor"/>',
};

export const EMBLEM_NAMES: Record<EmblemId, string> = {
  anchor: 'Anchor',
  compass: 'Compass',
  ledger: 'Ledger',
  lantern: 'Lantern',
  sextant: 'Sextant',
  keel: 'Keel',
  beacon: 'Beacon',
  helix: 'Helix',
  quill: 'Quill',
  prow: 'Prow',
  orbit: 'Orbit',
  ember: 'Ember',
};

export function isEmblem(id: string): id is EmblemId {
  return (EMBLEMS as readonly string[]).includes(id);
}

/** An emblem glyph; unknown ids fall back to the anchor so a row never shows a hole. */
export function emblemGlyph(id: string, size = 20): string {
  const body = isEmblem(id) ? GLYPHS[id] : GLYPHS.anchor;
  return `<svg class="icon emblem-glyph" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function emblemName(id: string): string {
  return isEmblem(id) ? EMBLEM_NAMES[id] : EMBLEM_NAMES.anchor;
}
