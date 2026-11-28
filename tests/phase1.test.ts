import { describe, expect, it } from 'vitest';
import { ACTIVITIES, HULLS, HULL_BY_ID, NODES, PARTS_RECIPE, REFINE_INPUT, REFINE_OUTPUT, RESEARCH_COST, WRECKS } from '../src/content';
import { advance, createGame, dispatch, migrate } from '../src/sim/engine';
import { LEDGER_ACCOUNTS, balanceOf } from '../src/sim/ledger';
import { hashState } from '../src/sim/hash';
import { rollInt } from '../src/sim/rng';
import { droneYield, partsCost, partsIncoming, partsSeconds, refineSeconds, repairCost, researchPool, shipStats } from '../src/sim/rules';
import type { Command, GameState, ResourceId } from '../src/sim/types';
import { FORMATIONS } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';

function balanced(state: GameState): void {
  for (const account of LEDGER_ACCOUNTS) {
    const sum = state.ledger.filter((e) => e.account === account).reduce((a, e) => a + e.delta, 0);
    const held = balanceOf(state, account);
    expect(sum, account).toBe(held);
    expect(held, account).toBeGreaterThanOrEqual(0);
  }
}

describe('crafting chain', () => {
  it('refines raw stock on a timer, through the ledger', () => {
    const state = createGame();
    const before = state.stock.alloy;
    const started = dispatch(state, { type: 'refine', resource: 'alloy', batches: 20 })[0];
    expect(started?.type).toBe('refine_started');
    expect(before - state.stock.alloy).toBe(20 * REFINE_INPUT);
    expect(state.refined.plating).toBe(0);
    // A level 1 refinery runs one line at a time.
    expect(dispatch(state, { type: 'refine', resource: 'silicate', batches: 1 })[0]).toMatchObject({ type: 'rejected', code: 'busy' });
    advance(state, state.time + refineSeconds(state, 20) - 1);
    expect(state.refined.plating).toBe(0);
    advance(state, state.time + 1);
    expect(state.refined.plating).toBe(20);
    expect(REFINE_OUTPUT.alloy).toBe('plating');
    balanced(state);
  });

  it('refuses bad refinery orders', () => {
    const state = createGame();
    for (const batches of [0, -3, 1.5, 100000]) {
      expect(dispatch(state, { type: 'refine', resource: 'alloy', batches })[0]?.type).toBe('rejected');
    }
    expect(dispatch(state, { type: 'refine', resource: 'alloy', batches: 200 })[0]).toMatchObject({ type: 'rejected', code: 'cost' });
    balanced(state);
  });

  it('fabricates hull components from refined materials, never from raw stock', () => {
    const state = createGame();
    expect(dispatch(state, { type: 'craft_parts', count: 1 })[0]).toMatchObject({ type: 'rejected', code: 'cost' });
    // Refine enough of each material for two components, one run at a time.
    const need = partsCost(2);
    const runs: [ResourceId, number][] = [
      ['alloy', need.plating],
      ['silicate', need.ceramic],
      ['volatile', need.reagent],
    ];
    for (const [resource, batches] of runs) {
      expect(dispatch(state, { type: 'refine', resource, batches })[0]?.type).toBe('refine_started');
      advance(state, state.time + refineSeconds(state, batches));
    }
    expect(state.refined).toEqual(need);
    expect(dispatch(state, { type: 'craft_parts', count: 2 })[0]?.type).toBe('parts_started');
    expect(state.refined).toEqual({ plating: 0, ceramic: 0, reagent: 0 });
    expect(state.parts).toBe(0);
    expect(partsIncoming(state)).toBe(2);
    const events = advance(state, state.time + partsSeconds(state, 2));
    expect(events.some((e) => e.type === 'parts_crafted' && e.count === 2)).toBe(true);
    expect(state.parts).toBe(2);
    expect(PARTS_RECIPE.plating).toBeGreaterThan(0);
    for (const count of [0, 1.5, 100000]) {
      expect(dispatch(state, { type: 'craft_parts', count })[0]?.type).toBe('rejected');
    }
    balanced(state);
  });

  it('adds a line per facility level', () => {
    const state = createGame();
    state.station.modules['refinery']!.level = 2;
    expect(dispatch(state, { type: 'refine', resource: 'alloy', batches: 5 })[0]?.type).toBe('refine_started');
    expect(dispatch(state, { type: 'refine', resource: 'silicate', batches: 5 })[0]?.type).toBe('refine_started');
    expect(dispatch(state, { type: 'refine', resource: 'volatile', batches: 5 })[0]).toMatchObject({ type: 'rejected', code: 'busy' });
  });

  it('gates epic and legendary hulls on components', () => {
    for (const hull of HULLS.filter((h) => h.rarity === 'epic' || h.rarity === 'legendary')) {
      expect(hull.parts ?? 0).toBeGreaterThan(0);
    }
  });

  it('carries a 0.9 save forward with a balanced ledger', () => {
    const state = createGame();
    const old = JSON.parse(JSON.stringify(state)) as GameState;
    old.schema = 6;
    delete (old as { refined?: unknown }).refined;
    delete old.station.modules['fabricator'];
    old.parts = 7;
    for (const h of Object.values(old.hostiles)) delete h.doctrine;
    expect(migrate(old)).toBe(true);
    expect(old.parts).toBe(7);
    expect(old.station.modules['fabricator']?.level).toBe(1);
    expect(old.hostiles['needle']?.doctrine).toBe('raiders');
    balanced(old);
    expect(migrate({ ...old, schema: 3 })).toBe(false);
  });
});

describe('gathering drones', () => {
  it('needs a bay, then gathers on its own until the site is empty', () => {
    const state = createGame();
    const site = NODES.find((n) => n.deposit && !n.surveyable) ?? NODES.find((n) => n.deposit);
    expect(site).toBeDefined();
    if (!site) return;
    const live = state.nodes[site.id];
    if (!live) return;
    live.discovered = true;
    live.surveyed = true;
    expect(dispatch(state, { type: 'assign_drone', node: site.id })[0]?.type).toBe('rejected');

    const bay = state.station.modules['dronebay'];
    if (!bay) return;
    bay.level = 1;
    delete state.hostiles[site.id];
    expect(dispatch(state, { type: 'assign_drone', node: site.id })[0]?.type).toBe('drone_assigned');
    // One bay, one drone.
    expect(dispatch(state, { type: 'assign_drone', node: site.id })[0]?.type).toBe('rejected');

    const resource = RESOURCES.find((r) => (live.deposit[r] ?? 0) > 0);
    if (!resource) return;
    const stockBefore = state.stock[resource];
    advance(state, state.time + 600);
    expect(state.stock[resource]).toBeGreaterThan(stockBefore);
    expect(state.stock[resource] - stockBefore).toBeLessThanOrEqual(droneYield(state) * 10);

    // Strip the site: the drone comes home instead of working nothing.
    for (const r of RESOURCES) live.deposit[r] = 0;
    advance(state, state.time + 120);
    expect(state.drones.length).toBe(0);
    balanced(state);
  });
});

describe('blueprint research', () => {
  it('always yields a blueprint the player does not hold, and never a legendary or ultra', () => {
    const state = createGame();
    const lab = state.station.modules['surveylab'];
    if (!lab) return;
    lab.level = 1;
    const maker = 'Ketch Drive Works';
    const poolBefore = researchPool(state, maker);
    expect(poolBefore.length).toBeGreaterThan(0);
    expect(dispatch(state, { type: 'research_blueprint', manufacturer: maker })[0]?.type).toBe('rejected');

    state.research = RESEARCH_COST * 10;
    let runs = 0;
    while (researchPool(state, maker).length > 0) {
      const pool = researchPool(state, maker);
      const ev = dispatch(state, { type: 'research_blueprint', manufacturer: maker })[0];
      expect(ev?.type).toBe('blueprint_acquired');
      if (ev?.type !== 'blueprint_acquired') break;
      expect(pool).toContain(ev.hullId);
      const hull = HULL_BY_ID[ev.hullId];
      expect(hull?.rarity).not.toBe('legendary');
      expect(hull?.storeOnly).toBeFalsy();
      runs += 1;
    }
    expect(runs).toBe(poolBefore.length);
    expect(state.research).toBe(RESEARCH_COST * 10 - runs * RESEARCH_COST);
    expect(dispatch(state, { type: 'research_blueprint', manufacturer: maker })[0]?.type).toBe('rejected');
  });
});

describe('repair dock', () => {
  it('cuts repair cost by level', () => {
    const state = createGame();
    const ship = state.ships[0];
    if (!ship) return;
    ship.hp = Math.floor(shipStats(ship).maxHp / 2);
    const l1 = repairCost(ship, 1).credits ?? 0;
    const l3 = repairCost(ship, 3).credits ?? 0;
    expect(l3).toBeLessThan(l1);
    expect(l3).toBeGreaterThan(0);
  });
});

describe('shared combat', () => {
  it('spreads damage across ships standing with the lead', () => {
    const run = (withFriend: boolean): { lead: number; friend: number } => {
      const state = createGame();
      const lead = state.ships[0];
      const friend = state.ships[1];
      if (!lead || !friend) return { lead: 0, friend: 0 };
      lead.node = 'needle';
      friend.node = withFriend ? 'needle' : 'tallow';
      const friendMax = shipStats(friend).maxHp;
      dispatch(state, { type: 'order_engage', shipId: lead.id });
      advance(state, state.time + 12);
      return { lead: shipStats(lead).maxHp - lead.hp, friend: friendMax - friend.hp };
    };
    const alone = run(false);
    const together = run(true);
    expect(alone.friend).toBe(0);
    expect(together.friend).toBeGreaterThan(0);
    expect(together.lead).toBeLessThan(alone.lead);
  });
});

describe('twenty-hour soak', () => {
  it('survives random valid and invalid orders with a balanced ledger and no dead end', () => {
    const state = createGame(424242);
    let cursor = 0;
    const pick = (n: number): number => {
      const r = rollInt(99, cursor, 0, Math.max(0, n - 1));
      cursor = r.cursor;
      return r.value;
    };
    const nodes = NODES.map((n) => n.id);
    const modules = Object.keys(state.station.modules);
    const makers = [...new Set(HULLS.map((h) => h.manufacturer))];
    let accepted = 0;

    for (let t = 0; t < 20 * 3600; t += 45) {
      const ship = state.ships[pick(state.ships.length)];
      const node = nodes[pick(nodes.length)] ?? 'tallow';
      const options: Command[] = [
        { type: 'upgrade_station', moduleKey: modules[pick(modules.length)] ?? 'command' },
        { type: 'craft_parts', count: 1 + pick(3) },
        { type: 'refine', resource: RESOURCES[pick(RESOURCES.length)] ?? 'alloy', batches: 1 + pick(30) },
        { type: 'assign_drone', node },
        { type: 'recall_drone', node },
        { type: 'research_blueprint', manufacturer: makers[pick(makers.length)] ?? '' },
        { type: 'build_ship', hullId: HULLS[pick(HULLS.length)]?.id ?? '' },
        { type: 'restore_wreck', wreckId: WRECKS[pick(WRECKS.length)]?.id ?? '' },
        { type: 'sell', resource: RESOURCES[pick(RESOURCES.length)] ?? 'alloy', amount: 1 + pick(50) },
      ];
      if (ship) {
        options.push(
          { type: 'order_travel', shipId: ship.id, to: node },
          { type: 'order_travel', shipId: ship.id, to: 'tallow' },
          { type: 'order_survey', shipId: ship.id },
          { type: 'assign_mining', shipId: ship.id, node: ship.node },
          { type: 'order_engage', shipId: ship.id, formation: FORMATIONS[pick(FORMATIONS.length)] ?? 'line' },
          { type: 'unload', shipId: ship.id },
          { type: 'repair_ship', shipId: ship.id },
          { type: 'recover_wreck', shipId: ship.id, wreckId: WRECKS[pick(WRECKS.length)]?.id ?? '' },
        );
      }
      const cmd = options[pick(options.length)];
      if (cmd) {
        const events = dispatch(state, cmd);
        if (!events.some((e) => e.type === 'rejected')) accepted += 1;
      }
      advance(state, state.time + 45);
    }

    expect(accepted).toBeGreaterThan(30);
    balanced(state);
    expect(state.parts).toBeGreaterThanOrEqual(0);
    expect(state.research).toBeGreaterThanOrEqual(0);
    for (const ship of state.ships) expect(ship.hp).toBeGreaterThan(0);
    // No dead end: the player can still move a ship or raise money.
    const canAct = state.ships.some((s) => s.job.kind === 'idle') || state.jobs.length > 0;
    expect(canAct).toBe(true);
    expect(typeof hashState(state)).toBe('string');
  });
});

describe('delivery contracts', () => {
  it('count stock earned on side activities, so mined-out deposits cannot strand the story', () => {
    const state = createGame();
    const def = ACTIVITIES.find((a) => a.resource?.id === 'volatile' && a.tier === 1);
    const ship = state.ships[0];
    if (!def || !ship) throw new Error('fixture missing');
    // Every deposit on the Shelf is gone, and a contract wants volatile delivered.
    for (const node of Object.values(state.nodes)) node.deposit = {};
    const mission = state.missions['M-10'];
    if (!mission) throw new Error('M-10 missing');
    mission.phase = 'active';
    ship.hull = HULLS.find((h) => h.base[def.stat] >= def.min)?.id ?? ship.hull;
    ship.hp = 1;
    ship.node = def.node;
    state.nodes[def.node]!.discovered = true;
    state.activities[def.id] = { readyAt: 0, done: 0 };
    expect(dispatch(state, { type: 'start_activity', shipId: ship.id, activityId: def.id })[0]).toMatchObject({ type: 'activity_started' });
    advance(state, state.time + def.seconds);
    expect(mission.progress[0]).toBe(def.resource?.amount);
    balanced(state);
  });
});
