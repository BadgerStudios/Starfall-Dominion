import { describe, expect, it } from 'vitest';
import { HULL_BY_ID } from '../src/content';
import { fabricateParts } from './helpers';
import {
  ACTIVITIES,
  ACTIVITY_BY_ID,
  CHARACTER_BY_ID,
  CHOICES,
  MISSIONS,
  NODE_BY_ID,
  SCENE_BY_ID,
  SCENES,
} from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { shipStats, trustCount } from '../src/sim/rules';
import type { GameState, LedgerAccount, ShipInstance, SimEvent } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';

function ok(events: SimEvent[]): SimEvent[] {
  const rejected = events.find((e) => e.type === 'rejected');
  expect(rejected, rejected && 'message' in rejected ? rejected.message : undefined).toBeUndefined();
  return events;
}

function waitIdle(state: GameState, ship: ShipInstance, limit = 60_000): SimEvent[] {
  const events: SimEvent[] = [];
  const deadline = state.time + limit;
  while (ship.job.kind !== 'idle' && state.time < deadline) events.push(...advance(state, state.time + 30));
  expect(ship.job.kind).toBe('idle');
  return events;
}

function go(state: GameState, ship: ShipInstance, node: string): void {
  if (ship.node === node && ship.job.kind === 'idle') return;
  ok(dispatch(state, { type: 'order_travel', shipId: ship.id, to: node }));
  waitIdle(state, ship);
}

function balanced(state: GameState): void {
  const sum = (a: LedgerAccount): number =>
    state.ledger.filter((e) => e.account === a).reduce((t, e) => t + e.delta, 0);
  expect(sum('credits')).toBe(state.credits);
  for (const r of RESOURCES) expect(sum(r)).toBe(state.stock[r]);
}

/** A campaign fast-forwarded to the end of chapter one with a capable fleet. */
function afterChapterOne(seed: number): { state: GameState; tern: ShipInstance; sable: ShipInstance } {
  const state = createGame(seed);
  for (const id of ['M-01', 'M-02', 'M-03', 'M-04']) {
    const m = state.missions[id];
    if (m) m.phase = 'completed';
  }
  for (const [key, level] of Object.entries({ command: 3, reactor: 3, shipyard: 3, refinery: 3, warehouse: 4, surveylab: 2 })) {
    const mod = state.station.modules[key];
    if (mod) mod.level = level;
  }
  for (const node of Object.values(state.nodes)) node.discovered = true;
  state.flags.push('hull:HULL-SABLE', 'cleared:needle');
  delete state.hostiles['needle'];
  // Grant funds through a ledger-neutral fixture: tests below that check
  // conservation build their own state instead.
  state.credits += 200_000;
  state.ledger.push({ seq: state.nextLedgerSeq++, at: 0, account: 'credits', delta: 200_000, reason: 'fixture' });
  for (const r of RESOURCES) {
    state.stock[r] += 5000;
    state.ledger.push({ seq: state.nextLedgerSeq++, at: 0, account: r, delta: 5000, reason: 'fixture' });
  }
  advance(state, 10);
  fabricateParts(state, (HULL_BY_ID['HULL-SABLE']?.parts ?? 0) + (HULL_BY_ID['HULL-HALBERD']?.parts ?? 0));
  ok(dispatch(state, { type: 'build_ship', hullId: 'HULL-SABLE' }));
  ok(dispatch(state, { type: 'build_ship', hullId: 'HULL-HALBERD' }));
  advance(state, 2000);
  const tern = state.ships[0];
  const sable = state.ships.find((s) => s.hull === 'HULL-SABLE');
  if (!tern || !sable) throw new Error('fixture fleet missing');
  return { state, tern, sable };
}

function fightUntilClear(state: GameState, ships: ShipInstance[], node: string): void {
  const lead = ships[0];
  if (!lead) throw new Error('no ships');
  for (const s of ships) go(state, s, node);
  let attempts = 0;
  while (state.hostiles[node]) {
    if (++attempts > 40) throw new Error(`could not clear ${node}`);
    ok(dispatch(state, { type: 'order_engage', shipId: lead.id }));
    waitIdle(state, lead);
    if (state.hostiles[node] && lead.hp < shipStats(lead).maxHp / 2) {
      go(state, lead, 'tallow');
      ok(dispatch(state, { type: 'repair_ship', shipId: lead.id }));
      go(state, lead, node);
    }
  }
}

describe('activity catalogue', () => {
  it('contains exactly 500 activities with unique ids and names', () => {
    expect(ACTIVITIES.length).toBe(500);
    expect(new Set(ACTIVITIES.map((a) => a.id)).size).toBe(500);
    expect(new Set(ACTIVITIES.map((a) => a.name)).size).toBe(500);
  });

  it('places every activity at a real location with sane numbers', () => {
    for (const a of ACTIVITIES) {
      expect(NODE_BY_ID[a.node], `${a.id} at unknown node ${a.node}`).toBeDefined();
      expect(a.tier).toBeGreaterThanOrEqual(1);
      expect(a.tier).toBeLessThanOrEqual(5);
      expect(a.credits).toBeGreaterThan(0);
      expect(a.seconds).toBeGreaterThan(0);
      expect(a.blurb).not.toMatch(/\{/);
    }
  });

  it('starts with some discovered and reveals more through play', () => {
    const state = createGame(4);
    const start = Object.keys(state.activities).length;
    expect(start).toBeGreaterThanOrEqual(8);
    const tern = state.ships[0];
    if (!tern) throw new Error('no tern');
    go(state, tern, 'gap');
    ok(dispatch(state, { type: 'order_survey', shipId: tern.id }));
    waitIdle(state, tern);
    expect(Object.keys(state.activities).length).toBeGreaterThan(start + 5);
  });

  it('runs an activity end to end, pays through the ledger and sets a cooldown', () => {
    const state = createGame(6);
    const tern = state.ships[0];
    if (!tern) throw new Error('no tern');
    const id = Object.keys(state.activities).find((k) => {
      const a = ACTIVITY_BY_ID[k];
      return a && a.node === 'tallow' && shipStats(tern)[a.stat] >= a.min;
    });
    if (!id) throw new Error('no startable activity at Tallow');
    const before = state.credits;
    ok(dispatch(state, { type: 'start_activity', shipId: tern.id, activityId: id }));
    expect(tern.job.kind).toBe('activity');
    const events = waitIdle(state, tern);
    expect(events.some((e) => e.type === 'activity_complete')).toBe(true);
    expect(state.credits).toBeGreaterThan(before);
    expect(state.activities[id]?.done).toBe(1);

    const again = dispatch(state, { type: 'start_activity', shipId: tern.id, activityId: id });
    expect(again.some((e) => e.type === 'rejected' && e.code === 'cooldown')).toBe(true);
    advance(state, state.time + (ACTIVITY_BY_ID[id]?.cooldown ?? 0) + 1);
    ok(dispatch(state, { type: 'start_activity', shipId: tern.id, activityId: id }));
    balanced(state);
  });

  it('refuses a ship that does not meet the requirement', () => {
    const state = createGame(6);
    const tern = state.ships[0];
    if (!tern) throw new Error('no tern');
    const hard = ACTIVITIES.find((a) => a.node === 'tallow' && a.stat === 'firepower' && a.tier === 5);
    if (!hard) throw new Error('fixture activity missing');
    state.activities[hard.id] = { readyAt: 0, done: 0 };
    const events = dispatch(state, { type: 'start_activity', shipId: tern.id, activityId: hard.id });
    expect(events.some((e) => e.type === 'rejected' && e.code === 'stat')).toBe(true);
  });

  it('stays deterministic with activities in the stream', () => {
    const run = (step: number): string => {
      const state = createGame(55);
      const tern = state.ships[0];
      if (!tern) throw new Error('no tern');
      const ids = Object.keys(state.activities).filter((k) => {
        const a = ACTIVITY_BY_ID[k];
        return a && a.node === 'tallow' && shipStats(tern)[a.stat] >= a.min;
      });
      for (const id of ids.slice(0, 3)) {
        dispatch(state, { type: 'start_activity', shipId: tern.id, activityId: id });
        const end = state.time + 600;
        while (state.time < end) advance(state, Math.min(end, state.time + step));
      }
      return hashState(state);
    };
    expect(run(7)).toBe(run(600));
  });
});

describe('story content integrity', () => {
  it('gives every line a known speaker', () => {
    for (const scene of SCENES) {
      for (const line of scene.lines) {
        expect(CHARACTER_BY_ID[line.who], `${scene.id} speaker ${line.who}`).toBeDefined();
      }
    }
    for (const choice of CHOICES) {
      for (const option of choice.options) {
        for (const line of option.reply) expect(CHARACTER_BY_ID[line.who]).toBeDefined();
      }
    }
  });

  it('has a briefing and debrief scene for every contract', () => {
    for (const m of MISSIONS) {
      expect(SCENE_BY_ID[`${m.id}:brief`], `${m.id} briefing scene`).toBeDefined();
      expect(SCENE_BY_ID[`${m.id}:debrief`], `${m.id} debrief scene`).toBeDefined();
    }
  });

  it('poses every decision in the scene that immediately precedes its objective', () => {
    for (const m of MISSIONS) {
      m.objectives.forEach((obj, i) => {
        if (obj.kind !== 'decide') return;
        expect(i, `${m.id} cannot open on a decision`).toBeGreaterThan(0);
        const scene = SCENE_BY_ID[`${m.id}:obj${i - 1}`];
        expect(scene?.choiceId, `${m.id} decision ${obj.choiceId} has no posing scene`).toBe(obj.choiceId);
      });
    }
  });

  it('has an ending scene for every option of the final choice', () => {
    const ending = CHOICES.find((c) => c.id === 'c-ending');
    for (const option of ending?.options ?? []) {
      expect(SCENE_BY_ID[`ending:${option.id}`]).toBeDefined();
    }
  });
});

describe('chapters two and three are completable', () => {
  it('plays M-05 through M-13 to the release ending', () => {
    const { state, tern, sable } = afterChapterOne(91);
    const halberd = state.ships.find((s) => s.hull === 'HULL-HALBERD');
    if (!halberd) throw new Error('no corvette');

    // M-05 The Marker.
    expect(state.missions['M-05']?.phase).toBe('available');
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-05' }));
    const early = dispatch(state, { type: 'choose', choiceId: 'c-marker', optionId: 'honest' });
    expect(early.some((e) => e.type === 'rejected' && e.code === 'not_now')).toBe(true);
    go(state, tern, 'quietus');
    ok(dispatch(state, { type: 'order_survey', shipId: tern.id }));
    waitIdle(state, tern);
    ok(dispatch(state, { type: 'choose', choiceId: 'c-marker', optionId: 'honest' }));
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-05' }));

    // M-06 Chain of Custody.
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-06' }));
    go(state, tern, 'countinghouse');
    ok(dispatch(state, { type: 'choose', choiceId: 'c-custody', optionId: 'refuse' }));
    go(state, tern, 'tallow');
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-06' }));
    expect(trustCount(state)).toBe(2);

    // M-07 Deepwell: spawned sentries block the survey until cleared.
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-07' }));
    expect(state.hostiles['deepwell']?.strength).toBe(420);
    go(state, tern, 'deepwell');
    const blocked = dispatch(state, { type: 'order_survey', shipId: tern.id });
    expect(blocked.some((e) => e.type === 'rejected' && e.code === 'hostiles_present')).toBe(true);
    fightUntilClear(state, [sable, halberd], 'deepwell');
    ok(dispatch(state, { type: 'order_survey', shipId: tern.id }));
    waitIdle(state, tern);
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-07' }));

    // M-10 Power of Attorney: deliveries.
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-10' }));
    go(state, tern, 'tallow');
    for (let i = 0; i < 40 && state.missions['M-10']?.phase !== 'objectives_complete'; i += 1) {
      tern.hold.volatile = 30;
      tern.hold.alloy = 0;
      ok(dispatch(state, { type: 'unload', shipId: tern.id }));
    }
    for (let i = 0; i < 40 && state.missions['M-10']?.phase !== 'objectives_complete'; i += 1) {
      tern.hold.alloy = 30;
      ok(dispatch(state, { type: 'unload', shipId: tern.id }));
    }
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-10' }));

    // M-11 The First Shift.
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-11' }));
    go(state, tern, 'deepwell');
    ok(dispatch(state, { type: 'choose', choiceId: 'c-firstshift', optionId: 'truth' }));
    go(state, tern, 'tallow');
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-11' }));

    // M-12 The Blockade.
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-12' }));
    expect(state.hostiles['gap']?.strength).toBe(700);
    fightUntilClear(state, [sable, halberd], 'gap');
    expect(state.missions['M-12']?.phase).toBe('objectives_complete');
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-12' }));

    // M-13 Receipt in Full.
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-13' }));
    go(state, tern, 'quietus');
    ok(dispatch(state, { type: 'choose', choiceId: 'c-ending', optionId: 'release' }));
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-13' }));

    expect(state.flags).toContain('ending:release');
    expect(state.flags).toContain('chapter_3_complete');
    balanced(state);
  });

  it('credits a remote travel objective when a ship is already parked there', () => {
    const { state, tern } = afterChapterOne(94);
    for (const id of ['M-05', 'M-06', 'M-07', 'M-10']) {
      const m = state.missions[id];
      if (m) m.phase = 'completed';
    }
    go(state, tern, 'deepwell');
    advance(state, state.time + 10);
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-11' }));
    // No arrival will ever fire: the ship never left.
    expect(state.missions['M-11']?.progress[0]).toBe(1);
  });

  it('locks the release ending without the custodian\'s trust', () => {
    const { state, tern } = afterChapterOne(92);
    for (const id of ['M-05', 'M-06', 'M-07', 'M-10', 'M-11', 'M-12']) {
      const m = state.missions[id];
      if (m) m.phase = 'completed';
    }
    advance(state, state.time + 10);
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-13' }));
    go(state, tern, 'quietus');
    expect(trustCount(state)).toBe(0);
    const locked = dispatch(state, { type: 'choose', choiceId: 'c-ending', optionId: 'release' });
    expect(locked.some((e) => e.type === 'rejected' && e.code === 'locked')).toBe(true);
    ok(dispatch(state, { type: 'choose', choiceId: 'c-ending', optionId: 'settle' }));
    const twice = dispatch(state, { type: 'choose', choiceId: 'c-ending', optionId: 'seal' });
    expect(twice.some((e) => e.type === 'rejected')).toBe(true);
    expect(state.flags).toContain('ending:settle');
  });

  it('completes the chapter-two side contracts', () => {
    const { state, tern } = afterChapterOne(93);
    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-09' }));
    for (const node of ['gap', 'vlow', 'ladder', 'cinder']) {
      go(state, tern, node);
      ok(dispatch(state, { type: 'order_survey', shipId: tern.id }));
      waitIdle(state, tern);
    }
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-09' }));

    ok(dispatch(state, { type: 'accept_mission', missionId: 'M-08' }));
    go(state, tern, 'tallow');
    for (let i = 0; i < 30 && (state.missions['M-08']?.progress[0] ?? 0) < 500; i += 1) {
      tern.hold.silicate = 30;
      ok(dispatch(state, { type: 'unload', shipId: tern.id }));
    }
    go(state, tern, 'breakers');
    ok(dispatch(state, { type: 'claim_mission', missionId: 'M-08' }));
  });
});
