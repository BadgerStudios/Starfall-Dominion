import { describe, expect, it } from 'vitest';
import { sanitizeCommand } from '../server/world';
import { CURRENT_SCHEMA, advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { ledgerBalanced } from '../src/sim/ledger';
import {
  FLEET_NAME_MAX,
  MAX_FLEETS,
  SPACE,
  cleanFleetName,
  fleetById,
  fleetCombinedStrength,
  fleetIds,
  fleetOf,
  hostileAt,
  inBounds,
  shipPoint,
  spreadPoint,
  unassignedShips,
} from '../src/sim/rules';
import type { Command, GameState, SimEvent } from '../src/sim/types';
import { FORMATIONS } from '../src/sim/types';

/**
 * Named fleets: a register of ships with a flagship and a formation, and
 * fleet orders that fan out to the per-ship orders. Membership is exclusive,
 * empty fleets vanish, and every fleet order is deterministic and lands on
 * exactly the same spots on the client and the server.
 */

function ok(events: SimEvent[]): SimEvent[] {
  const no = events.find((e) => e.type === 'rejected');
  if (no && no.type === 'rejected') throw new Error(`${no.code}: ${no.message}`);
  return events;
}

function refused(events: SimEvent[]): string {
  const no = events.find((e) => e.type === 'rejected');
  return no && no.type === 'rejected' ? no.code : '';
}

/** A campaign with four ships docked at Tallow. */
function fourShips(seed = 11): GameState {
  const state = createGame(seed);
  // Grant the components through the ledger, as a test may: the sum still equals the balance.
  state.parts += 10;
  state.ledger.push({ seq: state.nextLedgerSeq++, at: state.time, account: 'parts', delta: 10, reason: 'test_grant' });
  ok(dispatch(state, { type: 'build_ship', hullId: 'HULL-TERN' }));
  advance(state, state.time + 7200);
  ok(dispatch(state, { type: 'build_ship', hullId: 'HULL-TERN' }));
  advance(state, state.time + 7200);
  expect(state.ships.length).toBe(4);
  for (const ship of state.ships) {
    ship.node = state.station.node;
    ship.job = { kind: 'idle' };
  }
  return state;
}

function create(state: GameState, name: string, shipIds: number[]): number {
  const events = ok(dispatch(state, { type: 'fleet_create', name, shipIds }));
  const made = events.find((e) => e.type === 'fleet_changed' && e.change === 'created');
  if (!made || made.type !== 'fleet_changed') throw new Error('no fleet_changed event');
  return made.fleetId;
}

describe('fleet register', () => {
  it('starts empty, creates a fleet from a selection and names its flagship', () => {
    const state = fourShips();
    expect(state.fleets).toEqual({});
    const [a, b] = state.ships.map((s) => s.id);
    const id = create(state, '  First   Squadron ', [b!, a!]);
    const fleet = fleetById(state, id);
    expect(fleet).toBeDefined();
    expect(fleet?.name).toBe('First Squadron');
    expect(fleet?.ships).toEqual([a, b]);
    expect(fleet?.flagship).toBe(b);
    expect(fleet?.formation).toBe('line');
    expect(fleetOf(state, a!)?.id).toBe(id);
    expect(unassignedShips(state).map((s) => s.id)).toEqual(state.ships.slice(2).map((s) => s.id));
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('cleans names and refuses bad ones', () => {
    expect(cleanFleetName('\u0000Red\u0007 Wing​')).toBe('Red Wing');
    expect(cleanFleetName('   ')).toBe('');
    expect(cleanFleetName('x'.repeat(FLEET_NAME_MAX))).toBe('x'.repeat(FLEET_NAME_MAX));
    expect(cleanFleetName('x'.repeat(FLEET_NAME_MAX + 1))).toBe('');
    const state = fourShips();
    const ship = state.ships[0]!.id;
    expect(refused(dispatch(state, { type: 'fleet_create', name: '', shipIds: [ship] }))).toBe('bad_name');
    expect(refused(dispatch(state, { type: 'fleet_create', name: '\u001f\u001f', shipIds: [ship] }))).toBe('bad_name');
    expect(refused(dispatch(state, { type: 'fleet_create', name: 'y'.repeat(FLEET_NAME_MAX + 1), shipIds: [ship] }))).toBe('bad_name');
    expect(refused(dispatch(state, { type: 'fleet_create', name: 'Empty', shipIds: [] }))).toBe('no_ships');
    expect(refused(dispatch(state, { type: 'fleet_create', name: 'Ghost', shipIds: [9999] }))).toBe('no_ship');
    expect(refused(dispatch(state, { type: 'fleet_create', name: 'Twice', shipIds: [ship, ship] }))).toBe('duplicate_ship');
    expect(fleetIds(state)).toEqual([]);
  });

  it('holds at most MAX_FLEETS fleets', () => {
    const state = createGame(5);
    const ship = state.ships[0]!.id;
    for (let i = 0; i < MAX_FLEETS; i += 1) {
      // One ship can only be in one fleet, so each creation empties the last.
      const events = dispatch(state, { type: 'fleet_create', name: `Fleet ${i}`, shipIds: [ship] });
      expect(refused(events)).toBe('');
    }
    expect(fleetIds(state).length).toBe(1);
    // Fill the register with distinct ships: not possible with two hulls, so fake many hulls as registered ships.
    const full = fourShips(7);
    for (let i = 0; i < 20; i += 1) full.ships.push({ ...full.ships[0]!, id: 1000 + i, name: `Hull ${i}` });
    for (let i = 0; i < MAX_FLEETS; i += 1) create(full, `F${i}`, [1000 + i]);
    expect(refused(dispatch(full, { type: 'fleet_create', name: 'One too many', shipIds: [1000 + MAX_FLEETS] }))).toBe('too_many_fleets');
  });

  it('keeps a ship in at most one fleet, moving it on assignment and disbanding what is left empty', () => {
    const state = fourShips();
    const [a, b, c, d] = state.ships.map((s) => s.id) as [number, number, number, number];
    const red = create(state, 'Red', [a, b]);
    const blue = create(state, 'Blue', [c]);
    ok(dispatch(state, { type: 'fleet_assign', fleetId: blue, shipId: a }));
    expect(fleetById(state, red)?.ships).toEqual([b]);
    expect(fleetById(state, red)?.flagship).toBe(b);
    expect(fleetById(state, blue)?.ships).toEqual([a, c]);
    expect(fleetById(state, blue)?.flagship).toBe(c);
    expect(refused(dispatch(state, { type: 'fleet_assign', fleetId: blue, shipId: a }))).toBe('already_member');
    expect(refused(dispatch(state, { type: 'fleet_assign', fleetId: 777, shipId: d }))).toBe('no_fleet');
    expect(refused(dispatch(state, { type: 'fleet_assign', fleetId: blue, shipId: 9999 }))).toBe('no_ship');

    // Creating over a member moves it too, and the emptied fleet goes.
    const green = create(state, 'Green', [b, d]);
    expect(fleetById(state, red)).toBeUndefined();
    expect(fleetById(state, green)?.ships).toEqual([b, d]);

    // Removing the last ship disbands; removing the flagship passes the flag on.
    const events = ok(dispatch(state, { type: 'fleet_remove', shipId: c }));
    expect(events.some((e) => e.type === 'fleet_changed' && e.change === 'flagship' && e.shipId === a)).toBe(true);
    expect(fleetById(state, blue)?.flagship).toBe(a);
    const gone = ok(dispatch(state, { type: 'fleet_remove', shipId: a }));
    expect(gone.some((e) => e.type === 'fleet_changed' && e.change === 'disbanded' && e.fleetId === blue)).toBe(true);
    expect(fleetById(state, blue)).toBeUndefined();
    expect(refused(dispatch(state, { type: 'fleet_remove', shipId: a }))).toBe('not_in_fleet');
    expect(fleetIds(state)).toEqual([green]);
  });

  it('renames, sets the flagship and formation, and disbands', () => {
    const state = fourShips();
    const [a, b, c] = state.ships.map((s) => s.id) as [number, number, number];
    const id = create(state, 'Picket', [a, b]);
    ok(dispatch(state, { type: 'fleet_rename', fleetId: id, name: ' Outer  Picket ' }));
    expect(fleetById(state, id)?.name).toBe('Outer Picket');
    expect(refused(dispatch(state, { type: 'fleet_rename', fleetId: id, name: 'Outer Picket' }))).toBe('same_name');
    expect(refused(dispatch(state, { type: 'fleet_rename', fleetId: id, name: '' }))).toBe('bad_name');
    expect(refused(dispatch(state, { type: 'fleet_rename', fleetId: 55, name: 'Nope' }))).toBe('no_fleet');

    ok(dispatch(state, { type: 'fleet_flagship', fleetId: id, shipId: b }));
    expect(fleetById(state, id)?.flagship).toBe(b);
    expect(refused(dispatch(state, { type: 'fleet_flagship', fleetId: id, shipId: b }))).toBe('already_flagship');
    expect(refused(dispatch(state, { type: 'fleet_flagship', fleetId: id, shipId: c }))).toBe('not_member');

    ok(dispatch(state, { type: 'fleet_formation', fleetId: id, formation: 'wedge' }));
    expect(fleetById(state, id)?.formation).toBe('wedge');
    expect(refused(dispatch(state, { type: 'fleet_formation', fleetId: id, formation: 'wedge' }))).toBe('same_formation');

    ok(dispatch(state, { type: 'fleet_disband', fleetId: id }));
    expect(fleetById(state, id)).toBeUndefined();
    expect(unassignedShips(state).length).toBe(4);
    expect(refused(dispatch(state, { type: 'fleet_disband', fleetId: id }))).toBe('no_fleet');
  });

  it('drops a ship that no longer exists and disbands a fleet left with none', () => {
    const state = fourShips();
    const [a, b] = state.ships.map((s) => s.id) as [number, number];
    const id = create(state, 'Doomed', [a, b]);
    state.ships = state.ships.filter((s) => s.id !== a);
    // Any accepted order tidies the register.
    ok(dispatch(state, { type: 'sell', resource: 'alloy', amount: 1 }));
    expect(fleetById(state, id)?.ships).toEqual([b]);
    expect(fleetById(state, id)?.flagship).toBe(b);
    state.ships = state.ships.filter((s) => s.id !== b);
    ok(dispatch(state, { type: 'sell', resource: 'alloy', amount: 1 }));
    expect(fleetById(state, id)).toBeUndefined();
  });

  it('reports a paper strength per formation', () => {
    const state = fourShips();
    const id = create(state, 'All hands', state.ships.map((s) => s.id));
    const fleet = fleetById(state, id)!;
    for (const f of FORMATIONS) expect(fleetCombinedStrength(state, fleet, f)).toBeGreaterThan(0);
    const solo = create(state, 'Solo', [state.ships[0]!.id]);
    expect(fleetCombinedStrength(state, fleetById(state, solo)!, 'line')).toBeLessThan(fleetCombinedStrength(state, fleet, 'line'));
  });
});

describe('fleet orders', () => {
  it('sends every member to a location in id order and skips the ones already there', () => {
    const state = fourShips();
    const ids = state.ships.map((s) => s.id);
    const id = create(state, 'Convoy', ids);
    const events = ok(dispatch(state, { type: 'fleet_move', fleetId: id, to: 'gap' }));
    const head = events[0];
    expect(head?.type).toBe('fleet_ordered');
    if (head?.type === 'fleet_ordered') expect([head.sent, head.skipped]).toEqual([4, 0]);
    const departed = events.filter((e) => e.type === 'ship_departed').map((e) => (e.type === 'ship_departed' ? e.shipId : -1));
    expect(departed).toEqual(ids);
    expect(state.ships.every((s) => s.job.kind === 'travelling' && s.job.to === 'gap')).toBe(true);

    // Sending to the place they left from while under way still applies; once there it does not.
    advance(state, state.time + 36_000);
    expect(state.ships.every((s) => s.node === 'gap' && s.job.kind === 'idle')).toBe(true);
    const again = dispatch(state, { type: 'fleet_move', fleetId: id, to: 'gap' });
    expect(refused(again)).toBe('fleet_idle');
    expect(again.length).toBe(1);

    // A fleet with one member elsewhere: only that one moves, the rest are skipped, nothing is refused.
    state.ships[0]!.node = state.station.node;
    const partial = ok(dispatch(state, { type: 'fleet_move', fleetId: id, to: 'gap' }));
    const order = partial[0];
    if (order?.type === 'fleet_ordered') expect([order.sent, order.skipped]).toEqual([1, 3]);
    expect(partial.some((e) => e.type === 'rejected')).toBe(false);
    expect(refused(dispatch(state, { type: 'fleet_move', fleetId: id, to: 'nowhere' }))).toBe('no_node');
    expect(refused(dispatch(state, { type: 'fleet_move', fleetId: 999, to: 'gap' }))).toBe('no_fleet');
  });

  it('spreads a fleet around a point in open space on integer spots the same way every time', () => {
    const point = { x: 40, y: 0, z: -30 };
    expect(spreadPoint(point, 0)).toEqual(point);
    const spots = Array.from({ length: 13 }, (_, i) => spreadPoint(point, i));
    for (const s of spots) {
      expect(Number.isInteger(s.x) && Number.isInteger(s.y) && Number.isInteger(s.z)).toBe(true);
      expect(inBounds(s)).toBe(true);
    }
    // Every spot in the first two rings is distinct.
    expect(new Set(spots.map((s) => `${s.x},${s.z}`)).size).toBe(13);
    expect(spreadPoint(point, 7).x - point.x).toBe((spreadPoint(point, 1).x - point.x) * 2);
    // A spot that would leave the charted Shelf falls back on the point itself.
    const edge = { x: 259, y: 0, z: 0 };
    expect(spreadPoint(edge, 1)).toEqual(edge);

    const run = (): GameState => {
      const state = fourShips(3);
      const id = create(state, 'Spread', state.ships.map((s) => s.id));
      ok(dispatch(state, { type: 'fleet_move_point', fleetId: id, ...point }));
      return state;
    };
    const a = run();
    const b = run();
    expect(hashState(a)).toBe(hashState(b));
    const targets = a.ships.map((s) => (s.job.kind === 'travelling' ? s.job.toAt : undefined));
    expect(targets).toEqual([0, 1, 2, 3].map((i) => spreadPoint(point, i)));
    advance(a, a.time + 36_000);
    expect(a.ships.every((s) => s.node === SPACE)).toBe(true);
    expect(new Set(a.ships.map((s) => `${s.at?.x},${s.at?.z}`)).size).toBe(4);
    expect(refused(dispatch(a, { type: 'fleet_move_point', fleetId: fleetIds(a)[0]!, x: 500, y: 0, z: 0 }))).toBe('out_of_bounds');
  });

  it('stops a fleet under way where each ship is, and recalls working members', () => {
    const state = fourShips();
    const id = create(state, 'Halt', state.ships.map((s) => s.id));
    expect(refused(dispatch(state, { type: 'fleet_stop', fleetId: id }))).toBe('fleet_idle');
    ok(dispatch(state, { type: 'fleet_move', fleetId: id, to: 'gap' }));
    advance(state, state.time + 60);
    const where = state.ships.map((s) => shipPoint(s, state.time));
    const events = ok(dispatch(state, { type: 'fleet_stop', fleetId: id }));
    expect(events[0]?.type).toBe('fleet_ordered');
    state.ships.forEach((s, i) => {
      expect(s.node).toBe(SPACE);
      expect(s.job.kind).toBe('idle');
      expect(s.at).toEqual(where[i]);
    });

    // Recall only touches ships at work.
    ok(dispatch(state, { type: 'fleet_move', fleetId: id, to: 'vlow' }));
    advance(state, state.time + 36_000);
    const miner = state.ships.find((s) => s.hull === 'HULL-MATTOCK')!;
    ok(dispatch(state, { type: 'assign_mining', shipId: miner.id, node: 'vlow' }));
    const recalled = ok(dispatch(state, { type: 'fleet_recall', fleetId: id }));
    const head = recalled[0];
    if (head?.type === 'fleet_ordered') expect([head.sent, head.skipped]).toEqual([1, 3]);
    expect(miner.job.kind).toBe('idle');
    expect(refused(dispatch(state, { type: 'fleet_recall', fleetId: id }))).toBe('fleet_idle');
  });

  it('engages with the flagship leading in the fleet formation and the rest standing as its screen', () => {
    const state = fourShips();
    const ids = state.ships.map((s) => s.id);
    const id = create(state, 'Strike', ids);
    const target = 'needle';
    state.nodes[target]!.discovered = true;
    expect(hostileAt(state, target)).not.toBeNull();
    for (const ship of state.ships) ship.node = target;
    ok(dispatch(state, { type: 'fleet_flagship', fleetId: id, shipId: ids[2]! }));
    ok(dispatch(state, { type: 'fleet_formation', fleetId: id, formation: 'standoff' }));
    const events = ok(dispatch(state, { type: 'fleet_engage', fleetId: id }));
    const head = events[0];
    if (head?.type === 'fleet_ordered') expect([head.sent, head.skipped]).toEqual([1, 3]);
    const lead = state.ships.find((s) => s.id === ids[2])!;
    expect(lead.job.kind).toBe('engaged');
    if (lead.job.kind === 'engaged') expect(lead.job.formation).toBe('standoff');
    expect(state.ships.filter((s) => s.job.kind === 'idle').length).toBe(3);
    expect(refused(dispatch(state, { type: 'fleet_engage', fleetId: id }))).toBe('fleet_idle');

    // A fleet nowhere near a hostile has nothing to engage.
    const calm = fourShips();
    const calmId = create(calm, 'Calm', calm.ships.map((s) => s.id));
    expect(refused(dispatch(calm, { type: 'fleet_engage', fleetId: calmId }))).toBe('fleet_idle');
    expect(ledgerBalanced(state)).toBe(true);
  });

  it('replays identically from the same orders', () => {
    const script: Command[] = [
      { type: 'fleet_create', name: 'Alpha', shipIds: [1, 2] },
      { type: 'fleet_rename', fleetId: 3, name: 'Alpha Prime' },
      { type: 'fleet_formation', fleetId: 3, formation: 'screen' },
      { type: 'fleet_move', fleetId: 3, to: 'gap' },
    ];
    const run = (): GameState => {
      const s = createGame(21);
      for (const c of script) dispatch(s, c);
      advance(s, s.time + 600);
      return s;
    };
    expect(hashState(run())).toBe(hashState(run()));
  });
});

describe('schema 10', () => {
  it('migrates a schema 9 save by adding an empty register and tidying what is there', () => {
    const state = createGame(9);
    const old = JSON.parse(JSON.stringify(state)) as Omit<GameState, 'fleets'> & { fleets?: unknown };
    delete old.fleets;
    old.schema = 9;
    expect(migrate(old as GameState)).toBe(true);
    expect(old.schema).toBe(CURRENT_SCHEMA);
    expect(old.fleets).toEqual({});
    // A save that somehow carries a fleet naming a lost ship comes up clean.
    const stale = JSON.parse(JSON.stringify(state)) as GameState;
    stale.schema = 9;
    stale.fleets = { '40': { name: 'Stale', flagship: 999, ships: [999, 1], formation: 'line' } };
    expect(migrate(stale)).toBe(true);
    expect(stale.fleets['40']).toEqual({ name: 'Stale', flagship: 1, ships: [1], formation: 'line' });
    expect(migrate({ ...state, schema: 3 })).toBe(false);
  });

  it('hashes the register', () => {
    const a = createGame(1);
    const b = createGame(1);
    expect(hashState(a)).toBe(hashState(b));
    ok(dispatch(b, { type: 'fleet_create', name: 'Named', shipIds: [1] }));
    expect(hashState(a)).not.toBe(hashState(b));
    const c = createGame(1);
    ok(dispatch(c, { type: 'fleet_create', name: 'Other', shipIds: [1] }));
    expect(hashState(b)).not.toBe(hashState(c));
    ok(dispatch(c, { type: 'fleet_rename', fleetId: 3, name: 'Named' }));
    expect(hashState(b)).toBe(hashState(c));
    ok(dispatch(c, { type: 'fleet_formation', fleetId: 3, formation: 'wedge' }));
    expect(hashState(b)).not.toBe(hashState(c));
  });
});

describe('server whitelist for fleets', () => {
  it('accepts well-formed fleet orders and strips extras', () => {
    expect(sanitizeCommand({ type: 'fleet_create', name: 'Red', shipIds: [1, 2], flagship: 9 })).toEqual({ type: 'fleet_create', name: 'Red', shipIds: [1, 2] });
    expect(sanitizeCommand({ type: 'fleet_rename', fleetId: 3, name: 'Blue', ships: [] })).toEqual({ type: 'fleet_rename', fleetId: 3, name: 'Blue' });
    expect(sanitizeCommand({ type: 'fleet_assign', fleetId: 3, shipId: 2, x: 1 })).toEqual({ type: 'fleet_assign', fleetId: 3, shipId: 2 });
    expect(sanitizeCommand({ type: 'fleet_remove', shipId: 2, fleetId: 3 })).toEqual({ type: 'fleet_remove', shipId: 2 });
    expect(sanitizeCommand({ type: 'fleet_flagship', fleetId: 3, shipId: 2 })).toEqual({ type: 'fleet_flagship', fleetId: 3, shipId: 2 });
    expect(sanitizeCommand({ type: 'fleet_formation', fleetId: 3, formation: 'wedge' })).toEqual({ type: 'fleet_formation', fleetId: 3, formation: 'wedge' });
    expect(sanitizeCommand({ type: 'fleet_disband', fleetId: 3, name: 'x' })).toEqual({ type: 'fleet_disband', fleetId: 3 });
    expect(sanitizeCommand({ type: 'fleet_move', fleetId: 3, to: 'gap', arrivesAt: 0 })).toEqual({ type: 'fleet_move', fleetId: 3, to: 'gap' });
    expect(sanitizeCommand({ type: 'fleet_move_point', fleetId: 3, x: 1, y: -2, z: 3, w: 4 })).toEqual({ type: 'fleet_move_point', fleetId: 3, x: 1, y: -2, z: 3 });
    for (const type of ['fleet_stop', 'fleet_engage', 'fleet_recall']) {
      expect(sanitizeCommand({ type, fleetId: 3, shipId: 1 })).toEqual({ type, fleetId: 3 });
    }
    // Names are only type-checked on the wire; the rules clean them.
    expect(sanitizeCommand({ type: 'fleet_rename', fleetId: 3, name: '  \u0007 spaced  ' })).toEqual({ type: 'fleet_rename', fleetId: 3, name: '  \u0007 spaced  ' });
  });

  it('refuses forged fleet orders', () => {
    const forged: unknown[] = [
      { type: 'fleet_create', name: 'Red' },
      { type: 'fleet_create', name: 'Red', shipIds: [] },
      { type: 'fleet_create', name: 'Red', shipIds: ['1'] },
      { type: 'fleet_create', name: 'Red', shipIds: [1.5] },
      { type: 'fleet_create', name: 'Red', shipIds: [-1] },
      { type: 'fleet_create', name: 'Red', shipIds: Array.from({ length: 65 }, (_, i) => i) },
      { type: 'fleet_create', name: 7, shipIds: [1] },
      { type: 'fleet_create', name: 'x'.repeat(81), shipIds: [1] },
      { type: 'fleet_create', name: { toString: () => 'Red' }, shipIds: [1] },
      { type: 'fleet_rename', fleetId: '3', name: 'Blue' },
      { type: 'fleet_rename', fleetId: 3 },
      { type: 'fleet_assign', fleetId: 3 },
      { type: 'fleet_assign', shipId: 2 },
      { type: 'fleet_remove' },
      { type: 'fleet_flagship', fleetId: 3, shipId: 2 ** 40 },
      { type: 'fleet_formation', fleetId: 3, formation: 'blob' },
      { type: 'fleet_formation', fleetId: 3 },
      { type: 'fleet_disband', fleetId: -3 },
      { type: 'fleet_move', fleetId: 3, to: 'nowhere' },
      { type: 'fleet_move', fleetId: 3, to: '__proto__' },
      { type: 'fleet_move', fleetId: 3 },
      { type: 'fleet_move_point', fleetId: 3, x: 1, y: 2 },
      { type: 'fleet_move_point', fleetId: 3, x: 1.5, y: 2, z: 3 },
      { type: 'fleet_move_point', fleetId: 3, x: 5000, y: 2, z: 3 },
      { type: 'fleet_stop' },
      { type: 'fleet_engage', fleetId: null },
      { type: 'fleet_recall', fleetId: 'all' },
    ];
    for (const raw of forged) expect(sanitizeCommand(raw), JSON.stringify(raw)).toBeNull();
  });
});
