import type { CharacterDef } from '../content/types';

/**
 * Character portraits and faction emblems, generated as inline SVG.
 *
 * Everything here is drawn from parameters in code, so there are no image
 * files to load or license and the whole game still ships as one document.
 * The style is deliberately flat and graphic: a lit bust against a faction
 * panel, readable at 96 pixels.
 */

type Hair = 'bun' | 'crop' | 'parted' | 'bob' | 'undercut' | 'frosted';

interface Look {
  skin: string;
  shade: string;
  hair: string;
  hairStyle: Hair;
  suit: string;
  trim: string;
  panel: [string, string];
  brow: number;
  /** Extra marks: scar, frost, glasses. */
  mark?: 'scar' | 'frost' | 'lenses' | 'headset';
  older?: boolean;
}

const LOOKS: Record<string, Look> = {
  quill: {
    skin: '#b98562', shade: '#8f6046', hair: '#c9c7c1', hairStyle: 'bun',
    suit: '#5b5a55', trim: '#efe9dc', panel: ['#3a3c40', '#1b1d20'], brow: 1, older: true, mark: 'lenses',
  },
  wren: {
    skin: '#7a5238', shade: '#5a3a26', hair: '#17181b', hairStyle: 'crop',
    suit: '#27464d', trim: '#7fe3f2', panel: ['#1f3a40', '#101c20'], brow: -1, mark: 'headset',
  },
  solvang: {
    skin: '#e3c1a4', shade: '#b89478', hair: '#6d5a3e', hairStyle: 'parted',
    suit: '#2f4a38', trim: '#a9d3a4', panel: ['#2c4634', '#131f18'], brow: 0,
  },
  marrin: {
    skin: '#ead7c6', shade: '#bfa894', hair: '#1c1a1d', hairStyle: 'bob',
    suit: '#2a2622', trim: '#c7a45a', panel: ['#4a3d22', '#1c170d'], brow: 2,
  },
  brine: {
    skin: '#c99872', shade: '#9a6f50', hair: '#8a2f22', hairStyle: 'undercut',
    suit: '#4a2f28', trim: '#ee7b62', panel: ['#4a251c', '#1d0f0b'], brow: 1, mark: 'scar',
  },
  karr: {
    skin: '#a9795a', shade: '#7e563e', hair: '#3a2c22', hairStyle: 'frosted',
    suit: '#6f7f8c', trim: '#dfeaf2', panel: ['#3c4a56', '#161c22'], brow: 0, mark: 'frost', older: true,
  },
};

function hair(look: Look): string {
  const c = look.hair;
  switch (look.hairStyle) {
    case 'bun':
      return `<circle cx="60" cy="30" r="10" fill="${c}"/>
        <path d="M36 62 C34 40 46 32 60 32 C74 32 86 40 84 62 C80 50 72 44 60 44 C48 44 40 50 36 62Z" fill="${c}"/>`;
    case 'crop':
      return `<path d="M36 60 C33 38 46 31 60 31 C74 31 87 38 84 60 C81 48 74 41 60 41 C46 41 39 48 36 60Z" fill="${c}"/>`;
    case 'parted':
      return `<path d="M35 62 C32 36 48 30 62 31 C78 32 88 42 85 62 C82 50 76 42 50 42 C42 44 38 52 35 62Z" fill="${c}"/>
        <path d="M50 42 C56 36 68 34 78 40" stroke="#00000033" stroke-width="1.5" fill="none"/>`;
    case 'bob':
      return `<path d="M33 86 C28 40 44 28 60 28 C76 28 92 40 87 86 L80 86 C84 60 80 44 60 43 C40 44 36 60 40 86Z" fill="${c}"/>
        <path d="M40 46 C50 40 70 40 80 46 L80 50 C70 45 50 45 40 50Z" fill="${c}"/>`;
    case 'undercut':
      return `<path d="M37 58 C36 44 44 38 48 36 L72 36 C78 40 84 46 83 58 C80 50 76 46 60 46 C44 46 40 50 37 58Z" fill="${look.shade}" opacity="0.7"/>
        <path d="M46 44 C46 24 60 20 72 24 C80 28 78 40 74 44 C68 38 54 38 46 44Z" fill="${c}"/>`;
    case 'frosted':
      return `<path d="M34 80 C29 40 45 30 60 30 C75 30 91 40 86 80 L81 76 C84 56 78 44 60 43 C42 44 36 56 39 76Z" fill="${c}"/>
        <path d="M40 44 C44 36 52 33 58 33 M66 33 C74 35 80 40 82 48 M38 60 L36 72 M84 58 L85 70" stroke="#e8f4fb" stroke-width="2.2" stroke-linecap="round" fill="none" opacity="0.9"/>`;
  }
}

function sheen(): string {
  return '<path d="M52 37 C58 33.5 68 34 74 38" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
}

function marks(look: Look): string {
  switch (look.mark) {
    case 'scar':
      return '<path d="M70 52 L76 74" stroke="#f3d6c8" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>';
    case 'frost':
      return '<path d="M44 78 l2 3 M48 81 l1 3 M72 80 l2 3" stroke="#e8f4fb" stroke-width="1.4" stroke-linecap="round" opacity="0.8"/>';
    case 'lenses':
      return `<g fill="none" stroke="#efe9dc" stroke-width="1.5" opacity="0.9">
        <rect x="43" y="59" width="13" height="9" rx="3"/><rect x="64" y="59" width="13" height="9" rx="3"/><path d="M56 63 h8"/></g>`;
    case 'headset':
      return `<path d="M36 64 C34 44 46 30 60 30 C74 30 86 44 84 64" fill="none" stroke="${look.trim}" stroke-width="2.4"/>
        <rect x="31" y="60" width="7" height="13" rx="3" fill="${look.trim}"/>
        <path d="M34 73 C36 84 44 88 52 87" fill="none" stroke="${look.trim}" stroke-width="1.6"/>`;
    default:
      return '';
  }
}

function bust(id: string, look: Look): string {
  const t = look.brow;
  const lip = look.older ? '#7a4a40' : '#8f4a44';
  return `<svg viewBox="0 0 120 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
    <defs>
      <linearGradient id="bg-${id}" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stop-color="${look.panel[0]}"/><stop offset="1" stop-color="${look.panel[1]}"/>
      </linearGradient>
      <linearGradient id="sk-${id}" x1="0" y1="0" x2="1" y2="0.15">
        <stop offset="0" stop-color="${look.shade}"/><stop offset="0.42" stop-color="${look.skin}"/>
        <stop offset="0.82" stop-color="${look.skin}"/><stop offset="1" stop-color="#fff2e2" stop-opacity="0.9"/>
      </linearGradient>
      <linearGradient id="su-${id}" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.5" stop-color="#000" stop-opacity="0.1"/>
        <stop offset="1" stop-color="#fff" stop-opacity="0.1"/>
      </linearGradient>
      <radialGradient id="vg-${id}" cx="0.6" cy="0.4" r="0.8">
        <stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.6"/>
      </radialGradient>
      <filter id="bl-${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
      <filter id="sf-${id}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.3"/></filter>
      <clipPath id="hd-${id}"><path d="M37 60 C37 40 47 32 60 32 C73 32 83 40 83 60 C83 75 78 87 70 93 C65 96.5 55 96.5 50 93 C42 87 37 75 37 60Z"/></clipPath>
    </defs>

    <rect width="120" height="150" fill="url(#bg-${id})"/>
    <g filter="url(#bl-${id})" opacity="0.5">
      <circle cx="98" cy="22" r="12" fill="${look.trim}"/><circle cx="18" cy="48" r="7" fill="#ffffff" opacity="0.35"/>
      <rect x="84" y="60" width="30" height="5" fill="${look.trim}" opacity="0.6"/><rect x="4" y="96" width="22" height="4" fill="#fff" opacity="0.25"/>
    </g>

    <g transform="translate(60 150) scale(1.2) translate(-60 -146)">
    <!-- shoulders and collar -->
    <path d="M2 150 C3 118 30 109 48 105 L72 105 C90 109 117 118 118 150Z" fill="${look.suit}"/>
    <path d="M2 150 C3 118 30 109 48 105 L72 105 C90 109 117 118 118 150Z" fill="url(#su-${id})"/>
    <path d="M30 113 L24 150 M90 113 L96 150" stroke="#000" stroke-opacity="0.3" stroke-width="1"/>
    <path d="M45 104 L60 128 L75 104 L71 101 L60 116 L49 101Z" fill="${look.trim}"/>
    <path d="M45 104 L60 128 L60 116 L49 101Z" fill="#000" opacity="0.28"/>
    <rect x="80" y="126" width="16" height="4" rx="1" fill="${look.trim}"/><rect x="80" y="132" width="9" height="2" rx="1" fill="${look.trim}" opacity="0.6"/>

    <!-- neck -->
    <path d="M50 84 L50 106 C54 112 66 112 70 106 L70 84Z" fill="${look.shade}"/>
    <path d="M50 92 C55 99 65 99 70 92 L70 86 L50 86Z" fill="#000" opacity="0.34" filter="url(#sf-${id})"/>

    <!-- ears -->
    <path d="M38 60 C33 58 33 70 38 73Z" fill="${look.shade}"/><path d="M82 60 C87 58 87 70 82 73Z" fill="${look.skin}"/>

    <!-- head -->
    <path d="M37 60 C37 40 47 32 60 32 C73 32 83 40 83 60 C83 75 78 87 70 93 C65 96.5 55 96.5 50 93 C42 87 37 75 37 60Z" fill="url(#sk-${id})"/>
    <g clip-path="url(#hd-${id})">
      <path d="M36 50 C40 70 42 86 52 96 L36 98Z" fill="#000" opacity="0.2" filter="url(#sf-${id})"/>
      <ellipse cx="50" cy="63" rx="8" ry="5" fill="#000" opacity="0.2" filter="url(#sf-${id})"/>
      <ellipse cx="70.5" cy="63" rx="8" ry="5" fill="#000" opacity="0.13" filter="url(#sf-${id})"/>
      <path d="M57 64 L55 77 L60 80 Z" fill="#000" opacity="0.2" filter="url(#sf-${id})"/>
      <ellipse cx="60" cy="92" rx="9" ry="3" fill="#000" opacity="0.14" filter="url(#sf-${id})"/>
      <path d="M76 44 C82 52 83 66 80 78" stroke="#fff6e8" stroke-opacity="0.55" stroke-width="1.6" fill="none" filter="url(#sf-${id})"/>
    </g>

    <!-- eyes -->
    <path d="M44.5 64 C47 61.2 53 61.2 55.6 64 C53 66 47 66 44.5 64Z" fill="#efe8dc"/>
    <path d="M64.4 64 C67 61.2 73 61.2 75.5 64 C73 66 67 66 64.4 64Z" fill="#efe8dc"/>
    <circle cx="50.2" cy="63.7" r="2.3" fill="#2a2018"/><circle cx="70.2" cy="63.7" r="2.3" fill="#2a2018"/>
    <circle cx="50.9" cy="63" r="0.7" fill="#fff"/><circle cx="70.9" cy="63" r="0.7" fill="#fff"/>
    <path d="M44 63.6 C47 60.4 53 60.4 56 63.4 M64 63.4 C67 60.4 73 60.4 76 63.6" stroke="#1c1612" stroke-width="1.1" fill="none" stroke-linecap="round"/>
    <path d="M43.5 ${57.5 + t * 0.6} C47 ${55 - t * 0.2} 52 ${55 - t * 0.4} 56 ${56.6 - t * 0.5}" stroke="${look.hair === '#c9c7c1' ? '#8d8a84' : '#1a1512'}" stroke-width="2.3" fill="none" stroke-linecap="round"/>
    <path d="M64 ${56.6 - t * 0.5} C68 ${55 - t * 0.4} 73 ${55 - t * 0.2} 76.5 ${57.5 + t * 0.6}" stroke="${look.hair === '#c9c7c1' ? '#8d8a84' : '#1a1512'}" stroke-width="2.3" fill="none" stroke-linecap="round"/>

    <!-- nose and mouth -->
    <path d="M60.5 66 C60 71 58 75 56.6 77.4 C58 79.6 62.4 79.8 64 77.8" stroke="${look.shade}" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M53 86 C56 84.6 58.6 84.8 60 85.4 C61.4 84.8 64 84.6 67 86 C63 87.2 57 87.2 53 86Z" fill="${lip}"/>
    <path d="M53.6 86.3 C57 89.4 63 89.4 66.4 86.3 C63 87.2 57 87.2 53.6 86.3Z" fill="${lip}" opacity="0.6"/>
    <path d="M52.4 86 C56 86.9 64 86.9 67.6 86" stroke="#3c1f1c" stroke-width="0.8" fill="none" stroke-linecap="round"/>
    ${look.older ? `<path d="M46 70 C46.5 76 48 81 50.5 84 M74 70 C73.5 76 72 81 69.5 84 M45 67.5 l-2.6 1 M75 67.5 l2.6 1" stroke="${look.shade}" stroke-width="0.9" fill="none" opacity="0.85"/>` : ''}

    ${hair(look)}
    ${sheen()}
    ${marks(look)}
    </g>

    <rect width="120" height="150" fill="url(#vg-${id})"/>
    <rect x="0.75" y="0.75" width="118.5" height="148.5" fill="none" stroke="${look.trim}" stroke-opacity="0.35" stroke-width="1"/>
  </svg>`;
}

/** The custodian has no face: a ledger grid with one live cell and a count ring. */
function custodian(): string {
  let cells = '';
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const on = (r * 7 + c * 3 + r * c) % 5 !== 0;
      cells += `<rect x="${32 + c * 8}" y="${47 + r * 8}" width="6" height="6" fill="#7fe3f2" opacity="${on ? 0.22 : 0.06}"/>`;
    }
  }
  return `<svg viewBox="0 0 120 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
    <rect width="120" height="150" fill="#0c1417"/>
    <g stroke="#7fe3f2" stroke-opacity="0.08"><path d="M0 30 H120 M0 60 H120 M0 90 H120 M0 120 H120 M30 0 V150 M60 0 V150 M90 0 V150"/></g>
    <circle cx="60" cy="75" r="46" fill="none" stroke="#7fe3f2" stroke-opacity="0.35" stroke-width="1"/>
    <circle cx="60" cy="75" r="46" fill="none" stroke="#7fe3f2" stroke-width="2.5" stroke-dasharray="3 9.04" opacity="0.9">
      <animateTransform attributeName="transform" type="rotate" from="0 60 75" to="360 60 75" dur="60s" repeatCount="indefinite"/>
    </circle>
    ${cells}
    <rect x="56" y="71" width="6" height="6" fill="#efe9dc"><animate attributeName="opacity" values="1;0.25;1" dur="2.4s" repeatCount="indefinite"/></rect>
    <text x="60" y="140" text-anchor="middle" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="9" fill="#7fe3f2" letter-spacing="2">41,216</text>
    <rect x="0.75" y="0.75" width="118.5" height="148.5" fill="none" stroke="#7fe3f2" stroke-opacity="0.55" stroke-width="1.5"/>
  </svg>`;
}

const cache = new Map<string, string>();

export function portrait(character: CharacterDef | undefined): string {
  const id = character?.id ?? 'unknown';
  const hit = cache.get(id);
  if (hit) return hit;
  const look = LOOKS[id];
  const svg = id === 'tally' ? custodian() : look ? bust(id, look) : custodian();
  cache.set(id, svg);
  return svg;
}

/* ----------------------------------------------------------------- emblems */

const EMBLEMS: Record<string, string> = {
  covenant: `<g fill="none" stroke="#c7a45a" stroke-width="2.4" stroke-linecap="round"><path d="M20 6 V34 M8 12 H32"/><path d="M8 12 L3 24 H13Z M32 12 L27 24 H37Z" fill="#c7a45a" fill-opacity="0.25"/><path d="M13 34 H27"/></g>`,
  syndics: `<g fill="#ee7b62"><path d="M20 4 L26 18 L14 18Z"/><path d="M8 22 L18 24 L10 34Z" opacity="0.8"/><path d="M32 22 L30 34 L22 24Z" opacity="0.6"/></g>`,
  verdance: `<g fill="none" stroke="#a9d3a4" stroke-width="2.4" stroke-linecap="round"><path d="M20 35 V16"/><path d="M20 16 C8 16 6 6 6 6 C18 4 20 12 20 16Z" fill="#a9d3a4" fill-opacity="0.3"/><path d="M20 22 C30 22 34 12 34 12 C24 10 20 18 20 22Z" fill="#a9d3a4" fill-opacity="0.3"/></g>`,
  tallow: `<g fill="none" stroke="#efe9dc" stroke-width="2.4"><circle cx="20" cy="20" r="13"/><circle cx="20" cy="20" r="3" fill="#efe9dc"/><path d="M20 7 V17 M20 23 V33 M7 20 H17 M23 20 H33" stroke-width="1.4"/></g>`,
  custodian: `<g stroke="#7fe3f2" stroke-width="2.6" stroke-linecap="round"><path d="M9 8 V32 M16 8 V32 M23 8 V32 M30 8 V32"/><path d="M5 28 L35 12"/></g>`,
  sleeper: `<g fill="none" stroke="#dfeaf2" stroke-width="2.2" stroke-linecap="round"><rect x="6" y="12" width="28" height="16" rx="8"/><path d="M14 20 H26"/><path d="M20 6 V9 M12 7 l1.5 2.5 M28 7 l-1.5 2.5"/></g>`,
};

export function emblem(key: string, size = 22): string {
  const body = EMBLEMS[key] ?? EMBLEMS['tallow'] ?? '';
  return `<svg class="emblem" viewBox="0 0 40 40" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}

/** App icon: a station ring and a rising count mark, on charcoal. */
export const APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#1f2a31"/><stop offset="1" stop-color="#0b0d10"/></radialGradient></defs>
  <rect width="512" height="512" rx="96" fill="url(#g)"/>
  <ellipse cx="256" cy="268" rx="170" ry="62" fill="none" stroke="#efe9dc" stroke-width="20"/>
  <ellipse cx="256" cy="268" rx="170" ry="62" fill="none" stroke="#7fe3f2" stroke-width="20" stroke-dasharray="120 950" stroke-dashoffset="-80"/>
  <rect x="236" y="150" width="40" height="236" rx="16" fill="#efe9dc"/>
  <path d="M256 92 L296 178 L256 156 L216 178Z" fill="#7fe3f2"/>
  <circle cx="256" cy="268" r="18" fill="#0b0d10"/>
</svg>`;
