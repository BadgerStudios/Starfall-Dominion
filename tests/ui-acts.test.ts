import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every button names an action with data-act. These checks catch the two ways
 * a button silently does nothing: an action no handler knows, and two
 * handlers sharing one name (the first case wins and the second never runs).
 */
const dir = join(__dirname, '..', 'src', 'ui');
const files = readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(dir, f), 'utf8'));
const app = readFileSync(join(dir, 'app.ts'), 'utf8');

/** Acts handled outside a switch case. */
const HANDLED_ELSEWHERE = new Set(['close-ctx']);

describe('button actions', () => {
  it('every literal data-act has a handler', () => {
    const acts = new Set(files.flatMap((s) => [...s.matchAll(/data-act="([a-z0-9-]+)"/g)].map((m) => m[1] ?? '')));
    const handled = new Set(files.flatMap((s) => [...s.matchAll(/case '([a-z0-9-]+)'/g), ...s.matchAll(/act === '([a-z0-9-]+)'/g)].map((m) => m[1] ?? '')));
    const missing = [...acts].filter((a) => !handled.has(a) && !HANDLED_ELSEWHERE.has(a));
    expect(missing).toEqual([]);
  });

  it('no action name is handled twice in one switch', () => {
    const dupes: string[] = [];
    // Split app.ts into its handler methods and look for repeats inside each.
    for (const body of app.split(/\n  (?:private |public )?[a-zA-Z]+\([^)]*\)[^{\n]*\{\n/)) {
      const seen = new Set<string>();
      for (const m of body.matchAll(/^ {6}case '([a-z0-9-]+)':/gm)) {
        const k = m[1] ?? '';
        if (seen.has(k)) dupes.push(k);
        seen.add(k);
      }
    }
    expect(dupes).toEqual([]);
  });
});
