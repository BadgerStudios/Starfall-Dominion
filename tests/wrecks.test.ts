import { describe, expect, it } from 'vitest';
import { fabricateParts } from './helpers';
import { HULLS, HULL_BY_ID, WRECKS } from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { hullBlockers, restoreCost, restoreParts } from '../src/sim/rules';
import { HULL_RARITIES } from '../src/sim/types';
import type { GameState } from '../src/sim/types';

function ledgerMatches(state: GameState): boolean {
  const sum = state.ledger.filter((e) => e.account === 'credits').reduce((a, e) => a + e.delta, 0);
  return sum === state.credits;
}

describe('rarity', () => {
  it('gives every hull a rarity and covers all six tiers', () => {
    for (const hull of HULLS) expect(HULL_RARITIES).toContain(hull.rarity);
    for (const tier of HULL_RARITIES) expect(HULLS.some((h) => h.rarity === tier)).toBe(true);
  });

  it('keeps ultra hulls store only: never buildable, never a wreck', () => {
    const state = createGame();
    state.credits = 10_000_000;
    for (const hull of HULLS.filter((h) => h.rarity === 'ultra')) {
      expect(hull.storeOnly).toBe(true);
      expect(hullBlockers(state, hull.id)[0]?.code).toBe('store_only');
      expect(dispatch(state, { type: 'build_ship', hullId: hull.id })[0]?.type).toBe('rejected');
      expect(WRECKS.some((w) => w.hull === hull.id)).toBe(false);
    }
  });
});

describe('wreck recovery', () => {
  it('finds a wreck by survey, tows it home, restores it and balances the ledger', () => {
    const state = createGame();
    const wreck = WRECKS.find((w) => w.node === 'gap');
    expect(wreck).toBeDefined();
    if (!wreck) return;
    const ship = state.ships[0];
    expect(ship).toBeDefined();
    if (!ship) return;
    expect(state.wrecks[wreck.id]).toBe('hidden');

    // Cannot tow what has not been found.
    expect(dispatch(state, { type: 'recover_wreck', shipId: ship.id, wreckId: wreck.id })[0]?.type).toBe('rejected');

    dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'gap' });
    advance(state, state.time + 4000);
    expect(ship.node).toBe('gap');
    dispatch(state, { type: 'order_survey', shipId: ship.id });
    advance(state, state.time + 4000);
    expect(state.nodes['gap']?.surveyed).toBe(true);
    expect(state.wrecks[wreck.id]).toBe('found');

    const got = dispatch(state, { type: 'recover_wreck', shipId: ship.id, wreckId: wreck.id });
    expect(got[0]?.type).toBe('wreck_recovered');
    expect(ship.tow).toBe(wreck.id);

    // Restoration is refused until the wreck is in the yard.
    expect(dispatch(state, { type: 'restore_wreck', wreckId: wreck.id })[0]?.type).toBe('rejected');

    dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'tallow' });
    advance(state, state.time + 4000);
    expect(state.wrecks[wreck.id]).toBe('yard');
    expect(ship.tow).toBeUndefined();

    fabricateParts(state, restoreParts(wreck.id));
    const before = state.credits;
    const fleet = state.ships.length;
    expect(dispatch(state, { type: 'restore_wreck', wreckId: wreck.id })).toEqual([]);
    expect(before - state.credits).toBe(restoreCost(wreck.id).credits ?? 0);
    advance(state, state.time + 4000);
    expect(state.wrecks[wreck.id]).toBe('restored');
    expect(state.ships.length).toBe(fleet + 1);
    const restored = state.ships[state.ships.length - 1];
    expect(restored?.hull).toBe(wreck.hull);
    expect(restored?.name).toBe(wreck.name);
    expect(ledgerMatches(state)).toBe(true);

    // A restored wreck cannot be restored twice.
    expect(dispatch(state, { type: 'restore_wreck', wreckId: wreck.id })[0]?.type).toBe('rejected');
  });

  it('prices restoration below a new build and places every wreck on a real site', () => {
    const state = createGame();
    for (const wreck of WRECKS) {
      const hull = HULL_BY_ID[wreck.hull];
      expect(hull).toBeDefined();
      expect(state.nodes[wreck.node]).toBeDefined();
      expect(restoreCost(wreck.id).credits ?? 0).toBeLessThan(hull?.cost.credits ?? 0);
    }
  });
});
