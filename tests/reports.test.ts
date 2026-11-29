import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA, REPORTS_KEPT, advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { shipStats } from '../src/sim/rules';
import type { GameState, ShipInstance } from '../src/sim/types';

function scene(hull: string, strength: number): { state: GameState; ship: ShipInstance } {
  const state = createGame(7);
  const template = state.ships[0]!;
  const ship: ShipInstance = { ...template, id: 100, hull, name: 'Tester', equip: {}, hold: {}, node: 'needle', job: { kind: 'idle' } };
  ship.hp = shipStats(ship).maxHp;
  state.ships = [ship];
  state.nodes['needle']!.discovered = true;
  state.hostiles = { needle: { strength, name: 'Test force', full: strength, doctrine: 'raiders' } };
  return { state, ship };
}

function fightOut(state: GameState): void {
  for (let i = 0; i < 300 && state.ships.some((s) => s.job.kind === 'engaged'); i += 1) advance(state, state.time + 10);
}

describe('battle reports', () => {
  it('record a won engagement with totals that add up', () => {
    const { state, ship } = scene('HULL-HALBERD', 120);
    dispatch(state, { type: 'order_engage', shipId: ship.id, formation: 'line' });
    fightOut(state);
    expect(state.reports.length).toBe(1);
    const r = state.reports[0]!;
    expect(r).toMatchObject({ id: 1, node: 'needle', shipId: ship.id, ship: 'Tester', formation: 'line', won: true, enemy: 'Test force', doctrine: 'raiders', enemyStart: 120, enemyLeft: 0 });
    // Damage that counted cannot exceed what the force had.
    expect(r.dealt).toBe(120);
    expect(r.rounds).toBeGreaterThanOrEqual(1);
    expect(r.salvage).toBeGreaterThan(0);
    expect(r.hullLeft).toBe(ship.hp);
    expect(r.hullMax - r.taken).toBeLessThanOrEqual(r.hullLeft + r.hullMax);
  });

  it('record a lost engagement, and keep only the newest reports', () => {
    const { state, ship } = scene('HULL-TERN', 5000);
    dispatch(state, { type: 'order_engage', shipId: ship.id });
    fightOut(state);
    const r = state.reports.at(-1)!;
    expect(r.won).toBe(false);
    expect(r.salvage).toBe(0);
    expect(r.enemyLeft).toBe(5000 - r.dealt);
    expect(r.taken).toBeGreaterThan(0);

    for (let i = 0; i < REPORTS_KEPT + 5; i += 1) state.reports.push({ ...r, id: r.id + 1 + i });
    const { state: s2, ship: sh2 } = scene('HULL-TERN', 5000);
    s2.reports = state.reports;
    dispatch(s2, { type: 'order_engage', shipId: sh2.id });
    fightOut(s2);
    expect(s2.reports.length).toBe(REPORTS_KEPT);
    expect(s2.reports.at(-1)!.id).toBe(r.id + REPORTS_KEPT + 5 + 1);
  });

  it('mend the first lost ship once per campaign, free, and say why', () => {
    const { state, ship } = scene('HULL-TERN', 5000);
    dispatch(state, { type: 'order_engage', shipId: ship.id });
    fightOut(state);
    expect(state.reports.at(-1)!.won).toBe(false);
    expect(ship.hp).toBe(shipStats(ship).maxHp);
    expect(state.flags).toContain('first_loss_mended');
    expect(state.log.some((l) => l.text.includes('free of charge, this once'))).toBe(true);
    dispatch(state, { type: 'order_engage', shipId: ship.id });
    fightOut(state);
    expect(ship.hp).toBeLessThan(shipStats(ship).maxHp);
  });

  it('change the hash, and migrate schema 12 saves to an empty inbox', () => {
    const { state, ship } = scene('HULL-HALBERD', 120);
    const before = hashState(state);
    dispatch(state, { type: 'order_engage', shipId: ship.id });
    fightOut(state);
    expect(hashState(state)).not.toBe(before);

    const old = JSON.parse(JSON.stringify(createGame(7))) as GameState;
    old.schema = 12;
    delete (old as unknown as Record<string, unknown>)['reports'];
    expect(migrate(old)).toBe(true);
    expect(old.schema).toBe(CURRENT_SCHEMA);
    expect(old.reports).toEqual([]);
  });
});
