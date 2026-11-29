import { describe, expect, it } from 'vitest';
import { HULLS } from '../src/content';
import { createGame, dispatch } from '../src/sim/engine';
import { balanceOf, ledgerBalanced, storageCap } from '../src/sim/ledger';
import type { Command } from '../src/sim/types';
import {
  ALLIANCE_MAX_MEMBERS,
  CHAT_INTERVAL_MS,
  CHAT_KEEP,
  CHAT_MAX_CHARS,
  LISTINGS_PER_ACCOUNT,
  LISTING_HOURS,
  MARKET_FEE_PCT,
  ORDERS_PER_ACCOUNT,
  Social,
  HELP_MAX,
  WEEK_TIERS,
  deliveredUnits,
} from '../server/social';
import { Profiles } from '../server/profiles';
import { MemoryStore, World, sanitizeCommand } from '../server/world';

function setup(): { world: World; social: Social; store: MemoryStore; clock: { now: number } } {
  const clock = { now: 1_800_000_000_000 };
  const store = new MemoryStore();
  const world = new World(store, () => clock.now, { signupsPerHour: 1000 });
  return { world, social: new Social(store, world, () => clock.now), store, clock };
}

function join(world: World, name: string): string {
  const r = world.register(name, 'correct horse battery', '10.0.0.1');
  expect(r.ok, name).toBe(true);
  return r.ok ? r.value.token : '';
}

function stateOf(world: World, token: string) {
  const r = world.state(token);
  if (!r.ok) throw new Error(r.error);
  return r.value.state;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; status: number; error: string }, label = ''): T {
  expect(r.ok, label || (r.ok ? '' : r.error)).toBe(true);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function status(r: { ok: boolean; status?: number }): number {
  return r.ok ? 200 : (r.status ?? 0);
}

/* -------------------------------------------------------------- the sim */

describe('transfer commands', () => {
  it('double-enter every move and keep the ledger balanced', () => {
    const s = createGame(1);
    const credits = s.credits;
    const alloy = s.stock.alloy;
    expect(dispatch(s, { type: 'transfer_out', kind: 'credits', amount: 1000 }).some((e) => e.type === 'rejected')).toBe(false);
    expect(dispatch(s, { type: 'transfer_out', kind: 'alloy', amount: 40 }).some((e) => e.type === 'rejected')).toBe(false);
    expect(dispatch(s, { type: 'transfer_in', kind: 'credits', amount: 250 }).some((e) => e.type === 'rejected')).toBe(false);
    expect(dispatch(s, { type: 'transfer_out', kind: 'module', id: 'MOD-ENG-1', amount: 1 }).some((e) => e.type === 'rejected')).toBe(false);
    expect(s.credits).toBe(credits - 1000 + 250);
    expect(s.stock.alloy).toBe(alloy - 40);
    expect(s.inventory['MOD-ENG-1']).toBeUndefined();
    // Out counts positive on the contra account, in negative.
    expect(balanceOf(s, 'transfer')).toBe(1000 + 40 - 250 + 1);
    expect(ledgerBalanced(s)).toBe(true);
    const back = dispatch(s, { type: 'transfer_in', kind: 'module', id: 'MOD-ENG-1', amount: 1 });
    expect(back[0]?.type).toBe('transferred');
    expect(s.inventory['MOD-ENG-1']).toBe(1);
    expect(ledgerBalanced(s)).toBe(true);
  });

  it('refuse overdraws, unknown modules, bad amounts and stock the warehouse cannot take', () => {
    const s = createGame(2);
    const before = JSON.stringify(s);
    const reject = (cmd: Command): string => {
      const e = dispatch(s, cmd).find((x) => x.type === 'rejected');
      return e && e.type === 'rejected' ? e.code : '';
    };
    expect(reject({ type: 'transfer_out', kind: 'credits', amount: s.credits + 1 })).toBe('insufficient_stock');
    expect(reject({ type: 'transfer_out', kind: 'parts', amount: 1 })).toBe('insufficient_stock');
    expect(reject({ type: 'transfer_out', kind: 'module', id: 'MOD-ENG-1', amount: 2 })).toBe('insufficient_stock');
    expect(reject({ type: 'transfer_in', kind: 'module', id: 'nope', amount: 1 })).toBe('unknown_module');
    expect(reject({ type: 'transfer_in', kind: 'credits', amount: 0 })).toBe('bad_amount');
    expect(reject({ type: 'transfer_in', kind: 'credits', amount: 1.5 })).toBe('bad_amount');
    expect(reject({ type: 'transfer_in', kind: 'alloy', id: 'MOD-ENG-1', amount: 1 })).toBe('bad_transfer');
    // Above the cap is refused whole: nothing is truncated, nothing is written as overflow.
    const room = storageCap(s) - s.stock.alloy;
    expect(reject({ type: 'transfer_in', kind: 'alloy', amount: room + 1 })).toBe('storage_full');
    expect(s.ledger.some((e) => e.reason === 'overflow_lost')).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
    expect(reject({ type: 'transfer_in', kind: 'alloy', amount: room })).toBe('');
    expect(s.stock.alloy).toBe(storageCap(s));
    expect(ledgerBalanced(s)).toBe(true);
  });

  it('are never accepted from a client', () => {
    const { world, store } = setup();
    const token = join(world, 'Forger');
    const before = stateOf(world, token);
    const forged: unknown[] = [
      { type: 'transfer_in', kind: 'credits', amount: 1_000_000 },
      { type: 'transfer_in', kind: 'module', id: 'MOD-RCT-4', amount: 5 },
      { type: 'transfer_out', kind: 'credits', amount: 1 },
      { type: 'transfer_in', kind: 'parts', amount: 60 },
    ];
    for (const raw of forged) {
      expect(sanitizeCommand(raw), JSON.stringify(raw)).toBeNull();
      const r = world.command(token, raw);
      expect(status(r), JSON.stringify(raw)).toBe(400);
    }
    expect(world.commands(token, [{ type: 'sell', resource: 'alloy', amount: 1 }, forged[0]]).ok).toBe(false);
    const after = stateOf(world, token);
    expect(after.credits).toBe(before.credits);
    expect(after.ledger.length).toBe(before.ledger.length);
    expect(store.auditTail(100).filter((r) => r.type === 'forged').length).toBe(forged.length + 1);
  });
});

/* ----------------------------------------------------------------- chat */

describe('chat', () => {
  it('posts, reads from a cursor, trims and strips, and rate-limits', () => {
    const { social, world, clock } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    const first = ok(social.post(a, 'shelf', '  hello\u0000 shelf\n  '));
    expect(first.message.text).toBe('hello shelf');
    expect(first.message.from).toBe('wren');
    expect(status(social.post(a, 'shelf', 'too soon'))).toBe(429);
    clock.now += CHAT_INTERVAL_MS;
    ok(social.post(a, 'shelf', 'second'));
    ok(social.post(b, 'shelf', 'from quill'));
    expect(status(social.post(b, 'shelf', '   \u0007 '))).toBe(400);
    expect(status(social.post(b, 'shelf', 'x'.repeat(CHAT_MAX_CHARS + 1)))).toBe(400);
    expect(status(social.post(b, 'shelf', 42))).toBe(400);
    expect(status(social.post(b, 'nowhere', 'hi'))).toBe(404);
    expect(status(social.post(b, 'alliance:1', 'hi'))).toBe(404);
    expect(status(social.post('', 'shelf', 'hi'))).toBe(401);

    const all = ok(social.read(b, 'shelf', 0)).messages;
    expect(all.map((m) => m.text)).toEqual(['hello shelf', 'second', 'from quill']);
    const since = ok(social.read(b, 'shelf', all[0]?.id ?? 0)).messages;
    expect(since.map((m) => m.text)).toEqual(['second', 'from quill']);
    expect(ok(social.read(b, 'shelf', all[2]?.id ?? 0)).messages).toEqual([]);
    expect(status(social.read(b, 'alliance:7', 0))).toBe(404);
  });

  it('keeps the last 500 lines per channel and honours mutes', () => {
    const { social, world, clock, store } = setup();
    const a = join(world, 'Talker');
    for (let i = 0; i < CHAT_KEEP + 25; i += 1) {
      clock.now += CHAT_INTERVAL_MS;
      ok(social.post(a, 'shelf', `line ${i}`));
    }
    let cursor = 0;
    let count = 0;
    let firstText = '';
    for (;;) {
      const page = ok(social.read(a, 'shelf', cursor)).messages;
      if (page.length === 0) break;
      if (!firstText) firstText = page[0]?.text ?? '';
      count += page.length;
      cursor = page[page.length - 1]?.id ?? cursor;
    }
    expect(count).toBe(CHAT_KEEP);
    expect(firstText).toBe('line 25');

    expect(social.mute(1, 10)).toBe(true);
    expect(social.mute(99, 10)).toBe(false);
    expect(social.mute(1, -1)).toBe(false);
    clock.now += CHAT_INTERVAL_MS;
    expect(status(social.post(a, 'shelf', 'muted?'))).toBe(403);
    clock.now += 10 * 60_000;
    ok(social.post(a, 'shelf', 'back'));
    expect(social.mute(1, 60)).toBe(true);
    expect(social.mute(1, 0)).toBe(true);
    clock.now += CHAT_INTERVAL_MS;
    ok(social.post(a, 'shelf', 'unmuted'));
    expect(store.auditTail(500).some((r) => r.type === 'mute')).toBe(true);
  });
});

describe('direct messages', () => {
  it('pair two players on one private channel that nobody else can read', () => {
    const { social, world, store, clock } = setup();
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    const c = join(world, 'Moth');
    const ab = ok(social.dmWith(a, 'QUILL'));
    expect(ab.with).toBe('quill');
    expect(ok(social.dmWith(b, 'wren')).channel).toBe(ab.channel);
    expect(status(social.dmWith(a, 'wren'))).toBe(400);
    expect(status(social.dmWith(a, 'nobody'))).toBe(404);

    ok(social.post(a, ab.channel, 'just us'));
    expect(ok(social.read(b, ab.channel, 0)).messages.map((m) => m.text)).toEqual(['just us']);
    expect(status(social.read(c, ab.channel, 0))).toBe(404);
    expect(status(social.post(c, ab.channel, 'let me in'))).toBe(404);
    // Ids out of order, a stranger's pair, or a player who does not exist.
    expect(status(social.read(a, 'dm:2:1', 0))).toBe(404);
    expect(status(social.read(a, 'dm:1:99', 0))).toBe(404);

    clock.now += CHAT_INTERVAL_MS;
    const ac = ok(social.dmWith(a, 'moth')).channel;
    ok(social.post(c, ac, 'hello wren'));
    const threads = ok(social.threads(a));
    expect(threads.map((t) => t.with)).toEqual(['moth', 'quill']);
    expect(threads[0]?.text).toBe('hello wren');
    expect(ok(social.threads(b)).map((t) => t.with)).toEqual(['wren']);
    expect(store.dmThreads(3, 10).length).toBe(1);
  });

  it('respect blocks in both directions', () => {
    const { social, world, store, clock } = setup();
    const profiles = new Profiles(store, world, () => clock.now);
    const a = join(world, 'Wren');
    const b = join(world, 'Quill');
    const ch = ok(social.dmWith(a, 'quill')).channel;
    ok(social.post(b, ch, 'first'));
    ok(profiles.block(a, 'quill'));
    clock.now += CHAT_INTERVAL_MS;
    expect(status(social.post(b, ch, 'still there?'))).toBe(403);
    expect(status(social.post(a, ch, 'no'))).toBe(403);
    expect(ok(social.threads(a))).toEqual([]);
    ok(profiles.unblock(a, 'quill'));
    clock.now += CHAT_INTERVAL_MS;
    ok(social.post(b, ch, 'again'));
  });

  it('take reports to the audit log, one every thirty seconds', () => {
    const { social, world, store, clock } = setup();
    const a = join(world, 'Wren');
    join(world, 'Quill');
    expect(ok(social.report(a, 'quill', 'spamin chat')).reported).toBe('quill');
    expect(status(social.report(a, 'quill', 'again'))).toBe(429);
    clock.now += 30_000;
    expect(status(social.report(a, 'wren', 'me'))).toBe(400);
    expect(status(social.report(a, 'ghost', 'x'))).toBe(404);
    const row = store.auditTail(50).find((r) => r.type === 'report');
    expect(row?.detail).toBe('2:quill:spam in chat');
  });
});

/* -------------------------------------------------------------- players */

describe('player directory', () => {
  it('shows names, tags, ships, coarse presence and standing bands, and nothing secret', () => {
    const { social, world, clock } = setup();
    const a = join(world, 'Wren');
    join(world, 'Quill');
    ok(social.createAlliance(a, 'Night Watch', 'NW'));
    clock.now += 5 * 60_000 + 500;
    const rows = ok(social.players(a));
    expect(rows.length).toBe(2);
    const wren = rows.find((r) => r.name === 'wren');
    expect(wren?.tag).toBe('NW');
    expect(wren?.ships).toBeGreaterThan(0);
    expect(wren?.minutesAgo).toBe(5);
    expect(wren?.standing.verdance).toBe('neutral');
    expect(rows.find((r) => r.name === 'quill')?.tag).toBeNull();
    const text = JSON.stringify(rows);
    expect(text).not.toMatch(/token|hash|salt|@|password/i);
    expect(text).not.toContain(a);
  });
});

/* ------------------------------------------------------------ alliances */

describe('alliances', () => {
  it('run the whole lifecycle with roles enforced', () => {
    const { social, world } = setup();
    const f = join(world, 'Founder');
    const o = join(world, 'Officer');
    const m = join(world, 'Member');
    const x = join(world, 'Outsider');

    expect(status(social.createAlliance(f, 'ab', 'NW'))).toBe(400);
    expect(status(social.createAlliance(f, 'Night Watch', 'nw'))).toBe(400);
    expect(status(social.createAlliance(f, 'Night Watch', 'NWATCH'))).toBe(400);
    const made = ok(social.createAlliance(f, 'Night Watch', 'NW'));
    expect(made.role).toBe('founder');
    expect(status(social.createAlliance(f, 'Other', 'OT'))).toBe(409);
    expect(status(social.createAlliance(x, 'night watch', 'XX'))).toBe(409);
    expect(status(social.createAlliance(x, 'Different', 'NW'))).toBe(409);

    // Members cannot invite; officers and the founder can.
    ok(social.invite(f, 'officer'));
    expect(status(social.invite(f, 'officer'))).toBe(409);
    expect(status(social.invite(f, 'nobody'))).toBe(404);
    expect(status(social.invite(x, 'member'))).toBe(404);
    expect(ok(social.alliance(o)).invites.map((i) => i.tag)).toEqual(['NW']);
    expect(status(social.accept(o, 99))).toBe(404);
    expect(ok(social.accept(o, made.id)).role).toBe('member');
    expect(status(social.invite(o, 'member'))).toBe(403);
    ok(social.setRole(f, 'officer', 'officer'));
    expect(status(social.setRole(o, 'member', 'officer'))).toBe(403);
    ok(social.invite(o, 'member'));
    ok(social.accept(m, made.id));
    expect(status(social.invite(f, 'member'))).toBe(409);
    ok(social.invite(f, 'outsider'));
    ok(social.decline(x, made.id));
    expect(ok(social.alliance(x)).invites).toEqual([]);
    expect(ok(social.alliance(x)).alliance).toBeNull();

    const view = ok(social.alliance(f)).alliance;
    expect(view?.members.map((r) => `${r.name}:${r.role}`)).toEqual(['founder:founder', 'officer:officer', 'member:member']);
    expect(ok(social.alliance(m)).alliance?.pending).toEqual([]);

    // Kick rules: officers kick members only; nobody kicks the founder; the founder cannot leave while others remain.
    expect(status(social.kick(m, 'officer'))).toBe(403);
    expect(status(social.kick(o, 'founder'))).toBe(403);
    expect(status(social.kick(o, 'officer'))).toBe(400);
    expect(status(social.leave(f))).toBe(409);
    ok(social.kick(o, 'member'));
    expect(ok(social.alliance(m)).alliance).toBeNull();
    ok(social.setRole(f, 'officer', 'founder'));
    expect(ok(social.alliance(f)).alliance?.role).toBe('officer');
    expect(ok(social.leave(f)).dissolved).toBe(false);
    expect(ok(social.leave(o)).dissolved).toBe(true);
    expect(ok(social.alliance(o)).alliance).toBeNull();
    expect(social.alliancesAdmin()).toEqual([]);
    // The name is free again.
    ok(social.createAlliance(x, 'Night Watch', 'NW'));
  });

  it('hold at most 50 members and the alliance chat is members only', () => {
    const { social, world } = setup();
    const f = join(world, 'Founder');
    const made = ok(social.createAlliance(f, 'Big Tent', 'BIG'));
    const tokens: string[] = [];
    for (let i = 1; i < ALLIANCE_MAX_MEMBERS; i += 1) {
      const t = join(world, `mem${i}`);
      ok(social.invite(f, `mem${i}`));
      ok(social.accept(t, made.id));
      tokens.push(t);
    }
    expect(ok(social.alliance(f)).alliance?.members.length).toBe(ALLIANCE_MAX_MEMBERS);
    join(world, 'late');
    expect(status(social.invite(f, 'late'))).toBe(409);
    const stranger = join(world, 'stranger');
    ok(social.post(f, `alliance:${made.id}`, 'inside'));
    expect(status(social.post(stranger, `alliance:${made.id}`, 'outside'))).toBe(404);
    expect(status(social.read(stranger, `alliance:${made.id}`, 0))).toBe(404);
    expect(ok(social.read(tokens[0] ?? '', `alliance:${made.id}`, 0)).messages.map((m) => m.text)).toEqual(['inside']);
  }, 30_000); // fifty sign-ups, each a scrypt

  it('treasury: donations and payouts conserve credits across players', () => {
    const { social, world, store } = setup();
    const f = join(world, 'Founder');
    const m = join(world, 'Member');
    const made = ok(social.createAlliance(f, 'Ledger Club', 'LC'));
    ok(social.invite(f, 'member'));
    ok(social.accept(m, made.id));
    const fBefore = stateOf(world, f).credits;
    const mBefore = stateOf(world, m).credits;

    expect(ok(social.donate(f, 1000)).treasury).toBe(1000);
    expect(ok(social.donate(m, 500)).treasury).toBe(1500);
    expect(status(social.donate(m, 0))).toBe(400);
    expect(status(social.donate(m, 1.5))).toBe(400);
    // More than the member holds: refused and rolled back whole.
    expect(status(social.donate(m, 10_000_000))).toBe(400);
    expect(ok(social.alliance(m)).alliance?.treasury).toBe(1500);
    expect(stateOf(world, m).credits).toBe(mBefore - 500);
    expect(social.conservation().ok).toBe(true);

    expect(status(social.payout(m, 'founder', 100))).toBe(403);
    expect(status(social.payout(f, 'member', 2000))).toBe(400);
    expect(status(social.payout(f, 'stranger', 10))).toBe(404);
    const paid = ok(social.payout(f, 'member', 1200));
    expect(paid.treasury).toBe(300);
    expect(stateOf(world, m).credits).toBe(mBefore - 500 + 1200);
    expect(stateOf(world, f).credits).toBe(fBefore - 1000);
    expect(ledgerBalanced(stateOf(world, f)) && ledgerBalanced(stateOf(world, m))).toBe(true);

    // Sum of every transfer entry across campaigns + treasuries = 0.
    let transfers = 0;
    for (const a of store.allAccounts()) {
      for (const e of world.peek(a.id)?.ledger ?? []) if (e.account === 'transfer') transfers += e.delta;
    }
    const treasuries = store.allAlliances().reduce((t, a) => t + a.treasury, 0);
    expect(transfers - treasuries).toBe(0);
    const check = social.conservation();
    expect(check.ok).toBe(true);
    expect(check.lines).toEqual([{ kind: 'credits', campaigns: 300, held: 300 }]);

    // Dissolving returns the treasury to the last member.
    ok(social.leave(m));
    expect(ok(social.leave(f)).dissolved).toBe(true);
    expect(stateOf(world, f).credits).toBe(fBefore - 1000 + 300);
    expect(social.conservation()).toEqual({ ok: true, lines: [{ kind: 'credits', campaigns: 0, held: 0 }] });
  });
});

/* --------------------------------------------------------------- market */

describe('alliance help', () => {
  it('shortens an ally timer once per helper, never your own, and closes when done', () => {
    const { social, world, clock } = setup();
    const a = join(world, 'Builder');
    const b = join(world, 'Helper');
    const c = join(world, 'Outsider');
    ok(social.createAlliance(a, 'Yard Hands', 'YARD'));
    ok(social.invite(a, 'helper'));
    ok(social.accept(b, ok(social.alliance(a)).alliance!.id));

    const up = world.command(a, { type: 'upgrade_station', moduleKey: 'warehouse' });
    expect(up.ok).toBe(true);
    const job = stateOf(world, a).jobs.find((j) => j.kind === 'station_upgrade')!;
    expect(job).toBeTruthy();
    expect(status(social.askHelp(a, 999_999))).toBe(404);
    expect(status(social.askHelp(c, job.id))).toBe(403);
    const req = ok(social.askHelp(a, job.id));
    expect(req.what).toContain('Warehouse');
    expect(status(social.askHelp(a, job.id))).toBe(409);
    expect(ok(social.alliance(b)).alliance!.help.map((h) => h.id)).toEqual([req.id]);

    expect(status(social.giveHelp(a, req.id))).toBe(400);
    expect(status(social.giveHelp(c, req.id))).toBe(403);
    const before = stateOf(world, a).jobs.find((j) => j.id === job.id)!.dueAt;
    ok(social.giveHelp(b, req.id));
    const after = stateOf(world, a).jobs.find((j) => j.id === job.id)!.dueAt;
    expect(after).toBeLessThan(before);
    expect(before - after).toBeGreaterThanOrEqual(60);
    expect(status(social.giveHelp(b, req.id))).toBe(409);
    expect(ok(social.alliance(b)).alliance!.help[0]).toMatchObject({ helps: 1, max: HELP_MAX, helped: true, mine: false });
    expect(ok(social.helpAll(b)).count).toBe(0);

    // Once the job is done the request closes on its own.
    clock.now += 24 * 3600_000;
    expect(ok(social.alliance(a)).alliance!.help).toEqual([]);
  });

  it('is never accepted from a client', () => {
    expect(sanitizeCommand({ type: 'help_speedup', jobId: 1, pct: 100, minSeconds: 999999 })).toBeNull();
  });
});

describe('weekly alliance goal', () => {
  it('counts ore delivered since each member was first seen this week, and resets the next week', () => {
    const { social, world, store, clock } = setup();
    const a = join(world, 'Leader');
    const b = join(world, 'Hauler');
    const deliver = (token: string, accountId: number, units: number): void => {
      const s = stateOf(world, token);
      s.ledger.push({ seq: s.nextLedgerSeq++, at: s.time, account: 'alloy', delta: units, reason: 'unload:1' });
      s.stock.alloy += units;
      store.saveState(accountId, s);
    };
    // Ore delivered before the alliance first saw a member is the start line, not progress.
    deliver(a, 1, 900);
    ok(social.createAlliance(a, 'Ore Club', 'ORE'));
    ok(social.invite(a, 'hauler'));
    const allianceId = ok(social.alliance(a)).alliance!.id;
    ok(social.accept(b, allianceId));
    const w0 = ok(social.alliance(a)).alliance!.week;
    expect(w0.total).toBe(0);
    expect(w0.tiers).toEqual(WEEK_TIERS);
    expect(w0.endsIn).toBeGreaterThan(0);
    expect(w0.endsIn).toBeLessThanOrEqual(7 * 86_400_000);

    deliver(a, 1, 3000);
    deliver(b, 2, 2500);
    const w1 = ok(social.alliance(b)).alliance!.week;
    expect(w1.total).toBe(5500);
    expect(w1.contributions).toEqual([
      { name: 'leader', units: 3000 },
      { name: 'hauler', units: 2500 },
    ]);
    expect(deliveredUnits(stateOf(world, a))).toBe(3900);

    clock.now += 7 * 86_400_000;
    expect(ok(social.alliance(a)).alliance!.week.total).toBe(0);
  });
});

describe('buy orders and prices', () => {
  it('escrow credits, fill from sellers less the fee, refund on cancel, and conserve everything', () => {
    const { social, world } = setup();
    const buyer = join(world, 'Bidder');
    const seller = join(world, 'Filler');
    const b0 = stateOf(world, buyer);
    const s0 = stateOf(world, seller);

    expect(status(social.createOrder(buyer, 'credits', undefined, 10, 1))).toBe(400);
    expect(status(social.createOrder(buyer, 'alloy', undefined, 0, 5))).toBe(400);
    expect(status(social.createOrder(buyer, 'alloy', undefined, 10, 0))).toBe(400);
    expect(status(social.createOrder(buyer, 'alloy', undefined, 10, 1_000_000))).toBe(400);

    const order = ok(social.createOrder(buyer, 'alloy', undefined, 50, 7));
    expect(stateOf(world, buyer).credits).toBe(b0.credits - 350);
    expect(social.conservation().ok).toBe(true);
    expect(ok(social.orders(seller, 'alloy', undefined)).orders.map((o) => o.id)).toEqual([order.id]);
    expect(ok(social.orders(buyer, undefined, undefined)).mine.length).toBe(1);

    expect(status(social.fill(buyer, order.id, 5))).toBe(400);
    expect(status(social.fill(seller, order.id, 51))).toBe(400);
    expect(status(social.fill(seller, 999, 1))).toBe(404);
    const part = ok(social.fill(seller, order.id, 20));
    const fee = Math.floor((140 * MARKET_FEE_PCT) / 100);
    expect(part.fee).toBe(fee);
    expect(part.earned).toBe(140 - fee);
    expect(part.order.remaining).toBe(30);
    expect(stateOf(world, seller).stock.alloy).toBe(s0.stock.alloy - 20);
    expect(stateOf(world, seller).credits).toBe(s0.credits + 140 - fee);
    expect(stateOf(world, buyer).stock.alloy).toBe(b0.stock.alloy + 20);
    expect(social.conservation().ok).toBe(true);

    expect(status(social.cancelOrder(seller, order.id))).toBe(404);
    ok(social.cancelOrder(buyer, order.id));
    expect(stateOf(world, buyer).credits).toBe(b0.credits - 140);
    expect(status(social.cancelOrder(buyer, order.id))).toBe(409);
    expect(status(social.fill(seller, order.id, 1))).toBe(404);
    expect(social.conservation().ok).toBe(true);
  });

  it('cap open orders, expire with a refund, and report best ask, best bid, last trade and daily history', () => {
    const { social, world, clock } = setup();
    const buyer = join(world, 'Bidder');
    const seller = join(world, 'Filler');
    const b0 = stateOf(world, buyer);
    for (let i = 0; i < ORDERS_PER_ACCOUNT; i += 1) ok(social.createOrder(buyer, 'silicate', undefined, 1, 2 + i));
    expect(status(social.createOrder(buyer, 'silicate', undefined, 1, 2))).toBe(409);
    ok(social.createListing(seller, 'silicate', undefined, 10, 9));
    ok(social.fill(seller, ok(social.orders(seller, 'silicate', undefined)).orders[0]!.id, 1));
    const p = ok(social.prices(buyer, 'silicate', undefined));
    expect(p.bestAsk).toBe(9);
    expect(p.bestBid).toBe(2 + ORDERS_PER_ACCOUNT - 2);
    expect(p.last).toBe(2 + ORDERS_PER_ACCOUNT - 1);
    expect(p.days.length).toBe(1);
    expect(p.days[0]?.volume).toBe(1);
    expect(status(social.prices(buyer, 'credits', undefined))).toBe(400);

    clock.now += 73 * 3600_000;
    ok(social.orders(buyer, undefined, undefined));
    expect(ok(social.orders(buyer, undefined, undefined)).mine).toEqual([]);
    const spent = 2 + ORDERS_PER_ACCOUNT - 1;
    // Syncing three days later also collects login calendar rewards.
    const after = stateOf(world, buyer);
    const login = after.ledger.filter((e) => e.account === 'credits' && e.reason.startsWith('login:') && e.seq >= b0.nextLedgerSeq).reduce((t, e) => t + e.delta, 0);
    expect(after.credits - login).toBe(b0.credits - spent);
    expect(social.conservation().ok).toBe(true);
  });
});

describe('market', () => {
  it('escrows on listing, pays the seller less the fee, and conserves everything', () => {
    const { social, world } = setup();
    const seller = join(world, 'Seller');
    const buyer = join(world, 'Buyer');
    const s0 = stateOf(world, seller);
    const b0 = stateOf(world, buyer);

    // Only goods: never credits, never hulls, never unknown modules.
    expect(status(social.createListing(seller, 'credits', undefined, 10, 1))).toBe(400);
    expect(status(social.createListing(seller, 'hull', HULLS[0]?.id, 1, 1))).toBe(400);
    expect(status(social.createListing(seller, 'module', 'nope', 1, 1))).toBe(400);
    expect(status(social.createListing(seller, 'alloy', 'MOD-ENG-1', 1, 1))).toBe(400);
    expect(status(social.createListing(seller, 'alloy', undefined, 0, 1))).toBe(400);
    expect(status(social.createListing(seller, 'alloy', undefined, 10, 0))).toBe(400);
    expect(status(social.createListing(seller, 'alloy', undefined, 10_000, 1))).toBe(400);

    const listing = ok(social.createListing(seller, 'alloy', undefined, 100, 6));
    expect(stateOf(world, seller).stock.alloy).toBe(s0.stock.alloy - 100);
    const mod = ok(social.createListing(seller, 'module', 'MOD-ENG-1', 1, 400));
    expect(stateOf(world, seller).inventory['MOD-ENG-1']).toBeUndefined();
    expect(social.conservation().ok).toBe(true);

    const board = ok(social.listings(buyer, undefined, undefined));
    expect(board.listings.map((l) => l.id)).toEqual([listing.id, mod.id]);
    expect(board.mine).toEqual([]);
    expect(ok(social.listings(seller, 'alloy', undefined)).mine.length).toBe(2);
    expect(ok(social.listings(buyer, 'module', 'MOD-ENG-1')).listings.map((l) => l.id)).toEqual([mod.id]);

    expect(status(social.buy(seller, listing.id, 10))).toBe(400);
    expect(status(social.buy(buyer, listing.id, 101))).toBe(400);
    expect(status(social.buy(buyer, 999, 1))).toBe(404);
    const partial = ok(social.buy(buyer, listing.id, 30));
    expect(partial.paid).toBe(180);
    expect(partial.fee).toBe(Math.floor((180 * MARKET_FEE_PCT) / 100));
    expect(partial.listing.remaining).toBe(70);
    expect(stateOf(world, buyer).credits).toBe(b0.credits - 180);
    expect(stateOf(world, buyer).stock.alloy).toBe(b0.stock.alloy + 30);
    expect(stateOf(world, seller).credits).toBe(s0.credits + 180 - partial.fee);
    expect(social.feeSink()).toBe(partial.fee);
    expect(social.conservation().ok).toBe(true);

    const rest = ok(social.buy(buyer, listing.id, 70));
    expect(rest.listing.status).toBe('sold');
    expect(status(social.buy(buyer, listing.id, 1))).toBe(404);
    const modBuy = ok(social.buy(buyer, mod.id, 1));
    expect(modBuy.fee).toBe(20);
    expect(stateOf(world, buyer).inventory['MOD-ENG-1']).toBe(2);
    expect(social.feeSink()).toBe(partial.fee + rest.fee + 20);

    const check = social.conservation();
    expect(check.ok).toBe(true);
    // Credits: the only thing the shared world still holds is the destroyed fee.
    expect(check.lines.find((l) => l.kind === 'credits')).toEqual({ kind: 'credits', campaigns: social.feeSink(), held: social.feeSink() });
    expect(ledgerBalanced(stateOf(world, buyer)) && ledgerBalanced(stateOf(world, seller))).toBe(true);
    // The destroyed fee is the only change in total credits.
    const total = stateOf(world, buyer).credits + stateOf(world, seller).credits;
    expect(total).toBe(b0.credits + s0.credits - social.feeSink());
  });

  it('rolls a purchase back whole when the goods will not fit', () => {
    const { social, world, store } = setup();
    const seller = join(world, 'Seller');
    const buyer = join(world, 'Buyer');
    const listing = ok(social.createListing(seller, 'alloy', undefined, 50, 2));
    // Fill the buyer's warehouse to the brim with a direct server transfer.
    const b = stateOf(world, buyer);
    ok(world.transfer(2, { type: 'transfer_in', kind: 'alloy', amount: storageCap(b) - b.stock.alloy - 10 }));
    const before = stateOf(world, buyer);
    const sellerBefore = stateOf(world, seller);
    const r = social.buy(buyer, listing.id, 20);
    expect(status(r)).toBe(400);
    const after = stateOf(world, buyer);
    expect(after.credits).toBe(before.credits);
    expect(after.stock.alloy).toBe(before.stock.alloy);
    expect(after.ledger.length).toBe(before.ledger.length);
    expect(stateOf(world, seller).credits).toBe(sellerBefore.credits);
    expect(store.listingsOpen().find((l) => l.id === listing.id)?.remaining).toBe(50);
    expect(social.feeSink()).toBe(0);
    ok(social.buy(buyer, listing.id, 10));
    expect(stateOf(world, buyer).stock.alloy).toBe(storageCap(after));
  });

  it('cancels back to the seller, expires after 72 hours, and caps open listings', () => {
    const { social, world, clock } = setup();
    const seller = join(world, 'Seller');
    const other = join(world, 'Other');
    const s0 = stateOf(world, seller);
    const a = ok(social.createListing(seller, 'silicate', undefined, 30, 5));
    const b = ok(social.createListing(seller, 'volatile', undefined, 20, 5));
    expect(status(social.cancel(other, a.id))).toBe(404);
    expect(ok(social.cancel(seller, a.id)).status).toBe('cancelled');
    expect(status(social.cancel(seller, a.id))).toBe(409);
    expect(stateOf(world, seller).stock.silicate).toBe(s0.stock.silicate);
    expect(ok(social.listings(other, undefined, undefined)).listings.map((l) => l.id)).toEqual([b.id]);

    // Past expiry the listing is hidden and the escrow comes home on the next sweep.
    clock.now += LISTING_HOURS * 3600_000 + 1;
    const settled = stateOf(world, seller).stock.volatile;
    expect(ok(social.listings(other, undefined, undefined)).listings).toEqual([]);
    expect(stateOf(world, seller).stock.volatile).toBe(settled + 20);
    expect(ok(social.listings(seller, undefined, undefined)).mine).toEqual([]);
    expect(status(social.buy(other, b.id, 1))).toBe(404);
    const settledCheck = social.conservation();
    expect(settledCheck.ok).toBe(true);
    expect(settledCheck.lines.every((l) => l.campaigns === 0 && l.held === 0)).toBe(true);

    // At most 20 open listings per account.
    for (let i = 0; i < LISTINGS_PER_ACCOUNT; i += 1) ok(social.createListing(seller, 'alloy', undefined, 1, 1), `listing ${i}`);
    expect(status(social.createListing(seller, 'alloy', undefined, 1, 1))).toBe(409);
    expect(ok(social.listings(seller, undefined, undefined)).mine.length).toBe(LISTINGS_PER_ACCOUNT);
    expect(stateOf(world, seller).stock.alloy).toBe(s0.stock.alloy - LISTINGS_PER_ACCOUNT);
    expect(social.conservation().ok).toBe(true);
    expect(ledgerBalanced(stateOf(world, seller))).toBe(true);
  });
});
