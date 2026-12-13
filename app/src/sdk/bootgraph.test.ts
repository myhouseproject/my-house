// Boot budget guard (docs/dev/editor-contract.md "Boot budget"): what the registry statically imports from types/*
// is in the boot chunk – every type's manifest, part schemas, compute, checks and commands. Fixtures (synthetic
// data), editors and other React views must stay behind a dynamic import(). The per-type KB budget after a build is
// enforced by docs/dev/perf/bundle-size.mjs (boot-cost.mjs); this test gives the same signal without a build.
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { staticImports } from './boundaries';

const src = join(dirname(fileURLToPath(import.meta.url)), '..');

function resolve(from: string, spec: string): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  const base = join(dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find(p => existsSync(p) && !p.endsWith('/') && /\.(tsx?|json)$/.test(p));
}

/** Every module statically reachable from sdk/catalog.ts (the registry the boot chunk builds). */
function bootGraph(): string[] {
  const seen = new Set<string>(), stack = [join(src, 'sdk/catalog.ts')];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (f.endsWith('.json')) continue;
    for (const s of staticImports(f)) { const r = resolve(f, s); if (r) stack.push(r); }
  }
  return [...seen].map(f => relative(src, f).split('\\').join('/')).sort();
}

describe('boot budget: what the registry pulls into the boot chunk', () => {
  const graph = bootGraph();
  it('reaches every built-in type (sanity)', () => {
    expect(graph.filter(f => /^types\/[^/]+\/index\.ts$/.test(f)).length).toBeGreaterThan(15);
  });
  it('no fixtures, synthetic fixture data or demo data statically (use fixtures: async () => (await import(\'./fixtures\')).fixtures(plugin)())', () => {
    expect(graph.filter(f => /(^|\/)fixtures?([-.][^/]*)?\.(ts|json)$|fixture-[^/]*\.ts$|\/fixtures\//.test(f) && f.startsWith('types/'))).toEqual([]);
  });
  it('no editors or other React views from types/* (ui.editor: () => import(\'./editor\'))', () => {
    expect(graph.filter(f => f.startsWith('types/') && (f.endsWith('.tsx') || /\/editor\//.test(f)))).toEqual([]);
  });
  it('compute reaches no editor UI kit: from sdk/ui only the pure pole of inaccessibility (sdk/ui/pole.ts)', () => {
    // geom2d.ts / labels.ts serve editors; a compute output that places labels imports sdk/ui/pole.ts directly
    expect(graph.filter(f => f.startsWith('sdk/ui/') && f !== 'sdk/ui/pole.ts')).toEqual([]);
  });
  it('editor-only modules (page rendering, editor strings and labels, exports, pickers) stay out of boot', () => {
    // A module the boot chunk imports keeps every export a lazy chunk uses in the boot chunk – so editor-only code
    // lives in its own module, imported by the editor directly (docs/dev/editor-contract.md "Boot budget").
    const EDITOR_ONLY = [
      'types/sheet/render.ts', 'types/sheet/arrange.ts', 'types/sheet/labels.ts', 'sdk/drawing/sheetPrims.ts', 'sdk/drawing/pdf.ts',
      'types/floorplan/resistance.ts', 'types/floorplan/roomHeights.ts', 'types/schedule/csv.ts', 'types/schedule/xlsx.ts',
      'types/schedule/fields.ts', 'types/library/geometry.ts', 'types/site/manual.ts', 'types/bathroom/facade.ts',
      // command bodies (sdk/define.ts lazyCommandBodies) and what only they use
      'types/floorplan/commands.impl.ts', 'types/site/commands.impl.ts', 'types/cladding/commands.impl.ts', 'types/model/commands.impl.ts', 'types/underlay/commands.impl.ts', 'types/library/commands.impl.ts', 'types/sheet/commands.impl.ts', 'types/survey/commands.impl.ts', 'types/kitchen/commands.impl.ts', 'types/documents/commands.impl.ts', 'types/costs/commands.impl.ts', 'types/photos/commands.impl.ts', 'types/render/commands.impl.ts', 'types/plumbing/commands.impl.ts', 'types/room/commands.impl.ts', 'types/section/commands.impl.ts', 'types/floorplan/joins.ts', 'types/floorplan/rooms-fix.ts', 'types/floorplan/edit.ts',
    ];
    expect(graph.filter(f => EDITOR_ONLY.includes(f) || /^types\/[^/]+\/(editorStrings|labels)\.ts$/.test(f))).toEqual([]);
  });
  it('one interiors kit: types/*/kit.ts re-export kernel/interiors/kit.ts instead of copying it', () => {
    for (const f of graph.filter(f => /^types\/[^/]+\/kit\.ts$/.test(f)))
      expect(staticImports(join(src, f)), f).toEqual(['../../kernel/interiors/kit']);
  });
});
