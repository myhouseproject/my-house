// Cladding plugin: conformance kit, 300-step command fuzz, outputs against the frozen contracts.
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { runConformance, formatReport } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import { computeAll } from '../../sdk';
import cladding from './index';

describe('cladding – conformance', () => {
  it('passes the conformance kit', async () => {
    const r = await runConformance(cladding);
    expect(r.ok, formatReport(r)).toBe(true);
  });
});

describe('cladding – outputs', () => {
  it('every fixture computes outputs valid against their contracts', async () => {
    for (const c of (await cladding.fixtures!()).cases) {
      const out = computeAll(cladding, c.component, c.inputs);
      for (const o of cladding.manifest.ports.outputs) {
        const r = contracts.resolve(o.contract)!.schema.safeParse(out[o.name]);
        expect(r.success, `${c.name} ${o.name}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))}`).toBe(true);
      }
    }
  });
});

describe('cladding – 300-step fuzz', () => {
  it('random commands with undo/redo keep invariants', async () => {
    for (const [i, c] of (await cladding.fixtures!()).cases.slice(0, 3).entries()) {
      const r = runFuzz(cladding, { fixture: { component: c.component, inputs: c.inputs }, steps: 300, seed: 11 + i });
      expect(r.ok, formatFuzzReport(r)).toBe(true);
    }
  }, 120000);
});

describe('cladding reads a whole Library catalogue (ProductRef 1.1, R2 integration)', () => {
  it('lists every claddable product of `products[]`, skips fittings, uses the latest price', async () => {
    const { productsOf } = await import('./engine');
    const pay = { product: { urn: 'w/lib#t1', name: 'T1', prices: [], assets: [] }, products: [
      { urn: 'w/lib#t1', name: 'T1', category: 'tile', actual_mm: { w: 598, h: 1198 }, prices: [{ amount: 90, currency: 'PLN', unit: 'm2', date: '2026-01-01' }, { amount: 80, currency: 'PLN', unit: 'm2', date: '2026-03-01' }], assets: [], status: 'ordered' },
      { urn: 'w/lib#t2', name: 'T2', category: 'tile', actual_mm: { w: 600, h: 600 }, prices: [], assets: [] },
      { urn: 'w/lib#bat', name: 'Bateria', category: 'fixture', prices: [], assets: [] },
    ] };
    const list = productsOf({ minCut: { fraction: 1 / 3, mm: 200 }, kerf_mm: 3, products: [], surfaces: [], patterns: [], accepted: [] } as never, { products: [{ connectorId: 'c', payload: pay }] });
    expect(list.map(p => [p.id, p.length_mm, p.price?.amount, p.status])).toEqual([['w/lib#t1', 1198, 80, 'ordered'], ['w/lib#t2', 600, undefined, 'project']]);
  });
});

describe('cladding maps library finish kinds (paint, plaster, boards, panels, trims)', () => {
  it('kind, module size, coverage and pack come from the product specs', async () => {
    const { productsOf } = await import('./engine');
    const products = [
      { urn: 'w/lib#farba', name: 'Farba', category: 'paint', paint: { system: 'NCS', code: 'S 0502-Y', coverage_m2_per_l: 12, coats: 2, cans_l: [10, 2.5], hex: '#EEEAE0' }, prices: [], assets: [] },
      { urn: 'w/lib#mc', name: 'Mikrocement', category: 'plaster', plaster: { consumption_kg_m2: 2.2, bag_kg: 20 }, prices: [], assets: [] },
      { urn: 'w/lib#deska', name: 'Deska', category: 'board', board: { length_mm: 2200, width_mm: 190, layouts: ['straight'] }, pack: { pcs: 6, m2: 2.508 }, prices: [], assets: [] },
      { urn: 'w/lib#lamele', name: 'Lamele', category: 'panel', panel: { module_width_mm: 300, length_mm: 2700, gap_mm: 10 }, prices: [], assets: [] },
      { urn: 'w/lib#listwa', name: 'Listwa', category: 'trim', trim: { profile: 'MDF', piece_length_mm: 2400, height_mm: 100 }, prices: [], assets: [] },
    ];
    const list = productsOf({ minCut: { fraction: 1 / 3, mm: 200 }, kerf_mm: 3, products: [], surfaces: [], patterns: [], accepted: [] } as never, { products: [{ connectorId: 'c', payload: { product: products[0], products } }] });
    expect(list.map(p => [p.kind, p.length_mm, p.width_mm, p.coverage, p.pack])).toEqual([
      ['paint', undefined, undefined, 12, { l: 10 }], ['plaster', undefined, undefined, 2.2, { kg: 20 }], ['board', 2200, 190, undefined, { pcs: 6, m2: 2.508 }],
      ['panel', 2700, 310, undefined, undefined], ['skirting', 2400, 100, undefined, undefined]]);
    expect(list[0].color).toBe('#EEEAE0');
  });
});

describe('cladding surface list area (UX batch 3)', () => {
  it('shows the SurfaceSet net area before a finish is assigned, the finished region after', async () => {
    const { surfacesOf, surfaceArea_m2 } = await import('./engine');
    const { demoSurfaces, demoCladding } = await import('./fixtures');
    const recs = surfacesOf(demoCladding(), { surfaces: [{ connectorId: 'c', payload: demoSurfaces }] });
    const wall = recs.find(r => r.urn.endsWith('R90.S1'))!;
    expect(wall.netArea_m2).toBe(5.118);
    expect(surfaceArea_m2({ rec: wall })).toBeCloseTo(5.118, 3);
    // a finished region wins
    expect(surfaceArea_m2({ rec: wall, layout: { region: [{ outer: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]], holes: [] }] } })).toBeCloseTo(1, 6);
    // free-form surface (no netArea_m2): outline minus holes
    expect(surfaceArea_m2({ rec: { outline: [[0, 0], [2400, 0], [2400, 2100], [0, 2100]], holes: [] } })).toBeCloseTo(5.04, 6);
  });
});

describe('one owner of a product: "New product" goes into the Catalog', () => {
  it('every kind it maps is read back from the Catalog as the same kind and size', async () => {
    const { productsOf } = await import('./engine');
    const { toCatalogProduct } = await import('./catalogProduct');
    const { ProductKind } = await import('./model');
    const kept: string[] = [];
    for (const kind of ProductKind.options) {
      const cat = toCatalogProduct({ id: `p-${kind}`, name: `My ${kind}`, kind, length_mm: 600, width_mm: 300 });
      if (!cat) { kept.push(kind); continue; }
      const list = productsOf({ minCut: { fraction: 1 / 3, mm: 200 }, kerf_mm: 3, products: [], surfaces: [], patterns: [], accepted: [] } as never,
        { products: [{ connectorId: 'c', payload: { products: [{ ...cat, urn: `w/lib#${cat.id}` }] } }] });
      expect(list.map(p => p.kind), kind).toEqual([kind]);
      if (['tile', 'stone', 'laminate', 'vinyl'].includes(kind)) expect([list[0].length_mm, list[0].width_mm], kind).toEqual([600, 300]);
    }
    // a name that looks like another family does not change the kind (tags first)
    for (const [kind, name] of [['primer', 'Grunt pod gips'], ['laminate', 'Lamele dąb']]) {
      const cat = toCatalogProduct({ id: 'x', name, kind })!;
      const list = productsOf({ minCut: { fraction: 1 / 3, mm: 200 }, kerf_mm: 3, products: [], surfaces: [], patterns: [], accepted: [] } as never,
        { products: [{ connectorId: 'c', payload: { products: [{ ...cat, urn: 'w/lib#x' }] } }] });
      expect(list[0].kind, name).toBe(kind);
    }
    expect(kept.sort()).toEqual(['acoustic', 'cornice', 'layer', 'profile', 'veneer']);
  });
});
