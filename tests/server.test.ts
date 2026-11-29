import { describe, expect, it } from 'vitest';
import { HULLS, NODES, WRECKS } from '../src/content';
import { rollInt } from '../src/sim/rng';
import type { Command } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';
import { Social } from '../server/social';
import { MemoryStore, RATE_BURST, SIGNUPS_PER_HOUR, World, ledgerBalanced, sanitizeCommand } from '../server/world';

function setup(): { world: World; store: MemoryStore; clock: { now: number } } {
  const clock = { now: 1_800_000_000_000 };
  const store = new MemoryStore();
  return { world: new World(store, () => clock.now), store, clock };
}

function join(world: World, name: string, address = '10.0.0.1'): string {
  const r = world.register(name, 'correct horse battery', address);
  expect(r.ok).toBe(true);
  return r.ok ? r.value.token : '';
}

describe('accounts', () => {
  it('registers, signs in, and keeps campaigns separate', () => {
    const { world } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill', '10.0.0.2');
    expect(a).not.toBe(b);
    expect(world.register('Wren', 'another password', '10.0.0.3').ok).toBe(false);
    expect(world.register('x', 'another password', '10.0.0.3').ok).toBe(false);
    expect(world.register('Marrin', 'short', '10.0.0.3').ok).toBe(false);

    const sa = world.state(a);
    const sb = world.state(b);
    expect(sa.ok && sb.ok).toBe(true);
    if (!sa.ok || !sb.ok) return;
    expect(sa.value.state.seed).not.toBe(sb.value.state.seed);

    world.command(a, { type: 'sell', resource: 'alloy', amount: 10 });
    const after = world.state(b);
    expect(after.ok && after.value.state.stock.alloy).toBe(sb.value.state.stock.alloy);

    expect(world.login('wren', 'wrong password').ok).toBe(false);
    const again = world.login('WREN', 'correct horse battery');
    expect(again.ok).toBe(true);
    // The old session stops working once a new one is issued.
    expect(world.state(a).ok).toBe(false);
  });

  it('limits new accounts per address', () => {
    const { world } = setup();
    for (let i = 0; i < SIGNUPS_PER_HOUR; i += 1) join(world, `player${i}`);
    const r = world.register('onemore', 'correct horse battery', '10.0.0.1');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status).toBe(429);
  });

  it('applies a batch of orders in one request, or none of it', () => {
    const { world } = setup();
    const token = join(world, 'Karr');
    const before = world.state(token);
    if (!before.ok) throw new Error('no state');
    const ship = before.value.state.ships[0];
    if (!ship) throw new Error('no ship');

    // Two good orders: both apply, in order.
    const ok = world.commands(token, [
      { type: 'sell', resource: 'alloy', amount: 10 },
      { type: 'order_move', shipId: ship.id, x: 20, y: 0, z: 20 },
    ]);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value.state.stock.alloy).toBe(before.value.state.stock.alloy - 10);
    expect(ok.value.state.ships[0]?.job.kind).toBe('travelling');

    // One malformed order refuses the whole batch before anything runs.
    const alloy = ok.value.state.stock.alloy;
    const bad = world.commands(token, [{ type: 'sell', resource: 'alloy', amount: 10 }, { type: 'sell', resource: 'gold', amount: 1 }]);
    expect(!bad.ok && bad.status).toBe(400);
    const after = world.state(token);
    expect(after.ok && after.value.state.stock.alloy).toBe(alloy);

    // Size limits.
    expect(world.commands(token, []).ok).toBe(false);
    expect(world.commands(token, Array.from({ length: 9 }, () => ({ type: 'recall', shipId: ship.id }))).ok).toBe(false);
    // A batch costs one rate token per order, so a burst is refused as a whole.
    const burst = Array.from({ length: 8 }, () => ({ type: 'recall', shipId: ship.id }));
    world.commands(token, burst);
    world.commands(token, burst);
    const third = world.commands(token, burst);
    expect(!third.ok && third.status).toBe(429);
  });

  it('locks out a suspended account', () => {
    const { world } = setup();
    const token = join(world, 'Brine');
    expect(world.setBanned(1, true)).toBe(true);
    expect(world.state(token).ok).toBe(false);
    expect(world.login('brine', 'correct horse battery').ok).toBe(false);
  });
});

describe('forged requests', () => {
  it('refuses every order the client is not allowed to make', () => {
    const { world, store } = setup();
    const token = join(world, 'Tally');
    const before = world.state(token);
    if (!before.ok) return;
    const forged: unknown[] = [
      null,
      'sell',
      [],
      {},
      { type: 'grant_credits', amount: 1_000_000 },
      { type: 'set_state', state: { credits: 9e9 } },
      { type: 'sell', resource: 'alloy', amount: -500 },
      { type: 'sell', resource: 'alloy', amount: 1.5 },
      { type: 'sell', resource: 'alloy', amount: '10' },
      { type: 'sell', resource: 'credits', amount: 10 },
      { type: 'sell', resource: 'alloy', amount: Number.NaN },
      { type: 'sell', resource: 'alloy', amount: 2 ** 40 },
      { type: 'build_ship', hullId: '__proto__' },
      { type: 'build_ship', hullId: 'constructor' },
      { type: 'build_ship', hullId: 'x'.repeat(5000) },
      { type: 'order_travel', shipId: '1', to: 'gap' },
      { type: 'order_travel', shipId: 1, to: 'nowhere' },
      { type: 'craft_parts', count: -1 },
      { type: 'restore_wreck', wreckId: { $ne: '' } },
      { type: 'fit_module', shipId: 1, slot: 'toString', moduleId: 'MOD-ENG-1' },
    ];
    for (const raw of forged) {
      expect(sanitizeCommand(raw), JSON.stringify(raw)).toBeNull();
      const r = world.command(token, raw);
      expect(r.ok, JSON.stringify(raw)).toBe(false);
    }
    const after = world.state(token);
    if (!after.ok) return;
    expect(after.value.state.credits).toBe(before.value.state.credits);
    expect(after.value.state.ships.length).toBe(before.value.state.ships.length);
    expect(store.auditTail(100).filter((r) => r.type === 'forged').length).toBeGreaterThan(0);
  });

  it('strips fields the order does not define', () => {
    const cmd = sanitizeCommand({ type: 'sell', resource: 'alloy', amount: 5, credits: 999999, state: {} });
    expect(cmd).toEqual({ type: 'sell', resource: 'alloy', amount: 5 });
  });

  it('cannot buy the store-only ultra hull or act without a session', () => {
    const { world } = setup();
    const token = join(world, 'Karr');
    const ultra = HULLS.find((h) => h.storeOnly);
    const r = world.command(token, { type: 'build_ship', hullId: ultra?.id });
    expect(r.ok && r.value.events[0]?.type).toBe('rejected');
    expect(world.command('', { type: 'sell', resource: 'alloy', amount: 1 }).ok).toBe(false);
    expect(world.command('f'.repeat(64), { type: 'sell', resource: 'alloy', amount: 1 }).ok).toBe(false);
  });

  it('rate-limits a flood of orders', () => {
    const { world, clock } = setup();
    const token = join(world, 'Solvang');
    let refused = 0;
    for (let i = 0; i < RATE_BURST + 30; i += 1) {
      const r = world.command(token, { type: 'sell', resource: 'alloy', amount: 1 });
      if (!r.ok && r.status === 429) refused += 1;
    }
    expect(refused).toBe(30);
    clock.now += 10_000;
    expect(world.command(token, { type: 'sell', resource: 'alloy', amount: 1 }).ok).toBe(true);
  });
});

describe('server time', () => {
  it('advances a campaign by real elapsed time, capped while away', () => {
    const { world, clock } = setup();
    const token = join(world, 'Marrin');
    const first = world.state(token);
    if (!first.ok) return;
    clock.now += 90_000;
    const later = world.state(token);
    expect(later.ok && later.value.state.time).toBe(first.value.state.time + 90);
    clock.now += 30 * 24 * 3600 * 1000;
    const muchLater = world.state(token);
    expect(muchLater.ok && muchLater.value.state.time).toBe(first.value.state.time + 90 + 7 * 24 * 3600);
  });
});

describe('alpha cap', () => {
  it('stops taking accounts at the cap and keeps serving the ones it has', () => {
    let now = 1_000_000;
    const world = new World(new MemoryStore(), () => now, { maxAccounts: 2, signupsPerHour: 100 });
    const a = world.register('first one', 'correct horse', 'a');
    expect(a.ok).toBe(true);
    expect(world.register('second one', 'correct horse', 'a').ok).toBe(true);
    const full = world.register('third one', 'correct horse', 'a');
    expect(full.ok).toBe(false);
    expect(!full.ok && full.status).toBe(403);
    now += 5000;
    expect(a.ok && world.state(a.value.token).ok).toBe(true);
    expect(world.login('first one', 'correct horse').ok).toBe(true);
  });
});

describe('load: 200 players over 72 simulated hours', () => {
  it('keeps every ledger balanced and every campaign loadable', () => {
    const { world, store, clock } = setup();
    const PLAYERS = 200;
    const tokens: string[] = [];
    for (let i = 0; i < PLAYERS; i += 1) tokens.push(join(world, `pilot-${i}`, `10.1.${Math.floor(i / 5)}.${i % 5}`));

    let cursor = 0;
    const pick = (n: number): number => {
      const r = rollInt(7, cursor, 0, Math.max(0, n - 1));
      cursor = r.cursor;
      return r.value;
    };
    const nodes = NODES.map((n) => n.id);
    const makers = [...new Set(HULLS.map((h) => h.manufacturer))];
    const modules = ['command', 'reactor', 'shipyard', 'refinery', 'warehouse', 'surveylab', 'repairdock', 'dronebay'];
    let accepted = 0;
    let rejected = 0;

    // One round every 20 simulated minutes for 72 hours: 216 rounds, 43,200 orders.
    for (let round = 0; round < 216; round += 1) {
      clock.now += 20 * 60 * 1000;
      for (let p = 0; p < PLAYERS; p += 1) {
        const shipId = 1 + pick(3);
        const node = nodes[pick(nodes.length)] ?? 'tallow';
        const options: Command[] = [
          { type: 'order_travel', shipId, to: node },
          { type: 'order_travel', shipId, to: 'tallow' },
          { type: 'order_survey', shipId },
          { type: 'assign_mining', shipId, node },
          { type: 'order_engage', shipId },
          { type: 'unload', shipId },
          { type: 'repair_ship', shipId },
          { type: 'upgrade_station', moduleKey: modules[pick(modules.length)] ?? 'command' },
          { type: 'craft_parts', count: 1 + pick(2) },
          { type: 'assign_drone', node },
          { type: 'research_blueprint', manufacturer: makers[pick(makers.length)] ?? '' },
          { type: 'build_ship', hullId: HULLS[pick(HULLS.length)]?.id ?? '' },
          { type: 'recover_wreck', shipId, wreckId: WRECKS[pick(WRECKS.length)]?.id ?? '' },
          { type: 'restore_wreck', wreckId: WRECKS[pick(WRECKS.length)]?.id ?? '' },
          { type: 'sell', resource: RESOURCES[pick(RESOURCES.length)] ?? 'alloy', amount: 1 + pick(40) },
        ];
        const r = world.command(tokens[p] ?? '', options[pick(options.length)]);
        expect(r.ok).toBe(true);
        if (r.ok && r.value.events.some((e) => e.type === 'rejected')) rejected += 1;
        else accepted += 1;
      }
    }

    // Social phase: everyone chats a little and puts something on the market,
    // then every tenth player buys from the cheapest listing they can afford.
    const social = new Social(store, world, () => clock.now);
    for (let line = 0; line < 3; line += 1) {
      clock.now += 2000;
      for (let p = 0; p < PLAYERS; p += 1) {
        const r = social.post(tokens[p] ?? '', 'shelf', `pilot ${p} reporting, line ${line}`);
        expect(r.ok).toBe(true);
      }
    }
    let listed = 0;
    for (let p = 0; p < PLAYERS; p += 1) {
      // List whatever the player holds most of; after 72 hours of random play some have sold everything.
      const s = world.state(tokens[p] ?? '');
      if (!s.ok) throw new Error('no state');
      const kind = [...RESOURCES].sort((a, b) => s.value.state.stock[b] - s.value.state.stock[a])[0] ?? 'alloy';
      const have = s.value.state.stock[kind];
      if (have <= 0) continue;
      const r = social.createListing(tokens[p] ?? '', kind, undefined, Math.min(have, 1 + pick(20)), 1 + pick(8));
      expect(r.ok, r.ok ? '' : r.error).toBe(true);
      listed += 1;
    }
    let bought = 0;
    for (let p = 0; p < PLAYERS; p += 10) {
      const board = social.listings(tokens[p] ?? '', undefined, undefined);
      const cheapest = board.ok ? board.value.listings.find((l) => !l.mine) : undefined;
      if (cheapest && social.buy(tokens[p] ?? '', cheapest.id, 1).ok) bought += 1;
    }
    expect(listed).toBeGreaterThan(PLAYERS / 2);
    expect(bought).toBeGreaterThan(0);
    const page = social.read(tokens[0] ?? '', 'shelf', 0);
    expect(page.ok && page.value.messages.length).toBe(100);
    const conserved = social.conservation();
    expect(conserved.ok, JSON.stringify(conserved.lines)).toBe(true);

    const players = world.players();
    expect(players.length).toBe(PLAYERS);
    for (const p of players) {
      expect(p.balanced, p.name).toBe(true);
      expect(p.time).toBe(72 * 3600 + 3 * 2); // plus the six seconds of the chat rounds
    }
    for (const token of tokens) {
      const s = world.state(token);
      expect(s.ok && ledgerBalanced(s.value.state)).toBe(true);
    }
    expect(accepted).toBeGreaterThan(1000);
    expect(accepted + rejected).toBe(PLAYERS * 216);
    const economy = world.economy();
    expect(economy.some((e) => e.account === 'credits' && e.created > 0)).toBe(true);
    console.log(`load test: ${accepted} orders accepted, ${rejected} refused by the rules, ${players.length} campaigns balanced, ${listed} listings, ${bought} sales`);
  }, 120_000);
});
