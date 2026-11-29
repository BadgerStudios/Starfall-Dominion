import { describe, expect, it } from 'vitest';
import { sanitizeCommand } from '../server/world';
import { CURRENT_SCHEMA, advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { ledgerBalanced } from '../src/sim/ledger';
import type { GameState, ShipInstance, SimEvent } from '../src/sim/types';

function miner(state: GameState): ShipInstance {
  const ship = state.ships.find((s) => s.hull === 'HULL-MATTOCK');
  if (!ship) throw new Error('no prospector');
  return ship;
}

function refused(events: SimEvent[]): string | undefined {
  const r = events.find((e) => e.type === 'rejected');
  return r && r.type === 'rejected' ? r.code : undefined;
}

/** Advance in steps until `done` holds or the limit passes. */
function until(state: GameState, done: () => boolean, limit: number): void {
  const end = state.time + limit;
  while (!done() && state.time < end) advance(state, state.time + 30);
}

describe('mining runs', () => {
  it('mine, fly home, unload and go back, over and over, with the ledger balanced', () => {
    const state = createGame(7);
    const ship = miner(state);
    const before = state.stock.volatile;
    expect(refused(dispatch(state, { type: 'set_run', shipId: ship.id, node: 'vlow' }))).toBeUndefined();
    expect(ship.run).toEqual({ node: 'vlow' });
    expect(ship.job.kind).toBe('travelling');

    // Two full unloads at Tallow without a single further order.
    let unloads = 0;
    const startLedger = state.ledger.length;
    until(state, () => state.ledger.slice(startLedger).filter((e) => e.reason.startsWith('unload')).length >= 2, 12 * 3600);
    unloads = state.ledger.slice(startLedger).filter((e) => e.reason.startsWith('unload')).length;
    expect(unloads).toBeGreaterThanOrEqual(2);
    expect(state.stock.volatile).toBeGreaterThan(before);
    expect(ship.run).toEqual({ node: 'vlow' });
    expect(['travelling', 'mining']).toContain(ship.job.kind);
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('end on a direct order, and on clear_run after the current leg', () => {
    const state = createGame(7);
    const ship = miner(state);
    dispatch(state, { type: 'set_run', shipId: ship.id, node: 'vlow' });
    expect(refused(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'tallow' }))).toBeUndefined();
    expect(ship.run).toBeUndefined();

    dispatch(state, { type: 'set_run', shipId: ship.id, node: 'vlow' });
    expect(refused(dispatch(state, { type: 'clear_run', shipId: ship.id }))).toBeUndefined();
    expect(ship.run).toBeUndefined();
    expect(ship.job.kind).toBe('travelling');
    expect(refused(dispatch(state, { type: 'clear_run', shipId: ship.id }))).toBe('no_run');
    // A refused order leaves the run alone.
    dispatch(state, { type: 'set_run', shipId: ship.id, node: 'vlow' });
    expect(refused(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'nowhere' }))).toBe('no_node');
    expect(ship.run).toEqual({ node: 'vlow' });
  });

  it('refuse ships that cannot mine, Tallow, uncharted sites, and stop when the site is worked out', () => {
    const state = createGame(7);
    const surveyor = state.ships.find((s) => s.hull === 'HULL-TERN')!;
    expect(refused(dispatch(state, { type: 'set_run', shipId: surveyor.id, node: 'vlow' }))).toBe('cannot_mine');
    const ship = miner(state);
    expect(refused(dispatch(state, { type: 'set_run', shipId: ship.id, node: 'tallow' }))).toBe('no_deposit');
    const hidden = Object.keys(state.nodes).find((id) => !state.nodes[id]?.discovered)!;
    expect(refused(dispatch(state, { type: 'set_run', shipId: ship.id, node: hidden }))).toBe('undiscovered');

    // Nearly worked out: the run ends and the last cargo comes home.
    state.nodes['vlow']!.deposit = { volatile: 30 };
    dispatch(state, { type: 'set_run', shipId: ship.id, node: 'vlow' });
    until(state, () => !ship.run && ship.node === 'tallow' && ship.job.kind !== 'travelling', 6 * 3600);
    expect(ship.run).toBeUndefined();
    expect(ship.node).toBe('tallow');
    expect(state.log.some((l) => l.text.includes('ends its mining run'))).toBe(true);
  });

  it('change the hash, survive the server sanitiser, and migrate schema 10 saves', () => {
    const state = createGame(7);
    const ship = miner(state);
    const a = hashState(state);
    ship.run = { node: 'vlow' };
    expect(hashState(state)).not.toBe(a);

    expect(sanitizeCommand({ type: 'set_run', shipId: 3, node: 'vlow' })).toEqual({ type: 'set_run', shipId: 3, node: 'vlow' });
    expect(sanitizeCommand({ type: 'set_run', shipId: 3, node: 'nowhere' })).toBeNull();
    expect(sanitizeCommand({ type: 'set_run', shipId: '3', node: 'vlow' })).toBeNull();
    expect(sanitizeCommand({ type: 'clear_run', shipId: 3, extra: 1 })).toEqual({ type: 'clear_run', shipId: 3 });

    const old = JSON.parse(JSON.stringify(createGame(7))) as GameState;
    old.schema = 10;
    expect(migrate(old)).toBe(true);
    expect(old.schema).toBe(CURRENT_SCHEMA);
  });
});
