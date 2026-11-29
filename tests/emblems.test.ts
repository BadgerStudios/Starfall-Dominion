import { describe, expect, it } from 'vitest';
import { EMBLEMS } from '../src/content';
import { EMBLEM_NAMES, emblemGlyph, emblemName, isEmblem } from '../src/ui/emblems';

describe('player emblems', () => {
  it('draws every emblem the server accepts, each with its own artwork and name', () => {
    const bodies = new Set<string>();
    for (const id of EMBLEMS) {
      expect(isEmblem(id)).toBe(true);
      const svg = emblemGlyph(id, 20);
      expect(svg).toMatch(/^<svg /);
      expect(svg).toContain('viewBox="0 0 24 24"');
      expect(svg).toContain('stroke-width="1.6"');
      bodies.add(svg);
      expect(EMBLEM_NAMES[id].length).toBeGreaterThan(0);
      expect(emblemName(id)).toBe(EMBLEM_NAMES[id]);
    }
    expect(bodies.size).toBe(EMBLEMS.length);
  });

  it('falls back to the anchor for an id it does not know', () => {
    expect(isEmblem('skull')).toBe(false);
    expect(emblemGlyph('skull')).toBe(emblemGlyph('anchor'));
    expect(emblemName('skull')).toBe('Anchor');
  });
});
