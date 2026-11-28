import { describe, expect, it } from 'vitest';
import { HULLS, HULL_BY_ID, NODES, PARTS_RECIPE, RESEARCH_COST, WRECKS } from '../src/content';
import { advance, createGame, dispatch } from '../src/sim/engine';
import { hashState } from '../src/sim/hash';
import { rollInt } from '../src/sim/rng';
import { droneYield, repairCost, researchPool, shipStats } from '../src/sim/rules';
import type { Command, GameState, LedgerAccount } from '../src/sim/types';
import { RESOURCES } from '../src/sim/types';

function balanced(state: GameState): void {
  const accounts: LedgerAccount[] = ['credits', ...RESOURCES];
  for (const account of accounts) {
    const sum = state.ledger.filter((e) => e.account === account).reduce((a, e) => a + e.delta, 0);
    const held = account === 'credits' ? state.credits : state.stock[account];
    expect(sum, account).toBe(held);
    expect(held, account).toBeGreaterThanOrEqual(0);
  }
}

describe('fabrication', () => {
  it('turns bulk stock into hull components through the ledger', () => {
    const state = createGame();
    const before = { ...state.stock };
    expect(dispatch(state, { type: 'craft_parts', count: 2 })[0]?.type).toBe('parts_crafted');
    expect(state.parts).toBe(2);
    expect(before.alloy - state.stock.alloy).toBe((PARTS_RECIPE['alloy'] ?? 0) * 2);
    expect(dispatch(state, { type: 'craft_parts', count: 100 })[0]?.type).toBe('rejected');
    expect(dispatch(state, { type: 'craft_parts', count: 0 })[0]?.type).toBe('rejected');
    expect(dispatch(state, { type: 'craft_parts', count: 1.5 })[0]?.type).toBe('rejected');
    balanced(state);
  });

  it('gates epic and legendary hulls on components', () => {
    for (const hull of HULLS.filter((h) => h.rarity === 'epic' || h.rarity === 'legendary')) {
      expect(hull.parts ?? 0).toBeGreaterThan(0);
    }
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
          { type: 'order_engage', shipId: ship.id },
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

    expect(accepted).toBeGreaterThan(50);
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
