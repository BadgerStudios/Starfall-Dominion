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
  it('sells no hulls, nothing random, and prices every pack at about 100 scrip a dollar or better', () => {
    for (const p of SCRIP_PACKS) expect(p.scrip / (p.cents / 100)).toBeGreaterThanOrEqual(100);
    expect(STORE_ITEMS.every((i) => ['token', 'label', 'frame'].includes(i.kind))).toBe(true);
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
