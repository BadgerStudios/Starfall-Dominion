/**
 * Interface scale. The panels, screens and dialogs are laid out in CSS pixels
 * for a 1920×1080 window; on larger or denser screens they are zoomed as a
 * whole so they keep the same physical size, and on small laptops they shrink
 * a little to leave room for the map. The 3D view is never zoomed: it always
 * renders at the window's own resolution.
 *
 * The result is the CSS variable `--ui-zoom`, used by `zoom:` on the panel
 * regions and by `calc()` on the few things that must stay in map space
 * (labels, the hold ring, the hold menu).
 */

export type UiSize = 'smaller' | 'auto' | 'larger';

const KEY = 'starfall-dominion.uiscale';
const FACTOR: Record<UiSize, number> = { smaller: 0.85, auto: 1, larger: 1.2 };

let size: UiSize = 'auto';
try {
  const stored = window.localStorage.getItem(KEY);
  if (stored === 'smaller' || stored === 'auto' || stored === 'larger') size = stored;
} catch {
  size = 'auto';
}

/** The zoom the window would get with the Auto setting. */
export function autoZoom(width = window.innerWidth, height = window.innerHeight): number {
  // Phones use their own layout at 1×; the media queries do the work there.
  if (width < 900) return 1;
  // Small laptops: shrink a little, never below 0.9.
  if (width < 1500) return Math.max(0.9, Math.min(1, width / 1500));
  // Large screens: grow with the window, by its tighter side, up to 2.25×.
  return Math.min(2.25, Math.max(1, Math.min(width / 1920, height / 1000)));
}

export function uiSize(): UiSize {
  return size;
}

export function setUiSize(next: UiSize): void {
  size = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    /* preference will not persist */
  }
  applyScale();
}

/** The zoom in effect right now. */
export function currentZoom(): number {
  return Math.round(autoZoom() * FACTOR[size] * 100) / 100;
}

/** Write `--ui-zoom` for the current window and setting. Call on resize. */
export function applyScale(): void {
  document.documentElement.style.setProperty('--ui-zoom', String(currentZoom()));
}
