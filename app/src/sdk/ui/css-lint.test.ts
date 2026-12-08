// CSS guard rails (ux-v2 plan S7): hard-coded colours, heights, font sizes and radii, !important, selector prefixes
// and legacy chrome classes must not come back. Rules: sdk/ui/css-lint.ts. BUDGET = the exact count per file and rule:
// above it fails (use the tokens in sdk/ui/kit/tokens.css instead), below it fails until you lower it (ratchet).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lintCss, legacyClassNames, selectorsOf, type CssCounts } from './css-lint';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
type Budget = CssCounts & { legacyTsx?: number };
const BUDGET: Record<string, Budget> = {
  'sdk/ui/FloatingValueBox.tsx': { legacyTsx: 1 },
  'sdk/ui/InspectorRows.tsx': { legacyTsx: 1 },
  'sdk/ui/editors.css': { colour: 39, heightPx: 31, fontPx: 49, radiusPx: 35 },
  'sdk/ui/interiors/interiors.css': { colour: 48, heightPx: 3, fontPx: 6, radiusPx: 2 },
  'sdk/ui/kit/kit.css': { colour: 8, important: 5, heightPx: 40, fontPx: 57, radiusPx: 18 },
  'shell/css/base.css': { heightPx: 3, fontPx: 9, radiusPx: 4 },
  'shell/css/chrome.css': { colour: 5, important: 2, heightPx: 19, fontPx: 25, radiusPx: 11 },
  'shell/css/editor.css': { colour: 3, heightPx: 15, fontPx: 22, radiusPx: 3, prefix: 5 },
  'shell/css/pages.css': { colour: 18, important: 2, heightPx: 25, fontPx: 56, radiusPx: 31, prefix: 2 },
  'shell/css/phone.css': { heightPx: 20, fontPx: 14, radiusPx: 5, prefix: 1 },
  'shell/flows/flows.css': { colour: 2, heightPx: 13, fontPx: 17, radiusPx: 13 },
  'shell/mapping/mapping.css': { colour: 69, heightPx: 11, fontPx: 18, radiusPx: 14 },
  'shell/pages/catalog/catalog.css': { heightPx: 4, fontPx: 11, radiusPx: 2 },
  'shell/sources/sources.css': { heightPx: 3, fontPx: 10 },
  'types/cladding/cladding.css': { colour: 37, heightPx: 5, fontPx: 11, radiusPx: 6 },
  'types/documents/documents.css': { colour: 2, heightPx: 1, fontPx: 2 },
  'types/floorplan/editor/RoomHeight.tsx': { legacyTsx: 3 },
  'types/floorplan/editor/editor.css': { colour: 6, heightPx: 7, fontPx: 11, radiusPx: 9 },
  'types/library/library.css': { colour: 1, heightPx: 9, fontPx: 17, radiusPx: 2 },
  'types/model/editor/Panels.tsx': { legacyTsx: 7 },
  'types/model/editor/model.css': { colour: 38, important: 2, heightPx: 8, fontPx: 20, radiusPx: 15 },
  'types/photos/photos.css': { colour: 8, heightPx: 2, fontPx: 3, radiusPx: 1 },
  'types/room/room.css': { colour: 14, heightPx: 1, fontPx: 6, radiusPx: 5 },
  'types/schedule/schedule.css': { fontPx: 6 },
  'types/section/section.css': { colour: 1, fontPx: 1 },
  'types/sheet/editor/sheet.css': { colour: 17, heightPx: 2, fontPx: 4, radiusPx: 7 },
  'types/site/site.css': { colour: 5, heightPx: 6, fontPx: 13 },
  'types/survey/capture/capture.css': { colour: 129, heightPx: 27, fontPx: 34, radiusPx: 22 },
  'types/survey/survey.css': { colour: 11, heightPx: 5, fontPx: 4, radiusPx: 1 },
  'types/underlay/underlay.css': { colour: 19, heightPx: 2, fontPx: 2 },
};

const walk = (d: string, o: string[] = []): string[] => {
  for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) { if (n !== '__snapshots__') walk(f, o); } else o.push(f); }
  return o;
};
const rel = (f: string) => relative(SRC, f).split('\\').join('/');

describe('CSS lint (S7 guard rails)', () => {
  it('every stylesheet and editor is exactly at its budget (new files start at zero; budgets of missing files fail)', () => {
    const over: string[] = [], under: string[] = [], seen = new Set<string>();
    for (const f of walk(SRC)) {
      const r = rel(f);
      let counts: Budget | null = null;
      if (f.endsWith('.css')) counts = lintCss(r, readFileSync(f, 'utf8'));
      else if (f.endsWith('.tsx') && !f.includes('.test.') && (r.startsWith('types/') || /^sdk\/ui\/[^/]+\.tsx$/.test(r))) counts = { legacyTsx: legacyClassNames(readFileSync(f, 'utf8')) };
      if (!counts) continue;
      seen.add(r);
      for (const rule of new Set([...Object.keys(counts), ...Object.keys(BUDGET[r] ?? {})])) {
        const n = counts[rule as keyof Budget] ?? 0, max = BUDGET[r]?.[rule as keyof Budget] ?? 0;
        if (n > max) over.push(`${r}: ${rule} ${n} > ${max}`);
        else if (n < max) under.push(`lower BUDGET['${r}'].${rule} to ${n}`);
      }
    }
    expect(over, 'use the tokens (sdk/ui/kit/tokens.css), the type prefix and kit classes – see sdk/ui/css-lint.ts').toEqual([]);
    expect(under, 'a file got cleaner – lower its budget').toEqual([]);
    expect(Object.keys(BUDGET).filter(r => !seen.has(r)), 'budget entries for files that no longer exist – delete them').toEqual([]);
  });

  it('component types draw no chrome of their own: no role="toolbar" and no <aside> in types/** (the host frame owns them)', () => {
    const own = walk(join(SRC, 'types')).filter(f => f.endsWith('.tsx') && !f.includes('.test.'))
      .flatMap(f => (/role=["']toolbar["']|<aside[\s>]/.test(readFileSync(f, 'utf8')) ? [rel(f)] : []));
    expect(own, 'declare tools in the chrome (useEditorChrome) – docs/dev/editor-contract.md').toEqual([]);
  });

  describe('each rule fails on a seeded violation', () => {
    it('colour literal outside tokens.css (tokens.css itself is the palette)', () => {
      expect(lintCss('types/site/site.css', '.st-x{color:#fff}').colour).toBe(1);
      expect(lintCss('shell/css/chrome.css', '.sh-x{background:rgba(0,0,0,.2)}').colour).toBe(1);
      expect(lintCss('sdk/ui/kit/tokens.css', ':root{--ink:#1F2937}').colour).toBe(0);
      expect(lintCss('types/site/site.css', '.st-x{color:var(--ink)}').colour).toBe(0);
    });
    it('!important, px heights, px font sizes, px radii', () => {
      const c = lintCss('types/site/site.css', '.st-x{height:28px;min-height:44px;font-size:13px;font:600 15px/20px var(--font-display);border-radius:6px;color:red!important}');
      expect(c).toMatchObject({ important: 1, heightPx: 2, fontPx: 2, radiusPx: 1 });
      expect(lintCss('types/site/site.css', '.st-x{height:var(--control-h);border-radius:var(--radius-card);font:inherit;border-radius:0}')).toMatchObject({ heightPx: 0, fontPx: 0, radiusPx: 0 });
    });
    it('type stylesheets: own prefix only, no element-only selectors, no legacy chrome classes', () => {
      expect(lintCss('types/site/site.css', '.st-map{} .mh-editor .st-pin{} .mh-editor.st-props>p{}').prefix).toBe(0);
      expect(lintCss('types/site/site.css', '.cl-tile{}').prefix).toBe(1);
      expect(lintCss('types/site/site.css', 'button{}').prefix).toBe(1);
      expect(lintCss('types/site/site.css', '.st-x .btn{} .st-x .toolbar{}').legacy).toBe(2);
      expect(legacyClassNames('<button className="btn sm primary"/><b className={`icon-btn ${x}`}/><i className="ds-btn"/>')).toBe(2);
    });
    it('selector lists split on top-level commas only (:is / :not / :where / :has and attribute values stay whole)', () => {
      expect(selectorsOf('.st-a:is(.x, .y) .b, .st-c:not(.p,.q){} .st-d:where(:has(> a, > b)){} .st-e[data-k="a,b"], .st-f{}'))
        .toEqual(['.st-a:is(.x, .y) .b', '.st-c:not(.p,.q)', '.st-d:where(:has(> a, > b))', '.st-e[data-k="a,b"]', '.st-f']);
      expect(lintCss('types/site/site.css', '.st-a:is(.x, .y), .st-b:not(.p, .q){}').prefix).toBe(0);
      expect(selectorsOf('@media (max-width: 767px) { .st-a, .st-b { x: 1 } } @keyframes k { from, to { o: 1 } }')).toEqual(['.st-a', '.st-b']);
    });
    it('shell stylesheets: selectors start with .sh- (or .ev2- / .pj- / .ds- / .is- / html)', () => {
      expect(lintCss('shell/css/pages.css', '.sh-page{} .ev2-x{} html[data-x] .sh-y{}').prefix).toBe(0);
      expect(lintCss('shell/css/pages.css', 'section h2{}').prefix).toBe(1);
    });
  });
});
