import { describe, expect, it } from 'vitest';
import { sanitizeCommand } from '../server/world';
import { NODES } from '../src/content';
import { advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { SPACE, SPACE_HEIGHT, SPACE_RADIUS, inBounds, nodePoint, pointDistance, shipPoint, travelSeconds } from '../src/sim/rules';
import type { Command, GameState, ShipInstance, SimEvent } from '../src/sim/types';

/**
 * Free flight: ships can be sent to any point in open space, redirected or
 * stopped while under way, and leave from exactly where they are.
 */

function firstShip(state: GameState): ShipInstance {
  const ship = state.ships[0];
  if (!ship) throw new Error('new campaign has no ships');
  return ship;
}

function accepted(events: SimEvent[]): void {
  const rejected = events.find((e) => e.type === 'rejected');
  expect(rejected, rejected && 'message' in rejected ? rejected.message : undefined).toBeUndefined();
}

function rejectedCode(events: SimEvent[]): string | undefined {
  const r = events.find((e) => e.type === 'rejected');
  return r && 'code' in r ? r.code : undefined;
}

describe('free flight', () => {
  it('flies to a point in open space and holds there', () => {
    const state = createGame();
    const ship = firstShip(state);
    accepted(dispatch(state, { type: 'order_move', shipId: ship.id, x: 40, y: 6, z: -30 }));
    expect(ship.job.kind).toBe('travelling');
    const job = ship.job;
    if (job.kind !== 'travelling') throw new Error('not travelling');
    expect(job.arrivesAt - state.time).toBe(travelSeconds(ship, nodePoint('tallow'), { x: 40, y: 6, z: -30 }));

    const events = advance(state, job.arrivesAt);
    expect(events.some((e) => e.type === 'ship_arrived' && e.node === SPACE)).toBe(true);
    expect(ship.node).toBe(SPACE);
    expect(ship.at).toEqual({ x: 40, y: 6, z: -30 });
    expect(ship.job.kind).toBe('idle');
  });

  it('refuses location work in open space, and docks again on arrival at a node', () => {
    const state = createGame();
    const ship = firstShip(state);
    accepted(dispatch(state, { type: 'order_move', shipId: ship.id, x: 30, y: 0, z: 30 }));
    advance(state, state.time + 10_000);
    expect(ship.node).toBe(SPACE);
    expect(rejectedCode(dispatch(state, { type: 'order_survey', shipId: ship.id }))).toBe('not_surveyable');
    expect(rejectedCode(dispatch(state, { type: 'unload', shipId: ship.id }))).toBeDefined();

    accepted(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'tallow' }));
    const job = ship.job;
    if (job.kind !== 'travelling') throw new Error('not travelling');
    expect(job.from).toBe(SPACE);
    expect(job.fromAt).toEqual({ x: 30, y: 0, z: 30 });
    advance(state, job.arrivesAt);
    expect(ship.node).toBe('tallow');
    expect(ship.at).toBeUndefined();
  });

  it('redirects mid-course from the point the ship has reached', () => {
    const state = createGame();
    const ship = firstShip(state);
    accepted(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'gap' }));
    const first = ship.job;
    if (first.kind !== 'travelling') throw new Error('not travelling');
    const half = Math.floor((first.departedAt + first.arrivesAt) / 2);
    advance(state, half);
    const here = shipPoint(ship, state.time);
    expect(pointDistance(here, nodePoint('tallow'))).toBeGreaterThan(0);
    expect(pointDistance(here, nodePoint('gap'))).toBeGreaterThan(0);

    accepted(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'vlow' }));
    const second = ship.job;
    if (second.kind !== 'travelling') throw new Error('not travelling');
    expect(second.fromAt).toEqual(here);
    expect(second.to).toBe('vlow');
    // Only one arrival is scheduled: the old one was dropped.
    expect(state.jobs.filter((j) => j.kind === 'arrive' && j.shipId === ship.id)).toHaveLength(1);
    advance(state, second.arrivesAt);
    expect(ship.node).toBe('vlow');
  });

  it('all stop: a move order to where the ship is halts it at once', () => {
    const state = createGame();
    const ship = firstShip(state);
    accepted(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'gap' }));
    advance(state, state.time + 5);
    const here = shipPoint(ship, state.time);
    accepted(dispatch(state, { type: 'order_move', shipId: ship.id, ...here }));
    expect(ship.job.kind).toBe('idle');
    expect(ship.node).toBe(SPACE);
    expect(ship.at).toEqual(here);
    expect(state.jobs.some((j) => j.shipId === ship.id)).toBe(false);
    expect(rejectedCode(dispatch(state, { type: 'order_move', shipId: ship.id, ...here }))).toBe('already_there');
  });

  it('keeps every charted location inside the flyable bounds', () => {
    for (const n of NODES) expect(inBounds(nodePoint(n.id)), n.id).toBe(true);
    expect(inBounds({ x: SPACE_RADIUS + 1, y: 0, z: 0 })).toBe(false);
    expect(inBounds({ x: 0, y: SPACE_HEIGHT + 1, z: 0 })).toBe(false);
    const state = createGame();
    const ship = firstShip(state);
    expect(rejectedCode(dispatch(state, { type: 'order_move', shipId: ship.id, x: 900, y: 0, z: 0 }))).toBe('out_of_bounds');
  });

  it('is deterministic and hashes the position', () => {
    const run = (): GameState => {
      const state = createGame(77);
      const ship = firstShip(state);
      const orders: Command[] = [
        { type: 'order_move', shipId: ship.id, x: -50, y: 4, z: 60 },
        { type: 'order_travel', shipId: ship.id, to: 'gap' },
        { type: 'order_move', shipId: ship.id, x: 10, y: -3, z: -90 },
      ];
      for (const order of orders) {
        dispatch(state, order);
        advance(state, state.time + 37);
      }
      advance(state, state.time + 5000);
      return state;
    };
    const a = run();
    const b = run();
    expect(hashState(a)).toBe(hashState(b));
    expect(firstShip(a).at).toEqual({ x: 10, y: -3, z: -90 });

    const moved = run();
    const at = firstShip(moved).at;
    if (at) at.x += 1;
    expect(hashState(moved)).not.toBe(hashState(a));
  });

  it('migrates a schema 7 save', () => {
    const state = createGame();
    const old = JSON.parse(JSON.stringify({ ...state, schema: 7 })) as GameState;
    expect(migrate(old)).toBe(true);
    expect(old.schema).toBe(state.schema);
    expect(hashState(old)).toBe(hashState(state));
  });

  it('server accepts a well-formed move order and refuses a malformed one', () => {
    expect(sanitizeCommand({ type: 'order_move', shipId: 3, x: -12, y: 0, z: 40, extra: 1 })).toEqual({
      type: 'order_move',
      shipId: 3,
      x: -12,
      y: 0,
      z: 40,
    });
    for (const bad of [
      { type: 'order_move', shipId: 3, x: 1.5, y: 0, z: 0 },
      { type: 'order_move', shipId: 3, x: 0, y: 0 },
      { type: 'order_move', shipId: 3, x: '1', y: 0, z: 0 },
      { type: 'order_move', shipId: 3, x: 1e9, y: 0, z: 0 },
      { type: 'order_move', shipId: -1, x: 0, y: 0, z: 0 },
    ]) {
      expect(sanitizeCommand(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});
