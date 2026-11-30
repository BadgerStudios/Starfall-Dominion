/**
 * The one-tap answer to "what do I do about this objective?": which ship, and
 * which order. Used by the Next plaque and the contract screen, so accepting a
 * contract is never a dead end: there is always a button that does the next
 * step, or a plain line saying what is already happening.
 */
import { MISSION_BY_ID, NODE_BY_ID, STATION_MODULE_BY_KEY } from '../content';
import type { MissionDef, Objective } from '../content/types';
import { holdUsed, hostileAt, nodeYieldResource, shipStats } from '../sim/rules';
import type { Command, GameState, ShipInstance } from '../sim/types';
import { currentObjective } from './panels';

export interface ObjectivePlan {
  /** Button label, or null when the step is already in hand. */
  label: string | null;
  /** One line on what happens, or what is already happening. */
  note: string;
  /** The orders the button sends. Empty with a `screen` means open that screen instead. */
  commands: Command[];
  /** Ship the button acts on: selected after the order so the player sees it. */
  ship?: number;
  screen?: string;
}

const free = (s: ShipInstance): boolean => s.job.kind === 'idle' && !s.run;
const nodeName = (id: string): string => NODE_BY_ID[id]?.name ?? id;

/** The best free ship for a job: highest of one stat, docked ships first on a tie. */
function best(state: GameState, stat: 'scan' | 'firepower' | 'mining' | 'speed', exclude?: (s: ShipInstance) => boolean): ShipInstance | undefined {
  return state.ships
    .filter((s) => free(s) && !(exclude?.(s) ?? false))
    .sort((a, b) => shipStats(b)[stat] - shipStats(a)[stat] || Number(b.node === state.station.node) - Number(a.node === state.station.node))[0];
}

function onTheWay(state: GameState, node: string): ShipInstance | undefined {
  return state.ships.find((s) => s.job.kind === 'travelling' && s.job.to === node);
}

export function objectivePlan(state: GameState, mission: MissionDef): ObjectivePlan | null {
  const index = currentObjective(state, mission);
  const obj: Objective | undefined = mission.objectives[index];
  if (!obj) return null;
  switch (obj.kind) {
    case 'travel': {
      const going = onTheWay(state, obj.node);
      if (going) return { label: null, note: `${going.name} is on the way to ${nodeName(obj.node)}.`, commands: [] };
      // Keep miners mining when another ship can make the trip.
      const ship = best(state, 'speed', (s) => shipStats(s).mining > 0 && state.ships.some((o) => free(o) && shipStats(o).mining === 0)) ?? best(state, 'speed');
      if (!ship) return { label: null, note: 'Every ship is busy. Free one (Stop) to make the trip.', commands: [] };
      return { label: `Send ${ship.name}`, note: `${ship.name} flies to ${nodeName(obj.node)}.`, commands: [{ type: 'order_travel', shipId: ship.id, to: obj.node }], ship: ship.id };
    }
    case 'survey': {
      // Derelict archives need a Survey Lab at Tallow before any ship can read them.
      if (NODE_BY_ID[obj.node]?.kind === 'derelict' && (state.station.modules['surveylab']?.level ?? 0) < 1) {
        const building = (state.station.modules['surveylab']?.upgradingJob ?? null) !== null;
        return building
          ? { label: null, note: 'The Survey Lab is under construction; the survey can start when it completes.', commands: [] }
          : { label: 'Build Survey Lab', note: 'A derelict archive needs a Survey Lab at Tallow first.', commands: [], screen: 'station' };
      }
      const surveying = state.ships.find((s) => s.job.kind === 'surveying' && s.job.node === obj.node);
      if (surveying) return { label: null, note: `${surveying.name} is surveying ${nodeName(obj.node)}.`, commands: [] };
      const there = state.ships.filter((s) => free(s) && s.node === obj.node && shipStats(s).scan > 0).sort((a, b) => shipStats(b).scan - shipStats(a).scan)[0];
      if (there) return { label: `Survey with ${there.name}`, note: `${there.name} reads ${nodeName(obj.node)}.`, commands: [{ type: 'order_survey', shipId: there.id }], ship: there.id };
      const going = onTheWay(state, obj.node);
      if (going) return { label: null, note: `${going.name} is on the way; survey when it arrives.`, commands: [] };
      const ship = best(state, 'scan');
      if (!ship || shipStats(ship).scan <= 0) return { label: null, note: 'No free ship carries a scanner. Free your surveyor or fit a sensor.', commands: [] };
      return { label: `Send ${ship.name}`, note: `${ship.name} flies to ${nodeName(obj.node)}; survey on arrival.`, commands: [{ type: 'order_travel', shipId: ship.id, to: obj.node }], ship: ship.id };
    }
    case 'deliver': {
      const running = state.ships.filter((s) => s.run).length;
      const carrying = state.ships.filter((s) => (s.hold[obj.resource] ?? 0) > 0 && s.node !== state.station.node && s.job.kind === 'idle')[0];
      if (carrying) return { label: `Bring ${carrying.name} home`, note: `Unload its ${obj.resource} at Tallow.`, commands: [{ type: 'order_travel', shipId: carrying.id, to: state.station.node }], ship: carrying.id };
      const miner = best(state, 'mining');
      const site = Object.keys(state.nodes).find((id) => state.nodes[id]?.discovered && nodeYieldResource(state, id) === obj.resource && !state.hostiles[id] && id !== state.station.node);
      if (miner && shipStats(miner).mining > 0 && site) {
        return { label: `Mine with ${miner.name}`, note: `A mining run at ${nodeName(site)}: it unloads at Tallow on its own.`, commands: [{ type: 'set_run', shipId: miner.id, node: site }], ship: miner.id };
      }
      if (running) return { label: null, note: `${running} ${running === 1 ? 'ship is' : 'ships are'} on mining runs; deliveries count as they unload.`, commands: [] };
      if (!site) return { label: null, note: `No charted site yields ${obj.resource} yet. Survey more of the Shelf.`, commands: [] };
      return { label: null, note: 'No free miner. Stop one, or build a prospector at the Shipyard.', commands: [] };
    }
    case 'engage': {
      const force = hostileAt(state, obj.node);
      const there = state.ships.filter((s) => free(s) && s.node === obj.node && shipStats(s).firepower > 0).sort((a, b) => shipStats(b).firepower - shipStats(a).firepower)[0];
      if (there && force) return { label: `Attack with ${there.name}`, note: `Strength ${force.strength} on station.`, commands: [{ type: 'order_engage', shipId: there.id }], ship: there.id };
      const going = onTheWay(state, obj.node);
      if (going) return { label: null, note: `${going.name} is on the way.`, commands: [] };
      const ship = best(state, 'firepower');
      if (!ship || shipStats(ship).firepower <= 0) return { label: null, note: 'No free armed ship. Fit a weapon at Refit or build an escort.', commands: [] };
      return { label: `Send ${ship.name}`, note: `${ship.name} (firepower ${shipStats(ship).firepower}) flies to ${nodeName(obj.node)}.`, commands: [{ type: 'order_travel', shipId: ship.id, to: obj.node }], ship: ship.id };
    }
    case 'station': {
      const mod = STATION_MODULE_BY_KEY[obj.moduleKey];
      return { label: 'Open Station', note: `${mod?.name ?? obj.moduleKey} to level ${obj.level}.`, commands: [], screen: 'station' };
    }
    case 'decide':
      return null;
  }
  return null;
}

/** Ships with something in the hold, for the "unload" nudge. */
export const anyLoaded = (state: GameState): boolean => state.ships.some((s) => holdUsed(s) > 0);

export const missionById = (id: string): MissionDef | undefined => MISSION_BY_ID[id];
