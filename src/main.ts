import './ui/style.css';
import { NODE_BY_ID } from './content';
import { SPECIES_BY_ID } from './content/species';
import './ui/screens.css';
import './ui/sovereign.css';
import '@fontsource/cinzel/latin-500.css';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import { isMuted, setMuted, unlockAudio } from './audio/sound';
import '@fontsource/marcellus/latin-400.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import { HULLS } from './content';
import { renderHullThumbnails } from './render/hulls';
import { SystemView, type Quality, DEFAULT_LENSES, type Lenses } from './render/systemView';
import { CURRENT_SCHEMA, advance, createGame, dispatch, migrate } from './sim/engine';
import type { Command, GameState, SimEvent } from './sim/types';
import { Ui } from './ui/app';
import { loadArtIndex, setArtQuality } from './ui/art';
import { applyScale, currentZoom, setUiSize, uiSize } from './ui/scale';
import { loadModelIndex } from './render/models';
import { SocialClient } from './ui/social';
import type { Host } from './ui/state';

/**
 * Composition root. Owns the single canonical GameState, the display clock and
 * the frame loop. The simulation only ever sees integer logical seconds; the
 * fractional clock exists purely so the renderer can interpolate smoothly.
 *
 * Campaign time does not pass while the game is closed or a dialog is open -
 * there are no idle timers to wait out in single-player.
 */

const SAVE_KEY = 'starfall-dominion.vantor.v7';
/** Where 0.8 and 0.9 kept the campaign. Read once and migrated forward. */
const OLD_SAVE_KEYS = ['starfall-dominion.vantor.v6'];
const QUALITY_KEY = 'starfall-dominion.quality';
const SESSION_KEY = 'starfall-dominion.session';
/** Seconds between state refreshes from the server while idle. */
const POLL_SECONDS = 10;
/** Inside the Android or desktop shell the page is local, so the API lives on the public server. */
const IN_APP_SHELL = 'Capacitor' in window || /electron/i.test(navigator.userAgent);
const API_BASE = IN_APP_SHELL ? 'https://starfall.badgerstudios.net/' : './';
export { IN_APP_SHELL };

function loadGame(): GameState | null {
  try {
    const raw = [SAVE_KEY, ...OLD_SAVE_KEYS].map((k) => window.localStorage.getItem(k)).find((r) => r);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GameState>;
    if (!Array.isArray(parsed.ships) || typeof parsed.time !== 'number') return null;
    // Bring an older save forward, or refuse rather than misread one this
    // build has no migration for.
    return migrate(parsed as GameState) ? (parsed as GameState) : null;
  } catch {
    return null;
  }
}

function saveGame(state: GameState): boolean {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * When served as a normal site (not inside an embedding frame), register the
 * manifest and service worker so the game installs as an app on desktop and
 * Android and keeps working offline. The single-file build has neither file,
 * so this quietly does nothing there.
 */
function installAsApp(): void {
  const hosted = window.location.protocol === 'https:' || window.location.hostname === 'localhost';
  if (!hosted || window.self !== window.top || !('serviceWorker' in navigator)) return;
  fetch('./manifest.webmanifest', { method: 'HEAD' })
    .then((res) => {
      if (!res.ok) return;
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = './manifest.webmanifest';
      document.head.appendChild(link);
      return navigator.serviceWorker.register('./sw.js');
    })
    .catch(() => undefined);
}

function boot(): void {
  const root = document.querySelector<HTMLElement>('#app');
  const canvas = document.querySelector<HTMLCanvasElement>('#view');
  const labels = document.querySelector<HTMLElement>('#labels');
  if (!root || !canvas || !labels) throw new Error('missing root elements');

  const loaded = loadGame();
  /** The offline campaign. Kept aside, untouched, while playing online. */
  let offlineState: GameState = loaded ?? createGame();
  let state: GameState = offlineState;

  /* Online play. The server owns the campaign; this copy is a prediction that
     runs the same rules locally so orders feel instant, and is replaced by the
     server's state whenever a reply arrives. */
  const net = {
    available: false,
    token: '',
    name: '',
    queue: [] as Command[],
    busy: false,
    status: 'ok' as 'ok' | 'syncing' | 'reconnecting',
    sincePoll: 0,
  };
  const isOnline = (): boolean => net.token !== '';

  const api = async (path: string, body?: unknown, token = net.token): Promise<{ status: number; data: Record<string, unknown> }> => {
    const res = await fetch(API_BASE + path.replace(/^\.\//, ''), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    return { status: res.status, data };
  };

  const adopt = (next: unknown): void => {
    if (typeof next !== 'object' || next === null) return;
    // A server not yet restarted onto this build sends an older schema: bring it
    // forward so the screens find every field (tokens, scrip, ...) they expect.
    const incoming = next as GameState;
    if (typeof incoming.schema === 'number' && incoming.schema < CURRENT_SCHEMA) migrate(incoming);
    state = incoming;
    displayClock = state.time;
    ui.invalidate();
  };

  const leaveOnline = (message: string): void => {
    net.token = '';
    net.name = '';
    net.queue.length = 0;
    net.status = 'ok';
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      /* nothing stored */
    }
    social.reset();
    state = offlineState;
    displayClock = state.time;
    ui.ui.title = true;
    ui.ui.modal = null;
    ui.ui.drawer = null;
    ui.ui.selectedShip = null;
    ui.ui.selectedNode = null;
    if (message) ui.toast(message, 'warn');
    ui.invalidate();
  };

  /** Orders one request carries; the server accepts up to eight. */
  const BATCH = 8;

  /** Send queued orders a batch at a time; adopt the server's state once caught up. */
  const flush = (): void => {
    if (net.busy || !isOnline()) return;
    const batch = net.queue.slice(0, BATCH);
    net.busy = true;
    net.status = 'syncing';
    const request = batch.length ? api('./api/commands', { commands: batch }) : api('./api/state');
    request
      .then(({ status, data }) => {
        net.busy = false;
        if (status === 401 || status === 403) return leaveOnline(String(data['error'] ?? 'Signed out.'));
        if (status === 429) {
          net.status = 'reconnecting';
          window.setTimeout(flush, 1500);
          return;
        }
        // A refused batch is dropped: the local prediction is replaced by the
        // server's state on the next poll, so nothing is left half-applied.
        net.queue.splice(0, batch.length);
        net.status = 'ok';
        net.sincePoll = 0;
        if (net.queue.length > 0) return flush();
        if (status === 200) adopt(data['state']);
      })
      .catch(() => {
        net.busy = false;
        net.status = 'reconnecting';
        ui.invalidate();
        window.setTimeout(flush, 3000);
      });
  };

  const enterOnline = (token: string, name: string, next: unknown): void => {
    net.token = token;
    net.name = name;
    net.queue.length = 0;
    social.reset();
    speed = 1;
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify({ token, name }));
    } catch {
      /* session will not survive a reload */
    }
    adopt(next);
  };
  /* The shared world. Reads and writes go through the same `api` helper with
     the session token; the server pushes the campaign's new state on the next
     sync after anything moves credits or goods. */
  const social = new SocialClient((path, body) => api(path, body), {
    signedIn: () => isOnline(),
    signedOut: (message) => leaveOnline(message),
    changed: () => ui.invalidate(),
  });

  let displayClock = state.time;
  let speed = 1;
  const hadSave = loaded !== null;
  const persist = (): boolean => (isOnline() ? true : saveGame(state));
  let quality: Quality = 'high';
  try {
    const stored = window.localStorage.getItem(QUALITY_KEY);
    if (stored === 'performance' || stored === 'high' || stored === 'ultra') quality = stored;
  } catch {
    quality = 'high';
  }
  // Ship portraits for the interface, rendered once from the real models.
  const thumbs = renderHullThumbnails(HULLS);

  // The Shelf's peoples: who this device has seen, where their ships are, and their radio chatter.
  const PEOPLES_KEY = 'starfall.peoples';
  const peoples = {
    seen: new Set<string>(
      (() => {
        try {
          const raw = JSON.parse(window.localStorage.getItem(PEOPLES_KEY) ?? '[]') as unknown;
          return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
        } catch {
          return [];
        }
      })(),
    ),
    where: {} as Record<string, string[]>,
    radio: [] as string[],
    lastRadio: 0,
  };

  const host: Host = {
    state: () => state,
    send(cmd: Command): SimEvent[] {
      const events = dispatch(state, cmd);
      if (events.some((e) => e.type === 'rejected')) return events;
      if (isOnline()) {
        net.queue.push(cmd);
        flush();
      } else {
        saveGame(state);
      }
      return events;
    },
    speed: () => speed,
    setSpeed(multiplier: number): void {
      // The shared world runs at one speed for everyone.
      speed = isOnline() ? 1 : [0, 1, 5, 20].includes(multiplier) ? multiplier : 1;
    },
    newGame(): void {
      if (isOnline()) return;
      state = createGame((Date.now() % 2_000_000_000) | 0);
      offlineState = state;
      displayClock = state.time;
      speed = 1;
      saveGame(state);
    },
    save: () => persist(),
    focusNode: (id) => view.focusOn(id),
    focusPoint: (point) => view.focusPoint(point),
    focusShip: (id) => view.focusShip(id),
    mark: (point) => view.mark(point),
    muted: () => isMuted(),
    setMuted: (value) => setMuted(value),
    thumb: (hullId) => thumbs[hullId] ?? '',
    quality: () => quality,
    setQuality(next): void {
      quality = next;
      try {
        window.localStorage.setItem(QUALITY_KEY, next);
      } catch {
        /* preference will not persist */
      }
      view.setQuality(next);
      setArtQuality(next);
      ui.invalidate();
    },
    lenses: () => lenses,
    setLens(name, on): void {
      lenses = { ...lenses, [name]: on };
      try {
        window.localStorage.setItem('starfall.lenses', JSON.stringify(lenses));
      } catch {
        /* preference will not persist */
      }
      view.setLenses(lenses);
      ui.invalidate();
    },
    renderSize: () => view.renderSize(),
    uiSize: () => uiSize(),
    setUiSize(size): void {
      setUiSize(size);
      ui.invalidate();
    },
    uiZoom: () => currentZoom(),
    hasSave: () => hadSave || state.time > 0,
    online: () => ({ available: net.available, signedIn: isOnline(), name: net.name, status: net.status }),
    async signIn(name, password, create): Promise<string | null> {
      try {
        const auth = await api(create ? './api/register' : './api/login', { name, password }, '');
        if (auth.status !== 200) return String(auth.data['error'] ?? 'Could not sign in.');
        const token = String(auth.data['token'] ?? '');
        const first = await api('./api/state', undefined, token);
        if (first.status !== 200) return String(first.data['error'] ?? 'Could not load the campaign.');
        enterOnline(token, String(auth.data['name'] ?? name), first.data['state']);
        return null;
      } catch {
        return 'Cannot reach the server.';
      }
    },
    signOut: () => leaveOnline(''),
    sync(): void {
      if (!isOnline()) return;
      net.sincePoll = POLL_SECONDS;
      flush();
    },
    social,
    storePayments(): boolean | null {
      if (storeInfo.payments === null && !storeInfo.asked) {
        storeInfo.asked = true;
        void api('./api/store', undefined, '')
          .then((r) => {
            storeInfo.payments = r.status === 200 && r.data['payments'] === true;
            ui.invalidate();
          })
          .catch(() => {
            storeInfo.asked = false;
          });
      }
      return storeInfo.payments;
    },
    peoples: () => ({ seen: peoples.seen, where: peoples.where }),
    radio: () => peoples.radio,
    async checkout(productId: string): Promise<string | null> {
      if (!isOnline()) return 'Sign in to the Shelf first.';
      // Google Play requires its own billing for in-app purchases; until that is wired, the app does not sell scrip.
      if ('Capacitor' in window) return 'Scrip cannot be bought in the Android app yet. Tokens and cosmetics bought with scrip still work here.';
      try {
        const r = await api('./api/store/checkout', { productId });
        const url = String(r.data['url'] ?? '');
        if (r.status !== 200 || !/^https:\/\//.test(url)) return String(r.data['error'] ?? 'The payment page could not be opened.');
        window.location.assign(url);
        return null;
      } catch {
        return 'Cannot reach the server.';
      }
    },
  };
  const storeInfo = { payments: null as boolean | null, asked: false };

  const ui = new Ui(host, root);
  // Back from the payment page: say what happens next, then tidy the address.
  {
    const back = new URLSearchParams(window.location.search).get('store');
    if (back === 'thanks') ui.toast('Thank you. Your scrip arrives within a minute of the payment clearing.', 'good');
    else if (back === 'cancelled') ui.toast('Payment cancelled. Nothing was charged.', 'info');
    if (back) window.history.replaceState(null, '', window.location.pathname);
  }
  let lenses: Lenses = (() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem('starfall.lenses') ?? '{}') as Partial<Lenses>;
      const out = { ...DEFAULT_LENSES };
      for (const k of Object.keys(out) as (keyof Lenses)[]) if (typeof raw[k] === 'boolean') out[k] = raw[k];
      return out;
    } catch {
      return { ...DEFAULT_LENSES };
    }
  })();
  const view = new SystemView(canvas, labels, {
    onTap: (target, additive) => ui.tap(target, additive),
    onHold: (target, screen) => ui.hold(target, screen),
    onProfile: (name) => ui.openProfile(name),
    onSpecies: (id) => ui.openPeople(id),
  });

  // Every few seconds: record peoples whose ships are where yours are, and let the radio talk.
  window.setInterval(() => {
    if (document.hidden) return;
    const places = new Set<string>([state.station.node]);
    for (const s of state.ships) if (s.job.kind !== 'travelling' && s.node) places.add(s.node);
    peoples.where = view.peoplesWhereabouts();
    const here = view.peoplesAt(places);
    let changed = false;
    for (const id of here) {
      if (peoples.seen.has(id)) continue;
      peoples.seen.add(id);
      changed = true;
      const s = SPECIES_BY_ID[id];
      const at = (peoples.where[id] ?? []).find((n) => places.has(n)) ?? state.station.node;
      if (s) ui.toast(`First contact: the ${s.name}. ${s.sighting.replace('{place}', NODE_BY_ID[at]?.name ?? at)} Recorded under Records → Peoples.`, 'good');
    }
    if (changed) {
      try {
        window.localStorage.setItem(PEOPLES_KEY, JSON.stringify([...peoples.seen]));
      } catch {
        /* private window: the record lasts the session */
      }
    }
    // Radio chatter about once a minute, from traffic near your ships.
    const now = Date.now();
    if (here.length && now - peoples.lastRadio > 50_000) {
      peoples.lastRadio = now;
      const id = here[Math.floor(Math.random() * here.length)] ?? '';
      const s = SPECIES_BY_ID[id];
      const at = (peoples.where[id] ?? []).find((n) => places.has(n));
      if (s && at) {
        peoples.radio.unshift(s.sighting.replace('{place}', NODE_BY_ID[at]?.name ?? at));
        peoples.radio.length = Math.min(peoples.radio.length, 6);
      }
    }
    if (changed || here.length) ui.invalidate();
  }, 3000);
  /** The presence feed last handed to the view; the client replaces the array on every change. */
  let shownPresence: unknown = null;

  view.setQuality(quality);
  view.setLenses(lenses);
  setArtQuality(quality);
  // Pictures arrive after first paint; panels redraw with them once the list is in.
  // Blender models: the view swaps each one in on the frame after it loads.
  void loadModelIndex(() => undefined);
  void loadArtIndex().then(() => {
    ui.invalidate();
    ui.render(true);
  });
  applyScale();
  window.addEventListener('resize', () => {
    applyScale();
    view.resize();
    ui.invalidate();
  });

  // Browsers only allow audio after a gesture, so the first press starts it.
  const unlock = (): void => unlockAudio();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  installAsApp();

  // Online play is offered only when this page is served by a game server.
  if (window.location.protocol.startsWith('http') || IN_APP_SHELL) {
    api('./health', undefined, '')
      .then(({ status, data }) => {
        net.available = status === 200 && data['ok'] === true;
        if (!net.available) return;
        ui.invalidate();
        let saved: { token?: string; name?: string } = {};
        try {
          saved = JSON.parse(window.localStorage.getItem(SESSION_KEY) ?? '{}') as { token?: string; name?: string };
        } catch {
          saved = {};
        }
        if (!saved.token) return;
        const token = saved.token;
        return api('./api/state', undefined, token).then((first) => {
          if (first.status === 200) enterOnline(token, saved.name ?? '', first.data['state']);
        });
      })
      .catch(() => undefined);
  }

  let last = performance.now();
  let sinceSave = 0;

  const frame = (now: number): void => {
    // Clamp the step so a background tab does not fast-forward on return.
    const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;

    // Online, the world does not stop for a menu.
    const effective = isOnline() ? 1 : ui.blocking() ? 0 : speed;
    displayClock += dt * effective;
    const target = Math.floor(displayClock);
    if (target > state.time) {
      const events = advance(state, target);
      ui.onEvents(events);
      ui.invalidate();
    }

    sinceSave += dt;
    if (sinceSave > 15) {
      sinceSave = 0;
      persist();
    }
    if (isOnline()) {
      net.sincePoll += dt;
      if (net.sincePoll > POLL_SECONDS && !net.busy) {
        net.sincePoll = 0;
        flush();
      }
    }

    // Other players' fleets and the player's own tag, from the social client's snapshots.
    const presence = isOnline() ? social.presence : null;
    if (presence !== shownPresence) {
      shownPresence = presence;
      view.setPresence(presence ?? []);
    }
    view.setOwnTag(isOnline() ? (social.alliance?.tag ?? null) : null);

    view.setCinematic(ui.ui.title);
    view.frame(state, Math.max(displayClock, state.time), {
      selectedShip: ui.ui.selectedShip,
      selectedNode: ui.ui.selectedNode,
      previewTo: ui.ui.pending?.to ?? null,
      group: ui.ui.group,
    });
    ui.render();
    window.requestAnimationFrame(frame);
  };

  window.addEventListener('pagehide', () => persist());
  ui.render(true);
  window.requestAnimationFrame(frame);

  // Debug handle for inspection from the console. Read-only by convention.
  (window as unknown as { starfall: unknown }).starfall = {
    state: () => state,
    send: host.send,
    setQuality: host.setQuality,
    renderSize: host.renderSize,
    view: () => view.debug(),
  };
}

boot();
