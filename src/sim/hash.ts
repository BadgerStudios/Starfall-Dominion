import type { GameState } from './types';

/**
 * Stable state hash. Used by tests to prove that identical command streams
 * produce identical state, and by the eventual save format as a corruption
 * check. Iteration order is made explicit so the hash never depends on
 * JavaScript object key ordering.
 */

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function sortedEntries<T>(record: Record<string, T>): [string, T][] {
  return Object.keys(record)
    .sort()
    .map((k) => [k, record[k] as T]);
}

export function hashState(state: GameState): string {
  // `revision` is deliberately excluded. It counts dispatch/advance calls so
  // the UI knows when to re-read, which means ten small time steps bump it ten
  // times and one large step bumps it once. Including it would make identical
  // game states hash differently purely because of UI frame pacing.
  const parts: string[] = [
    `t:${state.time}`,
    `rng:${state.rngCursor}`,
    `cr:${state.credits}`,
    `stock:${sortedEntries(state.stock)
      .map(([k, v]) => `${k}=${v}`)
      .join(',')}`,
    `inv:${sortedEntries(state.inventory)
      .map(([k, v]) => `${k}=${v}`)
      .join(',')}`,
    `flags:${[...state.flags].sort().join(',')}`,
    `rep:${sortedEntries(state.reputation)
      .map(([k, v]) => `${k}=${v}`)
      .join(',')}`,
  ];

  parts.push(`store:${state.scrip}:${state.tokens}:${[...state.cosmetics].sort().join(',')}:${state.equipped.label ?? ''}:${state.equipped.frame ?? ''}:${[...state.offers].sort().join(',')}:${state.login.days}:${state.login.last}`);
  const lastReport = state.reports.at(-1);
  parts.push(`reports:${state.reports.length}:${lastReport ? `${lastReport.id}/${lastReport.won ? 'w' : 'l'}/${lastReport.dealt}/${lastReport.taken}` : ''}`);
  for (const ship of [...state.ships].sort((a, b) => a.id - b.id)) {
    const equip = sortedEntries(ship.equip as Record<string, string>)
      .map(([k, v]) => `${k}=${v}`)
      .join('|');
    const hold = sortedEntries(ship.hold as Record<string, number>)
      .map(([k, v]) => `${k}=${v}`)
      .join('|');
    const pt = (p: { x: number; y: number; z: number } | undefined): string => (p ? `@${p.x},${p.y},${p.z}` : '');
    const leg = ship.job.kind === 'travelling' ? `>${ship.job.to}${pt(ship.job.fromAt)}${pt(ship.job.toAt)}` : '';
    parts.push(
      `s${ship.id}:${ship.hull}:${ship.level}:${ship.xp}:${ship.hp}:${ship.node}${pt(ship.at)}:${ship.job.kind}${ship.job.kind === 'engaged' ? `/${ship.job.formation ?? 'line'}` : ''}${leg}:${equip}:${hold}${ship.run ? `:run=${ship.run.node}` : ''}${ship.queue?.length ? `:q=${ship.queue.map((w) => ('to' in w ? w.to : pt(w.at))).join('>')}` : ''}`,
    );
  }

  for (const [key, mod] of sortedEntries(state.station.modules)) {
    parts.push(`sm:${key}=${mod.level}`);
  }
  for (const [key, node] of sortedEntries(state.nodes)) {
    const dep = sortedEntries(node.deposit as Record<string, number>)
      .map(([k, v]) => `${k}=${v}`)
      .join('|');
    parts.push(`n:${key}=${node.discovered ? 1 : 0}${node.surveyed ? 1 : 0}:${dep}`);
  }
  for (const [key, mission] of sortedEntries(state.missions)) {
    const prog = sortedEntries(mission.progress as Record<string, number>)
      .map(([k, v]) => `${k}=${v}`)
      .join('|');
    parts.push(`m:${key}=${mission.phase}:${prog}`);
  }
  parts.push(
    `refined:${sortedEntries(state.refined)
      .map(([k, v]) => `${k}=${v}`)
      .join(',')}`,
  );
  for (const [key, force] of sortedEntries(state.hostiles)) {
    parts.push(`h:${key}=${force.strength}:${force.doctrine ?? ''}${force.incursion ? `:inc@${force.until ?? ''}` : ''}`);
  }
  parts.push(`parts:${state.parts}`, `research:${state.research}`, `drones:${state.drones.map((d) => d.node).sort().join(',')}`);
  for (const [key, site] of sortedEntries(state.reclamation ?? {})) {
    parts.push(`rc:${key}=${site.stage}:${site.job ?? ''}`);
  }
  for (const [key, status] of sortedEntries(state.wrecks)) {
    parts.push(`w:${key}=${status}`);
  }
  for (const [key, fleet] of sortedEntries(state.fleets ?? {})) {
    parts.push(`f:${key}=${fleet.name}:${fleet.flagship ?? ''}:${fleet.formation}:${fleet.ships.join(',')}`);
  }
  for (const ship of state.ships) {
    if (ship.tow) parts.push(`tow:${ship.id}=${ship.tow}`);
  }
  for (const job of [...state.jobs].sort((a, b) => a.id - b.id)) {
    parts.push(`j${job.id}:${job.kind}@${job.dueAt}:${job.refined ?? ''}:${job.count ?? ''}`);
  }

  return fnv1a(parts.join(';'));
}
