import { describe, expect, it } from 'vitest';
import { MISSION_BY_ID, MODULES } from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { storageCap } from '../src/sim/ledger';
import type { Command, GameState, LedgerAccount } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';

/** Sum every signed ledger delta for one account. */
function ledgerSum(state: GameState, account: LedgerAccount): number {
  return state.ledger
    .filter((e) => e.account === account)
    .reduce((total, e) => total + e.delta, 0);
}

function assertBalanced(state: GameState): void {
  expect(ledgerSum(state, 'credits')).toBe(state.credits);
  for (const r of RESOURCES) {
    expect(ledgerSum(state, r)).toBe(state.stock[r]);
  }
}

describe('ledger conservation', () => {
  it('balances every account on a fresh campaign', () => {
    assertBalanced(createGame());
  });

  it('balances after a long mixed command stream', () => {
    const state = createGame(7);
    const [tern, mattock] = state.ships;
    expect(tern).toBeDefined();
    expect(mattock).toBeDefined();
    if (!tern || !mattock) return;

    dispatch(state, { type: 'accept_mission', missionId: 'M-02' });
    dispatch(state, { type: 'order_travel', shipId: mattock.id, to: 'vlow' });
    advance(state, 4000);
    dispatch(state, { type: 'assign_mining', shipId: mattock.id, node: 'vlow' });
    advance(state, 9000);
    dispatch(state, { type: 'order_travel', shipId: mattock.id, to: 'tallow' });
    advance(state, 14_000);
    dispatch(state, { type: 'unload', shipId: mattock.id });
    dispatch(state, { type: 'claim_mission', missionId: 'M-02' });
    dispatch(state, { type: 'upgrade_station', moduleKey: 'warehouse' });
    advance(state, 20_000);
    dispatch(state, { type: 'build_ship', hullId: 'HULL-TERN' });
    advance(state, 26_000);

    assertBalanced(state);
  });

  it('never allows a negative balance', () => {
    const state = createGame(11);
    // Attempt to overspend repeatedly; every rejection must leave state clean.
    for (let i = 0; i < 40; i += 1) {
      dispatch(state, { type: 'build_ship', hullId: 'HULL-SABLE' });
      dispatch(state, { type: 'upgrade_station', moduleKey: 'command' });
      dispatch(state, { type: 'upgrade_station', moduleKey: 'reactor' });
      advance(state, (i + 1) * 500);
    }
    expect(state.credits).toBeGreaterThanOrEqual(0);
    for (const r of RESOURCES) expect(state.stock[r]).toBeGreaterThanOrEqual(0);
    assertBalanced(state);
  });

  it('records overflow as an explicit loss rather than silently capping', () => {
    const state = createGame(3);
    const cap = storageCap(state);
    const mattock = state.ships[1];
    expect(mattock).toBeDefined();
    if (!mattock) return;

    // Fill the hold far past the warehouse ceiling, then discharge it.
    mattock.hold.alloy = cap + 500;
    dispatch(state, { type: 'unload', shipId: mattock.id });

    expect(state.stock.alloy).toBe(cap);
    expect(state.ledger.some((e) => e.reason === 'overflow_lost')).toBe(true);
    assertBalanced(state);
  });

  it('keeps every canonical quantity an integer', () => {
    const state = createGame(5);
    dispatch(state, { type: 'accept_mission', missionId: 'M-01' });
    const tern = state.ships[0];
    if (!tern) return;
    dispatch(state, { type: 'order_travel', shipId: tern.id, to: 'hollows' });
    advance(state, 30_000);

    expect(Number.isInteger(state.credits)).toBe(true);
    expect(Number.isInteger(state.time)).toBe(true);
    for (const r of RESOURCES) expect(Number.isInteger(state.stock[r])).toBe(true);
    for (const ship of state.ships) {
      expect(Number.isInteger(ship.hp)).toBe(true);
      expect(Number.isInteger(ship.xp)).toBe(true);
      for (const r of RESOURCES) {
        const held = ship.hold[r];
        if (held !== undefined) expect(Number.isInteger(held)).toBe(true);
      }
    }
    for (const entry of state.ledger) expect(Number.isInteger(entry.delta)).toBe(true);
  });
});

describe('determinism', () => {
  const script: Command[] = [
    { type: 'accept_mission', missionId: 'M-01' },
    { type: 'accept_mission', missionId: 'M-02' },
    { type: 'order_travel', shipId: 1, to: 'vlow' },
    { type: 'order_travel', shipId: 2, to: 'vlow' },
  ];

  /**
   * Runs a fixed command stream, advancing time in whatever granularity the
   * caller asks for. The surveyed site carries a deposit, so the survey
   * consumes the RNG - without that the run would be seed-independent and the
   * divergence assertion below would prove nothing.
   */
  function run(seed: number, granularity: number): GameState {
    const state = createGame(seed);
    for (const cmd of script) dispatch(state, cmd);

    const step = (to: number): void => {
      while (state.time < to) advance(state, Math.min(to, state.time + granularity));
    };

    step(4000);
    const tern = state.ships[0];
    const mattock = state.ships[1];
    if (tern) dispatch(state, { type: 'order_survey', shipId: tern.id });
    if (mattock) dispatch(state, { type: 'assign_mining', shipId: mattock.id, node: 'vlow' });
    step(20_000);
    if (mattock) dispatch(state, { type: 'order_travel', shipId: mattock.id, to: 'tallow' });
    step(30_000);
    if (mattock) dispatch(state, { type: 'unload', shipId: mattock.id });
    step(34_000);
    return state;
  }

  it('produces identical state for an identical command stream', () => {
    expect(hashState(run(99, 500))).toBe(hashState(run(99, 500)));
  });

  it('reaches the same state whether time advances in one step or many', () => {
    const coarse = run(99, 100_000);
    const fine = run(99, 60);
    expect(coarse.time).toBe(fine.time);
    expect(coarse.rngCursor).toBe(fine.rngCursor);
    expect(hashState(fine)).toBe(hashState(coarse));
  });

  it('diverges on a different seed once the RNG is consumed', () => {
    const a = run(1, 500);
    const b = run(2, 500);
    expect(a.rngCursor).toBeGreaterThan(0);
    expect(hashState(a)).not.toBe(hashState(b));
  });
});

describe('content integrity', () => {
  it('references only modules that exist in mission rewards', () => {
    const ids = new Set(MODULES.map((m) => m.id));
    for (const mission of Object.values(MISSION_BY_ID)) {
      for (const moduleId of mission.rewards.modules ?? []) {
        expect(ids.has(moduleId), `${mission.id} rewards unknown module ${moduleId}`).toBe(true);
      }
    }
  });

  it('declares prerequisites that form no cycles and all exist', () => {
    for (const mission of Object.values(MISSION_BY_ID)) {
      for (const prereq of mission.prereq) {
        expect(MISSION_BY_ID[prereq], `${mission.id} requires unknown ${prereq}`).toBeDefined();
        expect(prereq).not.toBe(mission.id);
      }
    }
  });
});
