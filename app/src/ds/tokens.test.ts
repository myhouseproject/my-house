import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Freshness as CoreFreshness } from '../core/model';
import { CATEGORIES, COLORS, CONTRAST_PAIRS, DATA_TYPES, FRESHNESS, LAYOUT, dataTypeOf, type Freshness } from './tokens';

// The token source is sdk/ui/kit/tokens.css (ux-v2 plan S1a); ds/tokens.css is an @import shim.
const css = readFileSync(new URL('../sdk/ui/kit/tokens.css', import.meta.url), 'utf8');
const cssVar = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim();

/** WCAG 2.x relative luminance / contrast ratio of two #RRGGBB colours. */
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('design tokens', () => {
  it('keeps the zohelo base palette in CSS and TS in sync', () => {
    const map: Record<string, string> = { canvas: COLORS.canvas, surface: COLORS.surface, line: COLORS.line, 'line-strong': COLORS.lineStrong, ink: COLORS.ink, 'ink-2': COLORS.ink2, 'ink-3': COLORS.ink3, muted: COLORS.muted, accent: COLORS.accent, 'accent-strong': COLORS.accentStrong, 'accent-tint': COLORS.accentTint, 'success-bg': COLORS.successBg, 'success-fg': COLORS.successFg, 'warning-bg': COLORS.warningBg, 'warning-fg': COLORS.warningFg, 'danger-bg': COLORS.dangerBg, 'danger-fg': COLORS.dangerFg };
    for (const [k, v] of Object.entries(map)) expect(cssVar(k)?.toUpperCase(), k).toBe(v.toUpperCase());
  });
  it('defines --control-border #7D8694 and the v2 neutrals in CSS and TS (ux-v2 §12)', () => {
    expect(COLORS.controlBorder).toBe('#7D8694');
    const map: Record<string, string> = { 'control-border': COLORS.controlBorder, 'control-border-hover': COLORS.controlBorderHover, 'surface-sunken': COLORS.surfaceSunken, 'surface-muted': COLORS.surfaceMuted, 'line-subtle': COLORS.lineSubtle, 'accent-line': COLORS.accentLine, 'accent-pressed': COLORS.accentPressed, 'ink-disabled': COLORS.inkDisabled, 'info-bg': COLORS.infoBg, 'info-fg': COLORS.infoFg };
    for (const [k, v] of Object.entries(map)) expect(cssVar(k)?.toUpperCase(), k).toBe(v.toUpperCase());
  });
  it('defines the v2 layout tokens (top bar 48, rail 72 / 48 in editors, ribbon 40, pane 320, status bar 24 …)', () => {
    expect(LAYOUT).toMatchObject({ topbarH: 48, railW: 72, railWEditor: 48, ribbonH: 40, paneW: 320, paneSwitcherW: 72, statusBarH: 24 });
    const map: Record<string, number> = { 'topbar-h': LAYOUT.topbarH, 'rail-w': LAYOUT.railW, 'rail-w-editor': LAYOUT.railWEditor, 'ribbon-tabs-h': LAYOUT.ribbonTabsH, 'ribbon-h': LAYOUT.ribbonH, 'command-h': LAYOUT.commandH, 'pane-w': LAYOUT.paneW, 'pane-min-w': LAYOUT.paneMinW, 'pane-max-w': LAYOUT.paneMaxW, 'pane-switcher-w': LAYOUT.paneSwitcherW, 'status-bar-h': LAYOUT.statusBarH, 'segmented-h': LAYOUT.segmentedH };
    for (const [k, v] of Object.entries(map)) expect(cssVar(k), k).toBe(`${v}px`);
  });
  it('meets the contrast table: every text/background pair and the control border (WCAG 1.4.3, 1.4.11)', () => {
    const rows = CONTRAST_PAIRS.map(p => ({ ...p, ratio: Math.round(contrast(COLORS[p.fg], COLORS[p.bg]) * 100) / 100 }));
    const failing = rows.filter(r => r.ratio < r.min).map(r => `${r.fg} on ${r.bg} (${r.use}): ${r.ratio}:1 < ${r.min}:1`);
    expect(failing).toEqual([]);
    // the figures quoted in the spec
    expect(contrast(COLORS.controlBorder, COLORS.surface)).toBeCloseTo(3.68, 1);
    expect(contrast(COLORS.controlBorder, COLORS.canvas)).toBeCloseTo(3.43, 1);
    expect(contrast(COLORS.muted, COLORS.surface)).toBeCloseTo(4.83, 1);
    // the divider greys must never pass as a control boundary
    expect(contrast(COLORS.lineStrong, COLORS.surface)).toBeLessThan(3);
    // every pair refers to real hex tokens
    for (const p of CONTRAST_PAIRS) for (const k of [p.fg, p.bg]) expect(COLORS[k], k).toMatch(/^#[0-9A-F]{6}$/i);
  });
  it('declares the kit Freshness exactly like core/model', () => {
    expectTypeOf<Freshness>().toEqualTypeOf<CoreFreshness>();
    expect(Object.keys(FRESHNESS).sort()).toEqual(['blocked', 'computing', 'error', 'fresh', 'incomplete', 'pinned-behind', 'planned', 'stale', 'to_verify']);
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
