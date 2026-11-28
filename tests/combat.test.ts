import { describe, expect, it } from 'vitest';
import { DOCTRINES, DOCTRINE_BY_ID, HULLS, HULL_BY_ID, MISSIONS, MODULES, STARTING_HOSTILES } from '../src/content';
import { sanitizeCommand } from '../server/world';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import {
  FORMATION_DEFS,
  bestFormation,
  combatMods,
  effectiveStrength,
  engagementStrength,
  fleetStrength,
  mitigationPct,
  projectEngagement,
  rangePct,
  roundIncoming,
  shipBattery,
  shipStats,
  typePct,
} from '../src/sim/rules';
import type { Formation, GameState, ShipInstance, SimEvent } from '../src/sim/types';
import { DAMAGE_TYPES, FORMATIONS, RANGE_BANDS } from '../src/sim/types';

/** A fresh campaign with the starting pair re-hulled and parked at a hostile site. */
function scene(hulls: string[], node: string, doctrine: string | undefined, strength: number): { state: GameState; ships: ShipInstance[] } {
  const state = createGame(7);
  const template = state.ships[0];
  if (!template) throw new Error('no starting ship');
  state.ships = hulls.map((hull, i) => {
    const ship: ShipInstance = { ...template, id: 100 + i, hull, name: `T${i}`, equip: {}, hold: {}, node, job: { kind: 'idle' } };
    ship.hp = shipStats(ship).maxHp;
    return ship;
  });
  state.hostiles = { [node]: { strength, name: 'Test force', full: strength, ...(doctrine ? { doctrine } : {}) } };
  return { state, ships: state.ships };
}

function fightOut(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < 200 && state.ships.some((s) => s.job.kind === 'engaged'); i += 1) {
    events.push(...advance(state, state.time + 10));
  }
  return events;
}

describe('content', () => {
  it('gives every hull and every weapon a battery', () => {
    for (const hull of HULLS) {
      expect(DAMAGE_TYPES, hull.id).toContain(hull.battery.damage);
      expect(RANGE_BANDS, hull.id).toContain(hull.battery.range);
    }
    for (const m of MODULES.filter((x) => x.slot === 'weapon')) expect(m.battery, m.id).toBeDefined();
    for (const m of MODULES.filter((x) => x.slot !== 'weapon')) expect(m.battery, m.id).toBeUndefined();
    // Every damage type can be fitted from the fabricator.
    for (const d of DAMAGE_TYPES) {
      expect(MODULES.some((m) => m.battery?.damage === d && m.source === 'fabricate'), d).toBe(true);
    }
  });

  it('gives every hostile force in the campaign a known doctrine', () => {
    const forces = [...Object.values(STARTING_HOSTILES), ...MISSIONS.flatMap((m) => m.spawns ?? [])];
    expect(forces.length).toBeGreaterThan(0);
    for (const f of forces) expect(DOCTRINE_BY_ID[f.doctrine ?? ''], f.name).toBeDefined();
    for (const d of DOCTRINES) expect(d.weak).not.toBe(d.resist);
  });
});

describe('range and damage type', () => {
  it('costs a quarter of effect per band off', () => {
    expect(rangePct('long', 'long')).toBe(100);
    expect(rangePct('long', 'medium')).toBe(75);
    expect(rangePct('long', 'close')).toBe(50);
    expect(rangePct('close', 'long')).toBe(50);
  });

  it('rewards the weak type and blunts the resisted one', () => {
    const raiders = DOCTRINE_BY_ID['raiders'] ?? null;
    expect(typePct('kinetic', raiders)).toBe(125);
    expect(typePct('energy', raiders)).toBe(75);
    expect(typePct('explosive', raiders)).toBe(100);
    expect(typePct('energy', null)).toBe(100);
  });

  it('scales each ship by its own guns', () => {
    const { ships } = scene(['HULL-SABLE'], 'needle', 'raiders', 500);
    const sable = ships[0] as ShipInstance;
    const raw = engagementStrength(sable);
    // Kinetic, long: full range and the weak type at standoff.
    expect(effectiveStrength(sable, 'long', DOCTRINE_BY_ID['raiders'] ?? null)).toBe(Math.floor((raw * 100 * 125) / 10000));
    expect(effectiveStrength(sable, 'close', null)).toBe(Math.floor(raw / 2));
  });

  it('lets a fitted weapon replace the hull battery', () => {
    const { ships } = scene(['HULL-HALBERD'], 'needle', undefined, 100);
    const ship = ships[0] as ShipInstance;
    expect(shipBattery(ship)).toEqual(HULL_BY_ID['HULL-HALBERD']?.battery);
    ship.equip.weapon = 'MOD-WPN-5';
    expect(shipBattery(ship)).toEqual({ damage: 'explosive', range: 'long' });
  });

  it('blunts kinetic fire with armour and beams with shields', () => {
    const { ships } = scene(['HULL-SABLE'], 'needle', undefined, 100);
    const ship = ships[0] as ShipInstance;
    expect(mitigationPct(ship, 'kinetic')).toBe(0);
    ship.equip.armor = 'MOD-ARM-2';
    ship.equip.shield = 'MOD-SHD-1';
    expect(mitigationPct(ship, 'kinetic')).toBe(14);
    expect(mitigationPct(ship, 'energy')).toBe(10);
    expect(mitigationPct(ship, 'explosive')).toBe(0);
    expect(mitigationPct(ship, null)).toBe(0);
  });
});

describe('formations', () => {
  it('changes how much hostile fire lands', () => {
    // Raiders want close range: holding them at long range halves their fire.
    const { state, ships } = scene(['HULL-SABLE'], 'needle', 'raiders', 600);
    const lead = ships[0] as ShipInstance;
    const incoming = (f: Formation): number => roundIncoming(600, 20, combatMods(state, lead, f));
    expect(incoming('standoff')).toBe(60);
    expect(incoming('line')).toBe(90);
    expect(incoming('wedge')).toBe(138);
  });

  it('leaves a force with no doctrine on the old numbers in line formation', () => {
    const { state, ships } = scene(['HULL-HALBERD'], 'needle', undefined, 300);
    const lead = ships[0] as ShipInstance;
    expect(fleetStrength(state, lead, 'line')).toBe(engagementStrength(lead));
    expect(roundIncoming(300, 20, combatMods(state, lead, 'line'))).toBe(60);
  });

  it('has escorts screen more in screen formation, and more again against ordnance', () => {
    const a = scene(['HULL-SABLE', 'HULL-HALBERD'], 'needle', 'gunline', 600);
    expect(combatMods(a.state, a.ships[0] as ShipInstance, 'line').guardPct).toBe(15);
    expect(combatMods(a.state, a.ships[0] as ShipInstance, 'screen').guardPct).toBe(20);
    expect(combatMods(a.state, a.ships[0] as ShipInstance, 'screen').leadSharePct).toBe(45);
    const b = scene(['HULL-SABLE', 'HULL-HALBERD'], 'needle', 'raiders', 600);
    expect(combatMods(b.state, b.ships[0] as ShipInstance, 'line').guardPct).toBe(22);
    expect(combatMods(b.state, b.ships[0] as ShipInstance, 'screen').guardPct).toBe(30);
  });

  it('makes the choice matter: one formation wins a fight another loses', () => {
    let decisive = 0;
    for (const doctrine of DOCTRINES) {
      for (const hull of ['HULL-HALBERD', 'HULL-SABLE', 'HULL-GLAIVE', 'HULL-EMBER']) {
        for (const strength of [300, 500, 700, 900, 1200]) {
          const { state, ships } = scene([hull], 'needle', doctrine.id, strength);
          const lead = ships[0] as ShipInstance;
          const wins = FORMATIONS.map((f) => projectEngagement(state, lead, strength, f).win);
          if (wins.includes(true) && wins.includes(false)) decisive += 1;
          const pick = bestFormation(state, lead, strength);
          if (wins.includes(true)) expect(projectEngagement(state, lead, strength, pick).win).toBe(true);
        }
      }
    }
    expect(decisive).toBeGreaterThan(5);
  });

  it('has no formation that is best against everything', () => {
    const picks = new Set<Formation>();
    for (const doctrine of DOCTRINES) {
      for (const hull of HULLS.filter((h) => h.base.firepower >= 100)) {
        for (const escort of [[], ['HULL-HALBERD', 'HULL-HALBERD']]) {
          const { state, ships } = scene([hull.id, ...escort], 'needle', doctrine.id, 800);
          picks.add(bestFormation(state, ships[0] as ShipInstance, 800));
        }
      }
    }
    expect([...picks].sort()).toEqual([...FORMATIONS].sort());
  });

  it('fights the engagement in the formation ordered', () => {
    const { state, ships } = scene(['HULL-SABLE', 'HULL-HALBERD'], 'needle', 'raiders', 400);
    const lead = ships[0] as ShipInstance;
    expect(dispatch(state, { type: 'order_engage', shipId: lead.id, formation: 'standoff' }).some((e) => e.type === 'rejected')).toBe(false);
    expect(lead.job).toMatchObject({ kind: 'engaged', formation: 'standoff' });
    const events = fightOut(state);
    const rounds = events.filter((e) => e.type === 'engagement_round');
    expect(rounds.length).toBeGreaterThan(0);
    for (const r of rounds) if (r.type === 'engagement_round') expect(r.band).toBe(FORMATION_DEFS.standoff.band);
    expect(events.some((e) => e.type === 'engagement_resolved' && e.won)).toBe(true);
    for (const s of state.ships) expect(s.hp).toBeGreaterThan(0);
  });

  it('defaults to line and refuses an unknown formation', () => {
    const { state, ships } = scene(['HULL-SABLE'], 'needle', 'raiders', 400);
    const lead = ships[0] as ShipInstance;
    expect(dispatch(state, { type: 'order_engage', shipId: lead.id, formation: 'circle' as Formation })[0]).toMatchObject({ type: 'rejected', code: 'bad_formation' });
    dispatch(state, { type: 'order_engage', shipId: lead.id });
    expect(lead.job).toMatchObject({ kind: 'engaged', formation: 'line' });
  });

  it('replays identically, and differently for a different formation', () => {
    const run = (f: Formation): string => {
      const { state, ships } = scene(['HULL-SABLE', 'HULL-HALBERD'], 'needle', 'gunline', 900);
      dispatch(state, { type: 'order_engage', shipId: (ships[0] as ShipInstance).id, formation: f });
      fightOut(state);
      return hashState(state);
    };
    expect(run('wedge')).toBe(run('wedge'));
    expect(run('wedge')).not.toBe(run('standoff'));
  });

  it('keeps every hull point an integer', () => {
    for (const f of FORMATIONS) {
      const { state, ships } = scene(['HULL-GLAIVE', 'HULL-HALBERD', 'HULL-CORVID'], 'needle', 'sentries', 1500);
      dispatch(state, { type: 'order_engage', shipId: (ships[0] as ShipInstance).id, formation: f });
      fightOut(state);
      for (const s of state.ships) expect(Number.isInteger(s.hp)).toBe(true);
      expect(Number.isInteger(state.hostiles['needle']?.strength ?? 0)).toBe(true);
    }
  });
});

describe('server whitelist', () => {
  it('passes a known formation and refuses anything else', () => {
    expect(sanitizeCommand({ type: 'order_engage', shipId: 1 })).toEqual({ type: 'order_engage', shipId: 1 });
    expect(sanitizeCommand({ type: 'order_engage', shipId: 1, formation: 'wedge', extra: 9 })).toEqual({ type: 'order_engage', shipId: 1, formation: 'wedge' });
    expect(sanitizeCommand({ type: 'order_engage', shipId: 1, formation: 'circle' })).toBeNull();
    expect(sanitizeCommand({ type: 'order_engage', shipId: 1, formation: 3 })).toBeNull();
  });

  it('passes a refinery order field by field', () => {
    expect(sanitizeCommand({ type: 'refine', resource: 'alloy', batches: 4, to: 'x' })).toEqual({ type: 'refine', resource: 'alloy', batches: 4 });
    expect(sanitizeCommand({ type: 'refine', resource: 'plating', batches: 4 })).toBeNull();
    expect(sanitizeCommand({ type: 'refine', resource: 'alloy', batches: '4' })).toBeNull();
  });
});
