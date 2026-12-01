// Finishes beyond tiles (owner priority): every family's quantities, trims, build-up, cost, FinishLayout 1.1.
import { describe, expect, it } from 'vitest';
import { computeAll, type LoadedComponent } from '../../sdk';
import { contracts } from '../../contracts';
import type { FinishLayoutV1_1 } from '../../contracts/r2';
import type { Quantities } from '../../contracts/money';
import { ceilingQuantity, layerQuantities, skirtingWithCorners, slatQuantity, wallpaperQuantity } from '../../kernel/tiles';
import cladding from './index';
import { fullRoomCase, freeWallCase } from './fixtures';
import { layoutAll, readCladding } from './engine';

const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => {
  const cmd = cladding.commands.find(x => x.type === type)!;
  const r = cmd.apply({ component: c.component, at: '2026-01-01T00:00:00Z', author: 'owner' }, c.parts, cmd.schema.parse(payload));
  return { component: { ...c.component, settings: r.settings ?? c.component.settings }, parts: r.parts };
};

describe('kernel finish quantities', () => {
  it('wallpaper: drops per run, repeat-rounded drop length, rolls', () => {
    const [drops, rolls] = wallpaperQuantity([2400, 2650], 2550, { width_mm: 530, length_mm: 10050 }, 640, 'straight');
    expect(drops.qty).toBe(5 + 5);                       // ⌈2400/530⌉ + ⌈2650/530⌉
    // drop 2650 → 5 × 640 = 3200 mm; 3 drops per roll; 10 drops → 4 rolls
    expect(rolls.qty).toBe(4);
  });
  it('slats: count across the run with gap, battens', () => {
    const [sl, bat] = slatQuantity([2400], 2550, { width_mm: 30, gap_mm: 15, length_mm: 2700 }, 'vertical', 600, 0);
    expect(sl.qty).toBe(Math.ceil(2400 / 45));
    expect(bat.qty).toBeCloseTo((Math.ceil(2550 / 600) + 1) * 2.4, 6);
  });
  it('plasterboard ceiling with drop, levels, cove and hatch', () => {
    const lines = ceilingQuantity('plasterboard', 2650 * 2400, 10100, { drop_mm: 100, levels: 2, cove: { width_mm: 150, led: true }, hatches: 1 });
    expect(lines.map(l => l.role)).toEqual(['boards', 'cd', 'ud', 'hangers', 'cove', 'hatches']);
    expect(lines[0].qty).toBe(Math.ceil((6.36 + 10.1 * 0.1 * 2) * 1.1 / 3.12));
  });
  it('floor build-up gives the finished floor level; skirting corners include door ends', () => {
    expect(layerQuantities(6.36e6, [{ material: 'Wylewka', thickness_mm: 50 }, { material: 'Styropian', thickness_mm: 30 }]).finishedLevel_mm).toBe(80);
    expect(layerQuantities(6.36e6, [{ material: 'Wylewka', thickness_mm: 50 }]).lines[0]).toMatchObject({ unit: 'm3', qty: Math.round(6.36 * 0.05 * 1.05 * 100) / 100 });
    expect(skirtingWithCorners(10100, [800], 4)[2].qty).toBe(6);
  });
});

describe('Finishes component – every family in one room', () => {
  const c = fullRoomCase(cladding);
  const out = computeAll(cladding, c.component, c.inputs);
  it('publishes FinishLayout 1.1 with the new kinds, build-up level, trims and colours', () => {
    expect(contracts.resolve('FinishLayout@^1')!.version).toBe('1.1.0');
    const r = contracts.resolve('FinishLayout@^1')!.schema.safeParse(out.layout);
    expect(r.success).toBe(true);
    const f = out.layout as FinishLayoutV1_1;
    const kinds = new Set(f.finishes.flatMap(x => x.bands.map(b => b.kind)));
    for (const k of ['boards', 'paint', 'wallpaper', 'slats', 'tiles', 'ceiling']) expect(kinds.has(k as never), k).toBe(true);
    const floor = f.finishes.find(x => x.surface.endsWith('R90.F'))!;
    expect(floor.finishedLevel_mm).toBe(88);                   // 50 + 30 + 0 + 8 mm laminate
    expect(floor.expansionGap_mm).toBe(10);
    expect(floor.trims!.find(t => t.kind === 'skirting')).toMatchObject({ length_m: 9.3, height_mm: 80, corners: 6 });
    expect(floor.trims!.find(t => t.kind === 'transition')!.length_m).toBe(0.8);
    expect(f.finishes.find(x => x.surface.endsWith('R90.S1'))!.bands[0].colour).toEqual({ system: 'NCS', code: 'S 1005-Y20R', hex: '#E9E3D5' });
    expect(f.finishes.find(x => x.surface.endsWith('R90.C'))!.trims![0]).toMatchObject({ kind: 'cornice', length_m: 10.1 });
    // laminate is laid as pieces (boards), so the 3D and the sheets can draw it
    expect(floor.pieces.length).toBeGreaterThan(20);
  });
  it('Quantities: litres with coats and primer, wallpaper rolls, slats + battens, laminate packs, build-up m³, ceiling profiles, trims; cost from prices', () => {
    const q = out.quantities as Quantities;
    const byItem = (re: RegExp) => q.lines.filter(l => re.test(l.item));
    expect(byItem(/Farba lateksowa \(NCS S 1005-Y20R\)$/)[0].unit).toBe('l');
    expect(byItem(/^Grunt/)[0].qty).toBeGreaterThan(0);
    expect(byItem(/^Tapeta flizelinowa$/)[0]).toMatchObject({ unit: 'pcs' });
    expect(byItem(/łaty montażowe/)[0].unit).toBe('m');
    expect(byItem(/Panele laminowane.*opakowania/)[0].qty).toBeGreaterThan(0);
    expect(byItem(/^Wylewka 50 mm$/)[0].unit).toBe('m3');
    expect(byItem(/profili CD 60/)[0].unit).toBe('m');
    expect(byItem(/kanału LED/)[0].qty).toBe(10.1);
    expect(byItem(/listwa przypodłogowa/)[0].qty).toBe(9.3);
    expect(byItem(/gzyms/)[0].qty).toBe(10.1);
    expect(q.lines.some(l => /koszt \d+\.\d\d zł/.test(l.derivation))).toBe(true);
    for (const l of q.lines) expect(l.derivation.length, l.id).toBeGreaterThan(0);
    const r = contracts.resolve('Quantities@^1')!.schema.safeParse(q);
    expect(r.success).toBe(true);
  });
  it('variants carry area, cost and unfinished surfaces per option', () => {
    const v = out.variants as { options: { measures: Record<string, number>; summary: string }[] };
    expect(v.options[0].measures['finishes.cost_pln']).toBeGreaterThan(0);
    expect(v.options[0].measures['finishes.unfinished']).toBe(0);
    expect(v.options[0].summary).toMatch(/m² wykończeń/);
  });
});

describe('one click for a whole room; trims and details', () => {
  it('applyToSurfaces puts one product on every surface; product family sets band kind and defaults', () => {
    let c = freeWallCase(cladding).component;
    c = run(c, 'cladding.addFreeSurface', { name: 'Ściana 2', kind: 'wall', width_mm: 3000, height_mm: 2600 });
    c = run(c, 'cladding.addProduct', { id: 'paper', name: 'Tapeta', kind: 'wallpaper', roll: { width_mm: 530, length_mm: 10050 } });
    c = run(c, 'cladding.applyToSurfaces', { surfaces: ['free:F1', 'free:F2'], product: 'paper', productKind: 'wallpaper' });
    const v = readCladding(c.parts, c.component.settings).options.options[0];
    expect(v.finishes.map(f => f.bands[0].kind)).toEqual(['wallpaper', 'wallpaper']);
    expect(v.finishes[1].bands[0].module).toEqual({ width_mm: 530, match: 'straight' });
    const { layouts } = layoutAll(readCladding(c.parts, c.component.settings).part, readCladding(c.parts, c.component.settings).options, {});
    expect(layouts[0].quantities.find(q => q.product === 'paper')!.qty).toBeGreaterThan(0);
  });
  it('setTrims adds and removes trims and the expansion gap', () => {
    let c = freeWallCase(cladding).component;
    c = run(c, 'cladding.setTrims', { surface: 'free:F1', trims: [{ kind: 'edge', product: 'edge-alu' }], expansionGap_mm: 8 });
    let f = readCladding(c.parts, c.component.settings).options.options[0].finishes[0];
    expect(f.trims).toEqual([{ kind: 'edge', product: 'edge-alu' }]);
    expect(f.expansionGap_mm).toBe(8);
    c = run(c, 'cladding.setTrims', { surface: 'free:F1', trims: [], expansionGap_mm: null });
    f = readCladding(c.parts, c.component.settings).options.options[0].finishes[0];
    expect(f.trims).toBeUndefined();
    expect(f.expansionGap_mm).toBeUndefined();
  });
});
