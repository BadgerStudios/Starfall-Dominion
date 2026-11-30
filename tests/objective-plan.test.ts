import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { objectivePlan } from '../src/ui/objective';
import { currentObjective } from '../src/ui/panels';
import { botStep, newBotStats } from './bot';

/**
 * Accepting a contract must never be a dead end. At every point of a full
 * campaign, each active contract's current step either offers a button whose
 * orders the rules accept, or says plainly what is already under way.
 */
describe('contract objective buttons', () => {
  it('always offer an accepted order or a reason', () => {
    const state = createGame(20261128);
    const stats = newBotStats();
    const problems = new Set<string>();
    let checks = 0;
    while (!state.flags.includes('chapter_3_complete') && state.time < 40 * 3600) {
      botStep(state, stats, { storyOnly: true });
      advance(state, state.time + 20);
      for (const m of MISSIONS) {
        if (state.missions[m.id]?.phase !== 'active') continue;
        const obj = m.objectives[currentObjective(state, m)];
        if (!obj || obj.kind === 'decide') continue;
        const plan = objectivePlan(state, m);
        checks++;
        if (!plan) { problems.add(`${m.id} ${obj.kind}: no plan`); continue; }
        if (!plan.label && !plan.note) problems.add(`${m.id} ${obj.kind}: silent`);
        if (plan.label && plan.commands.length) {
          // Try the orders on a copy: the button must not be refused.
          const copy = structuredClone(state);
          for (const c of plan.commands) {
            const bad = dispatch(copy, c).find((e) => e.type === 'rejected');
            if (bad) problems.add(`${m.id} ${obj.kind} "${plan.label}": ${JSON.stringify(bad)}`);
          }
        }
        if (plan.label && !plan.commands.length && !plan.screen) problems.add(`${m.id} ${obj.kind} "${plan.label}": does nothing`);
      }
    }
    console.log(`objective checks: ${checks}, problems: ${problems.size}`);
    expect([...problems]).toEqual([]);
  });
});
