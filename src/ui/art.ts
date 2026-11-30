import { MISSION_BY_ID, SCENE_BY_ID } from '../content';
import { esc } from './format';

/**
 * Painted and rendered art served from `public/art`. Every image is shown as
 * a CSS background layered over a fallback (a gradient, the drawn portrait,
 * the in-engine thumbnail). A background that fails to load paints nothing,
 * so a missing file never shows a broken-image icon.
 *
 * Each picture exists twice: `<id>.webp` at 4K and `<id>-1080.webp` at
 * 1920 wide (1024 for portraits). Ultra quality, or a screen of 2400 device
 * pixels or more, gets the 4K copy.
 */

export type ArtGroup = 'title' | 'portraits' | 'locations' | 'facilities' | 'hostiles' | 'backdrops' | 'endings' | 'ships' | 'species' | 'species-ships';

let full = false;
/** `group/id` of every picture that exists, from `art/index.json`. */
let available = new Set<string>();

/** Read the list of pictures this build ships with. Missing list: no art, all fallbacks. */
export async function loadArtIndex(): Promise<void> {
  try {
    const res = await fetch('./art/index.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const list = (await res.json()) as unknown;
    if (Array.isArray(list)) available = new Set(list.filter((x): x is string => typeof x === 'string'));
  } catch {
    /* offline single-file build: fallbacks everywhere */
  }
}

export function hasArt(group: ArtGroup, id: string): boolean {
  return available.has(`${group}/${id}`);
}

/** Called when the graphics setting changes. */
export function setArtQuality(quality: 'performance' | 'high' | 'ultra'): void {
  full = quality === 'ultra';
}

/** Screens wide enough, in device pixels, to show the 4K copies at a gain. */
function wantsFull(): boolean {
  // The app shells ship only the 1080 copies.
  if ('Capacitor' in window) return false;
  return full || window.innerWidth * (window.devicePixelRatio || 1) >= 2400;
}

export function artUrl(group: ArtGroup, id: string): string {
  const safe = id.replace(/[^a-z0-9_-]/gi, '-');
  return `./art/${group}/${safe}${wantsFull() ? '' : '-1080'}.webp`;
}

/** Inline style that hands a picture to CSS as `--art`. */
export function artStyle(group: ArtGroup, id: string, extra = ''): string {
  return `style="--art:url('${esc(artUrl(group, id))}');${extra}"`;
}

/** A decorative picture layer styled by the caller's class, or nothing if the picture is not in this build. */
export function artLayer(group: ArtGroup, id: string, cls = ''): string {
  return hasArt(group, id) ? `<div class="art ${cls}" ${artStyle(group, id)} aria-hidden="true"></div>` : '';
}

/** Who gives a contract: the first speaker of its briefing scene. */
export function missionGiver(missionId: string): string | null {
  return SCENE_BY_ID[`${missionId}:brief`]?.lines[0]?.who ?? null;
}

/** Where a contract takes place: the first location any objective names. */
export function missionPlace(missionId: string): string {
  const def = MISSION_BY_ID[missionId];
  for (const obj of def?.objectives ?? []) {
    if ('node' in obj && typeof obj.node === 'string') return obj.node;
  }
  return def?.spawns?.[0]?.node ?? 'tallow';
}

/** The painted portrait, or the drawn one where there is no painting. */
export function portraitLayer(id: string, fallbackSvg: string, cls = ''): string {
  return `<div class="portrait-frame ${cls}" data-key="pf-${esc(id)}">${hasArt('portraits', id) ? artLayer('portraits', id, 'portrait-paint') : fallbackSvg}</div>`;
}

/** The Blender render of a hull, or the in-engine thumbnail where there is none. */
export function shipLayer(hullId: string, thumb: string, cls = ''): string {
  const inner = hasArt('ships', hullId)
    ? artLayer('ships', hullId, 'ship-render')
    : thumb
      ? `<img class="ship-thumb" src="${thumb}" alt="" />`
      : '';
  return `<div class="ship-art ${cls}">${inner}</div>`;
}
