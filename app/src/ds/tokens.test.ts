import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, COLORS, DATA_TYPES, FRESHNESS, dataTypeOf } from './tokens';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const cssVar = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim();

describe('design tokens', () => {
  it('keeps the zohelo base palette in CSS and TS in sync', () => {
    const map: Record<string, string> = { canvas: COLORS.canvas, surface: COLORS.surface, line: COLORS.line, 'line-strong': COLORS.lineStrong, ink: COLORS.ink, 'ink-2': COLORS.ink2, 'ink-3': COLORS.ink3, muted: COLORS.muted, accent: COLORS.accent, 'accent-strong': COLORS.accentStrong, 'accent-tint': COLORS.accentTint, 'success-bg': COLORS.successBg, 'success-fg': COLORS.successFg, 'warning-bg': COLORS.warningBg, 'warning-fg': COLORS.warningFg, 'danger-bg': COLORS.dangerBg, 'danger-fg': COLORS.dangerFg };
    for (const [k, v] of Object.entries(map)) expect(cssVar(k)?.toUpperCase(), k).toBe(v.toUpperCase());
  });
  it('pairs every data-type colour with a unique glyph shape (never colour only)', () => {
    expect(DATA_TYPES).toHaveLength(12);
    expect(new Set(DATA_TYPES.map(d => d.glyph)).size).toBe(DATA_TYPES.length);
    for (const d of DATA_TYPES) expect(cssVar(d.cssVar.slice(2))?.toUpperCase(), d.id).toBe(d.color.toUpperCase());
  });
  it('maps contracts to data types', () => {
    expect(dataTypeOf('Measurements@^1').id).toBe('measure');
    expect(dataTypeOf('SurfaceSet@1.0.0').id).toBe('room');
    expect(dataTypeOf('Unknown@1').id).toBe('other');
  });
  it('has category colours for all categories in CSS', () => {
    for (const c of CATEGORIES) expect(cssVar(`cat-${c.id}`)?.toUpperCase(), c.id).toBe(c.color.toUpperCase());
  });
  it('labels every freshness state with text and a glyph', () => {
    for (const [k, f] of Object.entries(FRESHNESS)) { expect(f.glyph, k).toBeTruthy(); expect(f.label.pl, k).toBeTruthy(); expect(f.label.en, k).toBeTruthy(); }
  });
});
