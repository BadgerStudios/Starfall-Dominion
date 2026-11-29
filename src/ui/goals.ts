/**
 * The handbook: a short ladder of goals that teaches the game one system at a
 * time (Genshin's Adventurer Handbook, the mobile 4X "recommended task", Civ's
 * next-action button). Each goal reads campaign state, shows its progress and
 * has a Go that lands the player exactly where the work is done. Goals reached
 * once stay ticked on this device, so a mining run that ends does not undo
 * "set a mining run".
 */
import { NODE_BY_ID } from '../content';
import { nodeYieldResource, shipStats } from '../sim/rules';
import type { GameState } from '../sim/types';
import { esc } from './format';
import { icon } from './icons';
import type { Host, UiState } from './state';

export interface Goal {
  id: string;
  title: string;
  why: string;
  icon: string;
  /** 0..1, or null when there is nothing to count. */
  progress: (s: GameState) => number;
  /** A short count shown beside the bar, like "2 / 3". */
  count?: (s: GameState) => string;
  /** The act and value of the Go button. */
  go: { act: string; v: string; label: string };
  online?: boolean;
}

const ledgerHas = (s: GameState, prefix: string, account?: string): number =>
  s.ledger.filter((e) => e.reason.startsWith(prefix) && (!account || e.account === account) && e.delta !== 0).length;
const level = (s: GameState, key: string): number => s.station.modules[key]?.level ?? 0;
const done = (v: boolean): number => (v ? 1 : 0);

export const GOALS: readonly Goal[] = [
  {
    id: 'contract',
    title: 'Take your first contract',
    why: 'Contracts are the story and pay the most early on. The bar at the bottom of the map always shows the next step.',
    icon: 'contracts',
    progress: (s) => done(Object.values(s.missions).some((m) => m.phase !== 'locked' && m.phase !== 'available')),
    go: { act: 'drawer', v: 'contracts', label: 'Open contracts' },
  },
  {
    id: 'mine',
    title: 'Mine and bring it home',
    why: 'Send a prospector to a belt or orbit and tap Extract. Ore only counts once the ship unloads at Tallow.',
    icon: 'mining',
    progress: (s) => done(ledgerHas(s, 'unload:') > 0),
    go: { act: 'goal-mine', v: '', label: 'Show a miner and a site' },
  },
  {
    id: 'run',
    title: 'Put a ship on a mining run',
    why: 'Hold a site and choose Mining run here: the ship mines, unloads and goes back on its own until the site is worked out.',
    icon: 'mining',
    progress: (s) => done(s.ships.some((sh) => sh.run)),
    go: { act: 'goal-mine', v: 'run', label: 'Show a miner and a site' },
  },
  {
    id: 'surveylab',
    title: 'Build the Survey Lab',
    why: 'Surveys find new deposits and wrecks, earn research, and the story needs a lab to read the derelict archives.',
    icon: 'station',
    progress: (s) => done(level(s, 'surveylab') >= 1),
    go: { act: 'open-tab', v: 'station:facilities', label: 'Open facilities' },
  },
  {
    id: 'survey',
    title: 'Survey a site',
    why: 'Send the surveyor to a charted site and choose Survey. New places, deposits and wrecks appear on the map.',
    icon: 'scan',
    progress: (s) => done(Object.values(s.nodes).some((n) => n.surveyed)),
    go: { act: 'goal-survey', v: '', label: 'Show the surveyor' },
  },
  {
    id: 'sell',
    title: 'Sell surplus at Tallow',
    why: 'Tallow buys raw goods at a standing price. Keep stock under the warehouse limit: anything unloaded past it is lost.',
    icon: 'credits',
    progress: (s) => done(ledgerHas(s, 'sale', 'credits') > 0),
    go: { act: 'open-tab', v: 'station:market', label: 'Open the market' },
  },
  {
    id: 'fleet',
    title: 'Form a fleet',
    why: 'A named fleet moves and fights as one: one order for every ship, a flagship and a formation. Ctrl and a number also make a quick group.',
    icon: 'fleet',
    progress: (s) => done(Object.keys(s.fleets).length > 0),
    go: { act: 'drawer', v: 'fleet', label: 'Open fleets' },
  },
  {
    id: 'refine',
    title: 'Refine raw goods',
    why: 'Four units of raw stock make one refined material, which bigger hulls and modules need. Build the refinery first.',
    icon: 'refit',
    progress: (s) => done(ledgerHas(s, 'refine:') > 0),
    go: { act: 'open-tab', v: 'station:production', label: 'Open production' },
  },
  {
    id: 'parts',
    title: 'Fabricate hull components',
    why: 'Components from refined materials let you build larger hulls and restore wrecks.',
    icon: 'refit',
    progress: (s) => done(ledgerHas(s, 'fabricate_parts') > 0),
    go: { act: 'open-tab', v: 'station:production', label: 'Open production' },
  },
  {
    id: 'build',
    title: 'Build or restore a third ship',
    why: 'More hulls mean more work at once. Lay one down in the Shipyard, or tow a wreck home and restore it.',
    icon: 'shipyard',
    progress: (s) => Math.min(1, Math.max(0, s.ships.length - 2)),
    count: (s) => `${Math.min(3, s.ships.length)} / 3`,
    go: { act: 'drawer', v: 'shipyard', label: 'Open the shipyard' },
  },
  {
    id: 'fit',
    title: 'Fit a module',
    why: 'Modules raise one stat each and draw power. Fit them to a docked ship in Refit.',
    icon: 'refit',
    progress: (s) => done(s.ships.some((sh) => Object.keys(sh.equip).length > 0)),
    go: { act: 'drawer', v: 'refit', label: 'Open refit' },
  },
  {
    id: 'win',
    title: 'Win an engagement',
    why: 'Hostiles hold some sites. Pick a formation from the engage card: it shows the likely outcome before you commit. Reports keeps every fight.',
    icon: 'firepower',
    progress: (s) => done(s.reports.some((r) => r.won) || s.flags.some((f) => f.startsWith('cleared:'))),
    go: { act: 'open-tab', v: 'overview:reports', label: 'Open reports' },
  },
  {
    id: 'warehouse',
    title: 'Grow the warehouse',
    why: 'A bigger warehouse lets mining runs keep going without venting cargo.',
    icon: 'cargo',
    progress: (s) => done(level(s, 'warehouse') >= 2),
    go: { act: 'open-tab', v: 'station:facilities', label: 'Open facilities' },
  },
];

/** Goals with their state, the first open one marked as next. */
export function goalStates(state: GameState, ticked: readonly string[]): { goal: Goal; p: number; done: boolean }[] {
  return GOALS.map((goal) => {
    const p = Math.max(0, Math.min(1, goal.progress(state)));
    return { goal, p, done: p >= 1 || ticked.includes(goal.id) };
  });
}

export function nextGoal(state: GameState, ticked: readonly string[]): Goal | null {
  return goalStates(state, ticked).find((g) => !g.done)?.goal ?? null;
}

/** The Goals tab of the Overview. */
export function renderGoals(host: Host, ui: UiState): string {
  const state = host.state();
  const rows = goalStates(state, ui.goalsDone);
  const doneCount = rows.filter((r) => r.done).length;
  const next = rows.find((r) => !r.done)?.goal.id;
  return `<p class="lede">${doneCount} of ${rows.length} done. Each goal teaches one part of running the Shelf; Go takes you to where it is done.</p>
    <div class="goal-bar"><i style="width:${Math.round((doneCount / rows.length) * 100)}%"></i></div>
    <ol class="goals">${rows
      .map(({ goal, p, done }) => {
        const cls = done ? 'done' : goal.id === next ? 'next' : '';
        return `<li class="goal ${cls}">
          <span class="goal-ico">${done ? '✓' : icon(goal.icon, 18)}</span>
          <div><b>${esc(goal.title)}</b><p>${esc(goal.why)}</p>
            ${!done && goal.count ? `<div class="goal-progress"><i style="width:${Math.round(p * 100)}%"></i></div><small>${esc(goal.count(state))}</small>` : ''}</div>
          ${done ? '<span class="goal-done">Done</span>' : `<button class="${goal.id === next ? 'primary ' : ''}small" data-act="${goal.go.act}" data-v="${esc(goal.go.v)}">Go</button>`}
        </li>`;
      })
      .join('')}</ol>`;
}

/** Where a goal's Go lands for the two goals that point at the map. */
export function minerAndSite(state: GameState): { ship: number; node: string } | null {
  const miner = state.ships.find((s) => shipStats(s).mining > 0 && s.job.kind !== 'engaged');
  if (!miner) return null;
  const site = Object.keys(state.nodes).find((id) => state.nodes[id]?.discovered && id !== state.station.node && nodeYieldResource(state, id) && !state.hostiles[id]);
  return site ? { ship: miner.id, node: site } : null;
}

export function surveyorAndSite(state: GameState): { ship: number; node: string } | null {
  const ship = state.ships.find((s) => shipStats(s).scan >= 50 && s.job.kind !== 'engaged') ?? state.ships[0];
  if (!ship) return null;
  const site = Object.keys(state.nodes).find((id) => state.nodes[id]?.discovered && !state.nodes[id]?.surveyed && NODE_BY_ID[id]?.surveyable && !state.hostiles[id]);
  return site ? { ship: ship.id, node: site } : null;
}

