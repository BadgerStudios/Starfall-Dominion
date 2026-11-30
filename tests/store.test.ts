import { HULLS, HULL_BY_ID, MODULES, MODULE_BY_ID } from '../src/content';
import { shipStats } from '../src/sim/rules';
import { describe, expect, it } from 'vitest';
import { sanitizeCommand } from '../server/world';
import { LOGIN_CALENDAR, OFFERS, SCRIP_PACKS, STORE_ITEMS } from '../src/content';
import { CURRENT_SCHEMA, createGame, dispatch, migrate } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { ledgerBalanced } from '../src/sim/ledger';
import type { GameState, SimEvent } from '../src/sim/types';

function refused(events: SimEvent[]): string | undefined {
  const r = events.find((e) => e.type === 'rejected');
  return r && r.type === 'rejected' ? r.code : undefined;
}

describe('store catalogue', () => {
  it('sells only ultra hulls and components (never a buildable hull or an earned part), nothing random, and prices every pack at about 100 scrip a dollar or better', () => {
    for (const p of SCRIP_PACKS) expect(p.scrip / (p.cents / 100)).toBeGreaterThanOrEqual(100);
    expect(STORE_ITEMS.every((i) => ['token', 'label', 'frame', 'hull', 'module'].includes(i.kind))).toBe(true);
    for (const i of STORE_ITEMS.filter((x) => x.kind === 'hull')) expect(HULL_BY_ID[i.ref ?? '']?.storeOnly, i.id).toBe(true);
    for (const i of STORE_ITEMS.filter((x) => x.kind === 'module')) expect(MODULE_BY_ID[i.ref ?? '']?.source, i.id).toBe('store');
    // Every store-only hull and part is actually on sale.
    for (const h of HULLS.filter((x) => x.storeOnly)) expect(STORE_ITEMS.some((i) => i.ref === h.id), h.id).toBe(true);
    for (const m of MODULES.filter((x) => x.source === 'store')) expect(STORE_ITEMS.some((i) => i.ref === m.id), m.id).toBe(true);
    for (const o of OFFERS) for (const c of o.cosmetics) expect(STORE_ITEMS.some((i) => i.id === c)).toBe(true);
    expect(LOGIN_CALENDAR.length).toBe(28);
  });
});

describe('store rules', () => {
  it('grant packs and offers from the server, spend scrip on tokens and cosmetics, and keep the ledger exact', () => {
    const s = createGame(5);
    expect(refused(dispatch(s, { type: 'store_buy', itemId: 'TOKEN' }))).toBe('no_scrip');
    expect(refused(dispatch(s, { type: 'grant_purchase', productId: 'PACK-550', ref: 'cs_1' }))).toBeUndefined();
    expect(s.scrip).toBe(550);
    expect(refused(dispatch(s, { type: 'grant_purchase', productId: 'OFFER-STARTER', ref: 'cs_2' }))).toBeUndefined();
    expect(s.scrip).toBe(1050);
    expect(s.tokens).toBe(2);
    expect(s.equipped.label).toBe('LABEL-BRASS');
    expect(refused(dispatch(s, { type: 'grant_purchase', productId: 'OFFER-STARTER', ref: 'cs_3' }))).toBe('owned');
    expect(refused(dispatch(s, { type: 'grant_purchase', productId: 'NOPE', ref: 'x' }))).toBe('no_product');

    expect(refused(dispatch(s, { type: 'store_buy', itemId: 'TOKEN' }))).toBeUndefined();
    expect(s.tokens).toBe(3);
    expect(refused(dispatch(s, { type: 'store_buy', itemId: 'FRAME-ICE' }))).toBeUndefined();
    expect(s.equipped.frame).toBe('FRAME-ICE');
    expect(refused(dispatch(s, { type: 'store_buy', itemId: 'FRAME-ICE' }))).toBe('owned');
    expect(refused(dispatch(s, { type: 'equip_cosmetic', slot: 'label', itemId: 'LABEL-EMBER' }))).toBe('not_owned');
    expect(refused(dispatch(s, { type: 'equip_cosmetic', slot: 'label', itemId: 'FRAME-ICE' }))).toBe('no_item');
    expect(refused(dispatch(s, { type: 'equip_cosmetic', slot: 'label', itemId: '' }))).toBeUndefined();
    expect(s.equipped.label).toBeUndefined();
    expect(s.scrip).toBe(1050 - 120 - 200);
    expect(ledgerBalanced(s)).toBe(true);
  });

  it('let a token finish one timed job now, and only timed station jobs', () => {
    const s = createGame(5);
    dispatch(s, { type: 'grant_purchase', productId: 'OFFER-STARTER', ref: 'cs' });
    dispatch(s, { type: 'upgrade_station', moduleKey: 'warehouse' });
    const job = s.jobs.find((j) => j.kind === 'station_upgrade')!;
    expect(job.dueAt).toBeGreaterThan(s.time);
    expect(refused(dispatch(s, { type: 'use_token', jobId: 999_999 }))).toBe('no_job');
    expect(refused(dispatch(s, { type: 'use_token', jobId: job.id }))).toBeUndefined();
    expect(s.jobs.find((j) => j.id === job.id)!.dueAt).toBe(s.time);
    expect(s.tokens).toBe(1);
    expect(ledgerBalanced(s)).toBe(true);
  });

  it('take back what a refunded purchase granted, as far as it is still held', () => {
    const s = createGame(5);
    dispatch(s, { type: 'grant_purchase', productId: 'OFFER-STARTER', ref: 'cs' });
    dispatch(s, { type: 'store_buy', itemId: 'TOKEN' });
    dispatch(s, { type: 'revoke_purchase', productId: 'OFFER-STARTER', ref: 'cs' });
    expect(s.scrip).toBe(0);
    expect(s.tokens).toBe(1);
    expect(s.offers).toEqual([]);
    expect(ledgerBalanced(s)).toBe(true);
  });

  it('pay the login calendar once a day, cumulatively, with no reset for missed days', () => {
    const s = createGame(5);
    const credits = s.credits;
    expect(refused(dispatch(s, { type: 'login_reward', date: '2026-11-29' }))).toBeUndefined();
    expect(refused(dispatch(s, { type: 'login_reward', date: '2026-11-29' }))).toBe('claimed');
    expect(refused(dispatch(s, { type: 'login_reward', date: 'today' }))).toBe('bad_date');
    // A week later is simply day two.
    dispatch(s, { type: 'login_reward', date: '2026-12-06' });
    expect(s.login).toEqual({ days: 2, last: '2026-12-06' });
    expect(s.credits).toBe(credits + LOGIN_CALENDAR[0]!.credits + LOGIN_CALENDAR[1]!.credits);
    for (let d = 3; d <= 7; d += 1) dispatch(s, { type: 'login_reward', date: `2027-01-0${d}` });
    expect(s.tokens).toBe(1);
    expect(ledgerBalanced(s)).toBe(true);
  });

  it('accept only the player commands from clients, change the hash, and migrate schema 13 saves', () => {
    expect(sanitizeCommand({ type: 'store_buy', itemId: 'TOKEN' })).toEqual({ type: 'store_buy', itemId: 'TOKEN' });
    expect(sanitizeCommand({ type: 'store_buy', itemId: 'HULL-ULTRA' })).toBeNull();
    expect(sanitizeCommand({ type: 'use_token', jobId: 3 })).toEqual({ type: 'use_token', jobId: 3 });
    expect(sanitizeCommand({ type: 'equip_cosmetic', slot: 'frame', itemId: '' })).toEqual({ type: 'equip_cosmetic', slot: 'frame', itemId: '' });
    expect(sanitizeCommand({ type: 'equip_cosmetic', slot: 'hull', itemId: '' })).toBeNull();
    expect(sanitizeCommand({ type: 'grant_purchase', productId: 'PACK-6500', ref: 'x' })).toBeNull();
    expect(sanitizeCommand({ type: 'revoke_purchase', productId: 'PACK-100', ref: 'x' })).toBeNull();
    expect(sanitizeCommand({ type: 'login_reward', date: '2026-11-29' })).toBeNull();

    const s = createGame(5);
    const before = hashState(s);
    dispatch(s, { type: 'grant_purchase', productId: 'PACK-100', ref: 'x' });
    expect(hashState(s)).not.toBe(before);

    const old = JSON.parse(JSON.stringify(createGame(5))) as GameState;
    const raw = old as unknown as Record<string, unknown>;
    for (const k of ['scrip', 'tokens', 'cosmetics', 'equipped', 'offers', 'login']) delete raw[k];
    old.schema = 13;
    expect(migrate(old)).toBe(true);
    expect(old.schema).toBe(CURRENT_SCHEMA);
    expect([old.scrip, old.tokens, old.cosmetics, old.offers, old.login]).toEqual([0, 0, [], [], { days: 0, last: '' }]);
    expect(ledgerBalanced(old)).toBe(true);
  });
});

describe('store server', () => {
  it('verifies Stripe signatures, grants a paid checkout once, refunds, and refuses checkout when payments are off', async () => {
    const { createHmac } = await import('node:crypto');
    const { MemoryStore, World } = await import('../server/world');
    const { StoreService, verifyStripeSignature } = await import('../server/store');
    const clock = { now: 1_800_000_000_000 };
    const store = new MemoryStore();
    const world = new World(store, () => clock.now, { signupsPerHour: 1000 });
    const reg = world.register('Payer', 'correct horse battery', '10.0.0.1');
    if (!reg.ok) throw new Error(reg.error);
    const secret = 'whsec_test_secret';
    const calls: string[] = [];
    const shop = new StoreService(store, world, () => clock.now, {
      stripeKey: 'sk_test_x',
      webhookSecret: secret,
      publicUrl: 'https://example.test/',
      fetcher: async (url, init) => {
        calls.push(`${url} ${init.body}`);
        return { status: 200, json: { url: 'https://checkout.stripe.test/cs_1' } };
      },
    });
    const sign = (payload: string, t = Math.floor(clock.now / 1000)): string => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}`;

    expect(verifyStripeSignature('x', sign('x'), secret, Math.floor(clock.now / 1000))).toBe(true);
    expect(verifyStripeSignature('x', sign('y'), secret, Math.floor(clock.now / 1000))).toBe(false);
    expect(verifyStripeSignature('x', sign('x', Math.floor(clock.now / 1000) - 600), secret, Math.floor(clock.now / 1000))).toBe(false);

    const co = await shop.checkout(reg.value.token, 'PACK-550');
    expect(co.ok && co.value.url).toBe('https://checkout.stripe.test/cs_1');
    expect(calls[0]).toContain('unit_amount%5D=499');

    const paid = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1', metadata: { account: '1', product: 'PACK-550' } } } });
    expect(shop.webhook(paid, 'bad').ok).toBe(false);
    const first = shop.webhook(paid, sign(paid));
    expect(first.ok && first.value.handled).toBe('granted');
    const again = shop.webhook(paid, sign(paid));
    expect(again.ok && again.value.handled).toBe('duplicate');
    expect(world.peek(1)!.scrip).toBe(550);

    const refund = JSON.stringify({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1' } } });
    const r = shop.webhook(refund, sign(refund));
    expect(r.ok && r.value.handled).toBe('refunded');
    expect(world.peek(1)!.scrip).toBe(0);

    const off = new StoreService(store, world, () => clock.now, { stripeKey: '', webhookSecret: '', publicUrl: 'https://example.test/' });
    const no = await off.checkout(reg.value.token, 'PACK-100');
    expect(no.ok).toBe(false);
    expect(!no.ok && no.status).toBe(503);
    expect(off.catalogue().payments).toBe(false);

    expect(shop.adminGrant(1, 'OFFER-STARTER', 'support').ok).toBe(true);
    expect(world.peek(1)!.tokens).toBe(2);
    expect(shop.recent().length).toBe(2);
  });

  it('collects the login reward on the first sync of a day only', async () => {
    const { MemoryStore, World } = await import('../server/world');
    const clock = { now: Date.UTC(2026, 10, 29, 12) };
    const world = new World(new MemoryStore(), () => clock.now, { signupsPerHour: 1000 });
    const reg = world.register('Daily', 'correct horse battery', '10.0.0.2');
    if (!reg.ok) throw new Error(reg.error);
    const s1 = world.state(reg.value.token);
    expect(s1.ok && s1.value.state.login).toEqual({ days: 1, last: '2026-11-29' });
    world.state(reg.value.token);
    expect(world.peek(1)!.login.days).toBe(1);
    clock.now += 86_400_000;
    world.state(reg.value.token);
    expect(world.peek(1)!.login).toEqual({ days: 2, last: '2026-11-30' });
  });
});

describe('ultra hulls and components', () => {
  it('deliver a ship or a part for scrip, and stay specialists: no ultra out-classes the best earned hull or part overall', () => {
    const s = createGame(7);
    dispatch(s, { type: 'grant_purchase', productId: 'PACK-6500', ref: 'cs_u' });
    const ships = s.ships.length;
    expect(refused(dispatch(s, { type: 'store_buy', itemId: 'ULTRA-HULL-NOVA' }))).toBeUndefined();
    expect(s.ships.length).toBe(ships + 1);
    expect(s.ships.at(-1)?.hull).toBe('HULL-NOVA');
    expect(refused(dispatch(s, { type: 'store_buy', itemId: 'ULTRA-MOD-ULT-WPN' }))).toBeUndefined();
    expect(s.inventory['MOD-ULT-WPN']).toBe(1);
    expect(ledgerBalanced(s)).toBe(true);
    // Sum of base stats: every ultra stays at or under the best buildable hull.
    const total = (h: (typeof HULLS)[number]): number => Object.values(h.base).reduce((a, b) => a + b, 0);
    const bestEarned = Math.max(...HULLS.filter((h) => !h.storeOnly).map(total));
    for (const h of HULLS.filter((x) => x.storeOnly)) expect(total(h), h.id).toBeLessThanOrEqual(bestEarned);
    // Every ultra component carries a drawback and is weaker than the Relic of its slot.
    for (const m of MODULES.filter((x) => x.source === 'store')) {
      expect(m.malus, m.id).toBeDefined();
      const relic = MODULES.find((r) => r.rarity === 5 && r.slot === m.slot && r.stat === m.stat);
      if (relic) expect(m.bonusPct, m.id).toBeLessThan(relic.bonusPct);
    }
  });

  it('applies the drawback when fitted', () => {
    const s = createGame(8);
    const ship = s.ships[0]!;
    const before = shipStats(ship);
    ship.equip['weapon'] = 'MOD-ULT-WPN';
    const after = shipStats(ship);
    expect(after.shield).toBeLessThan(before.shield);
  });
});
