/**
 * Deterministic RNG. Seeded, cursor-based, integer output only.
 *
 * The simulation never holds a stateful generator object — it stores an
 * integer cursor in canonical state and derives values from (seed, cursor).
 * That makes any state snapshot fully reproducible and replayable, which is
 * what the production architecture requires of the rules core.
 */

/** SplitMix32: fast, well-distributed, exactly reproducible across platforms. */
function mix(value: number): number {
  let z = value | 0;
  z = (z + 0x9e3779b9) | 0;
  let t = z ^ (z >>> 16);
  t = Math.imul(t, 0x21f0aaad);
  t = t ^ (t >>> 15);
  t = Math.imul(t, 0x735a2d97);
  return (t ^ (t >>> 15)) >>> 0;
}

/** Raw 32-bit unsigned draw for a (seed, cursor) pair. */
export function draw(seed: number, cursor: number): number {
  return mix((Math.imul(seed, 0x2545f491) ^ Math.imul(cursor, 0x9e3779b1)) | 0);
}

/**
 * Integer in [min, max] inclusive. Returns the value and the next cursor so
 * callers thread determinism explicitly rather than mutating hidden state.
 */
export function rollInt(
  seed: number,
  cursor: number,
  min: number,
  max: number,
): { value: number; cursor: number } {
  if (max < min) throw new Error(`rollInt: max ${max} below min ${min}`);
  const span = max - min + 1;
  const value = min + (draw(seed, cursor) % span);
  return { value, cursor: cursor + 1 };
}

/** Percentage check against an integer 0..100 threshold. */
export function rollChance(
  seed: number,
  cursor: number,
  percent: number,
): { hit: boolean; cursor: number } {
  const r = rollInt(seed, cursor, 1, 100);
  return { hit: r.value <= percent, cursor: r.cursor };
}
