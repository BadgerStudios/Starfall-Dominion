import { STATION_MODULE_BY_KEY, WAREHOUSE_CAPACITY } from '../content/world';
import type { Cost } from '../content/types';
import type { GameState, LedgerAccount, ResourceId } from './types';
import { RESOURCES } from './types';

/**
 * Double-entry resource ledger.
 *
 * Central invariant, asserted by the test suite: for every account, the sum of
 * all signed ledger deltas equals the current balance. Nothing may change
 * credits or station stock except through `post`.
 *
 * Deliberate exclusion: resources sitting in a ship's hold are NOT ledger
 * accounts. They are in-transit goods that have not yet entered station
 * stock. Mining writes to the hold; only `unload` posts to the ledger. That
 * keeps the invariant exact rather than approximately true.
 */

function isRaw(account: LedgerAccount): account is ResourceId {
  return account === 'alloy' || account === 'silicate' || account === 'volatile';
}

/** Reason prefix shared by every transfer entry, on the real account and on `transfer`. */
export const TRANSFER_REASON = 'transfer_';

/**
 * The contra account's balance is the net of its own entries: units sent out
 * of this campaign count positive, units received negative. It has no field
 * in state because nothing is held - the goods sit in the shared world. It
 * is the one account that may legitimately be negative.
 */
export function transferBalance(state: GameState): number {
  let sum = 0;
  for (const e of state.ledger) if (e.account === 'transfer') sum += e.delta;
  return sum;
}

export function balanceOf(state: GameState, account: LedgerAccount): number {
  if (account === 'credits') return state.credits;
  if (account === 'parts') return state.parts;
  if (account === 'transfer') return transferBalance(state);
  if (account === 'scrip') return state.scrip;
  if (account === 'token') return state.tokens;
  return isRaw(account) ? state.stock[account] : state.refined[account];
}

/** Every account the ledger keeps, in a fixed order. */
export const LEDGER_ACCOUNTS: readonly LedgerAccount[] = [
  'credits',
  'alloy',
  'silicate',
  'volatile',
  'plating',
  'ceramic',
  'reagent',
  'parts',
  'transfer',
  'scrip',
  'token',
] as const;

/**
 * True when every account's ledger entries sum exactly to the balance held,
 * and every transfer is double-entered: the `transfer` account's entries
 * (module transfers aside, since modules are counted in inventory and not on
 * the ledger) must be the exact mirror of the transfer-reason entries on the
 * real accounts.
 */
export function ledgerBalanced(state: GameState): boolean {
  const sums = new Map<LedgerAccount, number>();
  let real = 0;
  let mirror = 0;
  for (const e of state.ledger) {
    sums.set(e.account, (sums.get(e.account) ?? 0) + e.delta);
    if (!e.reason.startsWith(TRANSFER_REASON)) continue;
    if (e.account !== 'transfer') real += e.delta;
    else if (!e.reason.includes(':module:')) mirror += e.delta;
  }
  if (real + mirror !== 0) return false;
  return LEDGER_ACCOUNTS.every((a) => {
    if (a === 'transfer') return true;
    const held = balanceOf(state, a);
    return (sums.get(a) ?? 0) === held && held >= 0;
  });
}

/** Storage ceiling per industrial resource, from warehouse level. */
export function storageCap(state: GameState): number {
  const level = state.station.modules['warehouse']?.level ?? 0;
  const cap = WAREHOUSE_CAPACITY[level];
  return cap ?? WAREHOUSE_CAPACITY[WAREHOUSE_CAPACITY.length - 1] ?? 0;
}

function write(state: GameState, account: LedgerAccount, delta: number, reason: string): void {
  if (!Number.isInteger(delta)) {
    throw new Error(`ledger: non-integer delta ${delta} for ${account} (${reason})`);
  }
  if (delta === 0) return;
  if (account === 'credits') state.credits += delta;
  else if (account === 'parts') state.parts += delta;
  else if (account === 'scrip') state.scrip += delta;
  else if (account === 'token') state.tokens += delta;
  else if (isRaw(account)) state.stock[account] += delta;
  else if (account !== 'transfer') state.refined[account] += delta;
  // `transfer` holds nothing: the entry itself is the record.
  state.ledger.push({ seq: state.nextLedgerSeq, at: state.time, account, delta, reason });
  state.nextLedgerSeq += 1;
}

/**
 * Post a signed change. Credits to the player are positive, debits negative.
 * Returns the amount actually applied, which can be smaller than requested
 * when a deposit exceeds the warehouse ceiling - the shortfall is written as
 * a separate `overflow_lost` entry so the ledger still balances exactly.
 * The `transfer` contra account may go negative and is never capped.
 */
export function post(
  state: GameState,
  account: LedgerAccount,
  delta: number,
  reason: string,
): number {
  if (account === 'transfer') {
    if (!reason.startsWith(TRANSFER_REASON)) throw new Error(`ledger: ${reason} is not a transfer`);
    write(state, account, delta, reason);
    return delta;
  }
  if (delta < 0) {
    const available = balanceOf(state, account);
    if (available + delta < 0) {
      throw new Error(
        `ledger: ${reason} would overdraw ${account} (${available} available, ${-delta} required)`,
      );
    }
    write(state, account, delta, reason);
    return delta;
  }

  write(state, account, delta, reason);

  // Only raw stock is held in the warehouse bays. Refined materials and hull
  // components are racked at the refinery and fabricator and have no ceiling.
  if (isRaw(account)) {
    const cap = storageCap(state);
    const over = state.stock[account] - cap;
    if (over > 0) {
      write(state, account, -over, 'overflow_lost');
      return delta - over;
    }
  }
  return delta;
}

/** True when every line of a cost can be paid from current balances. */
export function canAfford(state: GameState, cost: Cost): boolean {
  if ((cost.credits ?? 0) > state.credits) return false;
  for (const r of RESOURCES) {
    if ((cost[r] ?? 0) > state.stock[r]) return false;
  }
  return true;
}

/** Which lines of a cost cannot currently be met, for the UI to explain. */
export function shortfall(state: GameState, cost: Cost): Partial<Record<LedgerAccount, number>> {
  const out: Partial<Record<LedgerAccount, number>> = {};
  const credits = (cost.credits ?? 0) - state.credits;
  if (credits > 0) out.credits = credits;
  for (const r of RESOURCES) {
    const need = (cost[r] ?? 0) - state.stock[r];
    if (need > 0) out[r] = need;
  }
  return out;
}

/** Debit a full cost atomically. Throws rather than partially spending. */
export function spend(state: GameState, cost: Cost, reason: string): void {
  if (!canAfford(state, cost)) {
    throw new Error(`ledger: cannot afford ${reason}`);
  }
  if (cost.credits) post(state, 'credits', -cost.credits, reason);
  for (const r of RESOURCES) {
    const amount = cost[r] ?? 0;
    if (amount) post(state, r, -amount, reason);
  }
}

/** Total station power supplied minus drawn, at current module levels. */
export function stationPower(state: GameState): { supply: number; draw: number; net: number } {
  let supply = 0;
  let draw = 0;
  for (const [key, mod] of Object.entries(state.station.modules)) {
    const def = STATION_MODULE_BY_KEY[key];
    if (!def || mod.level < 1) continue;
    const spec = def.levels[mod.level - 1];
    if (!spec) continue;
    if (spec.power < 0) supply += -spec.power;
    else draw += spec.power;
  }
  return { supply, draw, net: supply - draw };
}

/** Power the station would net at a hypothetical level for one module. */
export function stationPowerIf(
  state: GameState,
  moduleKey: string,
  level: number,
): { supply: number; draw: number; net: number } {
  let supply = 0;
  let draw = 0;
  for (const [key, mod] of Object.entries(state.station.modules)) {
    const def = STATION_MODULE_BY_KEY[key];
    const effective = key === moduleKey ? level : mod.level;
    if (!def || effective < 1) continue;
    const spec = def.levels[effective - 1];
    if (!spec) continue;
    if (spec.power < 0) supply += -spec.power;
    else draw += spec.power;
  }
  return { supply, draw, net: supply - draw };
}

export function resourceLabel(r: ResourceId): string {
  return r === 'alloy' ? 'Alloy' : r === 'silicate' ? 'Silicate' : 'Volatile';
}
