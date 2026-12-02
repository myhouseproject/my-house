// ux-v2 S6b: the tile layout's chrome declaration, the one-command start-point optimiser and the new commands.
import { describe, expect, it } from 'vitest';
import { chromeProblems, visibleCount } from '../../../sdk/chrome';
import type { LoadedComponent } from '../../../sdk';
import { rect, surfaceRegion } from '../../../kernel/tiles';
import cladding from '../index';
import { freeWallCase } from '../fixtures';
import { asymmetry, optimiseReport, optimiseStart, planOptimiseAll } from '../optimise';
import { bandSpec, layoutAll, optionsViewOf, readCladding } from '../engine';
import { productSlug } from './names';
import { CLADDING, CladdingPart } from '../model';
import { optionSummary } from '../compute';
import { buildClChrome, type ClChromeActions, type ClChromeState } from './chrome';

const noop = () => undefined;
const actions: ClChromeActions = { focusField: noop, optimise: noop, optimiseAll: noop, catalog: noop, centre: noop, fromCorner: noop, copySimilar: noop, clearFinish: noop, addRoom: noop, addWall: noop,
  acceptGeometry: noop, setView: noop, setSurface: noop, setLabels: noop, activate: noop, duplicate: noop, zoomIn: noop, zoomOut: noop, fit: noop };
const state = (o: Partial<ClChromeState> = {}): ClChromeState => ({
  readOnly: false, view: 'drawing', surface: 'Floor', surfaceUrn: 'free:F1', surfaces: [{ value: 'free:F1', label: 'Floor' }], pieceBand: true, tiled: 1, hasFinish: true, hasSimilar: false, canAddRoom: true,
  labels: true, variants: [{ id: 'A', name: 'A' }, { id: 'B', name: 'Grey' }], activeVariant: 'A', nextVariant: 'C', canDuplicate: true, needsReview: false, zoomPercent: 100,
  objectToolbar: null, panes: { props: { render: () => null } }, status: { hint: 'x' }, summary: 'Tile layout', elementLabel: () => undefined, ...o,
});
const all = (c: ReturnType<typeof buildClChrome>) => c.tabs.flatMap(t => t.commands.flatMap(x => [x, ...(x.items ?? [])]));

describe('tile layout chrome', () => {
  it('conforms to the contract limits (≤ 3 tabs, ≤ 7 commands, reasons for every disabled command)', () => {
    for (const s of [state(), state({ pieceBand: false, hasFinish: false }), state({ readOnly: true }), state({ surface: undefined, surfaces: [] }), state({ view: 'variants' })]) {
      const c = buildClChrome(s, actions);
      expect(chromeProblems(c)).toEqual([]);
      for (const t of c.tabs) expect(visibleCount(t)).toBeLessThanOrEqual(7);
    }
  });
  it('offers "Optimise start point" and "Compare variants" as one command each; the variant menu lists every variant', () => {
    const c = buildClChrome(state(), actions);
    expect(all(c).map(x => x.id)).toEqual(expect.arrayContaining(['cladding.optimise', 'cladding.compare', 'cladding.checkCuts', 'cladding.quantities']));
    expect(c.trailing![0].items!.map(x => x.label)).toEqual(['Variant A', 'Variant B · Grey', 'Duplicate as variant C', 'Compare variants']);
  });
  it('explains why start-point commands are off without a tile band, and blocks writes in a past version', () => {
    const off = all(buildClChrome(state({ pieceBand: false, hasFinish: false }), actions)).find(x => x.id === 'cladding.optimise')!;
    expect(off.disabled && off.disabled.reason).toMatch(/no finish/);
    const ro = all(buildClChrome(state({ readOnly: true }), actions)).filter(x => x.id === 'cladding.optimise' || x.id === 'cladding.addRoom');
    for (const x of ro) expect(x.disabled).toBeTruthy();
  });
  it('the same command ids in every view (Basic/Pro and view changes never hide commands)', () => {
    const ids = (s: ClChromeState) => all(buildClChrome(s, actions)).map(x => x.id).sort();
    expect(ids(state({ view: 'variants' }))).toEqual(ids(state()));
  });
});

describe('optimise start point – one command, symmetric when equally good', () => {
  const region = surfaceRegion({ outline: rect(0, 0, 2500, 1200) });
  const band = { id: 'B1', kind: 'tiles' as const, product: 't', from_mm: 0, to_mm: 1200, tile: { length_mm: 598, width_mm: 298 }, joint_mm: 2, pattern: 'grid', origin: [0, 0] as [number, number] };
  it('removes the narrow cuts and prefers equal cuts at opposite edges', () => {
    const r = optimiseStart(region, band, { minCut: { fraction: 1 / 3, mm: 200 } });
    expect(r.before.small).toBe(4);
    expect(r.after.small).toBe(0);
    expect(r.changed).toBe(true);
    expect(r.after.asym).toBeLessThanOrEqual(2);
    expect(optimiseReport('Wall 1', r)).toMatch(/^Wall 1: start point optimised – narrow cuts 4 → 0/);
  });
  it('says so when the start point is already the best one', () => {
    const r1 = optimiseStart(region, band, { minCut: { fraction: 1 / 3, mm: 200 } });
    const r2 = optimiseStart(region, { ...band, origin: r1.origin }, { minCut: { fraction: 1 / 3, mm: 200 } });
    expect(r2.changed).toBe(false);
    expect(optimiseReport('Wall 1', r2)).toMatch(/already the best/);
  });
  it('measures asymmetry of the edge cuts', () => {
    expect(asymmetry(region, band, [0, 0])).toBeGreaterThan(0);
    expect(asymmetry(surfaceRegion({ outline: rect(0, 0, 1200, 600) }), { ...band, joint_mm: 0, tile: { length_mm: 600, width_mm: 300 } }, [0, 0])).toBe(0);
  });
});

describe('commands for the first tile layout', () => {
  const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => {
    const def = cladding.commands.find(x => x.type === type)!;
    return { ...c, parts: { ...c.parts, ...def.apply({ component: c.component, at: '2026-01-01T00:00:00Z', author: 'owner', claim: { status: 'assumed', intent: 'change' } }, c.parts, def.schema.parse(payload) as never).parts } };
  };
  it('addFreeRoom makes a floor and four walls in one step; setTileSize lays and resizes tiles', () => {
    let c = freeWallCase(cladding).component;
    const before = CladdingPart.parse(c.parts[CLADDING]).surfaces.length;
    c = run(c, 'cladding.addFreeRoom', { width_mm: 2400, length_mm: 1800, height_mm: 2500 });
    const surfaces = CladdingPart.parse(c.parts[CLADDING]).surfaces;
    expect(surfaces.length - before).toBe(5);
    expect(() => run(c, 'cladding.addFreeRoom', { width_mm: 2400, length_mm: 1800, height_mm: 2500 })).toThrow(/already has a floor/);
    const floor = surfaces.find(s => s.kind === 'floor' && s.name === 'Room – floor')!;
    c = run(c, 'cladding.setTileSize', { surface: `free:${floor.id}`, length_mm: 600, width_mm: 600 });
    let fin = optionsViewOf(c.parts, c.component.settings).options[0].finishes.find(f => f.surface === `free:${floor.id}`)!;
    expect(fin.bands[0]).toMatchObject({ kind: 'tiles', product: 'tile-600x600' });
    c = run(c, 'cladding.setTileSize', { surface: `free:${floor.id}`, band: fin.bands[0].id, length_mm: 300, width_mm: 600 });
    fin = optionsViewOf(c.parts, c.component.settings).options[0].finishes.find(f => f.surface === `free:${floor.id}`)!;
    expect(fin.bands).toHaveLength(1);
    expect(fin.bands[0].product).toBe('tile-300x600');
    expect(CladdingPart.parse(c.parts[CLADDING]).products.find(p => p.id === 'tile-300x600')).toMatchObject({ kind: 'tile', length_mm: 300, width_mm: 600, name: 'Tile 300 × 600 mm' });
  });
  it('the variant summary is English with units and the waste allowance', () => {
    const s = optionSummary(null, { 'finishes.area_m2': 4.32, 'tiles.pieces': 14, 'tiles.cuts': 6, 'tiles.small': 0, 'tiles.waste_pct': 10, 'finishes.unfinished': 4 });
    expect(s).toBe('4.32 m² of finishes; tiles 14 pcs, 6 cut (0 below the minimum), waste 10%; 4 surfaces without a finish');
    expect(optionSummary(null, {})).toBe('0 m² of finishes');
  });
});

const apply = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => {
  const def = cladding.commands.find(x => x.type === type)!;
  return { ...c, parts: { ...c.parts, ...def.apply({ component: c.component, at: '2026-01-01T00:00:00Z', author: 'owner', claim: { status: 'assumed', intent: 'change' } }, c.parts, def.schema.parse(payload) as never).parts } };
};
const roomCase = () => {
  let c = freeWallCase(cladding).component;
  c = apply(c, 'cladding.addFreeRoom', { width_mm: 2500, length_mm: 1900, height_mm: 2500 });
  const floor = CladdingPart.parse(c.parts[CLADDING]).surfaces.find(s => s.name === 'Room – floor')!;
  return { c, floor: `free:${floor.id}` };
};
const finOf = (c: LoadedComponent, urn: string) => optionsViewOf(c.parts, c.component.settings).options[0].finishes.find(f => f.surface === urn)!;

describe('review fixes: sizes never replace a product silently', () => {
  it('a board band stays boards; a named local board needs an explicit replace', () => {
    let { c, floor } = roomCase();
    c = apply(c, 'cladding.addProduct', { id: 'oak', name: 'Oak plank', kind: 'board', length_mm: 1200, width_mm: 190, pack: { m2: 2.28 } });
    c = apply(c, 'cladding.assignProduct', { surface: floor, product: 'oak', productKind: 'board' });
    expect(finOf(c, floor).bands[0]).toMatchObject({ kind: 'boards', product: 'oak' });
    expect(() => apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 1000, width_mm: 200 })).toThrow(/Replace with a plain 1000 × 200 mm piece/);
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 1000, width_mm: 200, replace: true });
    expect(finOf(c, floor).bands[0]).toMatchObject({ kind: 'boards', product: 'board-1000x200' });
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 1400, width_mm: 200 });   // a plain board: no replace needed
    expect(finOf(c, floor).bands[0]).toMatchObject({ kind: 'boards', product: 'board-1400x200' });
    expect(CladdingPart.parse(c.parts[CLADDING]).products.find(p => p.id === 'oak')).toMatchObject({ pack: { m2: 2.28 } });   // the named product is untouched
  });
  it('sizing a surface with only a paint band changes that band (explicitly) instead of adding an overlapping one', () => {
    let { c, floor } = roomCase();
    c = apply(c, 'cladding.addProduct', { id: 'white', name: 'White paint', kind: 'paint', coverage: 10 });
    c = apply(c, 'cladding.assignProduct', { surface: floor, product: 'white', productKind: 'paint' });
    expect(() => apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 600, width_mm: 600 })).toThrow(/White paint/);
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 600, width_mm: 600, replace: true });
    expect(finOf(c, floor).bands).toHaveLength(1);
    expect(finOf(c, floor).bands[0]).toMatchObject({ kind: 'tiles', product: 'tile-600x600' });
  });
  it('a library tile is never replaced without replace: true', () => {
    let { c, floor } = roomCase();
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 600, width_mm: 600 });
    const b = finOf(c, floor).bands[0];
    c = apply(c, 'cladding.setBand', { surface: floor, band: { ...b, product: 'demo/lib#tile-a' } });
    expect(() => apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 300, width_mm: 600 })).toThrow(/own size/);
    const r = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 300, width_mm: 600, replace: true });
    expect(finOf(r, floor).bands[0]).toMatchObject({ kind: 'tiles', product: 'tile-300x600' });
  });
});

describe('review fixes: who placed the start point', () => {
  const plan = (c: LoadedComponent, includeHand = false) => {
    const { part, options } = readCladding(c.parts, c.component.settings);
    const { ctx, layouts } = layoutAll(part, options, {}, [c.parts[CLADDING], c.parts['finishes.yaml'], c.parts['options.yaml'], options.active, Math.random()]);
    return planOptimiseAll(layouts[0].surfaces.filter(s => s.design && s.layout).map(s => ({ name: s.rec.name, urn: s.rec.urn,
      bands: s.design!.bands.map((bd, i) => ({ id: bd.id, kind: bd.kind, origin: bd.origin, ...(bd.originSet ? { originSet: bd.originSet } : {}), region: s.layout!.bands[i].region, spec: bandSpec(bd, ctx.products) })) })),
    { minCut: part.minCut, patterns: ctx.patterns }, includeHand);
  };
  const run = (c: LoadedComponent, p: ReturnType<typeof plan>) => p.payloads.reduce((acc, x) => apply(acc, 'cladding.setOrigin', x), c);
  it('setOrigin records hand by default and auto for the optimiser', () => {
    let { c, floor } = roomCase();
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 600, width_mm: 300 });
    expect(finOf(apply(c, 'cladding.setOrigin', { surface: floor, origin: [10, 10] }), floor).bands[0].originSet).toBe('hand');
    expect(finOf(apply(c, 'cladding.setOrigin', { surface: floor, origin: [10, 10], source: 'auto' }), floor).bands[0].originSet).toBe('auto');
  });
  it('optimise all → change the tile size → optimise all again improves (automatic start points are not "hand")', () => {
    let { c, floor } = roomCase();
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 598, width_mm: 298 });
    const p1 = plan(c);
    expect(p1.report).toMatch(/narrow cuts 11 → 0, cut tiles 11 → 17 \(more cuts, but none too narrow\)/);
    expect(p1.payloads.length).toBe(1);
    c = run(c, p1);
    expect(finOf(c, floor).bands[0].originSet).toBe('auto');
    c = apply(c, 'cladding.setTileSize', { surface: floor, length_mm: 448, width_mm: 448 });
    const p2 = plan(c);
    expect(p2.payloads.length).toBe(1);
    expect(p2.report).not.toMatch(/kept the start point/);
    // a start point the person placed is kept unless asked
    c = apply(c, 'cladding.setOrigin', { surface: floor, origin: [37, 11] });
    const p3 = plan(c);
    expect(p3.payloads).toHaveLength(0);
    expect(p3.report).toMatch(/kept the start point you placed on Room – floor/);
    expect(plan(c, true).payloads).toHaveLength(1);
  });
});

describe('review fixes: symmetry only breaks ties', () => {
  it('never more narrow cuts; more cut tiles only to remove narrow ones (and then said), for many sizes and starts', () => {
    for (const [w, h] of [[2500, 1200], [1900, 2500], [3130, 870]]) for (const [L, W] of [[598, 298], [298, 298], [1198, 598], [148, 148]]) for (const o of [[0, 0], [37, 11], [400, 250]] as [number, number][]) {
      const region = surfaceRegion({ outline: rect(0, 0, w, h) });
      const r = optimiseStart(region, { id: 'B1', kind: 'tiles', product: 't', from_mm: 0, to_mm: h, tile: { length_mm: L, width_mm: W }, joint_mm: 2, pattern: 'grid', origin: o }, { minCut: { fraction: 1 / 3, mm: 200 } });
      expect(r.after.small).toBeLessThanOrEqual(r.before.small);
      if (r.after.cuts > r.before.cuts) {
        expect(r.after.small).toBeLessThan(r.before.small);
        expect(optimiseReport('S', r)).toMatch(/more cuts, but none too narrow/);
      }
      if (r.after.small === r.before.small) expect(r.after.cuts).toBeLessThanOrEqual(r.before.cuts);
    }
  });
});

describe('review fixes: product ids', () => {
  it('transliterates Polish letters', () => {
    expect(productSlug('Płytka łazienkowa Żółta 60×30')).toBe('plytka-lazienkowa-zolta-60-30');
  });
});
