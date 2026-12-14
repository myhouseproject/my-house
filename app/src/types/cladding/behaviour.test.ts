// Cladding behaviour: commands (assign, bands, options), quantities and measures, review diff inputs, scene helpers.
import { describe, expect, it } from 'vitest';
import { computeAll, type LoadedComponent } from '../../sdk';
import type { FinishLayout } from '../../contracts/r2';
import type { Quantities } from '../../contracts/money';
import type { Table, VariantSet } from '../../contracts/deliverables';
import { optimiseOrigin, rect, surfaceRegion } from '../../kernel/tiles';
import cladding from './index';
import { bathroomCase, freeWallCase } from './fixtures';
import { measures } from './compute';
import { bandSpec, doorWidths, layoutAll, optionsViewOf } from './engine';
import { CLADDING, CladdingPart } from './model';
import { buildScene, projectPoints, snapLines } from './scene';

const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => {
  const cmd = cladding.commands.find(x => x.type === type)!;
  const r = cmd.apply({ component: c.component, at: '2026-01-01T00:00:00Z', author: 'owner' }, c.parts, cmd.schema.parse(payload));
  return { component: { ...c.component, settings: r.settings ?? c.component.settings }, parts: r.parts };
};
const opts = (c: LoadedComponent) => optionsViewOf(c.parts, c.component.settings);

describe('commands', () => {
  it('assigning a product to an unfinished surface creates a full-height band; splitting gives tiles to 2400, paint above', () => {
    let c = freeWallCase(cladding).component;
    c = run(c, 'cladding.addFreeSurface', { name: 'Ściana B', kind: 'wall', width_mm: 3000, height_mm: 2700 });
    c = run(c, 'cladding.assignProduct', { surface: 'free:F2', product: 'tile-30x60', productKind: 'tile', height_mm: 2700 });
    let fin = opts(c).options[0].finishes.find(f => f.surface === 'free:F2')!;
    expect(fin.bands).toHaveLength(1);
    expect(fin.bands[0]).toMatchObject({ kind: 'tiles', product: 'tile-30x60', from_mm: 0, to_mm: 2700 });
    c = run(c, 'cladding.splitBand', { surface: 'free:F2', at_mm: 2400, kind: 'paint' });
    fin = opts(c).options[0].finishes.find(f => f.surface === 'free:F2')!;
    expect(fin.bands.map(b => [b.id, b.kind, b.from_mm, b.to_mm])).toEqual([['B1', 'tiles', 0, 2400], ['B2', 'paint', 2400, 2700]]);
    c = run(c, 'cladding.removeBand', { surface: 'free:F2', band: 'B2' });
    expect(opts(c).options[0].finishes.find(f => f.surface === 'free:F2')!.bands[0].to_mm).toBe(2700);
  });
  it('options: Duplicate as B copies the finishes and activates B; remove falls back', () => {
    let c = freeWallCase(cladding).component;
    c = run(c, 'cladding.option.duplicate', { activate: true });
    expect(opts(c).active).toBe('B');
    expect(opts(c).options[1].finishes).toEqual(opts(c).options[0].finishes);
    c = run(c, 'cladding.setBand', { surface: 'free:F1', band: { ...opts(c).options[1].finishes[0].bands[0], pattern: 'brick-1/2' } });
    expect(opts(c).options[0].finishes[0].bands[0].pattern).toBe('grid');           // A untouched
    expect(opts(c).options[1].finishes[0].bands[0].pattern).toBe('brick-1/2');
    c = run(c, 'cladding.option.delete', { id: 'B' });
    expect(opts(c).active).toBe('A');
    expect(() => run(c, 'cladding.option.delete', { id: 'A' })).toThrow();
  });
  it('start point is stored in surface coordinates (0.1 mm)', () => {
    let c = freeWallCase(cladding).component;
    c = run(c, 'cladding.setOrigin', { surface: 'free:F1', band: 'B1', origin: [123.456, 7.04] });
    expect(opts(c).options[0].finishes[0].bands[0].origin).toEqual([123.5, 7]);
  });
});

describe('outputs', () => {
  it('quantities: m², pieces, packs, adhesive and grout per product with derivation; paint in litres; skirting minus doors', async () => {
    const c = bathroomCase(cladding);
    const out = computeAll(cladding, c.component, c.inputs);
    const q = out.quantities as Quantities;
    const pcs = q.lines.find(l => l.id === 'A:lib-demo#tile-60x120:pcs')!;
    expect(pcs.qty).toBeGreaterThan(0);
    expect(pcs.derivation).toMatch(/zamówienie/);
    expect(q.lines.find(l => l.id === 'A:lib-demo#tile-60x120:pack')!.qty).toBe(Math.ceil(pcs.qty / 2));
    expect(q.lines.some(l => l.unit === 'kg' && /adhesive/i.test(l.item))).toBe(true);
    expect(q.lines.some(l => l.unit === 'kg' && /Grout/.test(l.item))).toBe(true);
    expect(q.lines.find(l => l.unit === 'l')!.qty).toBeGreaterThan(0);
    const sk = q.lines.find(l => l.unit === 'm')!;
    expect(sk.qty).toBeCloseTo(10.1 - 0.8, 6);                                     // perimeter − door D90
    expect(q.status).toBe('to_verify');                                               // S4 is to_verify
  });
  it('FinishLayout carries every option; measures read the active one; VariantSet lists options with measures', async () => {
    const c = bathroomCase(cladding);
    const out = computeAll(cladding, c.component, c.inputs);
    const f = out.layout as FinishLayout;
    expect(new Set(f.finishes.map(x => x.option))).toEqual(new Set(['A', 'B', 'C']));
    const a = f.finishes.filter(x => x.option === 'A');
    const pieces = measures.find(m => m.id === 'tiles.pieces')!.evaluate(f);
    expect(pieces).toBe(a.flatMap(x => x.quantities).reduce((s, q) => s + q.pieces, 0));
    const v = out.variants as VariantSet;
    expect(v.options.map(o => o.id)).toEqual(['A', 'B', 'C']);
    expect(v.options[0].measures['tiles.pieces']).toBeGreaterThan(0);
    const cuts = out.cuts as Table;
    expect(cuts.rows.length).toBe(a.flatMap(x => x.pieces).filter(p => !p.full).length);
    expect(cuts.rows[0].cells.label).toMatch(/^C\d+$/);
  });
  it('pieces of every surface sum to the band area (FinishLayout outlines)', async () => {
    const c = bathroomCase(cladding);
    const f = computeAll(cladding, c.component, c.inputs).layout as FinishLayout;
    const area = (r: [number, number][]) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    for (const s of f.finishes.filter(x => x.option === 'A' && x.bands[0].kind === 'tiles')) {
      const tileArea = s.quantities.filter(q => q.pieces > 0).reduce((a, q) => a + q.area_m2, 0);
      const sum = s.pieces.reduce((a, p) => a + area(p.outline as [number, number][]), 0) / 1e6;
      expect(Math.abs(sum - tileArea)).toBeLessThan(0.011);
    }
  });
});

describe('optimise start point (E19-F02-S05 example: cuts below 200 mm 4 → 0)', () => {
  it('a 2.50 m wall with 60 × 30 tiles: 4 small cuts at the corner origin, none after optimising', () => {
    const region = surfaceRegion({ outline: rect(0, 0, 2500, 1200) });
    const band = { id: 'B1', kind: 'tiles' as const, product: 't', from_mm: 0, to_mm: 1200, tile: { length_mm: 598, width_mm: 298 }, joint_mm: 2, pattern: 'grid', origin: [0, 0] as [number, number] };
    const r = optimiseOrigin(region, band);
    expect(r.before.small).toBe(4);
    expect(r.after.small).toBe(0);
  });
});

describe('scene and snaps', () => {
  it('snap lines include opening edges, axis and the surface centre; service points project through frame3d', async () => {
    const c = bathroomCase(cladding);
    const { ctx } = layoutAll(CladdingPart.parse(c.component.parts[CLADDING]), optionsViewOf(c.component.parts, c.component.component.settings), c.inputs);
    const s1 = ctx.surfaces.find(s => s.urn.endsWith('R90.S1'))!;
    const sn = snapLines(s1);
    expect(sn.u.map(x => x.at)).toEqual(expect.arrayContaining([150, 950, 550, 1325]));
    expect(doorWidths(s1)).toEqual([800]);
    const rec = { ...s1, frame3d: { origin: [0, 0, 0] as [number, number, number], u: [1, 0, 0] as [number, number, number], v: [0, 0, 1] as [number, number, number] } };
    expect(projectPoints(rec, [{ urn: 'x#SP1', kind: 'water_cold', position: [1200, 10], height_mm: 900 }])).toEqual([{ urn: 'x#SP1', kind: 'water_cold', u: 1200, v: 900, label: 'water_cold SP1' }]);
    const design = ctx.options.options[0].finishes.find(f => f.surface === s1.urn)!;
    expect(bandSpec(design.bands[0], ctx.products).tile).toEqual({ length_mm: 1197, width_mm: 597 });
  });
  it('the scene tints cut pieces and hatches small ones (not colour only)', async () => {
    const c0 = freeWallCase(cladding);
    const c = { ...c0, component: run(c0.component, 'cladding.setOrigin', { surface: 'free:F1', band: 'B1', origin: [80, 0] }) };
    const p = c.component.parts;
    const { ctx, layouts } = layoutAll(CladdingPart.parse(p[CLADDING]), optionsViewOf(p, c.component.component.settings), c.inputs);
    const s = layouts[0].surfaces[0];
    const list = buildScene(s.rec, s.design, s.layout, { labels: true, products: ctx.products });
    const cuts = list.layers.find(l => l.id === 'cuts')!.items;
    expect(cuts.length).toBeGreaterThan(0);
    const small = cuts.filter(i => i.k === 'path' && i.style.hatch);
    expect(small.length).toBe(s.layout!.bands[0].pieces.filter(x => x.small).length);
    expect(list.layers.find(l => l.id === 'labels')!.items.some(i => i.k === 'text' && /^⚠?C\d+$/.test(i.text))).toBe(true);
  });
});

describe('integration: library catalogue, bathroom façade commands, service points', () => {
  const lib = {
    product: { urn: 'demo/lib#tile-a', id: 'tile-a', name: 'Płytka A', category: 'tile', actual_mm: { w: 1197, h: 597 }, pack: { pcs: 2 }, prices: [], assets: [], tags: [], colour: '#ddd8cc' },
    products: [
      { urn: 'demo/lib#tile-a', id: 'tile-a', name: 'Płytka A', category: 'tile', actual_mm: { w: 1197, h: 597 }, pack: { pcs: 2 }, prices: [], assets: [], tags: [], colour: '#ddd8cc' },
      { urn: 'demo/lib#wc-1', id: 'wc-1', name: 'WC', category: 'fixture', size_mm: { w: 360, d: 540, h: 400 }, prices: [], assets: [], tags: [] },
    ],
    library: { component: 'lib', revision: 3 },
  };
  it('ProductRef 1.1: finish products from the catalogue (fixtures skipped), URNs published on bands and pieces', () => {
    const c0 = bathroomCase(cladding);
    const inputs = { ...c0.inputs, products: [{ connectorId: 'c-lib', payload: lib }] };
    // the bathroom façade sends { surface: 'R90.S2', product } – element id, no kind / height
    const comp = run(c0.component, 'cladding.assignProduct', { surface: 'R90.S2', product: 'demo/lib#tile-a' });
    const fin = opts(comp).options[0].finishes.filter(f => f.surface.endsWith('R90.S2'));
    expect(fin).toHaveLength(1);                                    // the existing finish was updated, not duplicated
    const out = computeAll(cladding, comp, inputs);
    const f = (out.layout as FinishLayout).finishes.find(x => x.option === 'A' && x.surface.endsWith('R90.S2'))!;
    expect(f.bands[0].product).toBe('demo/lib#tile-a');
    expect(f.pieces.length).toBeGreaterThan(0);
    expect(f.pieces.every(p => p.product === 'demo/lib#tile-a')).toBe(true);
    const { ctx } = layoutAll(CladdingPart.parse(comp.parts[CLADDING]), opts(comp), inputs);
    expect(ctx.products.some(p => p.id === 'demo/lib#wc-1')).toBe(false);
  });
  it('setOrigin alias { surface, x, y } moves the first tile band', () => {
    const c = run(bathroomCase(cladding).component, 'cladding.setOrigin', { surface: 'R90.S1', x: 300, y: 10 });
    expect(opts(c).options[0].finishes.find(f => f.surface.endsWith('R90.S1'))!.bands[0].origin).toEqual([300, 10]);
  });
  it('ServicePointSet 1.1 points (surface + u_mm + height) are drawn and listed with the pieces they fall in', () => {
    const c0 = bathroomCase(cladding);
    const points = { points: [{ urn: 'demo/plumbing#P1', kind: 'socket', subtype: 'socket', label: 'gniazdo', room: 'model-demo#R90', surface: 'R90.S2', u_mm: 700, corner: 'N2', position: [0, 0], height_mm: 1100, status: 'project' }] };
    const inputs = { ...c0.inputs, points: [{ connectorId: 'c-pts', payload: points }] };
    const out = computeAll(cladding, c0.component, inputs);
    const rows = (out.cuts as Table).rows.filter(r => String(r.cells.points).includes('gniazdo'));
    expect(rows).toHaveLength(1);
    expect(rows[0].cells.surface).toBe('Wall S2');
    const p = c0.component.parts;
    const { ctx, layouts } = layoutAll(CladdingPart.parse(p[CLADDING]), optionsViewOf(p, c0.component.component.settings), inputs);
    const s = layouts[0].surfaces.find(x => x.rec.urn.endsWith('R90.S2'))!;
    const list = buildScene(s.rec, s.design, s.layout, { labels: true, products: ctx.products, points: [{ urn: 'demo/plumbing#P1', kind: 'socket', label: 'gniazdo', u: 700, v: 1100 }] });
    expect(list.layers.find(l => l.id === 'points')!.items.some(i => i.k === 'glyph')).toBe(true);
  });
});

describe('regression: option totals over several surfaces', () => {
  it('option quantities count the cells of every surface (cell ids repeat per surface)', () => {
    const c = bathroomCase(cladding);
    const out = computeAll(cladding, c.component, c.inputs);
    const f = out.layout as FinishLayout;
    const tile = 'lib-demo#tile-60x120';
    const perSurface = f.finishes.filter(x => x.option === 'A').flatMap(x => x.quantities).filter(q => q.product === tile);
    const v = (out.variants as VariantSet).options.find(o => o.id === 'A')!;
    expect(v.measures['tiles.cuts']).toBe(perSurface.reduce((a, q) => a + q.cutPieces, 0));
    expect(v.measures['tiles.pieces']).toBeLessThanOrEqual(perSurface.reduce((a, q) => a + q.fullPieces + q.cutPieces, 0));
    expect(v.measures['tiles.pieces']).toBeGreaterThan(perSurface.reduce((a, q) => a + q.fullPieces, 0));
  });
});

describe('migration: pre-sdk/options cladding parts', () => {
  it('options.yaml/1 (old layout) upgrades on load: B stays active with its finishes, A kept, edits continue', async () => {
    const { upgradeParts, validateParts } = await import('../../sdk');
    const { preOptionsComponent } = await import('./fixtures');
    const up = upgradeParts(cladding, preOptionsComponent(cladding));
    expect(up.migrated).toEqual(expect.arrayContaining(['finishes.yaml: added', 'options.yaml: 1 → 2']));
    expect(validateParts(cladding, up.loaded.parts)).toEqual([]);
    const v = optionsViewOf(up.loaded.parts, up.loaded.component.settings);
    expect(v.active).toBe('B');
    expect(v.options.map(o => [o.id, o.finishes.length])).toEqual([['B', 1], ['A', 0]]);
    const out = computeAll(cladding, up.loaded, {});
    expect((out.layout as FinishLayout).finishes.filter(f => f.option === 'B')).toHaveLength(1);
    // the first edit writes finishes.yaml and drops the migration copy
    const c = run(up.loaded, 'cladding.setOrigin', { surface: 'free:F1', x: 40 });
    expect(optionsViewOf(c.parts, c.component.settings).options[0].finishes[0].bands[0].origin[0]).toBe(40);
    expect((c.parts['options.yaml'] as { list: { parts?: unknown }[] }).list[0].parts).toBeUndefined();
  });
});

describe('LIB-CAT-010: a product the inputs do not have yet', () => {
  it('quantity lines name it in words, never by its internal address', () => {
    const fw = freeWallCase(cladding);
    let c = fw.component;
    c = run(c, 'cladding.addFreeSurface', { name: 'Wall B', kind: 'wall', width_mm: 3000, height_mm: 2700 });
    c = run(c, 'cladding.assignProduct', { surface: 'free:F2', product: 'renovation/catalog#new-product', productKind: 'tile', height_mm: 2700 });
    const out = computeAll(cladding, c, fw.inputs);
    const lines = (out.quantities as Quantities).lines.filter(l => l.product === 'renovation/catalog#new-product');
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.item).not.toContain('#');
    expect(lines[0].item).toBe('New product');
  });
});
