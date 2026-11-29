import { describe, expect, it } from 'vitest';
import { HULLS, MISSIONS, RECLAMATION_SITES, STATION_MODULES, WRECKS } from '../src/content';
import { advance, createGame } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { LEDGER_ACCOUNTS, balanceOf, ledgerBalanced } from '../src/sim/ledger';
import { hostileAt, reclaimedStage } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';
import { botStep, newBotStats, progressScore } from './bot';

/**
 * Phase 1 exit test: a goal-driven bot plays twenty campaign hours from a
 * fresh licence with no dead end and a balanced ledger.
 *
 * "No dead end" is checked two ways. Every hour of play must move the
 * progress score, so there is never an hour in which nothing can be achieved;
 * and by the end the bot must have finished everything the game offers that
 * is not endless: the story, every hostile force, every wreck, every
 * blueprint and every facility.
 */

const HOURS = 20;
const STEP = 20;

interface Run {
  state: GameState;
  hourly: number[];
  accepted: number;
  byType: Record<string, number>;
  marks: Record<string, number>;
  incursions: number;
  incursionsCleared: number;
}

function play(seed: number): Run {
  const state = createGame(seed);
  const stats = newBotStats();
  const hourly: number[] = [progressScore(state)];
  const marks: Record<string, number> = {};
  let incursions = 0;
  let incursionsCleared = 0;
  const mark = (key: string, done: boolean): void => {
    if (done && marks[key] === undefined) marks[key] = state.time;
  };
  for (let t = 0; t < HOURS * 3600; t += STEP) {
    botStep(state, stats);
    const live = new Set(Object.entries(state.hostiles).filter(([, f]) => f.incursion).map(([n]) => n));
    const events = advance(state, state.time + STEP);
    for (const e of events) {
      if (e.type === 'incursion_began') incursions += 1;
      if (e.type === 'engagement_resolved' && e.won && live.has(e.node)) incursionsCleared += 1;
    }
    if (state.time % 3600 === 0) hourly.push(progressScore(state));
    if (state.time % 300 === 0) {
      expect(ledgerBalanced(state), `ledger at ${state.time}s`).toBe(true);
      mark('story', state.flags.includes('chapter_3_complete'));
      mark('hostiles', Object.keys(state.hostiles).every((n) => !hostileAt(state, n)) && state.flags.includes('chapter_3_complete'));
      mark('wrecks', WRECKS.every((w) => state.wrecks[w.id] === 'restored'));
      mark('blueprints', HULLS.every((h) => h.storeOnly || h.rarity === 'legendary' || state.flags.includes(`hull:${h.id}`)));
      mark('facilities', STATION_MODULES.every((m) => (state.station.modules[m.key]?.level ?? 0) >= m.maxLevel));
      mark('roster', HULLS.every((h) => h.storeOnly || state.ships.some((s) => s.hull === h.id)));
      mark('firstReclaim', RECLAMATION_SITES.some((s) => reclaimedStage(state, s.node) >= 1));
      mark('reclamation', RECLAMATION_SITES.every((s) => reclaimedStage(state, s.node) >= 3));
    }
  }
  return { state, hourly, accepted: stats.accepted, byType: stats.byType, marks, incursions, incursionsCleared };
}

describe('twenty-hour goal-driven bot', () => {
  it('plays 20 hours from a fresh start with no dead end and a balanced ledger', () => {
    const { state, hourly, accepted, byType, marks, incursions, incursionsCleared } = play(20261128);
    const h = (t: number | undefined): string => (t === undefined ? 'not reached' : `${(t / 3600).toFixed(1)}h`);
    const stages = RECLAMATION_SITES.reduce((n, s) => n + reclaimedStage(state, s.node), 0);
    console.log(
      `20-hour bot: story ${h(marks['story'])}, hostiles cleared ${h(marks['hostiles'])}, all wrecks restored ${h(marks['wrecks'])}, ` +
        `all blueprints ${h(marks['blueprints'])}, one of every hull ${h(marks['roster'])}, all facilities maxed ${h(marks['facilities'])}, ` +
        `first reclamation stage ${h(marks['firstReclaim'])}, every site reclaimed ${h(marks['reclamation'])} (${stages} of ${RECLAMATION_SITES.length * 3} stages)`,
    );
    console.log(
      `20-hour bot: ${accepted} orders, ${state.ships.length} ships, ${state.credits} credits, ` +
        `${byType['refine'] ?? 0} refinery runs, ${byType['craft_parts'] ?? 0} fabricator runs, ${byType['buy'] ?? 0} purchases, ` +
        `${byType['order_engage'] ?? 0} engagements, ${incursions} incursions (${incursionsCleared} broken), ${byType['start_activity'] ?? 0} activities`,
    );

    // Balanced, non-negative, integer.
    expect(state.time).toBe(HOURS * 3600);
    for (const account of LEDGER_ACCOUNTS) {
      const sum = state.ledger.filter((e) => e.account === account).reduce((a, e) => a + e.delta, 0);
      expect(sum, account).toBe(balanceOf(state, account));
      expect(balanceOf(state, account), account).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(balanceOf(state, account)), account).toBe(true);
    }
    for (const ship of state.ships) expect(ship.hp).toBeGreaterThan(0);

    // No hour in which nothing was achieved.
    for (let i = 1; i < hourly.length; i += 1) {
      expect(hourly[i], `progress in hour ${i}`).toBeGreaterThan(hourly[i - 1] ?? 0);
    }

    // Everything finite in the game was reached.
    const unfinished = MISSIONS.filter((m) => state.missions[m.id]?.phase !== 'completed').map((m) => m.id);
    expect(unfinished).toEqual([]);
    expect(state.flags).toContain('ending:release');
    for (const key of ['story', 'hostiles', 'wrecks', 'blueprints', 'roster', 'facilities']) {
      expect(marks[key], `${key} reached`).toBeDefined();
    }
    // The crafting chain was actually used to get there.
    expect(byType['refine'] ?? 0).toBeGreaterThan(0);
    expect(byType['craft_parts'] ?? 0).toBeGreaterThan(0);
    // The late game is in play: incursions arrived and were answered, reclamation started.
    expect(incursions).toBeGreaterThan(0);
    expect(incursionsCleared).toBeGreaterThan(0);
    expect(marks['firstReclaim'], 'first reclamation stage reached').toBeDefined();
    // And it is not finished in 20 hours: that is the point of it.
    expect(marks['reclamation']).toBeUndefined();
  });

  it('is deterministic, and holds up on other seeds', () => {
    const a = play(11);
    const b = play(11);
    expect(hashState(a.state)).toBe(hashState(b.state));
    for (const seed of [11, 987654]) {
      const run = seed === 11 ? a : play(seed);
      expect(ledgerBalanced(run.state)).toBe(true);
      expect(run.state.flags).toContain('chapter_3_complete');
      for (let i = 1; i < run.hourly.length; i += 1) expect(run.hourly[i]).toBeGreaterThan(run.hourly[i - 1] ?? 0);
    }
  });
});
