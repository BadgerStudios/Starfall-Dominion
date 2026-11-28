import { describe, expect, it } from 'vitest';
import { fabricateParts } from './helpers';
import { HULL_BY_ID, MISSION_BY_ID } from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import type { GameState, ShipInstance, SimEvent } from '../src/sim/types';

/**
 * Plays the chapter through with public commands only, asserting that every
 * mission can actually be finished from a supported state and that no
 * objective can softlock. Time is driven by simulated advance, not by a real
 * playthrough, so this proves reachability rather than measuring pacing.
 */

const STEP = 60;

function settle(state: GameState, seconds = 6000): SimEvent[] {
  const events: SimEvent[] = [];
  const end = state.time + seconds;
  while (state.time < end) {
    events.push(...advance(state, Math.min(end, state.time + STEP)));
  }
  return events;
}

/** Advance until the ship is idle again, or give up after a bounded wait. */
function waitForIdle(state: GameState, ship: ShipInstance, limit = 40_000): void {
  const deadline = state.time + limit;
  while (ship.job.kind !== 'idle' && state.time < deadline) {
    advance(state, state.time + STEP);
  }
  expect(ship.job.kind, `${ship.name} never went idle`).toBe('idle');
}

function expectAccepted(events: SimEvent[]): void {
  const rejected = events.find((e) => e.type === 'rejected');
  expect(rejected, rejected && 'message' in rejected ? rejected.message : undefined).toBeUndefined();
}

function mine(state: GameState, ship: ShipInstance, node: string, resource: 'alloy' | 'volatile' | 'silicate', target: number): void {
  let guard = 0;
  while ((state.stock[resource] ?? 0) < target) {
    if (++guard > 40) throw new Error(`mining loop for ${resource} did not converge`);

    if (ship.node !== node) {
      expectAccepted(dispatch(state, { type: 'order_travel', shipId: ship.id, to: node }));
      waitForIdle(state, ship);
    }
    expectAccepted(dispatch(state, { type: 'assign_mining', shipId: ship.id, node }));
    waitForIdle(state, ship, 60_000);
    expectAccepted(dispatch(state, { type: 'order_travel', shipId: ship.id, to: 'tallow' }));
    waitForIdle(state, ship);
    expectAccepted(dispatch(state, { type: 'unload', shipId: ship.id }));
  }
}

describe('chapter one is completable', () => {
  it('finishes M-01 Cold Inventory', () => {
    const state = createGame(42);
    const tern = state.ships[0];
    if (!tern) throw new Error('no surveyor');

    expect(state.missions['M-01']?.phase).toBe('available');
    expectAccepted(dispatch(state, { type: 'accept_mission', missionId: 'M-01' }));

    // The Hollows is a derelict: it cannot be read without a Survey Lab, so
    // the mission forces the first station investment.
    expectAccepted(dispatch(state, { type: 'order_travel', shipId: tern.id, to: 'hollows' }));
    waitForIdle(state, tern);

    const blocked = dispatch(state, { type: 'order_survey', shipId: tern.id });
    expect(blocked.some((e) => e.type === 'rejected' && e.code === 'need_lab')).toBe(true);

    expectAccepted(dispatch(state, { type: 'upgrade_station', moduleKey: 'surveylab' }));
    settle(state, 1200);
    expect(state.station.modules['surveylab']?.level).toBe(1);

    expectAccepted(dispatch(state, { type: 'order_survey', shipId: tern.id }));
    waitForIdle(state, tern);
    expect(state.nodes['hollows']?.surveyed).toBe(true);

    expectAccepted(dispatch(state, { type: 'order_travel', shipId: tern.id, to: 'tallow' }));
    waitForIdle(state, tern);

    expect(state.missions['M-01']?.phase).toBe('objectives_complete');
    expectAccepted(dispatch(state, { type: 'claim_mission', missionId: 'M-01' }));
    expect(state.missions['M-01']?.phase).toBe('completed');

    // Rewards opened the two mining sites and flagged the story beat.
    expect(state.nodes['ladder']?.discovered).toBe(true);
    expect(state.nodes['cinder']?.discovered).toBe(true);
    expect(state.flags).toContain('ledger_seen');
    expect(state.reputation.verdance).toBeGreaterThan(0);
  });

  it('objectives resolve in order, so the return leg cannot self-complete', () => {
    const state = createGame(8);
    dispatch(state, { type: 'accept_mission', missionId: 'M-01' });
    // Every ship starts docked at Tallow, which is the third objective's
    // destination. It must not be credited before the first two.
    expect(state.missions['M-01']?.progress[2] ?? 0).toBe(0);
    expect(state.missions['M-01']?.phase).toBe('active');
  });

  it('finishes M-02 Short Ballast by delivering volatiles', () => {
    const state = createGame(13);
    const mattock = state.ships[1];
    if (!mattock) throw new Error('no prospector');

    expectAccepted(dispatch(state, { type: 'accept_mission', missionId: 'M-02' }));
    mine(state, mattock, 'vlow', 'volatile', 150 + 60);

    expect(state.missions['M-02']?.phase).toBe('objectives_complete');
    expectAccepted(dispatch(state, { type: 'claim_mission', missionId: 'M-02' }));
    expect(state.inventory['MOD-CRG-2']).toBe(1);
  });

  it('finishes M-04 The Needle Answers, including the engagement', () => {
    const state = createGame(77);
    const tern = state.ships[0];
    const mattock = state.ships[1];
    if (!tern || !mattock) throw new Error('missing starting fleet');

    // Complete M-01 first, which is M-04's prerequisite. Every step is checked:
    // an unguarded rejection here once hid a free, instant Survey Lab.
    expectAccepted(dispatch(state, { type: 'accept_mission', missionId: 'M-01' }));
    expectAccepted(dispatch(state, { type: 'upgrade_station', moduleKey: 'surveylab' }));
    expect(state.station.modules['surveylab']?.level).toBe(0);
    settle(state, 1200);
    expect(state.station.modules['surveylab']?.level).toBe(1);
    expectAccepted(dispatch(state, { type: 'order_travel', shipId: tern.id, to: 'hollows' }));
    waitForIdle(state, tern);
    expectAccepted(dispatch(state, { type: 'order_survey', shipId: tern.id }));
    waitForIdle(state, tern);
    expectAccepted(dispatch(state, { type: 'order_travel', shipId: tern.id, to: 'tallow' }));
    waitForIdle(state, tern);
    expectAccepted(dispatch(state, { type: 'claim_mission', missionId: 'M-01' }));

    // M-04 also needs a level 2 Fusion Plant, which needs volatiles, and in
    // practice a level 2 Shipyard to field anything that can win the fight.
    mine(state, mattock, 'vlow', 'volatile', 500);
    mine(state, mattock, 'cinder', 'alloy', 900);
    expectAccepted(dispatch(state, { type: 'upgrade_station', moduleKey: 'reactor' }));
    settle(state, 1500);
    expect(state.station.modules['reactor']?.level).toBe(2);

    expect(state.missions['M-04']?.phase).toBe('available');
    expectAccepted(dispatch(state, { type: 'accept_mission', missionId: 'M-04' }));
    expect(state.nodes['needle']?.discovered).toBe(true);

    // Convert surplus ore into credits on Tallow's standing order to fund the
    // shipyard and the warship.
    expectAccepted(dispatch(state, { type: 'sell', resource: 'alloy', amount: 300 }));
    // Silicate only comes from the Ladder Belt, which M-01 put on the chart.
    mine(state, mattock, 'ladder', 'silicate', 200);
    expectAccepted(dispatch(state, { type: 'upgrade_station', moduleKey: 'shipyard' }));
    settle(state, 1500);
    expect(state.station.modules['shipyard']?.level).toBe(2);

    // Build and arm a warship. The surveyor cannot win this fight.
    mine(state, mattock, 'cinder', 'alloy', 400);
    fabricateParts(state, HULL_BY_ID['HULL-HALBERD']?.parts ?? 0);
    expectAccepted(dispatch(state, { type: 'build_ship', hullId: 'HULL-HALBERD' }));
    settle(state, 1200);
    const halberd = state.ships.find((s) => s.hull === 'HULL-HALBERD');
    if (!halberd) throw new Error('corvette was not commissioned');

    expectAccepted(dispatch(state, { type: 'order_travel', shipId: halberd.id, to: 'needle' }));
    waitForIdle(state, halberd);
    expect(state.missions['M-04']?.progress[0]).toBe(1);

    // Engage until the picket breaks, repairing between attempts.
    let attempts = 0;
    while (!state.flags.includes('cleared:needle')) {
      if (++attempts > 12) throw new Error('engagement never resolved in favour of the player');
      expectAccepted(dispatch(state, { type: 'order_engage', shipId: halberd.id }));
      waitForIdle(state, halberd);
      if (!state.flags.includes('cleared:needle')) {
        dispatch(state, { type: 'order_travel', shipId: halberd.id, to: 'tallow' });
        waitForIdle(state, halberd);
        dispatch(state, { type: 'repair_ship', shipId: halberd.id });
        dispatch(state, { type: 'order_travel', shipId: halberd.id, to: 'needle' });
        waitForIdle(state, halberd);
      }
    }
    expect(state.missions['M-04']?.progress[1]).toBe(1);

    expectAccepted(dispatch(state, { type: 'order_survey', shipId: halberd.id }));
    waitForIdle(state, halberd);

    expect(state.missions['M-04']?.phase).toBe('objectives_complete');
    expectAccepted(dispatch(state, { type: 'claim_mission', missionId: 'M-04' }));

    expect(state.flags).toContain('chapter_1_complete');
    expect(state.flags).toContain('hull:HULL-SABLE');
    expect(state.nodes['quietus']?.discovered).toBe(true);
  });

  it('gates M-04 behind its station prerequisites', () => {
    const state = createGame(21);
    // M-01 is its mission prerequisite; force it complete without the station work.
    const m1 = state.missions['M-01'];
    if (m1) m1.phase = 'completed';
    advance(state, 60);
    expect(state.missions['M-04']?.phase).toBe('locked');

    const station = state.station.modules;
    const reactor = station['reactor'];
    const lab = station['surveylab'];
    if (reactor) reactor.level = 2;
    if (lab) lab.level = 1;
    advance(state, 120);
    expect(state.missions['M-04']?.phase).toBe('available');
  });

  it('refuses a survey while hostiles hold the site', () => {
    const state = createGame(31);
    const tern = state.ships[0];
    const needle = state.nodes['needle'];
    const lab = state.station.modules['surveylab'];
    if (!tern || !needle || !lab) throw new Error('fixture missing');
    needle.discovered = true;
    lab.level = 1;
    tern.node = 'needle';

    const events = dispatch(state, { type: 'order_survey', shipId: tern.id });
    expect(events.some((e) => e.type === 'rejected' && e.code === 'hostiles_present')).toBe(true);
    expect(needle.surveyed).toBe(false);
  });

  it('credits an objective the world already satisfies, so order cannot strand a mission', () => {
    const state = createGame(32);
    const refinery = state.station.modules['refinery'];
    const m1 = state.missions['M-01'];
    if (!refinery || !m1) throw new Error('fixture missing');
    // Refinery is already at level 2 before M-03's delivery objective is met.
    refinery.level = 2;
    m1.phase = 'completed';
    advance(state, 60);
    expectAccepted(dispatch(state, { type: 'accept_mission', missionId: 'M-03' }));

    const mattock = state.ships[1];
    if (!mattock) throw new Error('no prospector');
    mattock.hold.alloy = 200;
    expectAccepted(dispatch(state, { type: 'unload', shipId: mattock.id }));
    mattock.hold.alloy = 200;
    expectAccepted(dispatch(state, { type: 'unload', shipId: mattock.id }));

    // Delivery done; the already-built refinery must be credited immediately.
    expect(state.missions['M-03']?.phase).toBe('objectives_complete');
  });

  it('always leaves a recovery path after a lost engagement', () => {
    // The softlock this guards against: a player with an empty treasury and a
    // damaged warship. Extraction plus the standing order must always be able
    // to pay for repairs, no matter how broke they are.
    const state = createGame(5);
    const mattock = state.ships[1];
    if (!mattock) throw new Error('no prospector');

    // Strip the treasury to nothing.
    dispatch(state, { type: 'sell', resource: 'alloy', amount: state.stock.alloy });
    const broke: typeof state = state;
    broke.credits = 0;
    broke.stock.alloy = 0;
    broke.stock.silicate = 0;
    broke.stock.volatile = 0;
    broke.ledger.length = 0;
    broke.ledger.push({ seq: 0, at: 0, account: 'credits', delta: 0, reason: 'reset' });

    expect(state.credits).toBe(0);

    // One extraction round trip must restore a usable balance.
    mine(state, mattock, 'vlow', 'volatile', 100);
    dispatch(state, { type: 'sell', resource: 'volatile', amount: state.stock.volatile });
    expect(state.credits).toBeGreaterThan(0);
  });

  it('declares a plausible chapter-one estimate', () => {
    const total = Object.values(MISSION_BY_ID)
      .filter((m) => m.chapter === 1)
      .reduce((sum, m) => sum + m.estimateMinutes, 0);
    expect(total).toBeGreaterThanOrEqual(30);
    expect(total).toBeLessThanOrEqual(90);
  });
});
