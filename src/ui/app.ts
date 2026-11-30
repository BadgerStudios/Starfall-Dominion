import { emblem, portrait } from '../assets/portraits';
import { objectivePlan } from './objective';
import { play } from '../audio/sound';
import {
  ACTIVITY_BY_ID,
  CHARACTER_BY_ID,
  CHOICE_BY_ID,
  HULL_BY_ID,
  MISSION_BY_ID,
  MODULE_BY_ID,
  NODE_BY_ID,
  QUIETUS_CLOSE,
  RECLAMATION_BY_NODE,
  SCENES,
  SCENE_BY_ID,
  STATION_MODULE_BY_KEY,
  WRECK_BY_ID,
} from '../content';
import type { SceneLine } from '../content/types';
import type { PickTarget } from '../render/systemView';
import { fleetById, nodePoint, shipPoint, spreadPoint, trustCount } from '../sim/rules';
import type { Command, GameState, Point, ResourceId, SimEvent, SlotId } from '../sim/types';
import { FORMATIONS } from '../sim/types';
import { renderContext, selectedMovers } from './context';
import { artLayer, missionPlace, portraitLayer } from './art';
import { SCREENS, TABS, renderDrawer, rewardList } from './drawers';
import { fleetsOf, nextFleetName, renderFleetPanel, selectedFleet, selectionIds } from './fleets';
import { esc, num } from './format';
import { icon } from './icons';
import { morph } from './morph';
import { GOALS, goalStates, minerAndSite, nextGoal, surveyorAndSite } from './goals';
import { type Bookmark, renderFinder } from './finder';
import { renderRadar } from './radar';
import { renderCommand } from './command';
import { awaySummary, idleShips, renderNeeds, renderTracker } from './overview';
import { STORE_ITEM_BY_ID } from '../content/store';
import { groupFor, nodeName, renderHint, renderInspector, renderRail, renderTicker, renderTopbar } from './panels';
import { DEFAULT_SHELF, chatChannel, goodName, profileDirty, renderChatBar, renderProfileCard, renderProfileEditor } from './shelf';
import { ALLIANCE_NAME_RE, ALLIANCE_TAG_RE, cleanChat, type GoodKind, type ProfileView, type SocialResult } from './social';
import type { DrawerId, Host, ModalSpec, ShelfState, UiState } from './state';

/** Shelf form fields an `input` event may write. */
const SHELF_FIELDS = new Set<keyof ShelfState>([
  'draft',
  'playerSearch',
  'buyAmount',
  'sellAmount',
  'sellPrice',
  'orderAmount',
  'orderPrice',
  'donate',
  'payoutTo',
  'payoutAmount',
  'invitee',
  'createName',
  'createTag',
  'friendName',
  'editBio',
]);

const toInt = (raw: string): number => {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
};

type RegionId =
  | 'topbar'
  | 'rail'
  | 'roster'
  | 'inspector'
  | 'hint'
  | 'ticker'
  | 'drawer'
  | 'modal'
  | 'mobilenav'
  | 'ctxmenu'
  | 'chatbar'
  | 'dock'
  | 'needs'
  | 'tracker'
  | 'finder'
  | 'radar'
  | 'command'
  | 'title';

const REGIONS: readonly RegionId[] = ['topbar', 'rail', 'roster', 'inspector', 'hint', 'ticker', 'drawer', 'modal', 'mobilenav', 'ctxmenu', 'chatbar', 'dock', 'needs', 'tracker', 'finder', 'radar', 'command', 'title'];

type Queued =
  | { kind: 'scene'; id: string; choiceOnly?: boolean }
  | { kind: 'modal'; spec: ModalSpec };

/**
 * DOM shell. Each region is patched only when its HTML actually changes, and
 * never while a pointer is held down inside the UI.
 *
 * Dialogue scenes and result dialogs are queued and shown one at a time, so a
 * burst of events (arrive, objective complete, new chart) never stacks three
 * things on screen at once. Campaign time is paused while any of them is up.
 */
export class Ui {
  readonly ui: UiState = {
    selectedShip: null,
    group: [],
    selectedNode: null,
    pending: null,
    drawer: null,
    refitShip: null,
    sheet: null,
    modal: null,
    menuOpen: false,
    scene: null,
    activityNode: '',
    activityReadyOnly: false,
    title: true,
    ctx: null,
    chatbar: false,
    account: false,
    minimized: null,
    hidden: { roster: false, inspector: false },
    tabs: {},
    mission: null,
    refitSlot: null,
    shelf: { ...DEFAULT_SHELF, createErrors: { name: '', tag: '' } },
    fleet: null,
    folded: [],
    renaming: null,
    assignPick: null,
    snoozed: {},
    statWindow: '1h',
    codexQuery: '',
    people: '',
    codexKind: '',
    tipsSeen: readList('starfall.tips'),
    tracker: false,
    reportsRead: Number.POSITIVE_INFINITY,
    goalsDone: readList('starfall.goals'),
    finder: { open: false, query: '', index: 0 },
    visited: readList('starfall.visited'),
    bookmarks: readBookmarks(),
  };
  /** Goals already counted this session, so only newly reached ones are announced. */
  private goalsSeen: Set<string> | null = null;
  /** Which campaign `reportsRead` was loaded for. */
  private reportsKeyLoaded = '';
  /** Control groups: digit -> ship ids, kept on this device. */
  private groups: Record<string, number[]> = readGroups();
  private lastGroupKey = { key: '', at: 0 };
  /** Last top-bar values, for the floating gains. */
  private lastGauges: Record<string, number> | null = null;
  /** The away summary has been considered for this session of play. */
  private awayChecked = false;
  private lastSeenWrite = 0;

  private readonly regions = new Map<RegionId, HTMLElement>();
  private readonly cache = new Map<RegionId, string>();
  private readonly toasts: HTMLElement;
  private readonly queue: Queued[] = [];
  /** Rounds of the engagement in progress, per ship, for the report. */
  private readonly battles = new Map<number, Extract<SimEvent, { type: 'engagement_round' }>[]>();
  /** Doctrine of the force last fought at each location, for the report's picture once it is gone. */
  private readonly lastDoctrine = new Map<string, string>();
  private pointerHeld = false;
  private dirty = true;
  private lastRender = 0;
  /** The chat log element and its last line, so the log follows new lines. */
  private chatLog: Element | null = null;
  private chatLast = '';

  constructor(
    private readonly host: Host,
    private readonly root: HTMLElement,
  ) {
    for (const id of REGIONS) {
      const el = root.querySelector<HTMLElement>(`#${id}`);
      if (!el) throw new Error(`missing region #${id}`);
      this.regions.set(id, el);
    }
    const toasts = root.querySelector<HTMLElement>('#toasts');
    if (!toasts) throw new Error('missing region #toasts');
    this.toasts = toasts;

    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('pointerdown', (e) => {
      const el = e.target instanceof Element ? e.target : null;
      // Any press outside the hold menu dismisses it.
      if (this.ui.ctx && !el?.closest('#ctxmenu')) {
        this.ui.ctx = null;
        this.invalidate();
        this.render(true);
      }
      // Map labels open their own hold menu, so they must not freeze rendering.
      if (el && !(el instanceof HTMLCanvasElement) && !el.closest('#labels')) this.pointerHeld = true;
    });
    const release = (): void => {
      if (!this.pointerHeld) return;
      // Defer past the click event that follows pointerup.
      window.setTimeout(() => {
        this.pointerHeld = false;
        this.render(true);
      }, 0);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.bindPanelDrag();

    // Shelf forms: fields are mirrored into view state as typed, so a redraw
    // never loses a half-written number and totals follow the keystrokes.
    root.addEventListener('input', (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return;
      if (el.dataset['field'] === 'finderQuery') {
        this.ui.finder = { open: true, query: el.value, index: 0 };
        this.invalidate();
        return;
      }
      if (el.dataset['field'] === 'codexQuery') {
        this.ui.codexQuery = el.value;
        this.invalidate();
        return;
      }
      const field = el.dataset['field'] as keyof ShelfState | undefined;
      if (!field || !SHELF_FIELDS.has(field)) return;
      if (field === 'createTag') el.value = el.value.toUpperCase();
      (this.ui.shelf as unknown as Record<string, string>)[field] = el.value;
      // An error clears the moment the field becomes valid.
      if (field === 'createName' && ALLIANCE_NAME_RE.test(el.value)) this.ui.shelf.createErrors.name = '';
      if (field === 'createTag' && ALLIANCE_TAG_RE.test(el.value)) this.ui.shelf.createErrors.tag = '';
      this.invalidate();
    });
    root.addEventListener('focusout', (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !el.dataset['validate']) return;
      this.validateCreate(el.dataset['validate']);
      this.invalidate();
    });
    root.addEventListener('keydown', (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.id === 'finder-input' && this.finderKey(e)) {
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter' && el.dataset['enter']) {
        e.preventDefault();
        // Redraw first so the button's enabled state and data match the field.
        this.invalidate();
        this.render(true);
        const button = this.root.querySelector<HTMLButtonElement>(`[data-act="${el.dataset['enter']}"]`);
        if (button && !button.disabled) button.click();
      } else if (e.key === 'Escape') {
        el.blur();
      }
    });
  }

  /**
   * Move the Fleet and Selection panels by their grips (FFXIV's HUD layout,
   * WoW's Edit Mode). Positions are kept per panel on this device and put back
   * on load; Settings has a reset. Phones keep the fixed layout.
   */
  private bindPanelDrag(): void {
    const apply = (): void => {
      const saved = readPanels();
      for (const id of ['roster', 'inspector'] as const) {
        const el = this.regions.get(id);
        const p = saved[id];
        if (!el) continue;
        if (p && window.innerWidth > 900) {
          el.style.left = `${Math.min(window.innerWidth - 120, Math.max(0, p.left))}px`;
          el.style.top = `${Math.min(window.innerHeight - 80, Math.max(0, p.top))}px`;
          el.style.right = 'auto';
          if (p.width) el.style.width = `${p.width}px`;
        } else {
          el.style.left = el.style.top = el.style.right = el.style.width = '';
        }
      }
    };
    apply();
    window.addEventListener('resize', apply);
    this.applyPanels = apply;
    this.root.addEventListener('pointerdown', (e) => {
      const grip = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-drag]') : null;
      if (!grip || window.innerWidth <= 900) return;
      const id = grip.dataset['drag'] as 'roster' | 'inspector';
      const el = this.regions.get(id);
      if (!el) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const dx = e.clientX - box.left;
      const dy = e.clientY - box.top;
      el.classList.add('dragging');
      const move = (ev: PointerEvent): void => {
        el.style.left = `${Math.min(window.innerWidth - 120, Math.max(0, ev.clientX - dx))}px`;
        el.style.top = `${Math.min(window.innerHeight - 80, Math.max(0, ev.clientY - dy))}px`;
        el.style.right = 'auto';
      };
      const up = (): void => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        el.classList.remove('dragging');
        const saved = readPanels();
        const r = el.getBoundingClientRect();
        saved[id] = { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width) };
        safeSet('starfall.panels', JSON.stringify(saved));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    // A panel resized by its corner keeps that width.
    for (const id of ['roster', 'inspector'] as const) {
      const el = this.regions.get(id);
      if (!el || typeof ResizeObserver === 'undefined') continue;
      let timer = 0;
      new ResizeObserver(() => {
        if (window.innerWidth <= 900 || !el.style.width) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          const saved = readPanels();
          const r = el.getBoundingClientRect();
          if (saved[id]) {
            saved[id] = { ...saved[id], width: Math.round(r.width) };
            safeSet('starfall.panels', JSON.stringify(saved));
          }
        }, 300);
      }).observe(el);
    }
  }

  private applyPanels: () => void = () => {};

  /** Alliance form, checked on blur the way the server checks it. */
  private validateCreate(field: string): void {
    const shelf = this.ui.shelf;
    if (field === 'name') {
      shelf.createErrors.name =
        shelf.createName && !ALLIANCE_NAME_RE.test(shelf.createName) ? 'Alliance names are 3 to 24 letters, digits, spaces, hyphens or apostrophes, starting and ending with a letter or digit.' : '';
    }
    if (field === 'tag') shelf.createErrors.tag = shelf.createTag && !ALLIANCE_TAG_RE.test(shelf.createTag) ? 'Tags are 2 to 5 capital letters.' : '';
  }

  /** Which Shelf tab and chat channel are showing, for the social client's polling. */
  private shelfFocus(): { open: boolean; tab: string; channel: string } {
    const ui = this.ui;
    const want = ui.tabs['shelf'];
    const tab = TABS['shelf']?.some((t) => t.id === want) ? (want ?? 'chat') : 'chat';
    const channel = chatChannel(this.host, ui);
    // The slide-out chat counts as the chat tab being open.
    if (ui.chatbar && ui.drawer !== 'shelf' && !ui.title) return { open: true, tab: 'chat', channel };
    return { open: ui.drawer === 'shelf' && !ui.title, tab, channel };
  }

  /** True while a scene or dialog is on screen and time should stand still. */
  blocking(): boolean {
    return this.ui.title || this.ui.modal !== null || this.ui.scene !== null;
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Re-render changed regions, at most five times a second unless forced. */
  render(force = false): void {
    if (this.pointerHeld) return;
    const now = performance.now();
    if (!force && (!this.dirty || now - this.lastRender < 200)) return;
    this.lastRender = now;
    this.dirty = false;
    if (!this.ui.title) this.pump();

    const { host, ui } = this;
    host.social.self = host.online().name;
    host.social.poll(this.shelfFocus());
    this.paint('topbar', renderTopbar(host, ui));
    this.paint('rail', renderRail(host, ui));
    this.applyCosmetics(host.state());
    this.paint('title', ui.title ? this.titleHtml() : '');
    this.paint('roster', renderFleetPanel(host, ui));
    this.paint('inspector', renderInspector(host, ui));
    this.paint('hint', renderHint(host, ui));
    this.paint('needs', renderNeeds(host, ui));
    this.paint('radar', renderRadar(host, ui));
    this.paint('command', renderCommand(host, ui));
    this.root.classList.toggle('commanding', ui.selectedShip !== null && !ui.title);
    this.paint('finder', ui.title ? '' : renderFinder(host, ui));
    this.paint('tracker', ui.tracker && !ui.title ? renderTracker(host) : '');
    this.regions.get('tracker')?.toggleAttribute('hidden', !ui.tracker || ui.title);
    this.paint('ticker', renderTicker(host));
    this.paint('drawer', renderDrawer(host, ui));
    if (ui.drawer && !ui.visited.includes(ui.drawer)) {
      ui.visited = [...ui.visited, ui.drawer];
      safeSet('starfall.visited', JSON.stringify(ui.visited));
    }
    this.followChat();
    this.paint('modal', ui.scene ? this.sceneHtml() : ui.modal ? this.modalHtml(ui.modal) : '');
    this.paint('chatbar', ui.drawer === 'shelf' ? '' : renderChatBar(host, ui));
    this.regions.get('chatbar')?.classList.toggle('open', ui.chatbar);
    this.paint('ctxmenu', renderContext(host, ui));
    this.placeContext();
    this.paint(
      'mobilenav',
      `<button data-act="sheet" data-v="roster" class="${ui.sheet === 'roster' ? 'on' : ''}">Fleet</button>
       <button data-act="sheet" data-v="inspector" class="${ui.sheet === 'inspector' ? 'on' : ''}">Selected</button>`,
    );

    this.regions.get('drawer')?.toggleAttribute('hidden', !ui.drawer);
    const modal = this.regions.get('modal');
    modal?.toggleAttribute('hidden', !ui.scene && !ui.modal);
    modal?.classList.toggle('scene-mode', ui.scene !== null);
    this.regions.get('title')?.toggleAttribute('hidden', !ui.title);
    this.root.classList.toggle('titled', ui.title);
    this.root.classList.toggle('cinema', ui.scene !== null);
    this.paint('dock', this.dockHtml());
    this.regions.get('roster')?.classList.toggle('collapsed', ui.hidden.roster);
    this.regions.get('inspector')?.classList.toggle('collapsed', ui.hidden.inspector);
    this.regions.get('roster')?.classList.toggle('open', ui.sheet === 'roster');
    this.regions.get('inspector')?.classList.toggle('open', ui.sheet === 'inspector');
    if (!ui.title) {
      this.trackGoals();
      this.trackReports();
      this.floatGains();
      this.checkAway();
    } else {
      this.lastGauges = null;
    }
  }

  /* ------------------------------------------------- gains, return summary */

  /** Numbers that rise off the top-bar gauges when credits or stock change. */
  private floatGains(): void {
    const state = this.host.state();
    const now: Record<string, number> = { credits: state.credits, alloy: state.stock.alloy, silicate: state.stock.silicate, volatile: state.stock.volatile };
    const before = this.lastGauges;
    this.lastGauges = now;
    if (!before || this.ui.modal || this.ui.scene) return;
    for (const key of Object.keys(now)) {
      const delta = (now[key] ?? 0) - (before[key] ?? 0);
      if (!delta) continue;
      const gauge = this.root.querySelector<HTMLElement>(`#topbar .gauge.${key}`);
      if (!gauge) continue;
      const r = gauge.getBoundingClientRect();
      const el = document.createElement('span');
      el.className = `gain ${delta > 0 ? 'up' : 'down'}`;
      el.textContent = `${delta > 0 ? '+' : '−'}${num(Math.abs(delta))}`;
      el.style.left = `${Math.round(r.left + 30)}px`;
      el.style.top = `${Math.round(r.bottom - 4)}px`;
      this.root.appendChild(el);
      window.setTimeout(() => el.remove(), 1900);
    }
  }

  /**
   * Battle reports read, per campaign on this device. A campaign seen for the
   * first time counts everything before now as read. Opening the Reports tab
   * marks everything read.
   */
  private trackReports(): void {
    const state = this.host.state();
    const on = this.host.online();
    if (on.signedIn && on.status !== 'ok') return;
    const key = `${this.seenKey()}.reports`;
    if (key !== this.reportsKeyLoaded) {
      this.reportsKeyLoaded = key;
      const saved = Number(safeGet(key) ?? NaN);
      this.ui.reportsRead = Number.isFinite(saved) ? saved : (state.reports.at(-1)?.id ?? 0);
      safeSet(key, String(this.ui.reportsRead));
    }
    const last = state.reports.at(-1)?.id ?? 0;
    const reading = this.ui.drawer === 'overview' && this.ui.tabs['overview'] === 'reports';
    if (reading && last > this.ui.reportsRead) {
      // Shown once as new, then marked.
      window.setTimeout(() => {
        this.ui.reportsRead = last;
        safeSet(key, String(last));
        this.invalidate();
      }, 4000);
    }
  }

  /** Tick goals as they are reached and announce each one with the next. */
  private trackGoals(): void {
    const state = this.host.state();
    const rows = goalStates(state, this.ui.goalsDone);
    const reached = rows.filter((r) => r.p >= 1).map((r) => r.goal.id);
    if (this.goalsSeen === null) {
      // The first look at a campaign: what is already done is not news.
      this.goalsSeen = new Set(reached);
    }
    const fresh = reached.filter((id) => !this.goalsSeen!.has(id) && !this.ui.goalsDone.includes(id));
    for (const id of reached) this.goalsSeen.add(id);
    const add = reached.filter((id) => !this.ui.goalsDone.includes(id));
    if (add.length) {
      this.ui.goalsDone = [...this.ui.goalsDone, ...add];
      safeSet('starfall.goals', JSON.stringify(this.ui.goalsDone));
    }
    if (fresh.length) {
      const goal = GOALS.find((g) => g.id === fresh[0]);
      const next = nextGoal(state, this.ui.goalsDone);
      this.toast(`Goal done: ${goal?.title ?? ''}.${next ? ` Next: ${next.title}.` : ' Every goal in the handbook is done.'}`, 'good');
      play('confirm');
    }
  }

  /** Which campaign the "last seen" mark belongs to. */
  private seenKey(): string {
    const on = this.host.online();
    return on.signedIn ? `starfall.seen.online.${on.name}` : 'starfall.seen.offline';
  }

  /**
   * Once per session, when the campaign is on screen, show what happened since
   * the player last looked; then keep the mark current.
   */
  private checkAway(): void {
    const state = this.host.state();
    const on = this.host.online();
    if (on.signedIn && on.status !== 'ok') return;
    const key = this.seenKey();
    if (!this.awayChecked) {
      this.awayChecked = true;
      const since = Number(safeGet(key) ?? NaN);
      const body = Number.isFinite(since) && since < state.time ? awaySummary(state, since) : null;
      if (body) {
        this.queue.push({ kind: 'modal', spec: { kicker: 'Welcome back', title: 'While you were away', body, dismiss: 'Collect and carry on' } });
      }
    }
    const now = performance.now();
    if (now - this.lastSeenWrite > 5000) {
      this.lastSeenWrite = now;
      safeSet(key, String(state.time));
    }
  }

  /** Arrows, Enter and Esc inside the finder, wherever the focus is. */
  private finderKey(e: KeyboardEvent): boolean {
    if (!(this.ui.finder.open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape'))) return false;
    {
      e.preventDefault();
      if (e.key === 'Escape') this.ui.finder = { ...this.ui.finder, open: false };
      else if (e.key === 'Enter') {
        const rows = this.root.querySelectorAll<HTMLElement>('#finder .find-row');
        const row = rows[Math.min(this.ui.finder.index, rows.length - 1)];
        (row?.querySelector<HTMLElement>(e.shiftKey ? '.find-send' : '.find-go') ?? row?.querySelector<HTMLElement>('.find-go'))?.click();
      } else {
        const count = this.root.querySelectorAll('#finder .find-row').length;
        const step = e.key === 'ArrowDown' ? 1 : -1;
        this.ui.finder = { ...this.ui.finder, index: count ? (this.ui.finder.index + step + count) % count : 0 };
      }
      this.invalidate();
      this.render(true);
      return true;
    }
  }

  private openFinder(): void {
    this.ui.finder = { open: true, query: '', index: 0 };
    this.ui.ctx = null;
    this.ui.account = false;
    this.invalidate();
    this.render(true);
    this.root.querySelector<HTMLInputElement>('#finder-input')?.focus();
  }

  /** Select the next idle ship after the current one, and bring the camera to it. */
  private nextIdle(): void {
    const idle = idleShips(this.host.state());
    if (!idle.length) {
      this.toast('Every ship has orders.', 'good');
      return;
    }
    const at = idle.findIndex((s) => s.id === this.ui.selectedShip);
    const ship = idle[(at + 1) % idle.length]!;
    this.pickShip(ship.id);
    this.ui.drawer = null;
    this.host.focusShip(ship.id);
  }

  /** Ctrl+digit binds the selection to a group; the digit selects it; twice quickly focuses it. */
  private groupKey(digit: string, bind: boolean): void {
    const ui = this.ui;
    if (bind) {
      const ids = ui.selectedShip !== null ? [ui.selectedShip, ...ui.group.filter((g) => g !== ui.selectedShip)] : [];
      if (!ids.length) {
        this.toast('Select ships first, then Ctrl and a number to make a group.', 'warn');
        return;
      }
      this.groups[digit] = ids;
      safeSet('starfall.groups', JSON.stringify(this.groups));
      this.toast(`Group ${digit}: ${ids.length} ship${ids.length === 1 ? '' : 's'}. Press ${digit} to select it.`, 'good');
      return;
    }
    const ships = this.host.state().ships;
    const ids = (this.groups[digit] ?? []).filter((id) => ships.some((s) => s.id === id));
    if (!ids.length) {
      this.toast(`Group ${digit} is empty. Select ships and press Ctrl+${digit}.`, 'warn');
      return;
    }
    const now = performance.now();
    const again = this.lastGroupKey.key === digit && now - this.lastGroupKey.at < 450;
    this.lastGroupKey = { key: digit, at: now };
    ui.selectedShip = ids[0]!;
    ui.group = ids.slice(1);
    ui.selectedNode = null;
    ui.pending = null;
    ui.sheet = 'inspector';
    play('click');
    if (again) this.host.focusShip(ids[0]!);
  }

  /** Newest chat line at the bottom: scroll there when the log appears or grows. */
  private followChat(): void {
    const log = this.root.querySelector('#chat-log');
    if (!log) {
      this.chatLog = null;
      return;
    }
    const last = log.lastElementChild?.getAttribute('data-id') ?? '';
    if (log !== this.chatLog || last !== this.chatLast) {
      this.chatLog = log;
      this.chatLast = last;
      log.scrollTop = log.scrollHeight;
    }
  }

  /** Keep the hold menu beside the press point and fully on screen. */
  private placeContext(): void {
    const el = this.regions.get('ctxmenu');
    if (!el) return;
    const ctx = this.ui.ctx;
    el.toggleAttribute('hidden', !ctx || el.childElementCount === 0);
    if (!ctx) return;
    const pad = 10;
    if (el.querySelector('.ctx-radial')) {
      // Centre the ring on the press point, pulled in so the whole ring shows.
      const r = window.innerWidth < 700 ? 118 : 138;
      el.style.left = `${Math.min(window.innerWidth - r - pad, Math.max(r + pad, ctx.x))}px`;
      el.style.top = `${Math.min(window.innerHeight - r - 60, Math.max(r + pad + 50, ctx.y))}px`;
      return;
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = Math.min(window.innerWidth - w - pad, Math.max(pad, ctx.x + 14));
    const y = Math.min(window.innerHeight - h - pad, Math.max(pad, ctx.y - 18));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  private paint(id: RegionId, html: string): void {
    if (this.cache.get(id) === html) return;
    this.cache.set(id, html);
    const el = this.regions.get(id);
    if (!el) return;
    // Patched in place, so buttons keep their identity and scroll positions
    // survive a countdown ticking beside them.
    morph(el, html);
  }

  /** Chips for anything minimised, and tabs to bring back folded panels. */
  private dockHtml(): string {
    const ui = this.ui;
    const chips: string[] = [];
    if (ui.minimized?.kind === 'screen') {
      const id = ui.minimized.id;
      const screen = SCREENS.find((sc) => sc.id === id);
      chips.push(`<button class="dock-chip" data-act="dock-restore">${icon(id, 16)}<span>${esc(screen?.title ?? 'Screen')}</span>${icon('caret', 14)}</button>`);
    } else if (ui.minimized?.kind === 'modal') {
      chips.push(`<button class="dock-chip" data-act="dock-restore">${icon('help', 16)}<span>${esc(ui.minimized.spec.title)}</span>${icon('caret', 14)}</button>`);
    }
    if (ui.hidden.roster) chips.push(`<button class="dock-chip quiet" data-act="panel-toggle" data-v="roster">${icon('fleet', 16)}<span>Fleet panel</span></button>`);
    if (ui.hidden.inspector) chips.push(`<button class="dock-chip quiet" data-act="panel-toggle" data-v="inspector">${icon('scan', 16)}<span>Selection panel</span></button>`);
    return chips.join('');
  }

  private modalHtml(m: ModalSpec): string {
    const art = m.art ? artLayer(m.art.group, m.art.id, 'modal-art-img') : '';
    return `<div class="modal-card${m.wide ? ' wide' : ''}${art ? ' has-art' : ''}" role="dialog" aria-modal="true" aria-label="${esc(m.title)}" data-key="modal-${esc(m.title)}">
      <div class="modal-chrome">
        ${m.confirm ? '' : `<button data-act="minimize-modal" aria-label="Minimise" title="Minimise: restore from the chip at the bottom">${icon('minimize', 16)}</button>`}
        <button data-act="close-modal" aria-label="Close">${icon('close', 16)}</button>
      </div>
      ${art ? `<div class="modal-art">${art}<div class="modal-art-shade"></div></div>` : ''}
      ${m.kicker ? `<p class="kicker">${esc(m.kicker)}</p>` : ''}
      <h1>${esc(m.title)}</h1>
      <div class="modal-body">${m.dynamic === 'settings' ? this.settingsHtml() : m.dynamic === 'profile' ? renderProfileCard(this.host, m.subject ?? '') : m.dynamic === 'profile-edit' ? renderProfileEditor(this.host, this.ui) : m.body}</div>
      <div class="actions">
        ${m.confirm ? `<button class="primary danger" data-act="${m.confirm.act}">${esc(m.confirm.label)}</button>` : ''}
        <button class="${m.confirm ? '' : 'primary'}" data-act="close-modal">${esc(m.dismiss)}</button>
      </div>
    </div>`;
  }

  private settingsHtml(): string {
    const q = this.host.quality();
    const size = this.host.renderSize();
    const option = (id: string, label: string, note: string): string =>
      `<button data-act="quality" data-v="${id}" class="option${q === id ? ' on' : ''}" aria-pressed="${q === id}"><b>${label}</b><span>${note}</span></button>`;
    return `<h4>Graphics</h4>
      <div class="options">
        ${option('performance', 'Performance', 'Native resolution capped at 1×, no bloom. For older phones and laptops.')}
        ${option('high', 'High', 'Up to 2× resolution with bloom and filmic tone mapping.')}
        ${option('ultra', 'Ultra, 4K', 'Renders a 3840-pixel-wide frame and scales it to the window. Needs a strong graphics card.')}
      </div>
      <p class="fine">Rendering now at ${size.width} × ${size.height} pixels.</p>
      <h4>Interface size</h4>
      <div class="options">
        ${(['smaller', 'auto', 'larger'] as const)
          .map(
            (id) =>
              `<button data-act="uiscale" data-v="${id}" class="option${this.host.uiSize() === id ? ' on' : ''}" aria-pressed="${this.host.uiSize() === id}"><b>${id === 'auto' ? 'Auto' : id === 'smaller' ? 'Smaller' : 'Larger'}</b><span>${
                id === 'auto' ? 'Follows the window: larger on 4K and high-DPI screens, a little smaller on small laptops.' : id === 'smaller' ? 'More map, smaller panels and text.' : 'Bigger panels and text, easier to read from a distance.'
              }</span></button>`,
          )
          .join('')}
      </div>
      <p class="fine">Panels are at ${Math.round(this.host.uiZoom() * 100)}% for this window. The map always renders at full resolution.</p>
      <h4>Layout</h4>
      <p class="fine">Drag the Fleet and Selection panels by the ⠿ grip at their top left, and widen them from the bottom right corner. Positions are kept on this device.</p>
      <div class="options"><button data-act="panels-reset" class="option"><b>Reset panel positions</b><span>Put both panels back where they started.</span></button></div>
      <h4>Sound</h4>
      <div class="options">
        <button data-act="mute" class="option${this.host.muted() ? '' : ' on'}"><b>${this.host.muted() ? 'Sound is off' : 'Sound is on'}</b><span>Effects and ambient music. Select to switch.</span></button>
      </div>`;
  }

  private titleHtml(): string {
    const has = this.host.hasSave();
    const on = this.host.online();
    return `${artLayer('title', 'main', 'title-art')}<div class="title-shade"></div>
      <div class="title-block">
      <p class="title-kicker">Badger Studios presents</p>
      <h1>Starfall<span>Dominion</span></h1>
      <p class="title-sub">A hundred years ago the Vantor Shelf went quiet in a single hour. Somebody is still keeping the books.</p>
      <div class="title-modes">
        <section class="mode${on.signedIn ? '' : ' primary-mode'}">
          <h2>Campaign</h2>
          <p>Solo, on this device. Three chapters, three endings, 500 activities. Saved in this browser; nothing here carries to the Shelf.</p>
          <div class="mode-actions">
            <button class="${on.signedIn ? '' : 'primary'}" data-act="title-campaign">${has ? 'Continue campaign' : 'Begin campaign'}</button>
            ${has ? '<button data-act="ask-new">New campaign</button>' : ''}
          </div>
        </section>
        <section class="mode${on.signedIn ? ' primary-mode' : ''}${on.available ? '' : ' off'}">
          <h2>The Shelf online</h2>
          <p>${
            on.available
              ? 'The persistent world: your commander lives on the server, keeps running while you are away, and shares the Shelf with other players. Separate from the campaign.'
              : 'The persistent world. Not available from this copy of the game: open the alpha at starfall.badgerstudios.net.'
          }</p>
          <div class="mode-actions">
            ${
              on.signedIn
                ? `<button class="primary" data-act="title-online">Continue as ${esc(on.name)}</button><button data-act="online-out">Sign out</button>`
                : `<button class="${on.available ? 'primary' : ''}" data-act="title-online" ${on.available ? '' : 'disabled'}>Sign in or create a commander</button>`
            }
          </div>
        </section>
      </div>
      <div class="title-actions"><button data-act="settings">Settings</button></div>
      <p class="title-foot">Build 0.14${on.signedIn ? ` · signed in as ${esc(on.name)}` : ''}</p>
    </div>`;
  }

  /* ---------------------------------------------------------------- scenes */

  /** Show the next queued scene or dialog if nothing is on screen. */
  private pump(): void {
    while (!this.blocking() && this.queue.length > 0) {
      const next = this.queue.shift();
      if (!next) break;
      if (next.kind === 'modal') {
        this.ui.modal = next.spec;
        break;
      }
      const scene = SCENE_BY_ID[next.id];
      if (!scene) continue;
      if (next.choiceOnly) {
        if (!this.choiceOpen(scene.choiceId)) continue;
        this.ui.scene = { sceneId: scene.id, index: 0, phase: 'choice', optionId: null };
      } else {
        this.ui.scene = { sceneId: scene.id, index: 0, phase: 'lines', optionId: null };
        play('line');
      }
    }
  }

  /** Whether a choice can be answered right now. */
  private choiceOpen(choiceId: string | undefined): boolean {
    if (!choiceId) return false;
    const def = CHOICE_BY_ID[choiceId];
    const state = this.host.state();
    if (!def || state.choices[choiceId] !== undefined) return false;
    return state.missions[def.mission]?.phase === 'active';
  }

  private currentLine(): SceneLine | null {
    const cursor = this.ui.scene;
    if (!cursor) return null;
    const scene = SCENE_BY_ID[cursor.sceneId];
    if (!scene) return null;
    if (cursor.phase === 'lines') return scene.lines[cursor.index] ?? null;
    if (cursor.phase === 'reply') {
      const option = CHOICE_BY_ID[scene.choiceId ?? '']?.options.find((o) => o.id === cursor.optionId);
      return option?.reply[cursor.index] ?? null;
    }
    return null;
  }

  private advanceScene(skip = false): void {
    const cursor = this.ui.scene;
    if (!cursor) return;
    const scene = SCENE_BY_ID[cursor.sceneId];
    if (!scene) {
      this.ui.scene = null;
      return;
    }
    if (cursor.phase === 'choice') return;

    const total =
      cursor.phase === 'lines'
        ? scene.lines.length
        : (CHOICE_BY_ID[scene.choiceId ?? '']?.options.find((o) => o.id === cursor.optionId)?.reply.length ?? 0);

    if (!skip && cursor.index + 1 < total) {
      cursor.index += 1;
      play('line');
      return;
    }
    if (cursor.phase === 'lines' && this.choiceOpen(scene.choiceId)) {
      cursor.phase = 'choice';
      cursor.index = 0;
      play('alert');
      return;
    }
    this.ui.scene = null;
  }

  /** The place a scene happens, painted behind it; endings get their own art. */
  private sceneBackdrop(sceneId: string): string {
    const [head, tail] = sceneId.split(':');
    const layer = head === 'ending' && tail ? artLayer('endings', tail, 'scene-bg') : MISSION_BY_ID[head ?? ''] ? artLayer('locations', missionPlace(head ?? ''), 'scene-bg') : '';
    return layer ? `<div class="scene-backdrop" data-key="bg-${esc(sceneId)}">${layer}</div>` : '';
  }

  private sceneHtml(): string {
    const cursor = this.ui.scene;
    if (!cursor) return '';
    const scene = SCENE_BY_ID[cursor.sceneId];
    if (!scene) return '';

    if (cursor.phase === 'choice') {
      const def = CHOICE_BY_ID[scene.choiceId ?? ''];
      if (!def) return '';
      const trust = trustCount(this.host.state());
      const options = def.options
        .map((o) => {
          const locked = (o.requiresTrust ?? 0) > trust;
          return `<button class="choice${locked ? ' locked' : ''}" data-act="choose" data-v="${def.id}" data-o="${o.id}" ${locked ? 'disabled' : ''}>
            <span>${esc(o.label)}</span>${locked ? `<em>${esc(o.lockedText ?? 'Not available.')}</em>` : ''}</button>`;
        })
        .join('');
      return `${this.sceneBackdrop(cursor.sceneId)}<div class="scene-card choice-card" role="dialog" aria-modal="true" aria-label="Decision">
        <p class="kicker">Your decision, ${esc(MISSION_BY_ID[def.mission]?.name ?? '')}</p>
        <p class="prompt">${esc(def.prompt)}</p>
        <div class="choices">${options}</div>
        <div class="actions"><button data-act="scene-later">Decide later</button></div>
      </div>`;
    }

    const line = this.currentLine();
    if (!line) return '';
    const who = CHARACTER_BY_ID[line.who];
    const total =
      cursor.phase === 'lines'
        ? scene.lines.length
        : (CHOICE_BY_ID[scene.choiceId ?? '']?.options.find((o) => o.id === cursor.optionId)?.reply.length ?? 0);
    const last = cursor.index + 1 >= total;
    const leadsToChoice = cursor.phase === 'lines' && last && this.choiceOpen(scene.choiceId);

    // Words fade in one after another, like a transcript arriving.
    const words = line.text
      .split(' ')
      .map((w, i) => `<span style="animation-delay:${Math.min(i * 26, 2600)}ms">${esc(w)}</span>`)
      .join(' ');

    return `${this.sceneBackdrop(cursor.sceneId)}<div class="scene-card${line.who === 'tally' ? ' custodian' : ''}" role="dialog" aria-modal="true" aria-label="${esc(who?.name ?? 'Dialogue')}">
      <div class="portrait" data-key="${esc(line.who)}">${portraitLayer(line.who, portrait(who), 'scene-portrait')}</div>
      <div class="scene-text">
        <header><div><h2>${esc(who?.name ?? '')}</h2><p>${emblem(who?.faction ?? 'tallow', 16)}${esc(who?.title ?? '')}</p></div>
          <span class="scene-count">${cursor.index + 1} of ${total}</span></header>
        <p class="line" data-key="${cursor.sceneId}:${cursor.phase}:${cursor.index}" aria-label="${esc(line.text)}">${words}</p>
        <div class="actions">
          ${!last ? '<button data-act="scene-skip">Skip</button>' : ''}
          <button class="primary" data-act="scene-next">${leadsToChoice ? 'Respond' : last ? 'Continue' : 'Next'}</button>
        </div>
      </div>
    </div>`;
  }

  /* --------------------------------------------------------------- intents */

  private send(cmd: Command): SimEvent[] {
    const events = this.host.send(cmd);
    this.onEvents(events);
    this.invalidate();
    return events;
  }

  /** A passing ship was tapped on the map: open its people's entry. */
  openPeople(id: string): void {
    this.ui.people = id;
    this.ui.drawer = 'overview';
    this.ui.tabs = { ...this.ui.tabs, overview: 'peoples' };
    this.invalidate();
  }

  /** Worn cosmetics: the label colour on your own ship names, the frame around your emblem. */
  private applyCosmetics(state: GameState): void {
    const label = state.equipped?.label ? STORE_ITEM_BY_ID[state.equipped.label]?.colour : undefined;
    const frame = state.equipped?.frame ? STORE_ITEM_BY_ID[state.equipped.frame]?.colour : undefined;
    const key = `${label ?? ''}|${frame ?? ''}`;
    if (key === this.cosmeticKey) return;
    this.cosmeticKey = key;
    const root = document.documentElement;
    if (label) root.style.setProperty('--own-label', label);
    else root.style.removeProperty('--own-label');
    if (frame) root.style.setProperty('--own-frame', frame);
    else root.style.removeProperty('--own-frame');
    root.classList.toggle('worn-label', !!label);
    root.classList.toggle('worn-frame', !!frame);
  }

  private cosmeticKey = '';

  toast(text: string, tone: 'info' | 'good' | 'warn' | 'bad' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => el.classList.add('out'), 3600);
    window.setTimeout(() => el.remove(), 4200);
  }

  /** React to simulation events with feedback. Never alters canonical state. */
  onEvents(events: SimEvent[]): void {
    if (events.length) this.invalidate();
    const state = this.host.state();
    for (const e of events) {
      switch (e.type) {
        case 'rejected':
          this.toast(e.message, 'warn');
          play('bad');
          break;
        case 'mission_accepted':
          this.queue.push({ kind: 'scene', id: `${e.missionId}:brief` });
          play('confirm');
          break;
        case 'objective_complete':
          if (SCENE_BY_ID[`${e.missionId}:obj${e.index}`]) {
            this.queue.push({ kind: 'scene', id: `${e.missionId}:obj${e.index}` });
          }
          break;
        case 'mission_objectives_complete':
          this.toast(`${MISSION_BY_ID[e.missionId]?.name ?? 'Contract'}: objectives complete.`, 'good');
          play('good');
          break;
        case 'survey_complete':
          this.toast(`Survey of ${nodeName(e.node)} complete.`, 'good');
          play('arrive');
          break;
        case 'engagement_round': {
          const force = state.hostiles[e.node];
          if (force?.doctrine) this.lastDoctrine.set(e.node, force.doctrine);
          const list = this.battles.get(e.shipId) ?? [];
          list.push(e);
          this.battles.set(e.shipId, list);
          play('engage');
          break;
        }
        case 'engagement_resolved': {
          const rounds = this.battles.get(e.shipId) ?? [];
          this.battles.delete(e.shipId);
          const ship = state.ships.find((s) => s.id === e.shipId);
          const dealt = rounds.reduce((t, r) => t + r.dealt, 0);
          const taken = rounds.reduce((t, r) => t + r.taken, 0);
          const rows = rounds
            .map(
              (r) =>
                `<tr><td>${r.round}</td><td class="pos">${num(r.dealt)}</td><td>${num(r.hostileLeft)}</td><td class="neg">${num(r.taken)}</td><td>${num(r.hullLeft)}</td></tr>`,
            )
            .join('');
          const doctrine = state.hostiles[e.node]?.doctrine ?? this.lastDoctrine.get(e.node);
          this.queue.push({
            kind: 'modal',
            spec: {
              wide: true,
              ...(doctrine ? { art: { group: 'hostiles' as const, id: doctrine } } : { art: { group: 'locations' as const, id: e.node } }),
              kicker: `Engagement report, ${nodeName(e.node)}`,
              title: e.won ? 'Line broken' : 'Forced to break off',
              body: `<p>${
                e.won
                  ? `${esc(ship?.name ?? 'Your ship')} cleared the site in ${rounds.length} ${rounds.length === 1 ? 'round' : 'rounds'}. Salvage recovered: ${num(e.salvage)} credits.`
                  : `${esc(ship?.name ?? 'Your ship')} withdrew with the hull failing. The ${num(dealt)} damage dealt stays dealt: the next sortie starts against what is left. Repair at Tallow first.`
              }</p>
              <div class="table-wrap"><table>
                <thead><tr><th>Round</th><th>Damage dealt</th><th>Hostile left</th><th>Damage taken</th><th>Hull left</th></tr></thead>
                <tbody>${rows}</tbody>
                <tfoot><tr><th>Total</th><th>${num(dealt)}</th><th></th><th>${num(taken)}</th><th></th></tr></tfoot>
              </table></div>`,
              dismiss: 'Continue',
            },
          });
          play(e.won ? 'good' : 'bad');
          break;
        }
        case 'blueprint_acquired':
          this.toast(`Blueprint acquired: ${HULL_BY_ID[e.hullId]?.className ?? 'new hull'}.`, 'good');
          play('good');
          break;
        case 'drone_recalled':
          if (e.reason !== 'order') this.toast(`Drone returned from ${nodeName(e.node)}: ${e.reason === 'hostiles' ? 'hostiles on site' : 'site exhausted'}.`, 'warn');
          break;
        case 'wreck_found':
          this.toast(`Wreck located at ${nodeName(e.node)}: ${WRECK_BY_ID[e.wreckId]?.name ?? 'unknown hull'}. Send a ship to tow it home.`, 'good');
          play('good');
          break;
        case 'wreck_recovered':
          this.toast(`${WRECK_BY_ID[e.wreckId]?.name ?? 'Wreck'} under tow. Dock at Tallow to deliver it.`, 'info');
          break;
        case 'wreck_delivered':
          this.toast(`${WRECK_BY_ID[e.wreckId]?.name ?? 'Wreck'} is in the fleet yard. Restore it from the Shipyard.`, 'good');
          play('good');
          break;
        case 'hostiles_appeared':
          this.toast(`Hostile force at ${nodeName(e.node)}, strength ${e.strength}.`, 'warn');
          play('alert');
          break;
        case 'incursion_began':
          this.toast(`Incursion: ${e.name} hold ${nodeName(e.node)}, strength ${e.strength}. Mining and work there stop until they are broken or leave.`, 'warn');
          play('alert');
          break;
        case 'incursion_ended':
          this.toast(`${e.name} drift off from ${nodeName(e.node)}. The site is open again.`, 'info');
          break;
        case 'resources_bought':
          this.toast(`Bought ${num(e.amount)} ${e.resource} for ${num(e.credits)} credits.`, 'info');
          play('confirm');
          break;
        case 'fleet_ordered': {
          const fleet = fleetById(state, e.fleetId);
          if (e.skipped > 0 && fleet) {
            const verb = e.order === 'move' ? 'moved' : e.order === 'stop' ? 'stopped' : e.order === 'engage' ? 'committed' : 'stood down';
            this.toast(`${fleet.name}: ${e.sent} ${verb}, ${e.skipped} ${e.skipped === 1 ? 'was' : 'were'} not able to.`, 'info');
          }
          break;
        }
        case 'fleet_changed':
          if (e.change === 'disbanded' && this.ui.fleet === e.fleetId) this.ui.fleet = null;
          if (e.change === 'disbanded' && this.ui.renaming === e.fleetId) this.ui.renaming = null;
          break;
        case 'reclaim_started':
          this.toast(`${nodeName(e.node)}: crews land for reclamation stage ${e.stage}.`, 'good');
          play('confirm');
          break;
        case 'reclaimed': {
          const site = RECLAMATION_BY_NODE[e.node];
          if (!site) break;
          if (e.stage < 3) {
            this.toast(`${nodeName(e.node)}: reclamation stage ${e.stage} complete.`, 'good');
            play('good');
            break;
          }
          this.queue.push({
            kind: 'modal',
            spec: {
              art: { group: 'locations', id: e.node },
              kicker: site.capstone ? 'The Shelf is reclaimed' : 'Outpost opened',
              title: site.outpost,
              body: site.capstone
                ? QUIETUS_CLOSE.map((line) => `<p>${esc(line)}</p>`).join('') + `<p class="fine">${esc(site.perk)}</p>`
                : `<p>${esc(site.stages[2].text)}</p><h4>Permanent</h4><p>${esc(site.perk)}</p>`,
              dismiss: 'Continue',
            },
          });
          play('good');
          break;
        }
        case 'ship_built': {
          const ship = state.ships.find((s) => s.id === e.shipId);
          this.toast(`${HULL_BY_ID[e.hullId]?.className ?? 'Hull'} commissioned${ship ? ` as ${ship.name}` : ''}.`, 'good');
          play('good');
          break;
        }
        case 'station_upgraded':
          this.toast(`${STATION_MODULE_BY_KEY[e.moduleKey]?.name ?? 'Facility'} now level ${e.level}.`, 'good');
          play('good');
          break;
        case 'node_discovered':
          this.toast(`Chart updated: ${nodeName(e.node)}.`, 'info');
          break;
        case 'ship_arrived': {
          const ship = state.ships.find((s) => s.id === e.shipId);
          if (ship) this.toast(`${ship.name} arrives at ${nodeName(e.node)}.`, 'info');
          play('arrive');
          break;
        }
        case 'activity_complete': {
          const def = ACTIVITY_BY_ID[e.activityId];
          const parts = [`${num(e.credits)} cr`];
          if (e.resource && e.amount) parts.push(`${e.amount} ${e.resource}`);
          if (e.moduleId) parts.push(`recovered ${MODULE_BY_ID[e.moduleId]?.name ?? 'a component'}`);
          if (e.damage) parts.push(`hull down ${e.damage}`);
          this.toast(`${def?.name ?? 'Activity'} done: ${parts.join(', ')}.`, e.damage ? 'warn' : 'good');
          play(e.damage ? 'alert' : 'confirm');
          break;
        }
        case 'activities_discovered':
          this.toast(
            `${e.ids.length} new ${e.ids.length === 1 ? 'activity' : 'activities'} at ${nodeName(e.node)}.`,
            'info',
          );
          play('discover');
          break;
        case 'mission_claimed': {
          const def = MISSION_BY_ID[e.missionId];
          if (!def) break;
          this.queue.push({ kind: 'scene', id: `${def.id}:debrief` });
          const finale = def.rewards.flags?.includes('chapter_3_complete');
          this.queue.push({
            kind: 'modal',
            spec: {
              art: { group: 'locations', id: missionPlace(def.id) },
              kicker: `${def.type === 'main' ? 'Main contract' : 'Side contract'} settled`,
              title: def.name,
              body: `<p>${esc(def.debrief)}</p><h4>Received</h4>${rewardList(def)}${
                finale
                  ? '<p class="fine">That is the end of the story. The Shelf stays open: your station, your fleet and every activity you have found are still yours to run.</p>'
                  : ''
              }`,
              dismiss: 'Continue',
            },
          });
          play('good');
          break;
        }
        default:
          break;
      }
    }
  }

  showIntro(): void {
    this.queue.push({
      kind: 'modal',
      spec: {
        art: { group: 'title', id: 'alt' },
        kicker: 'Reclamation licence issued',
        title: 'The Vantor Shelf',
        body: `<p>A hundred years ago the industrial belt around the gas giant Vantor went dark inside a single hour. No wreckage, no bodies. Every station intact, pressurised, and empty. The Authority called it the Quietus and sealed the system.</p>
        <p>Salvage law reopened the Shelf five years ago. You hold a new licence, a slip at Tallow Station, a survey boat and a prospector.</p>
        <h4>First steps</h4>
        <ul class="rewards">
          <li>Open <b>Contracts</b> and accept work. Ministry Verdance is waiting.</li>
          <li>Tap a ship to select it, then tap a location or any point in open space to send it there. Shift-tap adds ships to a group.</li>
          <li>Press and hold (or right-click) a ship, a location or open space for every order that applies there.</li>
          <li><b>Activities</b> lists side jobs you have found. There are 500 out there; most are still undiscovered.</li>
          <li>Time runs at 1×. Use 5× and 20× for long transits, or pause to think.</li>
        </ul>`,
        dismiss: 'Take the slip',
      },
    });
    this.invalidate();
  }

  /* --------------------------------------------------------------- map input */

  /**
   * A tap on the map. With a ship selected, a tap on a location or on open
   * space sends it (and its group) there at once; otherwise a tap selects.
   */
  tap(target: PickTarget, additive: boolean): void {
    if (this.ui.ctx) {
      this.ui.ctx = null;
      this.invalidate();
      return;
    }
    if (this.blocking()) return;
    const movers = selectedMovers(this.host.state(), this.ui);
    switch (target.kind) {
      case 'ship':
        this.pickShip(target.id, additive);
        break;
      case 'node':
        // Shift-tap adds the place to the selection's course.
        if (movers.length && additive) {
          this.queueTo({ to: target.id });
          break;
        }
        if (movers.length && this.orderToNode(target.id)) break;
        this.pickNode(target.id);
        break;
      case 'space':
        if (movers.length && additive) this.queueTo({ at: target.point });
        else if (movers.length) this.orderToPoint(target.point);
        else this.pickNothing();
        break;
      case 'none':
        this.pickNothing();
        break;
    }
  }

  /** Another player's name was tapped on the map or in a panel: show their profile card. */
  openProfile(name: string): void {
    if (!name || this.ui.title || this.ui.scene) return;
    this.ui.ctx = null;
    this.ui.modal = { kicker: 'Commander', title: name, body: '', dynamic: 'profile', subject: name, dismiss: 'Close' };
    void this.host.social.profile(name).then((r) => {
      // A name that is no longer a player (banned, mistyped) closes the empty card.
      if (!r.ok && r.status !== 0 && this.ui.modal?.dynamic === 'profile' && this.ui.modal.subject === name) {
        this.ui.modal = null;
        if (r.status !== 401) this.toast(r.error, 'warn');
      }
      this.invalidate();
      this.render(true);
    });
    this.invalidate();
    this.render(true);
  }

  /** The "My profile" editor, seeded from the saved profile (read first if it has not been). */
  private openProfileEditor(): void {
    const social = this.host.social;
    const seed = (me: ProfileView): void => {
      this.ui.shelf.editEmblem = me.emblem;
      this.ui.shelf.editTitle = me.title;
      this.ui.shelf.editBio = me.bio;
    };
    social.profileError = '';
    if (social.me) seed(social.me);
    else {
      void social.profile('').then((r) => {
        if (r.ok && this.ui.modal?.dynamic === 'profile-edit') seed(r.value);
        this.invalidate();
        this.render(true);
      });
    }
    this.ui.modal = { kicker: 'My profile', title: this.host.online().name || 'Profile', body: '', dynamic: 'profile-edit', dismiss: 'Close' };
    this.invalidate();
  }

  /** A long press or right click: open the hold menu for what is under it. */
  hold(target: PickTarget, screen: { x: number; y: number }): void {
    if (this.blocking() || target.kind === 'none') return;
    this.ui.ctx = { target, ...screen };
    play('click');
    this.invalidate();
    this.render(true);
  }

  /**
   * Send the selection to a location. Returns false when no ship would move,
   * for instance because the only selected ship is already on station there.
   */
  private orderToNode(to: string, only?: number): boolean {
    const state = this.host.state();
    const movers = only !== undefined ? state.ships.filter((s) => s.id === only) : groupFor(state, this.ui, to);
    if (!movers.length) return false;
    let sent = 0;
    // A whole fleet selected goes as one order; the rules fan it out.
    const fleet = only === undefined ? selectedFleet(state, this.ui) : null;
    if (fleet) {
      const events = this.send({ type: 'fleet_move', fleetId: fleet.id, to });
      if (!events.some((e) => e.type === 'rejected')) sent = movers.length;
    } else {
      for (const ship of movers) {
        const events = this.send({ type: 'order_travel', shipId: ship.id, to });
        if (!events.some((e) => e.type === 'rejected')) sent += 1;
      }
    }
    if (sent) {
      this.ui.pending = null;
      this.host.mark(nodePoint(to));
      play('confirm');
    }
    return true;
  }

  /** Send the selection into open space, spreading a group around the point. */
  private orderToPoint(point: Point, fleetId?: number): void {
    const state = this.host.state();
    let sent = 0;
    const fleet = fleetId !== undefined ? fleetById(state, fleetId) : selectedFleet(state, this.ui)?.fleet;
    const id = fleetId ?? selectedFleet(state, this.ui)?.id;
    if (fleet && id !== undefined) {
      const events = this.send({ type: 'fleet_move_point', fleetId: id, ...point });
      if (!events.some((e) => e.type === 'rejected')) sent = fleet.ships.length;
    } else {
      selectedMovers(state, this.ui).forEach((ship, i) => {
        const events = this.send({ type: 'order_move', shipId: ship.id, ...spreadPoint(point, i) });
        if (!events.some((e) => e.type === 'rejected')) sent += 1;
      });
    }
    if (sent) {
      this.ui.pending = null;
      this.host.mark(point);
      play('confirm');
    }
  }

  /** Add a leg to the course of every selected ship (shift-queue). */
  private queueTo(leg: { to: string } | { at: Point }): void {
    const state = this.host.state();
    const movers = selectedMovers(state, this.ui);
    let sent = 0;
    let why = '';
    movers.forEach((ship, i) => {
      const events =
        'to' in leg
          ? this.send({ type: 'queue_travel', shipId: ship.id, to: leg.to })
          : this.send({ type: 'queue_move', shipId: ship.id, ...spreadPoint(leg.at, i) });
      const r = events.find((e) => e.type === 'rejected');
      if (!r) sent += 1;
      else if (r.type === 'rejected') why = r.message;
    });
    if (sent) {
      this.ui.pending = null;
      this.host.mark('to' in leg ? nodePoint(leg.to) : leg.at);
      play('confirm');
    } else if (why) {
      this.toast(why, 'warn');
    }
  }

  /** Halt the selection, or one ship, where it is now. */
  private allStop(only?: number): void {
    const state = this.host.state();
    const fleet = only === undefined ? selectedFleet(state, this.ui) : null;
    if (fleet) {
      if (fleet.fleet.ships.some((id) => state.ships.find((s) => s.id === id)?.job.kind === 'travelling')) this.send({ type: 'fleet_stop', fleetId: fleet.id });
      return;
    }
    const ships = only !== undefined ? state.ships.filter((s) => s.id === only) : selectedMovers(state, this.ui);
    for (const ship of ships) {
      // An order to the point the ship has reached brings it to a halt there.
      if (ship.job.kind === 'travelling') this.send({ type: 'order_move', shipId: ship.id, ...shipPoint(ship, state.time) });
    }
  }

  /* --------------------------------------------------------------- picking */

  pickShip(id: number, additive = false): void {
    const ui = this.ui;
    if (additive && ui.selectedShip !== null && ui.selectedShip !== id) {
      // Shift-click toggles a ship in or out of the group around the primary.
      ui.group = ui.group.includes(id) ? ui.group.filter((g) => g !== id) : [...ui.group, id];
      play('click');
      this.invalidate();
      return;
    }
    if (!additive) ui.group = [];
    this.ui.selectedShip = id;
    this.ui.selectedNode = null;
    this.ui.pending = null;
    this.ui.sheet = 'inspector';
    play('click');
    this.invalidate();
  }

  pickNode(id: string): void {
    const state = this.host.state();
    if (!state.nodes[id]?.discovered) return;
    const ship = state.ships.find((s) => s.id === this.ui.selectedShip);
    this.ui.selectedNode = id;
    // With a ship selected, picking another location previews a course there
    // rather than committing it: cost and consequence come before the order.
    if (ship && (ship.node !== id || ship.job.kind === 'travelling')) {
      this.ui.pending = { shipId: ship.id, to: id };
    } else {
      this.ui.pending = null;
    }
    this.ui.sheet = 'inspector';
    play('click');
    this.invalidate();
  }

  /** Select a whole fleet: the flagship as primary, the rest as its group. */
  pickFleet(id: number): void {
    const fleet = fleetById(this.host.state(), id);
    if (!fleet) return;
    const primary = fleet.flagship ?? fleet.ships[0] ?? null;
    if (primary === null) return;
    this.ui.selectedShip = primary;
    this.ui.group = fleet.ships.filter((s) => s !== primary);
    this.ui.selectedNode = null;
    this.ui.pending = null;
    this.ui.fleet = id;
    this.ui.sheet = 'inspector';
    play('click');
    this.invalidate();
  }

  /** Form a fleet from some ships, then open its name for editing. */
  private formFleet(shipIds: number[]): void {
    if (!shipIds.length) return;
    const events = this.send({ type: 'fleet_create', name: nextFleetName(this.host.state()), shipIds });
    const made = events.find((e) => e.type === 'fleet_changed' && e.change === 'created');
    if (made?.type === 'fleet_changed') {
      this.ui.fleet = made.fleetId;
      this.ui.renaming = made.fleetId;
      this.ui.assignPick = null;
      this.ui.folded = this.ui.folded.filter((f) => f !== made.fleetId);
      this.pickFleet(made.fleetId);
      this.focusRename();
      play('confirm');
    }
  }

  /** Put the caret in the open rename field once it has been painted. */
  private focusRename(): void {
    window.setTimeout(() => {
      this.render(true);
      const el = this.root.querySelector<HTMLInputElement>('.rename input');
      if (el && document.activeElement !== el) {
        el.focus();
        el.select();
      }
    }, 0);
  }

  private commitRename(fleetId: number, raw: string): void {
    const fleet = fleetById(this.host.state(), fleetId);
    const name = raw.trim();
    if (fleet && name && name !== fleet.name) {
      const events = this.send({ type: 'fleet_rename', fleetId, name });
      if (events.some((e) => e.type === 'rejected')) return;
    }
    this.ui.renaming = null;
    this.invalidate();
  }

  /** The "Add to fleet" dialog for one ship. */
  private fleetPickModal(shipId: number): void {
    const state = this.host.state();
    const ship = state.ships.find((s) => s.id === shipId);
    if (!ship) return;
    const choices = fleetsOf(state)
      .filter((f) => !f.fleet.ships.includes(shipId))
      .map((f) => `<button data-act="fleet-assign" data-v="${f.id}" data-s="${shipId}"><b>${esc(f.fleet.name)}</b> <span class="fine">${f.fleet.ships.length} ${f.fleet.ships.length === 1 ? 'ship' : 'ships'}</span></button>`)
      .join('');
    this.ui.modal = {
      kicker: ship.name,
      title: 'Add to fleet',
      body: `<div class="pause-list">${choices}<button class="${choices ? '' : 'primary'}" data-act="fleet-new-with" data-s="${shipId}">New fleet with this ship</button></div>
        <p class="fine">A ship sails with one fleet at a time; joining another moves it. A fleet left with no ships is struck off.</p>`,
      dismiss: 'Cancel',
    };
    this.invalidate();
  }

  pickNothing(): void {
    if (this.ui.pending) {
      this.ui.pending = null;
    } else {
      this.ui.selectedNode = null;
      this.ui.selectedShip = null;
      this.ui.group = [];
      this.ui.sheet = null;
    }
    this.ui.menuOpen = false;
    this.invalidate();
  }

  private onlineModal(message: string, name = ''): void {
    this.ui.modal = {
      kicker: 'Online play',
      title: 'Sign in',
      body: `<p>Your online campaign lives on the server and keeps running while you are away. It is separate from the offline campaign on this device.</p>
        <div class="form">
          <label for="on-name">Commander name</label>
          <input id="on-name" type="text" maxlength="20" autocomplete="username" value="${esc(name)}" />
          <label for="on-pass">Password, at least 8 characters</label>
          <input id="on-pass" type="password" maxlength="128" autocomplete="current-password" />
        </div>
        ${message ? `<p class="fine reason" data-key="msg-${esc(message)}">${esc(message)}</p>` : ''}
        <div class="pause-list">
          <button class="primary" data-act="online-login">Sign in</button>
          <button data-act="online-register">Create account</button>
        </div>`,
      dismiss: 'Cancel',
    };
    this.invalidate();
  }

  /** Where everything lives, and every control, on one page. */
  private openHelp(): void {
    const on = this.host.online();
    const row = (keys: string, what: string): string => `<tr><td>${keys}</td><td>${what}</td></tr>`;
    const place = (id: string, name: string, key: string, what: string): string =>
      `<button class="help-place" data-act="drawer" data-v="${id}">${icon(id, 20)}<span><b>${name}</b> <kbd>${key}</kbd><br>${what}</span></button>`;
    this.ui.modal = {
      kicker: 'Help',
      title: 'Where everything is',
      wide: true,
      body: `<div class="help-places">
          ${place('overview', 'Overview', 'O', 'What needs you, everything under way with countdowns, every ship; statistics of income and spending; the Codex of every good, hull, place and term.')}
          ${place('fleet', 'Fleet', 'F', 'Name fleets, pick flagships and formations, send a whole fleet with one order.')}
          ${place('contracts', 'Contracts', 'C', 'The story and side work. Accept, follow the objectives, settle for rewards.')}
          ${place('activities', 'Activities', 'A', 'Repeatable jobs at each place. Send an idle ship that meets the requirement.')}
          ${place('station', 'Station', 'T', 'Facilities, the refine-and-fabricate chain, drones, buying and selling stock, reclaiming derelicts.')}
          ${place('shipyard', 'Shipyard', 'Y', 'Lay down hulls, restore wrecks, research blueprints.')}
          ${place('refit', 'Refit', 'R', 'Fit components to a docked ship and fabricate new ones.')}
          ${place('ledger', 'Ledger', 'L', 'Faction standing, every credit in and out, the station log.')}
          ${place('shelf', 'The Shelf', 'H', on.available ? 'Online: chat, other players, your alliance, the market, friends and profiles.' : 'Online only: open the alpha at starfall.badgerstudios.net.')}
        </div>
        <h4>The map</h4>
        <table class="help-keys">
          ${row('<kbd>Tap</kbd> a ship', 'select it; <kbd>Shift</kbd>-tap adds more to the selection')}
          ${row('<kbd>Tap</kbd> a place or open space', 'send the selection there (a fleet goes as one)')}
          ${row('<kbd>Hold</kbd> or right-click', 'every order that applies to the thing under the finger')}
          ${row('<kbd>Drag</kbd> · <kbd>Scroll</kbd>', 'turn the camera · zoom from the whole Shelf down to a hull')}
          ${row('<kbd>Shift</kbd>-tap a place or open space', 'add it to the course: ships fly each leg in turn (up to eight)')}
          ${row('<kbd>S</kbd>', 'all stop for the selection')}
        </table>
        <h4>Keys</h4>
        <table class="help-keys">
          ${row('<kbd>Esc</kbd>', 'closes the top-most thing: menu, dialog, chat, screen, selection; then pauses')}
          ${row('<kbd>/</kbd>', 'open chat with the cursor in the box')}
          ${row('<kbd>?</kbd>', 'this page')}
          ${row('<kbd>.</kbd>', 'select the next idle ship and bring the camera to it')}
          ${row('<kbd>G</kbd> or <kbd>Ctrl</kbd>+<kbd>K</kbd>', 'find a place, ship, bookmark or screen; Enter flies there, Shift+Enter sends the selection')}
          ${row('<kbd>Ctrl</kbd>+<kbd>1</kbd>–<kbd>9</kbd> · <kbd>1</kbd>–<kbd>9</kbd>', 'make a group of the selection · select the group (press twice to fly the camera to it)')}
          ${row('<kbd>+</kbd> <kbd>−</kbd> · <kbd>Space</kbd>', 'faster or slower (1x, 5x, 20x) · pause menu (campaign only)')}
          ${row('<kbd>–</kbd> on a screen or dialog', 'minimise it: it keeps its place and comes back from the chip at the bottom')}
        </table>
        <h4>On the map's edges</h4>
        <table class="help-keys">
          ${row('Pills under the top bar', 'what needs you: idle ships, damage, contracts to settle, full storage. Tap one to go to it; × hides it until it changes')}
          ${row('Bar at the bottom', 'the next step of your contract; the list button beside it shows every objective')}
          ${row('Numbers rising off the top bar', 'credits and goods arriving or being spent')}
        </table>
        <p class="fine">Your account menu is under the avatar at the top right: profile, friends, chat, settings, sign in or out. <button class="link" data-act="tips-reset">Show the screen tips again</button></p>`,
      dismiss: 'Close',
    };
  }

  /** The pause menu. Campaign time stands still while any modal is up. */
  private openPause(): void {
    this.ui.menuOpen = false;
    const on = this.host.online();
    this.ui.modal = {
      kicker: on.signedIn ? `Signed in as ${on.name}. The Shelf keeps running while this is open.` : 'Campaign time is stopped',
      title: on.signedIn ? 'Menu' : 'Paused',
      body: `<div class="pause-list">
          <button class="primary" data-act="close-modal">Resume</button>
          <button data-act="settings">Settings</button>
          <button data-act="help">Help and controls</button>
          ${on.signedIn ? '<button data-act="profile-edit">My profile</button>' : '<button data-act="save">Save now</button>'}
          <button data-act="about">About this build</button>
          <button data-act="to-title">Title screen</button>
          ${on.signedIn ? '<button data-act="online-out">Sign out</button>' : '<button class="danger" data-act="ask-new">New campaign</button>'}
        </div>
        <p class="fine">${on.signedIn ? 'Space, P or Escape closes this menu. Your campaign is stored on the server.' : 'Space, P or Escape resumes. Progress also saves automatically on this device.'}</p>`,
      dismiss: 'Resume',
      pause: true,
    };
    this.invalidate();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) {
      // Escape in the chat line closes the chat.
      if (e.key === 'Escape' && e.target.id === 'chat-input') {
        e.preventDefault();
        this.ui.chatbar = false;
        this.invalidate();
        this.render(true);
        return;
      }
      // The inline fleet rename field: Enter saves, Escape leaves the name alone.
      const fleetId = Number(e.target.dataset['fleet']);
      if (e.target.dataset['fleet'] !== undefined && Number.isInteger(fleetId)) {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.commitRename(fleetId, e.target.value);
          this.render(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.ui.renaming = null;
          this.invalidate();
          this.render(true);
        }
      }
      return;
    }
    if (this.ui.scene) {
      if ((e.key === 'Enter' || e.key === ' ') && this.ui.scene.phase !== 'choice') {
        e.preventDefault();
        this.advanceScene();
        this.invalidate();
        this.render(true);
      }
      return;
    }
    if (this.ui.title) {
      // On the title only a dialog (sign-in, settings) answers Escape.
      if (e.key === 'Escape' && this.ui.modal) {
        this.ui.modal = null;
        this.invalidate();
      }
      return;
    }
    if (this.finderKey(e)) return;
    if ((e.key === 'g' || e.key === 'G' || ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K'))) && !this.ui.modal && !this.ui.title) {
      e.preventDefault();
      this.openFinder();
      return;
    }
    if (e.key === '?' && !this.ui.modal) {
      e.preventDefault();
      this.openHelp();
      this.invalidate();
      return;
    }
    if (e.key === '/' && !this.ui.modal && !this.ui.drawer) {
      // Slash opens the chat beside the map and puts the cursor in it.
      e.preventDefault();
      this.ui.chatbar = true;
      this.invalidate();
      this.render(true);
      this.root.querySelector<HTMLInputElement>('#chat-input')?.focus();
      return;
    }
    if (e.key === 'Escape') {
      if (this.ui.ctx) this.ui.ctx = null;
      else if (this.ui.menuOpen) this.ui.menuOpen = false;
      else if (this.ui.account) this.ui.account = false;
      else if (this.ui.modal) this.ui.modal = null;
      else if (this.ui.chatbar && !this.ui.drawer) this.ui.chatbar = false;
      else if (this.ui.drawer) this.ui.drawer = null;
      else if (this.ui.selectedShip !== null || this.ui.selectedNode !== null || this.ui.pending) this.pickNothing();
      else this.openPause();
      this.invalidate();
    } else if ((e.key === ' ' || e.key === 'p' || e.key === 'P') && (!this.ui.modal || this.ui.modal.pause)) {
      e.preventDefault();
      if (this.ui.modal) this.ui.modal = null;
      else this.openPause();
      this.invalidate();
    } else if (!this.ui.modal && !e.ctrlKey && !e.metaKey && !e.altKey && SCREENS.some((sc) => sc.key === e.key.toUpperCase())) {
      const screen = SCREENS.find((sc) => sc.key === e.key.toUpperCase());
      if (screen) {
        this.ui.drawer = this.ui.drawer === screen.id ? null : screen.id;
        this.ui.ctx = null;
        play('click');
      }
      this.invalidate();
    } else if (!this.ui.modal && (e.key === 's' || e.key === 'S')) {
      this.allStop();
      this.invalidate();
    } else if (!this.ui.modal && e.key === '.') {
      this.nextIdle();
      this.invalidate();
    } else if (!this.ui.modal && /^Digit[1-9]$/.test(e.code) && !e.altKey) {
      e.preventDefault();
      this.groupKey(e.code.slice(5), e.ctrlKey || e.metaKey);
      this.invalidate();
    } else if (!this.ui.modal && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) {
      const steps = [1, 5, 20];
      const cur = Math.max(0, steps.indexOf(this.host.speed()));
      const next = e.key === '-' || e.key === '_' ? Math.max(0, cur - 1) : Math.min(steps.length - 1, cur + 1);
      this.host.setSpeed(steps[next]!);
      this.invalidate();
    }
  }

  private onClick(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    // A click anywhere outside an open menu closes it.
    if ((this.ui.menuOpen || this.ui.account) && !(e.target instanceof Element && e.target.closest('.menu, .account-menu, [data-act="menu"], [data-act="account"]'))) {
      this.ui.menuOpen = false;
      this.ui.account = false;
      this.invalidate();
    }
    if (!target) {
      // Clicking the dimmed backdrop of the drawer closes it.
      if (e.target instanceof HTMLElement && e.target.id === 'drawer') {
        this.ui.drawer = null;
        this.invalidate();
      }
      return;
    }
    if (target instanceof HTMLButtonElement && target.disabled) return;

    const act = target.dataset['act'] ?? '';
    const v = target.dataset['v'] ?? '';
    const shipId = Number(v);
    const ui = this.ui;
    if (act !== 'menu') ui.menuOpen = false;
    if (act !== 'account') ui.account = false;
    ui.ctx = null;
    if (!act.startsWith('scene-')) play('click');

    switch (act) {
      case 'scene-next':
        this.advanceScene();
        break;
      case 'scene-skip':
        this.advanceScene(true);
        break;
      case 'scene-later':
        ui.scene = null;
        break;
      case 'choose': {
        const optionId = target.dataset['o'] ?? '';
        const events = this.send({ type: 'choose', choiceId: v, optionId });
        if (!events.some((ev) => ev.type === 'rejected') && ui.scene) {
          ui.scene.phase = 'reply';
          ui.scene.index = 0;
          ui.scene.optionId = optionId;
          play('confirm');
          // The final choice is followed at once by its ending.
          if (v === 'c-ending') this.queue.unshift({ kind: 'scene', id: `ending:${optionId}` });
        }
        break;
      }
      case 'decide': {
        const scene = SCENES.find((s) => s.choiceId === v);
        if (scene) {
          ui.drawer = null;
          this.queue.unshift({ kind: 'scene', id: scene.id, choiceOnly: true });
        }
        break;
      }
      case 'speed':
        this.host.setSpeed(Number(v));
        break;
      case 'drawer':
        ui.drawer = ui.drawer === v ? null : (v as DrawerId);
        if (ui.minimized?.kind === 'screen' && ui.minimized.id === v) ui.minimized = null;
        break;
      case 'close-drawer':
        ui.drawer = null;
        break;
      case 'goto': {
        // "screen:tab": always opens (never toggles), for "go and fix it" links.
        const [screen, tab] = v.split(':');
        if (screen === 'store') this.host.sync();
        ui.drawer = screen as DrawerId;
        if (tab) ui.tabs = { ...ui.tabs, [screen ?? '']: tab };
        if (ui.minimized?.kind === 'screen' && ui.minimized.id === screen) ui.minimized = null;
        break;
      }
      case 'account':
        ui.account = !ui.account;
        break;
      case 'help':
        this.openHelp();
        break;
      case 'lens': {
        const k = v as 'yields' | 'danger' | 'routes' | 'players';
        this.host.setLens(k, !this.host.lenses()[k]);
        break;
      }
      case 'objective': {
        const def = MISSION_BY_ID[v];
        if (!def) break;
        const plan = objectivePlan(this.host.state(), def);
        if (!plan) break;
        if (plan.screen) {
          ui.drawer = plan.screen as DrawerId;
          break;
        }
        let ok = true;
        for (const cmd of plan.commands) {
          const events = this.send(cmd);
          const no = events.find((ev) => ev.type === 'rejected');
          if (no && no.type === 'rejected') {
            this.toast(no.message, 'warn');
            ok = false;
            break;
          }
        }
        if (ok) {
          ui.drawer = null;
          if (plan.ship !== undefined) {
            this.pickShip(plan.ship);
            this.host.focusShip(plan.ship);
          }
          this.toast(plan.note, 'good');
        }
        break;
      }
      case 'goal-mine':
      case 'goal-survey': {
        const state = this.host.state();
        const pick = act === 'goal-mine' ? minerAndSite(state) : surveyorAndSite(state);
        if (!pick) {
          this.toast(act === 'goal-mine' ? 'No miner free, or no charted site with ore left.' : 'No unsurveyed site charted yet. Contracts and travel chart new ones.', 'warn');
          break;
        }
        ui.drawer = null;
        this.pickShip(pick.ship);
        this.pickNode(pick.node);
        this.host.focusNode(pick.node);
        this.toast(
          act === 'goal-mine'
            ? v === 'run'
              ? `Hold ${nodeName(pick.node)} and choose Mining run here, or use the button in the selection panel once the ship is there.`
              : `Confirm the course to ${nodeName(pick.node)}, then choose Extract when the ship arrives.`
            : `Confirm the course to ${nodeName(pick.node)}, then choose Survey site when the ship arrives.`,
          'info',
        );
        break;
      }
      case 'panels-reset':
        safeSet('starfall.panels', '{}');
        this.applyPanels();
        this.toast('Panels are back in their places.', 'good');
        break;
      case 'finder-open':
        this.openFinder();
        break;
      case 'finder-close':
        ui.finder = { ...ui.finder, open: false };
        break;
      case 'finder-go': {
        // Run the row's own verb through the ordinary handler, then close.
        const goAct = target.dataset['goact'] ?? '';
        ui.finder = { ...ui.finder, open: false };
        const proxy = document.createElement('button');
        proxy.dataset['act'] = goAct;
        proxy.dataset['v'] = v;
        for (const k of ['x', 'y', 'z']) if (target.dataset[k] !== undefined) proxy.dataset[k] = target.dataset[k];
        proxy.hidden = true;
        this.root.appendChild(proxy);
        proxy.click();
        proxy.remove();
        break;
      }
      case 'bookmark-add': {
        const point = { x: Number(target.dataset['x']), y: Number(target.dataset['y']), z: Number(target.dataset['z']) };
        const near = nearestPlace(this.host.state(), point);
        const name = `Mark ${ui.bookmarks.length + 1}${near ? ` near ${near}` : ''}`;
        ui.bookmarks = [...ui.bookmarks, { id: Date.now(), name, point }];
        safeSet('starfall.bookmarks', JSON.stringify(ui.bookmarks));
        ui.ctx = null;
        this.toast(`Bookmarked “${name}”. Press G to find it.`, 'good');
        break;
      }
      case 'bookmark-delete':
        ui.bookmarks = ui.bookmarks.filter((b) => b.name !== v);
        safeSet('starfall.bookmarks', JSON.stringify(ui.bookmarks));
        break;
      case 'next-idle':
        this.nextIdle();
        break;
      case 'need-ship': {
        const id = Number(v);
        if (this.host.state().ships.some((s) => s.id === id)) {
          this.pickShip(id);
          ui.drawer = null;
          this.host.focusShip(id);
        }
        break;
      }
      case 'open-tab': {
        const [d, t] = v.split(':');
        if (d && SCREENS.some((sc) => sc.id === d)) {
          ui.drawer = d as DrawerId;
          if (t) ui.tabs = { ...ui.tabs, [d]: t };
        }
        break;
      }
      case 'open-mission':
        ui.mission = v;
        ui.drawer = 'contracts';
        break;
      case 'snooze':
        ui.snoozed = { ...ui.snoozed, [v]: target.dataset['sig'] ?? '' };
        break;
      case 'unsnooze': {
        const next = { ...ui.snoozed };
        delete next[v];
        ui.snoozed = next;
        break;
      }
      case 'stat-window':
        ui.statWindow = v;
        break;
      case 'codex-kind':
        ui.codexKind = v;
        break;
      case 'tip-seen':
        ui.tipsSeen = [...ui.tipsSeen, v];
        safeSet('starfall.tips', JSON.stringify(ui.tipsSeen));
        break;
      case 'tips-reset':
        ui.tipsSeen = [];
        safeSet('starfall.tips', '[]');
        this.toast('Screen tips will show again.', 'good');
        break;
      case 'tracker':
        ui.tracker = !ui.tracker;
        break;
      case 'open-friends':
        ui.tabs = { ...ui.tabs, shelf: 'friends' };
        ui.drawer = 'shelf';
        break;
      case 'minimize-screen':
        if (ui.drawer) ui.minimized = { kind: 'screen', id: ui.drawer };
        ui.drawer = null;
        break;
      case 'minimize-modal':
        if (ui.modal) ui.minimized = { kind: 'modal', spec: ui.modal };
        ui.modal = null;
        break;
      case 'dock-restore':
        if (ui.minimized?.kind === 'screen') ui.drawer = ui.minimized.id;
        else if (ui.minimized?.kind === 'modal') ui.modal = ui.minimized.spec;
        ui.minimized = null;
        break;
      case 'panel-toggle':
        if (v === 'roster' || v === 'inspector') ui.hidden = { ...ui.hidden, [v]: !ui.hidden[v] };
        break;
      case 'chatbar':
        ui.chatbar = !ui.chatbar;
        // Phones show one panel at a time: chat replaces the fleet or selection sheet.
        if (ui.chatbar && window.innerWidth <= 900) ui.sheet = null;
        if (ui.chatbar) {
          this.invalidate();
          this.render(true);
          this.root.querySelector<HTMLInputElement>('#chat-input')?.focus();
        }
        break;
      case 'tab':
        if (ui.drawer) ui.tabs = { ...ui.tabs, [ui.drawer]: v };
        break;
      case 'mission-pick':
        ui.mission = v;
        break;
      case 'refit-slot':
        ui.refitSlot = ui.refitSlot === v || !v ? null : (v as SlotId);
        break;
      case 'menu':
        ui.menuOpen = !ui.menuOpen;
        break;
      case 'mute':
        this.host.setMuted(!this.host.muted());
        break;
      case 'settings':
        ui.modal = { kicker: 'Settings', title: 'Picture and sound', body: '', dynamic: 'settings', dismiss: 'Done' };
        break;
      case 'quality':
        this.host.setQuality(v as 'performance' | 'high' | 'ultra');
        break;
      case 'uiscale':
        if (v === 'smaller' || v === 'auto' || v === 'larger') this.host.setUiSize(v);
        break;
      case 'to-title':
        ui.modal = null;
        ui.title = true;
        ui.drawer = null;
        break;
      case 'title-continue':
        ui.title = false;
        break;
      case 'title-campaign':
        // The campaign is the offline save on this device; leave an online session first.
        if (this.host.online().signedIn) this.host.signOut();
        ui.title = false;
        if (!this.host.hasSave()) this.showIntro();
        break;
      case 'title-online':
        if (this.host.online().signedIn) ui.title = false;
        else this.onlineModal('');
        break;
      case 'title-begin':
        ui.title = false;
        this.showIntro();
        break;
      case 'save':
        this.toast(this.host.save() ? 'Campaign saved to this browser.' : 'Could not save: browser storage is unavailable.', 'info');
        break;
      case 'about':
        ui.modal = {
          kicker: 'Build 0.9',
          title: 'About this build',
          body: `<p>Starfall: Dominion. One system, twelve locations, nine hulls in six rarities, seven wrecks to recover, a three-chapter story with three endings, and 500 repeatable side activities.</p>
            <p>The simulation is deterministic and integer-only: the same orders always produce the same outcome, and every credit and unit of stock is accounted for in the ledger.</p>
            <p class="fine">Map: tap to select and to send, hold or right-click for orders, drag to turn the camera, pinch or scroll to zoom. Keys: S brings the selection to a stop, Space, P or Escape opens the pause menu, 1 / 2 / 3 set speed, Enter advances dialogue, Escape closes panels. Progress saves automatically on this device.</p>`,
          dismiss: 'Close',
        };
        break;
      case 'ask-new':
        ui.modal = {
          kicker: 'This cannot be undone',
          title: 'Start a new campaign?',
          body: '<p>Your current fleet, station, contracts and discovered activities will be erased and replaced with a fresh licence.</p>',
          confirm: { label: 'Erase and restart', act: 'new-game' },
          dismiss: 'Keep playing',
        };
        break;
      case 'new-game':
        ui.modal = null;
        ui.scene = null;
        this.queue.length = 0;
        ui.selectedShip = null;
        ui.selectedNode = null;
        ui.pending = null;
        ui.drawer = null;
        ui.title = false;
        this.host.newGame();
        this.showIntro();
        break;
      case 'close-modal':
        ui.modal = null;
        break;
      case 'sheet':
        ui.sheet = ui.sheet === v ? null : (v as 'roster' | 'inspector');
        if (ui.sheet) ui.chatbar = false;
        break;
      case 'fleet-select':
        this.pickFleet(Number(v));
        break;
      case 'fleet-detail':
        ui.fleet = Number(v);
        ui.drawer = 'fleet';
        ui.tabs = { ...ui.tabs, fleet: 'fleets' };
        break;
      case 'fleet-fold': {
        const id = Number(v);
        ui.folded = ui.folded.includes(id) ? ui.folded.filter((f) => f !== id) : [...ui.folded, id];
        break;
      }
      case 'fleet-new':
        this.formFleet(selectionIds(ui));
        break;
      case 'fleet-new-with':
        ui.modal = null;
        this.formFleet([Number(target.dataset['s'])]);
        break;
      case 'fleet-pick':
        this.fleetPickModal(shipId);
        break;
      case 'fleet-assign': {
        ui.modal = null;
        ui.assignPick = null;
        const events = this.send({ type: 'fleet_assign', fleetId: Number(v), shipId: Number(target.dataset['s']) });
        if (!events.some((ev) => ev.type === 'rejected')) play('confirm');
        break;
      }
      case 'fleet-assign-pick':
        ui.assignPick = v ? Number(v) : null;
        break;
      case 'fleet-remove':
        ui.assignPick = null;
        this.send({ type: 'fleet_remove', shipId });
        break;
      case 'fleet-flagship': {
        const s = Number(target.dataset['s']);
        if (Number.isInteger(s)) this.send({ type: 'fleet_flagship', fleetId: Number(v), shipId: s });
        break;
      }
      case 'fleet-formation': {
        const formation = FORMATIONS.find((f) => f === target.dataset['f']);
        if (formation) this.send({ type: 'fleet_formation', fleetId: Number(v), formation });
        break;
      }
      case 'fleet-disband':
        if (ui.fleet === Number(v)) ui.fleet = null;
        this.send({ type: 'fleet_disband', fleetId: Number(v) });
        break;
      case 'fleet-rename-start':
        ui.renaming = Number(v);
        this.focusRename();
        break;
      case 'fleet-rename': {
        const input = target.closest('.rename')?.querySelector<HTMLInputElement>('input');
        this.commitRename(Number(v), input?.value ?? '');
        break;
      }
      case 'fleet-rename-cancel':
        ui.renaming = null;
        break;
      case 'fleet-go': {
        const fleetId = Number(target.dataset['fleet']);
        const fleet = fleetById(this.host.state(), fleetId);
        if (fleet && NODE_BY_ID[v]) {
          const events = this.send({ type: 'fleet_move', fleetId, to: v });
          if (!events.some((ev) => ev.type === 'rejected')) {
            ui.pending = null;
            this.host.mark(nodePoint(v));
            play('confirm');
          }
        }
        break;
      }
      case 'fleet-move-point':
        this.orderToPoint({ x: Number(target.dataset['x']), y: Number(target.dataset['y']), z: Number(target.dataset['z']) }, Number(target.dataset['fleet']));
        break;
      case 'fleet-stop':
        this.send({ type: 'fleet_stop', fleetId: Number(v) });
        break;
      case 'fleet-engage': {
        const events = this.send({ type: 'fleet_engage', fleetId: Number(v) });
        if (!events.some((ev) => ev.type === 'rejected')) play('engage');
        break;
      }
      case 'fleet-recall':
        this.send({ type: 'fleet_recall', fleetId: Number(v) });
        break;
      case 'select-ship':
        this.pickShip(shipId, e.shiftKey || e.ctrlKey || e.metaKey);
        ui.drawer = null;
        break;
      case 'group-here': {
        const lead = this.host.state().ships.find((s) => s.id === shipId);
        if (lead) {
          ui.group = this.host
            .state()
            .ships.filter((s) => s.id !== lead.id && s.node === lead.node && s.job.kind !== 'travelling')
            .map((s) => s.id);
        }
        break;
      }
      case 'group-clear':
        ui.group = [];
        break;
      case 'focus-node':
        if (NODE_BY_ID[v]) {
          this.host.focusNode(v);
          // From the radar or the finder, the place also opens in the selection panel.
          if (target.closest('#radar') && ui.selectedShip === null) {
            ui.selectedNode = v;
            ui.hidden.inspector = false;
          }
        }
        break;
      case 'confirm-order':
        if (ui.pending) {
          const to = ui.pending.to;
          const movers = groupFor(this.host.state(), ui, to);
          // One order per ship; a lone ship still reports its own rejection.
          const ids = movers.length > 1 ? movers.map((s) => s.id) : [ui.pending.shipId];
          let sent = 0;
          for (const id of ids) {
            const events = this.send({ type: 'order_travel', shipId: id, to });
            if (!events.some((ev) => ev.type === 'rejected')) sent += 1;
          }
          if (sent > 0) {
            ui.pending = null;
            play('confirm');
          }
        }
        break;
      case 'course':
        this.pickNode(v);
        this.host.focusNode(v);
        break;
      case 'go': {
        const only = target.dataset['s'];
        if (!this.orderToNode(v, only === undefined ? undefined : Number(only))) this.toast('Already on station there.', 'info');
        break;
      }
      case 'move-point':
        this.orderToPoint({ x: Number(target.dataset['x']), y: Number(target.dataset['y']), z: Number(target.dataset['z']) });
        break;
      case 'focus-point':
        this.host.focusPoint({ x: Number(target.dataset['x']), y: Number(target.dataset['y']), z: Number(target.dataset['z']) });
        break;
      case 'focus-ship':
        this.host.focusShip(shipId);
        break;
      case 'plan':
        this.pickNode(v);
        break;
      case 'node-info':
        ui.pending = null;
        ui.selectedNode = v;
        ui.sheet = 'inspector';
        break;
      case 'stop':
        this.allStop(shipId);
        break;
      case 'group-toggle':
        if (ui.selectedShip !== null && ui.selectedShip !== shipId) {
          ui.group = ui.group.includes(shipId) ? ui.group.filter((g) => g !== shipId) : [...ui.group, shipId];
        }
        break;
      case 'cancel-order':
        ui.pending = null;
        break;
      case 'engage': {
        const formation = FORMATIONS.find((f) => f === target.dataset['f']) ?? 'line';
        const events = this.send({ type: 'order_engage', shipId, formation });
        if (!events.some((ev) => ev.type === 'rejected')) play('engage');
        break;
      }
      case 'survey':
        this.send({ type: 'order_survey', shipId });
        break;
      case 'set-run': {
        const state = this.host.state();
        const only = target.dataset['s'];
        const ships = only !== undefined ? state.ships.filter((s) => s.id === Number(only)) : selectedMovers(state, ui).filter((s) => s.run?.node !== v);
        let started = 0;
        for (const ship of ships) {
          const events = this.send({ type: 'set_run', shipId: ship.id, node: v });
          if (!events.some((ev) => ev.type === 'rejected')) started += 1;
        }
        if (started) {
          play('confirm');
          this.toast(`${started === 1 ? 'Mining run set' : `${started} ships on a mining run`} at ${nodeName(v)}. They come home to unload and go back on their own.`, 'good');
        }
        ui.ctx = null;
        break;
      }
      case 'queue-node':
        this.queueTo({ to: v });
        ui.ctx = null;
        break;
      case 'queue-point':
        this.queueTo({ at: { x: Number(target.dataset['x']), y: Number(target.dataset['y']), z: Number(target.dataset['z']) } });
        ui.ctx = null;
        break;
      case 'clear-queue':
        this.send({ type: 'clear_queue', shipId: Number(v) });
        break;
      case 'clear-run':
        this.send({ type: 'clear_run', shipId: Number(v) });
        ui.ctx = null;
        break;
      case 'mine': {
        const ship = this.host.state().ships.find((s) => s.id === shipId);
        if (ship) this.send({ type: 'assign_mining', shipId, node: ship.node });
        break;
      }
      case 'activity':
        this.send({ type: 'start_activity', shipId, activityId: target.dataset['a'] ?? '' });
        break;
      case 'activities-at':
        ui.activityNode = v;
        ui.drawer = 'activities';
        break;
      case 'activity-node':
        ui.activityNode = v;
        break;
      case 'activity-ready':
        ui.activityReadyOnly = !ui.activityReadyOnly;
        break;
      case 'recall':
        this.send({ type: 'recall', shipId });
        break;
      case 'go-home': {
        const st = this.host.state();
        const ship = st.ships.find((s) => s.id === shipId);
        // A busy ship stands down first, then flies home.
        if (ship && ship.job.kind !== 'idle' && ship.job.kind !== 'travelling') this.send({ type: 'recall', shipId });
        if (ship?.run) this.send({ type: 'clear_run', shipId });
        this.send({ type: 'order_travel', shipId, to: st.station.node });
        break;
      }
      case 'unload':
        this.send({ type: 'unload', shipId });
        break;
      case 'repair':
        this.send({ type: 'repair_ship', shipId });
        break;
      case 'open-refit':
        ui.refitShip = shipId;
        ui.drawer = 'refit';
        break;
      case 'refit-ship':
        ui.refitShip = shipId;
        ui.refitSlot = null;
        break;
      case 'accept':
        ui.drawer = null;
        this.send({ type: 'accept_mission', missionId: v });
        break;
      case 'claim':
        ui.drawer = null;
        this.send({ type: 'claim_mission', missionId: v });
        break;
      case 'upgrade':
        this.send({ type: 'upgrade_station', moduleKey: v });
        break;
      case 'sell':
        this.send({ type: 'sell', resource: v as ResourceId, amount: Number(target.dataset['n'] ?? 0) });
        break;
      case 'buy':
        this.send({ type: 'buy', resource: v as ResourceId, amount: Number(target.dataset['n'] ?? 0) });
        break;
      case 'reclaim':
        this.send({ type: 'reclaim', node: v });
        break;
      case 'craft':
        this.send({ type: 'craft_parts', count: Number(v) });
        break;
      case 'refine':
        this.send({ type: 'refine', resource: v as ResourceId, batches: Number(target.dataset['n'] ?? 0) });
        break;
      case 'drone':
        this.send({ type: 'assign_drone', node: v });
        break;
      case 'drone-recall':
        this.send({ type: 'recall_drone', node: v });
        break;
      case 'research':
        this.send({ type: 'research_blueprint', manufacturer: v });
        break;
      case 'online-open':
        this.onlineModal('');
        break;
      case 'online-login':
      case 'online-register': {
        const name = this.root.querySelector<HTMLInputElement>('#on-name')?.value.trim() ?? '';
        const password = this.root.querySelector<HTMLInputElement>('#on-pass')?.value ?? '';
        this.onlineModal('Contacting the server…', name);
        void this.host.signIn(name, password, act === 'online-register').then((error) => {
          if (error) {
            this.onlineModal(error, name);
          } else {
            this.ui.modal = null;
            this.ui.title = false;
            if (this.host.state().time < 30) this.showIntro();
            this.toast(`Signed in as ${this.host.online().name}. Your campaign runs on the server.`, 'good');
          }
          this.invalidate();
          this.render(true);
        });
        break;
      }
      case 'online-out':
        this.host.signOut();
        break;
      case 'recover': {
        const by = target.dataset['ship'] ? Number(target.dataset['ship']) : ui.selectedShip;
        if (by === null) break;
        const towed = this.send({ type: 'recover_wreck', shipId: by, wreckId: v });
        // A wreck counts once it reaches the yard, so head straight home.
        if (!towed.some((ev) => ev.type === 'rejected')) {
          const home = this.host.state().station.node;
          if (!this.send({ type: 'order_travel', shipId: by, to: home }).some((ev) => ev.type === 'rejected')) this.toast('Under tow and heading home to Tallow.', 'good');
        }
        break;
      }
      case 'send-to': {
        const to = target.dataset['node'] ?? '';
        const events = this.send({ type: 'order_travel', shipId, to });
        if (!events.some((ev) => ev.type === 'rejected')) {
          ui.selectedShip = shipId;
          this.toast(`${this.host.state().ships.find((s) => s.id === shipId)?.name ?? 'Ship'} is on the way to ${nodeName(to)}.`);
        }
        break;
      }
      case 'restore':
        this.send({ type: 'restore_wreck', wreckId: v });
        break;
      case 'store-buy': {
        const events = this.send({ type: 'store_buy', itemId: v });
        if (!events.some((ev) => ev.type === 'rejected')) {
          play('good');
          this.toast(v === 'TOKEN' ? 'Bought a service token. Use it with Finish now beside any timer.' : 'Bought. It is in your collection and ready to wear.', 'good');
        }
        break;
      }
      case 'store-equip': {
        const slot = target.dataset['slot'] === 'frame' ? 'frame' : 'label';
        this.send({ type: 'equip_cosmetic', slot, itemId: v });
        break;
      }
      case 'store-checkout':
        target.setAttribute('disabled', '');
        void this.host.checkout(v).then((error) => {
          if (error) {
            this.toast(error, 'warn');
            this.invalidate();
          }
        });
        break;
      case 'use-token': {
        const events = this.send({ type: 'use_token', jobId: Number(v) });
        if (!events.some((ev) => ev.type === 'rejected')) this.toast('Finished with a service token.', 'good');
        break;
      }
      case 'pause':
        this.openPause();
        break;
      case 'build':
        this.send({ type: 'build_ship', hullId: v });
        break;
      case 'fit':
        this.send({
          type: 'fit_module',
          shipId,
          slot: (target.dataset['slot'] ?? '') as SlotId,
          moduleId: target.dataset['m'] ?? '',
        });
        break;
      case 'unfit':
        this.send({ type: 'unfit_module', shipId, slot: (target.dataset['slot'] ?? '') as SlotId });
        break;
      case 'fabricate':
        this.send({ type: 'fabricate', moduleId: v });
        break;
      default:
        this.shelfAct(act, v, target);
        break;
    }
    this.invalidate();
  }

  /* ---------------------------------------------------------------- shelf */

  /** Write a Shelf form field in view state and in the live input, which otherwise keeps what was typed. */
  private setField(field: keyof ShelfState, value: string): void {
    (this.ui.shelf as unknown as Record<string, string>)[field] = value;
    const el = this.root.querySelector<HTMLInputElement>(`[data-field="${field}"]`);
    if (el) el.value = value;
  }

  /**
   * Run a shared-world action: refusals become toasts, success runs `done`
   * and asks the server for the campaign, since goods may have moved.
   */
  private social<T>(request: Promise<SocialResult<T>>, done?: (value: T) => void): void {
    void request.then((r) => {
      if (r.ok) {
        done?.(r.value);
        this.host.sync();
      } else if (r.status !== 401) {
        this.toast(r.error, 'warn');
        play('bad');
      }
      this.invalidate();
      this.render(true);
    });
  }

  private shelfAct(act: string, v: string, target: HTMLElement): void {
    const ui = this.ui;
    const shelf = ui.shelf;
    const social = this.host.social;
    const alliance = social.alliance;
    const n = Number(target.dataset['n'] ?? v);
    // Confirmed destructive actions carry their target after a colon.
    const colon = act.indexOf(':');
    const verb = colon < 0 ? act : act.slice(0, colon);
    const arg = colon < 0 ? '' : act.slice(colon + 1);

    switch (verb) {
      case 'shelf-channel':
        shelf.channel = v === 'alliance' ? 'alliance' : v.startsWith('dm:') ? v : 'shelf';
        break;
      case 'chat-send': {
        const input = this.root.querySelector<HTMLInputElement>('#chat-input');
        const text = input?.value ?? shelf.draft;
        if (!cleanChat(text)) break;
        this.setField('draft', '');
        void social.post(v || 'shelf', text).then((r) => {
          // A refused line goes back in the box so it can be sent again.
          if (!r.ok) {
            this.setField('draft', text);
            play('bad');
          }
          this.invalidate();
          this.render(true);
        });
        input?.focus();
        break;
      }
      case 'players-sort':
        if (shelf.playerSort === v) shelf.playerDesc = !shelf.playerDesc;
        else {
          shelf.playerSort = v as ShelfState['playerSort'];
          shelf.playerDesc = false;
        }
        break;
      case 'alliance-invite':
        this.social(social.invite(v), (r) => this.toast(`Invited ${r.invited}.`, 'good'));
        break;
      case 'alliance-invite-form': {
        const name = shelf.invitee.trim();
        if (!name) break;
        this.setField('invitee', '');
        this.social(social.invite(name), (r) => this.toast(`Invited ${r.invited}.`, 'good'));
        break;
      }
      case 'alliance-accept':
        this.social(social.accept(Number(v)), (a) => {
          this.toast(`You joined ${a.name} [${a.tag}].`, 'good');
          play('good');
        });
        break;
      case 'alliance-decline':
        this.social(social.decline(Number(v)));
        break;
      case 'alliance-create': {
        const name = shelf.createName.trim();
        const tag = shelf.createTag.trim().toUpperCase();
        this.validateCreate('name');
        this.validateCreate('tag');
        if (!ALLIANCE_NAME_RE.test(name) || !ALLIANCE_TAG_RE.test(tag)) break;
        this.social(social.createAlliance(name, tag), (a) => {
          this.setField('createName', '');
          this.setField('createTag', '');
          this.toast(`${a.name} [${a.tag}] is founded. You hold the founder's seat.`, 'good');
          play('good');
        });
        break;
      }
      case 'alliance-role': {
        const role = target.dataset['r'] === 'officer' ? 'officer' : 'member';
        this.social(social.setRole(v, role), (r) => this.toast(`${r.name} is now ${r.role}.`, 'info'));
        break;
      }
      case 'alliance-ask-handover':
        ui.modal = {
          kicker: alliance ? `${alliance.name} [${alliance.tag}]` : 'Alliance',
          title: `Hand the founder's seat to ${v}?`,
          body: `<p><b>${esc(v)}</b> becomes founder: sets roles, hands the seat on, and can dissolve the alliance. You become an officer. Only the new founder can hand it back.</p>`,
          confirm: { label: `Hand over to ${v}`, act: `alliance-handover:${v}` },
          dismiss: 'Keep the seat',
        };
        break;
      case 'alliance-handover':
        ui.modal = null;
        this.social(social.setRole(arg, 'founder'), (r) => this.toast(`${r.name} now holds the founder's seat.`, 'info'));
        break;
      case 'alliance-ask-kick':
        ui.modal = {
          kicker: alliance ? `${alliance.name} [${alliance.tag}]` : 'Alliance',
          title: `Remove ${v} from the alliance?`,
          body: `<p><b>${esc(v)}</b> loses the tag and the alliance channel at once. Their donations stay with the treasury. They can be invited again.</p>`,
          confirm: { label: `Remove ${v}`, act: `alliance-kick:${v}` },
          dismiss: 'Keep them',
        };
        break;
      case 'alliance-kick':
        ui.modal = null;
        this.social(social.kick(arg), (r) => this.toast(`${r.kicked} was removed from the alliance.`, 'info'));
        break;
      case 'alliance-ask-leave': {
        if (!alliance) break;
        const alone = alliance.members.length <= 1;
        ui.modal = {
          kicker: `${alliance.name} [${alliance.tag}]`,
          title: alone ? `Dissolve ${alliance.name}?` : `Leave ${alliance.name}?`,
          body: alone
            ? `<p>You are the last member. The alliance, its tag and its channel end here${alliance.treasury ? `, and the treasury's <b>${num(alliance.treasury)} credits</b> return to your campaign` : ''}.</p>`
            : `<p>You lose the <b>[${esc(alliance.tag)}]</b> tag and the alliance channel. Your donations stay with the treasury. You can be invited back.</p>`,
          confirm: { label: alone ? `Dissolve ${alliance.name}` : `Leave ${alliance.name}`, act: 'alliance-leave' },
          dismiss: 'Stay',
        };
        break;
      }
      case 'alliance-leave': {
        ui.modal = null;
        const name = alliance?.name ?? 'the alliance';
        shelf.channel = 'shelf';
        this.social(social.leave(), (r) => this.toast(r.dissolved ? `${name} is dissolved.` : `You left ${name}.`, 'info'));
        break;
      }
      case 'help-ask':
        this.social(social.askHelp(Number(v)), () => {
          this.toast('Asked your alliance for help. Each ally who taps Help takes a minute or more off.', 'good');
          play('confirm');
        });
        break;
      case 'help-give':
        this.social(social.giveHelp(Number(v)), (r) => {
          this.toast(`Helped ${r.helped} with ${r.what}.`, 'good');
          play('confirm');
        });
        break;
      case 'help-all':
        this.social(social.helpAll(), (r) => {
          this.toast(r.count ? `Helped ${r.count} ${r.count === 1 ? 'request' : 'requests'}.` : 'Nothing left to help right now.', r.count ? 'good' : 'info');
          if (r.count) play('confirm');
        });
        break;
      case 'alliance-donate': {
        const amount = toInt(shelf.donate);
        if (!amount) break;
        this.social(social.donate(amount), (r) => {
          this.setField('donate', '');
          this.toast(`Donated ${num(amount)} credits. The treasury holds ${num(r.treasury)}.`, 'good');
          play('confirm');
        });
        break;
      }
      case 'alliance-payout': {
        const amount = toInt(shelf.payoutAmount);
        if (!amount || !v) break;
        this.social(social.payout(v, amount), (r) => {
          this.setField('payoutAmount', '');
          this.toast(`Paid ${num(amount)} credits to ${r.to}. The treasury holds ${num(r.treasury)}.`, 'good');
          play('confirm');
        });
        break;
      }
      case 'shelf-market':
        if (v === 'buy' || v === 'sell' || v === 'mine') shelf.market = v;
        break;
      case 'shelf-kind':
        shelf.marketKind = v as GoodKind | '';
        shelf.buyListing = null;
        shelf.buyAmount = '';
        break;
      case 'shelf-listing':
        shelf.buyListing = Number(v);
        shelf.buyAmount = '';
        break;
      case 'shelf-buy-all':
        this.setField('buyAmount', v);
        break;
      case 'market-buy':
        if (!n) break;
        this.social(social.buy(Number(v), n), (r) => {
          shelf.buyAmount = '';
          this.toast(`Bought ${num(n)} ${goodName(r.listing.kind, r.listing.itemId).toLowerCase()} for ${num(r.paid)} credits.`, 'good');
          play('confirm');
        });
        break;
      case 'shelf-sell':
        shelf.sellKind = v as GoodKind;
        shelf.sellItem = target.dataset['m'] ?? '';
        this.setField('sellAmount', '');
        break;
      case 'shelf-sell-all':
        this.setField('sellAmount', v);
        break;
      case 'market-create': {
        const price = Number(target.dataset['p'] ?? 0);
        if (!n || !price) break;
        this.social(social.createListing(v as GoodKind, target.dataset['m'] ?? '', n, price), (l) => {
          this.setField('sellAmount', '');
          this.setField('sellPrice', '');
          this.toast(`Listed ${num(n)} ${goodName(l.kind, l.itemId).toLowerCase()} at ${num(price)} credits each.`, 'good');
          play('confirm');
        });
        break;
      }
      case 'market-order': {
        const price = Number(target.dataset['p'] ?? 0);
        if (!n || !price) break;
        this.social(social.createOrder(v as GoodKind, target.dataset['m'] ?? '', n, price), (o) => {
          this.setField('orderAmount', '');
          this.setField('orderPrice', '');
          this.toast(`Buy order up: ${num(n)} ${goodName(o.kind, o.itemId).toLowerCase()} at ${num(price)} credits each. ${num(n * price)} credits held until it fills.`, 'good');
          play('confirm');
        });
        break;
      }
      case 'market-fill':
        if (!n) break;
        this.social(social.fill(Number(v), n), (r) => {
          this.toast(`Sold ${num(n)} ${goodName(r.order.kind, r.order.itemId).toLowerCase()} to ${r.order.buyer} for ${num(r.earned)} credits after the fee.`, 'good');
          play('confirm');
        });
        break;
      case 'market-order-cancel':
        this.social(social.cancelOrder(Number(v)), (o) => this.toast(`Buy order withdrawn: ${num(o.remaining * o.price)} credits back.`, 'info'));
        break;
      case 'market-cancel':
        this.social(social.cancel(Number(v)), (l) => this.toast(`${goodName(l.kind, l.itemId)}: ${num(l.remaining)} back in the warehouse.`, 'info'));
        break;

      /* ------------------------------------------------- profiles, friends */
      case 'profile':
        this.openProfile(v);
        break;
      case 'dm-open':
        void social.openDm(v).then((r) => {
          if (r.ok) {
            shelf.channel = r.value;
            ui.modal = null;
            if (ui.drawer !== 'shelf') ui.chatbar = true;
            else ui.tabs = { ...ui.tabs, shelf: 'chat' };
          } else this.toast(r.error, 'warn');
          this.invalidate();
          this.render(true);
          this.root.querySelector<HTMLInputElement>('#chat-input')?.focus();
        });
        break;
      case 'report-open':
        ui.modal = {
          kicker: 'Report',
          title: `Report ${v}`,
          body: `<p>Tell the moderators what is wrong. They see the report with the time; ${esc(v)} does not.</p>
            <div class="report-reasons">${['Spam or flooding', 'Abuse or harassment', 'Cheating or exploits', 'Offensive name or profile']
              .map((r) => `<button data-act="report-send" data-v="${esc(v)}|${esc(r)}">${esc(r)}</button>`)
              .join('')}</div>`,
          dismiss: 'Cancel',
        };
        break;
      case 'report-send': {
        const [who, why] = v.split('|');
        ui.modal = null;
        void social.report(who ?? '', why ?? '').then((r) => {
          this.toast(r.ok ? `Reported ${r.value.reported}. Thank you.` : r.error, r.ok ? 'good' : 'warn');
          this.invalidate();
        });
        break;
      }
      case 'link-chat':
        if (!this.host.online().signedIn) {
          this.toast('Chat is part of the Shelf online. Sign in from the avatar menu.', 'warn');
          break;
        }
        shelf.draft = `${shelf.draft}${shelf.draft && !shelf.draft.endsWith(' ') ? ' ' : ''}[[${v}]] `;
        ui.ctx = null;
        ui.chatbar = true;
        break;
      case 'profile-edit':
        this.openProfileEditor();
        break;
      case 'edit-emblem':
        shelf.editEmblem = v;
        break;
      case 'edit-title':
        shelf.editTitle = v;
        break;
      case 'profile-save': {
        const me = social.me;
        if (!me || !profileDirty(me, shelf)) break;
        const changes: { bio?: string; emblem?: string; title?: string } = {};
        if (shelf.editEmblem !== me.emblem) changes.emblem = shelf.editEmblem;
        if (shelf.editTitle !== me.title) changes.title = shelf.editTitle;
        if (cleanChat(shelf.editBio) !== me.bio) changes.bio = shelf.editBio;
        void social.editProfile(changes).then((r) => {
          if (r.ok) {
            if (ui.modal?.dynamic === 'profile-edit') ui.modal = null;
            this.toast('Profile saved.', 'good');
            play('confirm');
          } else if (r.status !== 401) {
            play('bad');
          }
          this.invalidate();
          this.render(true);
        });
        break;
      }
      case 'friend-request':
        this.friend(social.friendRequest(v), (r) => this.toast(r.state === 'friends' ? `You and ${r.name} are now friends.` : `Asked ${r.name} to be friends.`, 'good'));
        break;
      case 'friend-request-form': {
        const name = shelf.friendName.trim();
        if (!name) break;
        this.friend(social.friendRequest(name), (r) => {
          this.setField('friendName', '');
          this.toast(r.state === 'friends' ? `You and ${r.name} are now friends.` : `Asked ${r.name} to be friends.`, 'good');
        });
        break;
      }
      case 'friend-accept':
        this.friend(social.friendAccept(v), (r) => {
          this.toast(`You and ${r.name} are now friends.`, 'good');
          play('good');
        });
        break;
      case 'friend-decline':
        this.friend(social.friendDecline(v));
        break;
      case 'friend-cancel':
        this.friend(social.friendCancel(v));
        break;
      case 'friend-ask-remove':
        ui.modal = {
          kicker: 'Friends',
          title: `Remove ${v} from your friends?`,
          body: `<p><b>${esc(v)}</b> leaves your list and you leave theirs. Neither of you is told. Either can ask again.</p>`,
          confirm: { label: `Remove ${v}`, act: `friend-remove:${v}` },
          dismiss: 'Keep',
        };
        break;
      case 'friend-remove':
        ui.modal = null;
        this.friend(social.friendRemove(arg), () => this.toast(`${arg} is no longer on your friends list.`, 'info'));
        break;
      case 'friend-ask-block':
        ui.modal = {
          kicker: 'Block',
          title: `Block ${v}?`,
          body: `<p><b>${esc(v)}</b> can no longer ask to be your friend, their chat lines are hidden from you, and your fleets leave their map. Any friendship or request between you ends. You can unblock from the Friends tab.</p>`,
          confirm: { label: `Block ${v}`, act: `friend-block:${v}` },
          dismiss: 'Cancel',
        };
        break;
      case 'friend-block':
        ui.modal = null;
        this.friend(social.block(arg), () => this.toast(`${arg} is blocked.`, 'info'));
        break;
      case 'friend-unblock':
        this.friend(social.unblock(v), () => this.toast(`${v} is unblocked.`, 'info'));
        break;
      default:
        break;
    }
  }

  /** A friends action: refusals become toasts; nothing in the campaign changes, so no sync. */
  private friend<T>(request: Promise<SocialResult<T>>, done?: (value: T) => void): void {
    void request.then((r) => {
      if (r.ok) done?.(r.value);
      else if (r.status !== 401) {
        this.toast(r.error, 'warn');
        play('bad');
      }
      this.invalidate();
      this.render(true);
    });
  }
}


/* ------------------------------------------------------- device storage */

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode or full: these are conveniences only */
  }
}

function readList(key: string): string[] {
  try {
    const v = JSON.parse(safeGet(key) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function readGroups(): Record<string, number[]> {
  try {
    const v = JSON.parse(safeGet('starfall.groups') ?? '{}') as Record<string, unknown>;
    const out: Record<string, number[]> = {};
    for (const [k, ids] of Object.entries(v)) if (/^[1-9]$/.test(k) && Array.isArray(ids)) out[k] = ids.filter((n): n is number => Number.isInteger(n));
    return out;
  } catch {
    return {};
  }
}

function readBookmarks(): Bookmark[] {
  try {
    const raw = JSON.parse(safeGet('starfall.bookmarks') ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((b): b is Bookmark => typeof b === 'object' && b !== null && typeof (b as Bookmark).name === 'string' && typeof (b as Bookmark).point?.x === 'number')
      .slice(0, 50);
  } catch {
    return [];
  }
}

/** The name of the charted place nearest a point, for naming bookmarks. */
function nearestPlace(state: import('../sim/types').GameState, p: Point): string {
  let best = '';
  let bestD = Number.POSITIVE_INFINITY;
  for (const [id, live] of Object.entries(state.nodes)) {
    if (!live.discovered) continue;
    const n = nodePoint(id);
    const d = Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = nodeName(id);
    }
  }
  return best;
}

function readPanels(): Record<string, { left: number; top: number; width?: number }> {
  try {
    const raw = JSON.parse(safeGet('starfall.panels') ?? '{}') as Record<string, unknown>;
    const out: Record<string, { left: number; top: number; width?: number }> = {};
    for (const [k, v] of Object.entries(raw)) {
      const p = v as { left?: unknown; top?: unknown; width?: unknown };
      if (typeof p?.left === 'number' && typeof p.top === 'number') out[k] = { left: p.left, top: p.top, ...(typeof p.width === 'number' ? { width: p.width } : {}) };
    }
    return out;
  } catch {
    return {};
  }
}
