import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../src/content';
import { advance, createGame } from '../src/sim/engine';
import { ledgerBalanced } from '../src/sim/ledger';
import type { LedgerAccount } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';
import { botStep, newBotStats } from './bot';

/**
 * A bot that plays a brand-new campaign to an ending using only the commands
 * a player has. Nothing is granted, skipped or edited: every credit is earned
 * by extraction, sale, salvage and settlement. Its job is to prove the economy
 * carries a fresh licence all the way through and that no step strands it.
 *
 * It is a plain greedy planner and not a clever player, so the time it takes
 * is an upper bound on a sensible human's, not an estimate of it.
 */

describe('fresh-start playthrough', () => {
  it('reaches an ending from a new licence with nothing granted', () => {
    const state = createGame(20261128);
    const stats = newBotStats();
    const LIMIT = 60 * 3600;
    const reached: Record<string, number> = {};
    while (!state.flags.includes('chapter_3_complete') && state.time < LIMIT) {
      botStep(state, stats, { storyOnly: true });
      advance(state, state.time + 20);
      for (const m of MISSIONS) {
        if (state.missions[m.id]?.phase === 'completed' && reached[m.id] === undefined) reached[m.id] = state.time;
      }
    }

    const hours = (t: number): string => (t / 3600).toFixed(2);
    const timeline = MISSIONS.filter((m) => reached[m.id] !== undefined)
      .sort((a, b) => (reached[a.id] ?? 0) - (reached[b.id] ?? 0))
      .map((m) => `${m.id} ${hours(reached[m.id] ?? 0)}h`)
      .join(', ');
    console.log(`fresh-start bot: ${timeline}`);
    console.log(`fresh-start bot: finished at ${hours(state.time)} campaign hours with ${state.credits} credits, ${state.ships.length} ships`);

    const stuck = MISSIONS.filter((m) => m.type === 'main' && state.missions[m.id]?.phase !== 'completed').map(
      (m) => `${m.id}:${state.missions[m.id]?.phase}`,
    );
    expect(stuck, `main contracts unfinished after ${hours(state.time)}h`).toEqual([]);
    expect(state.flags).toContain('ending:release');

    const sum = (a: LedgerAccount): number => state.ledger.filter((e) => e.account === a).reduce((t, e) => t + e.delta, 0);
    expect(sum('credits')).toBe(state.credits);
    for (const r of RESOURCES) expect(sum(r)).toBe(state.stock[r]);
    expect(state.credits).toBeGreaterThanOrEqual(0);
    expect(ledgerBalanced(state)).toBe(true);
  });
});
