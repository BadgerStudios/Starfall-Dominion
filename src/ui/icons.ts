/**
 * Interface icons, as inline SVG. One 24-unit grid, 1.6 stroke, round joins.
 * Drawn for this game rather than taken from a set, so they share the same
 * proportions as the map reticles and emblems.
 */

const PATHS: Record<string, string> = {
  contracts:
    '<path d="M6 3.5h9l3.5 3.5v13.5h-12.5z"/><path d="M14.5 3.5v4h4"/><path d="M9 11h6M9 14h6"/><circle cx="10" cy="17.6" r="1.4"/>',
  activities:
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/><circle cx="15.5" cy="8.5" r="0.9" fill="currentColor"/>',
  station:
    '<ellipse cx="12" cy="12.5" rx="9" ry="3.6"/><path d="M12 4v17"/><rect x="10.3" y="6.5" width="3.4" height="11" rx="1.2"/>',
  shipyard:
    '<path d="M12 2.8l3.4 7.4v6.6l-3.4 2-3.4-2v-6.6z"/><path d="M8.6 12.5l-4 3.2v3l4-1.6M15.4 12.5l4 3.2v3l-4-1.6"/><path d="M12 9.5v4"/>',
  refit:
    '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/><path d="M13 7.5h3.5a3.5 3.5 0 013.5 3.5M11 16.5H7.5A3.5 3.5 0 014 13"/>',
  ledger:
    '<path d="M5 4.5h11.5a2.5 2.5 0 012.5 2.5v12.5H7.5A2.5 2.5 0 015 17z"/><path d="M5 17a2.5 2.5 0 012.5-2.5H19"/><path d="M9 8h6M9 11h4"/>',
  shelf:
    '<circle cx="9" cy="8.5" r="3.2"/><circle cx="16.5" cy="9.5" r="2.5"/><path d="M3.5 19.5c0-3.4 2.5-5.8 5.5-5.8s5.5 2.4 5.5 5.8"/><path d="M15 15c2.8 0 5 1.9 5 4.5"/>',
  fleet:
    '<path d="M12 3.5l2.6 5.5v5l-2.6 1.6-2.6-1.6v-5z"/><path d="M5.5 10l2 4v3.5l-2 1.2-2-1.2V14z"/><path d="M18.5 10l2 4v3.5l-2 1.2-2-1.2V14z"/><path d="M9.4 12.5L7.5 14M14.6 12.5l1.9 1.5"/>',
  minimize: '<path d="M6 12h12"/>',
  run: '<path d="M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  map: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
  overview:
    '<rect x="3.5" y="4" width="7" height="7" rx="1"/><rect x="13.5" y="4" width="7" height="4" rx="1"/><rect x="13.5" y="11" width="7" height="9" rx="1"/><rect x="3.5" y="14" width="7" height="6" rx="1"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  caret: '<path d="M7 10l5 5 5-5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4.5h11l-2.5 3.5 2.5 3.5H6z" fill="currentColor"/>',
  'chev-right': '<path d="M9 6l6 6-6 6"/>',
  'chev-down': '<path d="M6 9l6 6 6-6"/>',
  menu: '<path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h12M20 17h0"/><circle cx="16" cy="7" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="18" cy="17" r="1.8"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="2.4"/>',
  play: '<path d="M8 5.5l10 6.5-10 6.5z" fill="currentColor"/>',
  fast: '<path d="M4.5 6l7 6-7 6zM12.5 6l7 6-7 6z" fill="currentColor"/>',
  faster: '<path d="M3 6.5l5.5 5.5L3 17.5zM9.5 6.5L15 12l-5.5 5.5zM16 6.5l5.5 5.5-5.5 5.5z" fill="currentColor"/>',
  credits: '<circle cx="12" cy="12" r="8"/><path d="M9 9.5h6M9 14.5h6M12 7v10"/>',
  alloy: '<path d="M6 9l2.5-4h7L18 9z"/><path d="M3.5 19l2.5-10h12l2.5 10z"/>',
  silicate: '<path d="M12 3l6 7-6 11-6-11z"/><path d="M6 10h12M12 3v18"/>',
  volatile: '<path d="M12 3.5c3.4 4.2 5.5 7 5.5 10a5.5 5.5 0 01-11 0c0-3 2.1-5.8 5.5-10z"/><path d="M9.5 14a2.5 2.5 0 002.5 2.5"/>',
  power: '<path d="M13.5 3L6 13.5h5l-1 7.5L18 10.5h-5z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z"/><path d="M8 9h8M8 12.5h5"/>',
  hull: '<path d="M12 3c4 5 5 9 5 13l-5 5-5-5c0-4 1-8 5-13z"/>',
  shield: '<path d="M12 3l7.5 3v6c0 4.5-3 7.5-7.5 9-4.5-1.5-7.5-4.5-7.5-9V6z"/>',
  speed: '<path d="M4 16a8 8 0 0116 0"/><path d="M12 16l4.5-6"/>',
  firepower: '<circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
  cargo: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  mining: '<path d="M5 19L15 9"/><path d="M11 5c4 0 8 3 8 8-2-3-5-4-8-4z"/>',
  scan: '<path d="M4 18a12 12 0 0116 0"/><path d="M7.5 15a7 7 0 019 0"/><circle cx="12" cy="18" r="1.3" fill="currentColor"/>',
};

export function icon(name: string, size = 20): string {
  const body = PATHS[name] ?? PATHS['hull'] ?? '';
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** The ✕ every panel, menu and dialog carries in its top right corner. */
export function closeButton(act: string, label: string, v = '', extra = ''): string {
  return `<button class="x-close${extra ? ` ${extra}` : ''}" data-act="${act}"${v ? ` data-v="${v}"` : ''} aria-label="${label}" title="${label} (Esc)">${icon('close', 16)}</button>`;
}
