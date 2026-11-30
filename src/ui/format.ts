import type { Cost } from '../content/types';
import type { DamageType, GameState, RangeBand, RefinedId, ResourceId } from '../sim/types';
import { RESOURCES } from '../sim/types';

/** Escape text for insertion into HTML templates. */
export function esc(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function num(value: number): string {
  return value.toLocaleString('en-US');
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Campaign clock: logical seconds rendered as a day and a time of day. */
export function clock(time: number): string {
  const day = Math.floor(time / 86_400) + 1;
  const rest = time % 86_400;
  const h = Math.floor(rest / 3600);
  const m = Math.floor((rest % 3600) / 60);
  const s = rest % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `Day ${day} · ${pad(h)}:${pad(m)}:${pad(s)}`;
}

export const RESOURCE_NAME: Record<ResourceId, string> = {
  alloy: 'Alloy',
  silicate: 'Silicate',
  volatile: 'Volatile',
};

/** Cost rendered as chips; lines the player cannot currently meet are marked. */
export const REFINED_NAME: Record<RefinedId, string> = {
  plating: 'Plating',
  ceramic: 'Ceramic',
  reagent: 'Reagent',
};

export const DAMAGE_NAME: Record<DamageType, string> = {
  kinetic: 'Kinetic',
  energy: 'Energy',
  explosive: 'Explosive',
};

export const RANGE_NAME: Record<RangeBand, string> = {
  long: 'long range',
  medium: 'medium range',
  close: 'close range',
};

export function costChips(state: GameState, cost: Cost): string {
  const chips: string[] = [];
  if (cost.credits) {
    const short = cost.credits > state.credits;
    chips.push(`<span class="chip${short ? ' short' : ''}">${num(cost.credits)} cr</span>`);
  }
  for (const r of RESOURCES) {
    const amount = cost[r];
    if (!amount) continue;
    const short = amount > state.stock[r];
    chips.push(
      `<span class="chip${short ? ' short' : ''}">${num(amount)} ${RESOURCE_NAME[r].toLowerCase()}</span>`,
    );
  }
  return chips.length ? chips.join('') : '<span class="chip">No cost</span>';
}

export function bar(fraction: number, tone = ''): string {
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
  return `<span class="bar ${tone}"><i style="width:${pct}%"></i></span>`;
}

export function pips(level: number, max: number): string {
  let out = '<span class="pips" aria-hidden="true">';
  for (let i = 1; i <= max; i += 1) out += `<i class="${i <= level ? 'on' : ''}"></i>`;
  return `${out}</span>`;
}

export const HULL_RARITY_LABEL: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  ultra: 'Ultra',
};

/** Coloured rarity tag for a hull. */
export function rarityTag(rarity: string): string {
  return `<span class="rar rar-${rarity}">${HULL_RARITY_LABEL[rarity] ?? rarity}</span>`;
}

/**
 * One line naming what a disabled button is short of, with a button to the
 * place that fixes it, so a red chip is never the only explanation.
 */
export function shortLine(state: GameState, cost: Cost, extra: { parts?: number; refined?: Partial<Record<string, number>> } = {}): string {
  const out: string[] = [];
  let go = '';
  if (cost.credits && cost.credits > state.credits) {
    out.push(`${num(cost.credits - state.credits)} credits`);
    go ||= `<button class="link" data-act="goto" data-v="station:market">Sell at the Market</button>`;
  }
  for (const r of RESOURCES) {
    const amount = cost[r];
    if (amount && amount > state.stock[r]) {
      out.push(`${num(amount - state.stock[r])} ${RESOURCE_NAME[r].toLowerCase()}`);
      go ||= `<button class="link" data-act="goto" data-v="station:market">Buy at the Market</button>`;
    }
  }
  for (const [k, amount] of Object.entries(extra.refined ?? {})) {
    const have = (state.refined as Record<string, number>)[k] ?? 0;
    if (amount && amount > have) {
      out.push(`${num(amount - have)} ${(REFINED_NAME as Record<string, string>)[k]?.toLowerCase() ?? k}`);
      go ||= `<button class="link" data-act="goto" data-v="station:production">Refine at Production</button>`;
    }
  }
  if (extra.parts && extra.parts > state.parts) {
    out.push(`${num(extra.parts - state.parts)} hull components`);
    go = `<button class="link" data-act="goto" data-v="station:production">Make components</button>`;
  }
  return out.length ? `<p class="fine reason">Short of ${out.join(', ')}. ${go}</p>` : '';
}
