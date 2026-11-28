import { REFINE_INPUT, REFINE_OUTPUT } from '../src/content';
import { advance, dispatch } from '../src/sim/engine';
import { partsCost, partsSeconds, refineSeconds } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';

/**
 * Turn raw stock into `count` hull components with the commands a player has:
 * refine each material, wait, fabricate, wait. Throws if any order is refused.
 */
export function fabricateParts(state: GameState, count: number): void {
  const need = partsCost(count);
  for (const resource of RESOURCES) {
    const refined = REFINE_OUTPUT[resource];
    const batches = need[refined] - state.refined[refined];
    if (batches <= 0) continue;
    const events = dispatch(state, { type: 'refine', resource, batches });
    const no = events.find((e) => e.type === 'rejected');
    if (no && no.type === 'rejected') {
      throw new Error(`refine ${batches} ${refined} (${batches * REFINE_INPUT} ${resource}, have ${state.stock[resource]}): ${no.message}`);
    }
    advance(state, state.time + refineSeconds(state, batches));
  }
  const events = dispatch(state, { type: 'craft_parts', count });
  const no = events.find((e) => e.type === 'rejected');
  if (no && no.type === 'rejected') throw new Error(`fabricate ${count}: ${no.message}`);
  advance(state, state.time + partsSeconds(state, count));
}
