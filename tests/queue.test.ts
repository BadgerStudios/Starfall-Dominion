import { describe, expect, it } from 'vitest';
import { sanitizeCommand } from '../server/world';
import { CURRENT_SCHEMA, advance, createGame, dispatch, migrate, QUEUE_MAX } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import type { GameState, ShipInstance, SimEvent } from '../src/sim/types';

function refused(events: SimEvent[]): string | undefined {
  const r = events.find((e) => e.type === 'rejected');
  return r && r.type === 'rejected' ? r.code : undefined;
}

function surveyor(state: GameState): ShipInstance {
  return state.ships.find((s) => s.hull === 'HULL-TERN')!;
}

/** Charted places other than Tallow, nearest first. */
function places(state: GameState): string[] {
  return Object.keys(state.nodes).filter((id) => state.nodes[id]?.discovered && id !== state.station.node);
}

function arrivals(state: GameState, shipId: number, limit: number): string[] {
  const seen: string[] = [];
  const end = state.time + limit;
  while (state.time < end) {
    for (const e of advance(state, state.time + 20)) if (e.type === 'ship_arrived' && e.shipId === shipId) seen.push(e.node);
  }
  return seen;
}

describe('queued courses', () => {
  it('fly each leg in order, with no further orders', () => {
    const state = createGame(11);
    const ship = surveyor(state);
    const [a, b] = places(state);
    expect(a && b).toBeTruthy();
    // Not under way: the first queued leg leaves at once.
    expect(refused(dispatch(state, { type: 'queue_travel', shipId: ship.id, to: a! }))).toBeUndefined();
    expect(ship.job.kind).toBe('travelling');
    expect(ship.queue).toBeUndefined();
    expect(refused(dispatch(state, { type: 'queue_move', shipId: ship.id, x: 40, y: 0, z: 40 }))).toBeUndefined();
    expect(refused(dispatch(state, { type: 'queue_travel', shipId: ship.id, to: b! }))).toBeUndefined();
    expect(ship.queue?.length).toBe(2);
    const seen = arrivals(state, ship.id, 4 * 3600);
    expect(seen.slice(0, 3)).toEqual([a, 'space', b]);
    expect(ship.queue).toBeUndefined();
    expect(ship.node).toBe(b);
  });

  it('are replaced by a direct order, kept through a refused one, and cleared on request', () => {
    const state = createGame(11);
    const ship = surveyor(state);
    const [a, b, c] = places(state);
    dispatch(state, { type: 'queue_travel', shipId: ship.id, to: a! });
    dispatch(state, { type: 'queue_travel', shipId: ship.id, to: b! });
    expect(ship.queue?.length).toBe(1);
    expect(refused(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'nowhere' }))).toBe('no_node');
    expect(ship.queue?.length).toBe(1);
    dispatch(state, { type: 'order_travel', shipId: ship.id, to: c ?? b! });
    expect(ship.queue).toBeUndefined();

    dispatch(state, { type: 'queue_travel', shipId: ship.id, to: a! });
    expect(refused(dispatch(state, { type: 'clear_queue', shipId: ship.id }))).toBeUndefined();
    expect(ship.queue).toBeUndefined();
    expect(ship.job.kind).toBe('travelling');
    expect(refused(dispatch(state, { type: 'clear_queue', shipId: ship.id }))).toBe('no_queue');
  });

  it('refuse uncharted places, the same place twice, out-of-bounds points, and more than the limit', () => {
    const state = createGame(11);
    const ship = surveyor(state);
    const [a, b] = places(state);
    const hidden = Object.keys(state.nodes).find((id) => !state.nodes[id]?.discovered)!;
    expect(refused(dispatch(state, { type: 'queue_travel', shipId: ship.id, to: hidden }))).toBe('undiscovered');
    expect(refused(dispatch(state, { type: 'queue_move', shipId: ship.id, x: 99999, y: 0, z: 0 }))).toBe('out_of_bounds');
    dispatch(state, { type: 'queue_travel', shipId: ship.id, to: a! });
    expect(refused(dispatch(state, { type: 'queue_travel', shipId: ship.id, to: a! }))).toBe('already_there');
    for (let i = 0; i < QUEUE_MAX; i += 1) {
      expect(refused(dispatch(state, { type: 'queue_travel', shipId: ship.id, to: i % 2 ? a! : b! }))).toBeUndefined();
    }
    expect(refused(dispatch(state, { type: 'queue_move', shipId: ship.id, x: 10, y: 0, z: 10 }))).toBe('queue_full');
  });

  it('take a ship off its mining run, and the run survives being set', () => {
    const state = createGame(11);
    const miner = state.ships.find((s) => s.hull === 'HULL-MATTOCK')!;
    dispatch(state, { type: 'set_run', shipId: miner.id, node: 'vlow' });
    expect(miner.run).toEqual({ node: 'vlow' });
    dispatch(state, { type: 'queue_travel', shipId: miner.id, to: places(state).find((p) => p !== 'vlow')! });
    expect(miner.run).toBeUndefined();
  });

  it('change the hash, pass the sanitiser, and migrate schema 11 saves', () => {
    const state = createGame(11);
    const ship = surveyor(state);
    const before = hashState(state);
    ship.queue = [{ to: 'vlow' }];
    expect(hashState(state)).not.toBe(before);
    expect(sanitizeCommand({ type: 'queue_travel', shipId: 1, to: 'vlow' })).toEqual({ type: 'queue_travel', shipId: 1, to: 'vlow' });
    expect(sanitizeCommand({ type: 'queue_move', shipId: 1, x: 1, y: 0, z: 2 })).toEqual({ type: 'queue_move', shipId: 1, x: 1, y: 0, z: 2 });
    expect(sanitizeCommand({ type: 'queue_move', shipId: 1, x: 0.5, y: 0, z: 2 })).toBeNull();
    expect(sanitizeCommand({ type: 'clear_queue', shipId: 1 })).toEqual({ type: 'clear_queue', shipId: 1 });
    const old = JSON.parse(JSON.stringify(createGame(11))) as GameState;
    old.schema = 11;
    expect(migrate(old)).toBe(true);
    expect(old.schema).toBe(CURRENT_SCHEMA);
  });
});
