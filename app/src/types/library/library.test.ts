import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent, type ProjectState } from '../../sdk';
import { runConformance, formatReport } from '../../sdk/conformance';
import { runFuzz, formatFuzzReport } from '../../sdk/fuzz';
import { contracts, ProductRefV1_1, TypeLibraryV1_1, productsOf } from '../../contracts';
import library from './index';
import { DEMO_LIBRARY, libraryComponent } from './fixtures';
import { LibraryPart, latestPrice } from './model';
import { pricePerM2 } from './labels';
import { usedIn, filterProducts, downstream } from './usage';
import { analyse, convexHull, decimate, guessUnit, normalisingMatrix, apply, footprintSymbol } from './geometry';

const demo = () => libraryComponent(library, 'lib', DEMO_LIBRARY);
const lib = (c: LoadedComponent) => LibraryPart.parse(c.parts['library.yaml']);
const next = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(library, c, type, payload as never) });

describe('library (E31-F01-S01)', () => {
  it('publishes the whole catalogue as ProductRef 1.1 (valid as 1.0 too) with stable URNs', () => {
    const out = computeOutput(library, demo(), 'products') as { product: { urn: string }; products: { urn: string; name: string }[]; library: { revision: number } };
    expect(ProductRefV1_1.schema.safeParse(out).success).toBe(true);
    expect(contracts.get('ProductRef', '1.0.0')!.schema.safeParse(out).success).toBe(true);
    expect(out.products).toHaveLength(17);
    expect(out.product.urn).toBe('demo/lib#demo-marmur-120x60');
    expect(productsOf(out)[0].urn).toBe(out.product.urn);
    // rename keeps the URN; revision grows
    const renamed = next(demo(), 'library.updateProduct', { id: 'demo-marmur-120x60', patch: { name: 'Nowa nazwa' } });
    const out2 = computeOutput(library, renamed, 'products') as typeof out;
    expect(out2.products[0]).toMatchObject({ urn: 'demo/lib#demo-marmur-120x60', name: 'Nowa nazwa' });
    expect(out2.library.revision).toBe(out.library.revision + 1);
  });
  it('empty library publishes a valid placeholder and an empty catalogue', () => {
    const c = libraryComponent(library, 'e', { ...DEMO_LIBRARY, products: [] });
    const out = computeOutput(library, c, 'products') as { products: unknown[] };
    expect(out.products).toEqual([]);
    expect(contracts.resolve('ProductRef@^1')!.schema.safeParse(out).success).toBe(true);
  });
  it('TypeLibrary 1.1 with nominal/structural sizes; patterns include the FinishLayout ids', () => {
    const t = computeOutput(library, demo(), 'types') as { wallTypes: unknown[]; slabTypes: unknown[]; openingTypes: { width_mm: number; nominal: unknown }[] };
    expect(TypeLibraryV1_1.schema.safeParse(t).success).toBe(true);
    expect(t.wallTypes).toHaveLength(2); expect(t.slabTypes).toHaveLength(1);
    expect(t.openingTypes[0]).toMatchObject({ width_mm: 900, nominal: { width_mm: 800, height_mm: 2000 } });
    const p = computeOutput(library, demo(), 'patterns') as { patterns: { id: string }[] };
    expect(p.patterns.map(x => x.id)).toEqual(['grid', 'brick-1/2', 'brick-1/3', 'herringbone', 'chevron']);
  });
  it('prices: dated observations with source, latest wins, per-m² derivation', () => {
    const l = lib(demo());
    expect(latestPrice(l.products[0])!.amount).toBe(109);
    expect(pricePerM2(l.products[2])).toBeCloseTo(1450 / (1.198 * 2.798), 1);
    const c = next(demo(), 'library.addPrice', { id: 'demo-marmur-120x60', price: { amount: 99, currency: 'PLN', unit: 'm2', date: '2026-03-01', source: 'Oferta X' } });
    expect(latestPrice(lib(c).products[0])!.amount).toBe(99);
    expect(() => applyCommand(library, demo(), 'library.addPrice', { id: 'demo-marmur-120x60', price: { amount: 1, currency: 'PLN', unit: 'm2', date: '1.3.2026', source: 'x' } })).toThrow();
    const r = next(c, 'library.removePrice', { id: 'demo-marmur-120x60', index: 2 });
    expect(lib(r).products[0].prices).toHaveLength(2);
  });
  it('import merges by id; add mode suffixes clashes', () => {
    const merged = next(demo(), 'library.import', { library: { products: [{ ...DEMO_LIBRARY.products[0], name: 'X' }] }, mode: 'merge' });
    expect(lib(merged).products.filter(p => p.id === 'demo-marmur-120x60').map(p => p.name)).toEqual(['X']);
    const added = next(demo(), 'library.import', { library: { products: [DEMO_LIBRARY.products[0]] }, mode: 'add' });
    expect(lib(added).products.map(p => p.id)).toContain('demo-marmur-120x60-2');
  });
  it('geometry sets size, model asset and the plan symbol from the footprint; null removes them', () => {
    const g = { blob: 'blobs/x.glb', format: 'glb', bbox_m: { min: [-0.3, 0, -0.2], max: [0.3, 0.8, 0.2] }, footprint_mm: [[-300, -200], [300, -200], [300, 200], [-300, 200]], triangles: 10 };
    const c = next(demo(), 'library.setGeometry', { id: 'demo-szafka-80', geometry: g });
    const l = lib(c), p = l.products.find(x => x.id === 'demo-szafka-80')!;
    expect(p.size_mm).toEqual({ w: 600, d: 400, h: 800 });
    expect(p.assets).toEqual([{ kind: 'model', blob: 'blobs/x.glb' }]);
    expect(l.symbols.find(s => s.id === 'sym-demo-szafka-80')!.footprint_mm).toHaveLength(4);
    const r = lib(next(c, 'library.setGeometry', { id: 'demo-szafka-80', geometry: null }));
    expect(r.products.find(x => x.id === 'demo-szafka-80')!.geometry).toBeUndefined();
    expect(r.symbols.some(s => s.id === 'sym-demo-szafka-80')).toBe(false);
  });
  it('hygiene checks flag tiles without actual size and products without a price', () => {
    const c = next(demo(), 'library.updateProduct', { id: 'demo-marmur-120x60', patch: {}, unset: ['actual_mm'] });
    const probs = library.checks![0].run({ componentId: 'lib', workspace: 'demo', typeVersion: '1', settings: {}, log: () => undefined }, c.parts, {});
    expect(probs.map(p => p.id)).toEqual(expect.arrayContaining(['library.size.lib.demo-marmur-120x60', 'library.price.lib.demo-szafka-80']));
  });
});

describe('library hub (E31-F01-S05): used in, filters', () => {
  const project = (): ProjectState => {
    const l = demo();
    const mk = (id: string, type: string, src: string | null, parts: Record<string, unknown>) => ({
      component: { schema: 'myhouse.component/1' as const, id, workspace: 'demo', type: { id: type, version: '1.0.0' }, name: id.toUpperCase(), parts: [], settings: {},
        connectors: src ? [{ id: 'c', target: { port: 'products' }, source: { component: src, port: 'products' }, policy: 'live' as const }] : [],
        lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' } } },
      parts: parts as never,
    });
    return {
      workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'D', kind: 'sandbox', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] },
      components: {
        lib: l,
        clad: mk('clad', 'myhouse.cladding', 'lib', { 'cladding.yaml': { bands: [{ product: 'demo-marmur-120x60' }] } }),
        costs: mk('costs', 'myhouse.costs', 'clad', { 'c.yaml': { lines: ['demo/lib#demo-marmur-120x60', 'demo-marmur-120x60-2'] } }),
        other: mk('other', 'myhouse.bathroom', null, { 'b.yaml': { x: 'demo-wanna-180' } }),
      },
    };
  };
  it('downstream lineage (direct and indirect), only components that mention the product', () => {
    const p = project();
    expect([...downstream(p, 'lib')]).toEqual([['clad', true], ['costs', false]]);
    const u = usedIn(p, 'lib', lib(p.components.lib));
    expect(u.get('demo-marmur-120x60')!.map(x => x.component)).toEqual(['clad', 'costs']);
    expect(u.get('demo-wanna-180')).toEqual([]);                    // not connected → not lineage
  });
  it('filters by text, category, size, supplier, price and use', () => {
    const l = lib(demo()), u = usedIn(project(), 'lib', l);
    const price = (p: typeof l.products[number]) => latestPrice(p)?.amount;
    expect(filterProducts(l.products, { category: 'tile' }).length).toBe(3);
    expect(filterProducts(l.products, { size: '120×60' }).map(p => p.id)).toEqual(['demo-marmur-120x60']);
    expect(filterProducts(l.products, { supplier: 'Armatura Demo' }).map(p => p.id)).toEqual(['demo-bateria-umyw']);
    expect(filterProducts(l.products, { priceMin: 100, priceMax: 200, category: 'tile' }, u, price).map(p => p.id)).toEqual(['demo-marmur-120x60', 'demo-marmur-120x120']);
    expect(filterProducts(l.products, { usedOnly: true }, u).map(p => p.id)).toEqual(['demo-marmur-120x60']);
    expect(filterProducts(l.products, { text: 'mosiądz' }).map(p => p.id)).toEqual(['demo-bateria-umyw']);
  });
});

describe('product geometry (E31-F01-S06)', () => {
  // a 600 × 900 × 400 mm box authored in millimetres, Z up, off-centre
  const box = (sx: number, sy: number, sz: number, o: [number, number, number]) => {
    const p: number[] = [];
    for (const x of [0, sx]) for (const y of [0, sy]) for (const z of [0, sz]) p.push(o[0] + x, o[1] + y, o[2] + z);
    return p;
  };
  it('guesses the unit, converts Z-up to Y-up and puts the pivot at the floor centre', () => {
    const pos = box(600, 400, 900, [1000, 2000, 50]);          // x 600, y(depth) 400, z(up) 900 – mm, Z up
    const a = analyse(pos, null, { up: 'z' });
    expect(a.unit).toBe('mm');
    expect(a.bbox.min[1]).toBeCloseTo(0, 6);
    expect(a.bbox.max[1]).toBeCloseTo(0.9, 6);                   // height along Y
    expect(a.bbox.max[0] - a.bbox.min[0]).toBeCloseTo(0.6, 6);
    expect(a.bbox.max[2] - a.bbox.min[2]).toBeCloseTo(0.4, 6);
    expect(a.bbox.min[0] + a.bbox.max[0]).toBeCloseTo(0, 6);
    expect(a.footprint).toHaveLength(4);
    expect(guessUnit({ min: [0, 0, 0], max: [0.6, 0.9, 0.4] })).toBe('m');
    expect(guessUnit({ min: [0, 0, 0], max: [60, 90, 40] })).toBe('cm');
    const m = normalisingMatrix({ min: [0, 0, 0], max: [2, 1, 1] }, 'm', 'y');
    expect(apply(m, [0, 0, 0])).toEqual([-1, 0, -0.5]);
  });
  it('convex hull, decimation LOD and symbol', () => {
    expect(convexHull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2], [1, 0]])).toEqual([[0, 0], [2, 0], [2, 2], [0, 2]]);
    // a finely subdivided strip collapses to fewer triangles
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= 100; i++) pos.push(i / 100, 0, 0, i / 100, 0.01, 0);
    for (let i = 0; i < 100; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const d = decimate(pos, idx, 0.1);
    expect(d.indices.length / 3).toBeLessThan(200);
    const sym = footprintSymbol('x', 'X', { blob: 'b', format: 'glb', bbox_m: { min: [-0.5, 0, -0.25], max: [0.5, 1, 0.25] } });
    expect(sym.footprint_mm).toEqual([[-500, -250], [500, -250], [500, 250], [-500, 250]]);
  });
});

describe('library – conformance kit and 300-step fuzz', () => {
  it('passes the conformance kit', async () => {
    const r = await runConformance(library);
    expect(r.ok, formatReport(r)).toBe(true);
  }, 30_000);
  it('300-step command fuzz from the demo library and from blank', async () => {
    const fx = (await library.fixtures!()).cases[0];
    for (const fixture of [{ component: fx.component, inputs: fx.inputs }, undefined]) {
      const r = runFuzz(library, { fixture, steps: 300, seed: 11 });
      expect(r.ok, formatFuzzReport(r)).toBe(true);
      expect(r.applied).toBeGreaterThan(100);
    }
  }, 60_000);
});

describe('legacy catalogue import (E31-F01-S02) – synthetic shapes', () => {
  it('maps tile formats, fittings, textures and owner prices to a valid library part', async () => {
    const { legacyToLibrary, parsePriceCsv } = await import('./legacy');
    const prices = parsePriceCsv('id;amount;unit;date;source\nacme-alpha-60x120;99,90;m2;2026-03-01;Sklep A;Hurt A\nFX-1;450;pcs;2026-03-02;Oferta 12;;ordered\n');
    const { library: l, warnings } = legacyToLibrary({
      tiles: { provenance: { date: '2026-01-01' }, manufacturers: { acme: { name: 'Acme Ceramika', website: 'https://example.invalid', collections: { alpha: { name: 'Alpha', surfaces: ['MAT'], rectified: true,
        formats: [{ nominal_cm: '60x120', actual_mm: [598, 1198], thickness_mm: 8 }, { nominal_cm: '80x80', actual_mm: [798, 798], thickness_mm: 8 }] } } } } },
      fixtures: { provenance: { type: 'ordered', source_id: 'synthetic' }, fixtures: { mixer: { id: 'FX-1', manufacturer: 'Acme Armatura', name: 'Bateria', product_code: 'FX-1', quantity: 2 },
        tub: { id: 'TUB', name: 'Wanna', dimensions_mm: { length: 1700, width: 750, height: 600 } } } },
      atlases: [{ variant: 'acme_alpha', tile_format: '120x60', label: 'Alpha tex', tile_size_mm: [1200, 600], file: 'atlas-acme.jpg' }],
    }, { formats: ['120x60'], prices });
    expect(l.products.map(p => p.id)).toEqual(['acme-alpha-60x120', 'fx-1', 'tub']);
    expect(l.products[0]).toMatchObject({ actual_mm: { w: 1198, h: 598 }, thickness_mm: 8, nominal: '60×120', texture: { blob: 'import/textures/atlas-acme.jpg', size_mm: [1200, 600] }, prices: [{ amount: 99.9, supplier: 'Hurt A' }] });
    expect(l.products[1]).toMatchObject({ category: 'fixture', status: 'ordered', sku: 'FX-1', prices: [{ amount: 450, status: 'ordered' }] });
    expect(l.products[2].size_mm).toEqual({ w: 1700, d: 750, h: 600 });
    expect(warnings).toEqual(['tub: brak obserwacji ceny (dodaj wiersz w --prices albo w edytorze biblioteki)']);
    expect(l.templates[0].products).toEqual(['fx-1', 'tub']);
    expect(() => parsePriceCsv('x;1;kg;2026-01-01;s')).toThrow(/Zły wiersz/);
  });
});

describe('finish products of every kind (owner priority: not only tiles)', () => {
  it('each finish kind has a demo sample with its spec, published in ProductRef 1.1; hygiene asks for a missing spec', async () => {
    const { FINISH_SPEC } = await import('./model');
    const l = lib(demo());
    for (const [cat, spec] of Object.entries(FINISH_SPEC)) expect(l.products.some(p => p.category === cat && p[spec!]), cat).toBe(true);
    const out = computeOutput(library, demo(), 'products') as { products: Record<string, unknown>[] };
    expect(ProductRefV1_1.schema.safeParse(out).success).toBe(true);
    expect(out.products.find(p => p.id === 'demo-farba-biala')!.paint).toMatchObject({ system: 'NCS', code: 'S 0502-Y', coats: 2 });
    const bad = next(demo(), 'library.putProduct', { id: 'x-paint', name: 'Farba bez danych', category: 'paint', prices: [], assets: [], tags: [], status: 'assumed' });
    const probs = library.checks![0].run({ componentId: 'lib', workspace: 'demo', typeVersion: '1', settings: {}, log: () => undefined }, bad.parts, {});
    expect(probs.some(p => p.id === 'library.spec.lib.x-paint')).toBe(true);
  });
  it('finishQuantity turns areas and lengths into purchase units for every kind', async () => {
    const { finishQuantity, cansFor } = await import('../../contracts/r2b');
    const l = lib(demo()), P = (id: string) => l.products.find(p => p.id === id)!;
    // paint: 40 m² × 2 coats / 12 m²/l = 6.67 l → least paint: 5 + 1 + 1 l
    expect(finishQuantity(P('demo-farba-biala'), { area_m2: 40 })).toMatchObject({ unit: 'l', amount: 6.67, buy: 7, buyUnit: '5 l + 1 l + 1 l' });
    expect(cansFor(11, [10, 5, 2.5, 1])).toEqual([10, 1]);
    expect(finishQuantity(P('demo-mikrocement'), { area_m2: 20 })).toMatchObject({ unit: 'kg', amount: 44, buy: 3 });
    // wallpaper: 4 m wall × 2.6 m, offset repeat 64 cm → strips of 3.29 m, 3 per 10.05 m roll, 8 strips → 3 rolls
    expect(finishQuantity(P('demo-tapeta-zurawie'), { area_m2: 10.4, height_mm: 2600 })).toMatchObject({ unit: 'roll', amount: 8, buy: 3 });
    expect(finishQuantity(P('demo-lamele-dab'), { area_m2: 8.1 })).toMatchObject({ unit: 'pcs', amount: 10, buy: 3 });
    expect(finishQuantity(P('demo-deska-dab'), { area_m2: 20, wastePct: 8 })).toMatchObject({ unit: 'pack', buy: 9 });
    expect(finishQuantity(P('demo-wykladzina'), { area_m2: 14 })).toMatchObject({ unit: 'm', amount: 3.5 });
    expect(finishQuantity(P('demo-sufit-gk'), { area_m2: 6.2 })).toMatchObject({ unit: 'pcs', amount: 2, buyUnit: '2 płyt + 20 m profili' });
    expect(finishQuantity(P('demo-listwa-mdf'), { length_m: 14.2, wastePct: 5 })).toMatchObject({ unit: 'pcs', amount: 7 });
    expect(finishQuantity(P('demo-szafka-80'), {})).toBeUndefined();
  });
});

describe('new library starts with "Katalog podstawowy" (UX batch 3)', () => {
  const fresh = (): LoadedComponent => ({ ...libraryComponent(library, 'nowa', DEMO_LIBRARY), parts: library.definition.create({} as never, {}) as LoadedComponent['parts'] });
  it('create() seeds generic finishes of every kind, prices flagged orientacyjne, valid ProductRef', () => {
    const l = lib(fresh());
    expect(l.products.length).toBeGreaterThanOrEqual(10);
    const kinds = new Set(l.products.map(p => p.category));
    for (const k of ['tile', 'paint', 'board', 'panel', 'wallpaper', 'ceiling', 'trim', 'carpet']) expect(kinds).toContain(k);
    expect(l.products.every(p => !/demo/i.test(p.name) && !p.manufacturer && !p.supplier)).toBe(true);
    expect(l.products.every(p => p.prices.every(pr => /orientacyjn/i.test(pr.source)))).toBe(true);
    expect(ProductRefV1_1.schema.safeParse(computeOutput(library, fresh(), 'products')).success).toBe(true);
  });
  it('"Wyczyść / zacznij od pustej" empties it in one command; the catalogue can be loaded again', () => {
    const cleared = next(fresh(), 'library.clear', {});
    expect(lib(cleared).products).toEqual([]);
    expect(lib(cleared).patterns.length).toBeGreaterThan(0);
    expect(lib(cleared).revision).toBeGreaterThan(lib(fresh()).revision);
    expect(lib(next(cleared, 'library.loadStarter', {})).products.map(p => p.id)).toEqual(lib(fresh()).products.map(p => p.id));
  });
});

describe('Typy przegród: custom build-ups (assemblies editor)', () => {
  it('24 cm silikat + 20 cm EPS + plaster: thickness, U, published as a TypeLibrary wall type', async () => {
    const { assemblyCalc, autoName, COMMON_MATERIALS } = await import('./assemblies');
    const { applyCommand, computeOutput } = await import('../../sdk');
    const lib = (await import('./index')).default;
    const a = { id: 'sciana-silikat-eps', kind: 'wall' as const, name: '', layers: [
      { material: 'tynk-gipsowy', thickness_mm: 15, function: 'finish' as const }, { material: 'silikat', thickness_mm: 240, function: 'structure' as const },
      { material: 'eps', thickness_mm: 200, function: 'insulation' as const }, { material: 'tynk-cienkowarstwowy', thickness_mm: 5, function: 'finish' as const }] };
    const c = assemblyCalc(a, []);
    expect(c.thickness_mm).toBe(460);
    expect(c.u).toBeCloseTo(1 / (0.17 + 0.015 / 0.4 + 0.24 / 0.56 + 0.2 / 0.04 + 0.005 / 0.7), 3);
    expect(c.u!).toBeLessThan(0.2);
    expect(autoName(a, COMMON_MATERIALS)).toBe('Ściana 1,5 Tynk + 24 Bloczek + 20 Styropian + 0,5 Tynk');
    // unknown λ → no U, the material is named
    expect(assemblyCalc({ kind: 'wall', layers: [{ material: 'cos', thickness_mm: 100, function: 'structure' }] }, []).missing).toEqual(['cos']);
    // an air cavity counts with the ISO 6946 air-layer resistance
    expect(assemblyCalc({ kind: 'wall', layers: [{ material: 'silikat', thickness_mm: 240, function: 'structure' }, { material: 'pustka-powietrzna', thickness_mm: 40, function: 'other' }] }, []).u).toBeDefined();
    // publish through the existing TypeLibrary output
    const fx = (await lib.fixtures!()).cases[0];
    const parts = applyCommand(lib, fx.component, 'library.putAssembly', { ...a, name: 'Ściana 24 silikat + 20 EPS' } as never, { at: '2026-12-01T10:00:00Z', author: 'owner' });
    const types = computeOutput(lib, { ...fx.component, parts }, 'types', {}) as { wallTypes: { id: string; name: string; layers: { material: string; thickness_mm: number; function?: string }[] }[] };
    const w = types.wallTypes.find(x => x.id === 'sciana-silikat-eps')!;
    expect(w.layers.map(l => [l.material, l.thickness_mm, l.function])).toEqual([['tynk-gipsowy', 15, 'finish'], ['silikat', 240, 'structure'], ['eps', 200, 'insulation'], ['tynk-cienkowarstwowy', 5, 'finish']]);
  });
});

describe('H1 – wall types: auto-name follows the layers (B3), U limit for exterior walls only (M8/M9)', () => {
  const layers = [
    { material: 'tynk-gipsowy', thickness_mm: 15, function: 'finish' as const }, { material: 'silikat', thickness_mm: 300, function: 'structure' as const },
    { material: 'eps', thickness_mm: 260, function: 'insulation' as const }, { material: 'tynk-cienkowarstwowy', thickness_mm: 5, function: 'finish' as const }];
  it('the auto-name follows layer changes until the user renames; the id never changes', async () => {
    const { autoName, followName, COMMON_MATERIALS } = await import('./assemblies');
    const a = { id: 'sciana-1-5-tynk-24-bloczek', kind: 'wall' as const, name: '', layers };
    a.name = autoName(a, COMMON_MATERIALS);
    const next = followName(a, { ...a, layers: layers.map(l => (l.function === 'insulation' ? { ...l, thickness_mm: 200 } : l)) }, COMMON_MATERIALS);
    expect(next.id).toBe(a.id);
    expect(next.name).toBe('Ściana 1,5 Tynk + 30 Bloczek + 20 Styropian + 0,5 Tynk');
    const renamed = { ...a, name: 'Exterior wall – our house', named: true };
    expect(followName(renamed, { ...renamed, layers: layers.slice(0, 2) }, COMMON_MATERIALS).name).toBe('Exterior wall – our house');
  });
  it('U ≤ 0.20: stated for walls marked exterior, "To consider" when the use is guessed, no number for interior walls', async () => {
    const { assemblyCalc } = await import('./assemblies');
    const { uNote } = await import('./assemblies-editor');
    const ext = { id: 'x', kind: 'wall' as const, name: 'Ściana', layers };
    expect(uNote({ ...ext, use: 'exterior' }, assemblyCalc({ ...ext, use: 'exterior' }, []))).toMatch(/asks for U ≤ 0\.20 – met\.$/);
    // guessed (no "Used as"): the limit stays as To consider, never "no limit"
    expect(uNote(ext, assemblyCalc(ext, []))).toMatch(/To consider: if this is an exterior wall.*U ≤ 0\.20 – met.*guessed: exterior wall/);
    const part = { id: 'dz', kind: 'wall' as const, name: 'Partition next to bathroom', layers: [{ material: 'tynk-gipsowy', thickness_mm: 10, function: 'finish' as const }, { material: 'silikat', thickness_mm: 120, function: 'structure' as const }, { material: 'tynk-gipsowy', thickness_mm: 10, function: 'finish' as const }] };
    expect(uNote(part, assemblyCalc(part, []))).toMatch(/To consider: .*guessed: partition/);
    // marked interior / partition: Rsi on both faces, no number, a pointer to the unheated-space limit
    const pi = { ...part, use: 'partition' as const }, pc = assemblyCalc(pi, []);
    expect(pc.u).toBeCloseTo(1 / (0.26 + 0.02 / 0.4 + 0.12 / 0.56), 3);
    const note = uNote(pi, pc);
    expect(note).not.toMatch(/0\.20|No U limit applies/);
    expect(note).toMatch(/unheated space has its own limit .*\(verify\)/);
    expect(uNote({ ...part, use: 'exterior' }, assemblyCalc({ ...part, use: 'exterior' }, []))).toMatch(/U ≤ 0\.20 – not met/);
  });
  it('use guess: whole words, interior/partition words first, single-layer masonry is exterior', async () => {
    const { assemblyUseOf } = await import('./assemblies');
    const one = (mm: number, extra: object = {}) => ({ layers: [{ material: 'm', thickness_mm: mm, function: 'structure' as const }], ...extra });
    expect(assemblyUseOf(one(120, { name: 'Partition next to bathroom' }))).toEqual({ use: 'partition', guessed: true });
    expect(assemblyUseOf(one(240, { name: 'Text wall' })).use).toBe('interior');                  // 'text' is not 'ext'
    expect(assemblyUseOf(one(240, { name: 'Ściana wewnętrzna 24' })).use).toBe('interior');
    expect(assemblyUseOf(one(440, { name: 'Ściana 44 ceramika' }))).toEqual({ use: 'exterior', guessed: true });
    expect(assemblyUseOf(one(480, { id: 'sciana-48-gazobeton' })).use).toBe('exterior');
    expect(assemblyUseOf(one(240, { name: 'External wall' })).use).toBe('exterior');
    expect(assemblyUseOf(one(440, { name: 'Ściana', use: 'interior' }))).toEqual({ use: 'interior', guessed: false });
  });
  it('the Name field has a label; the published wall type says what it is used as', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { AssembliesSection } = await import('./assemblies-editor');
    const { emptyLibrary } = await import('./model');
    const lib = { ...emptyLibrary(), assemblies: [{ id: 'w1', kind: 'wall' as const, name: 'W1', layers, use: 'exterior' as const }] };
    const html = renderToStaticMarkup(createElement(AssembliesSection, { lib, ro: false, apply: () => {} }));
    expect(html).toMatch(/<label for="lib-asm-name-w1">Name<\/label><input id="lib-asm-name-w1"/);
    const { typeLibrary } = await import('./compute');
    expect(typeLibrary(lib).wallTypes[0].use).toBe('exterior');
    // a guessed use is not published (existing payloads stay byte-identical)
    expect('use' in typeLibrary({ ...lib, assemblies: [{ ...lib.assemblies[0], use: undefined }] }).wallTypes[0]).toBe(false);
  });
});

describe('H1 review fixes – catalog output unchanged, auto-name survives a material rename', () => {
  it('the TypeLibrary output of an existing library is byte-identical to the one before H1 (no guessed use)', async () => {
    const { typeLibrary } = await import('./compute');
    const { starterLibrary } = await import('./starter');
    const l = starterLibrary();
    const before = { wallTypes: l.assemblies.filter(a => a.kind === 'wall').map(a => ({ id: a.id, name: a.name, layers: a.layers.map(x => ({ ...x })) })) };
    expect(l.assemblies.some(a => a.kind === 'wall')).toBe(true);
    expect(JSON.stringify(typeLibrary(l).wallTypes)).toBe(JSON.stringify(before.wallTypes));
  });
  it('a renamed material does not stop the name from following the layers; a hand-made name stays', async () => {
    const { autoName, followName, isAutoName, COMMON_MATERIALS } = await import('./assemblies');
    const mats = COMMON_MATERIALS.map(m => ({ ...m }));
    const a = { id: 'w', kind: 'wall' as const, name: '', named: false, layers: [{ material: 'silikat', thickness_mm: 240, function: 'structure' as const }, { material: 'eps', thickness_mm: 200, function: 'insulation' as const }] };
    a.name = autoName(a, mats);
    const renamedMats = mats.map(m => (m.id === 'silikat' ? { ...m, name: 'Silka blok' } : m));
    expect(isAutoName(a, renamedMats)).toBe(true);
    const next = followName(a, { ...a, layers: a.layers.map(l => (l.function === 'insulation' ? { ...l, thickness_mm: 260 } : l)) }, renamedMats);
    expect(next.name).toBe('Ściana 24 Silka + 26 Styropian');
    // older parts (no flag): auto only while the name is the current auto-name
    const legacy = { ...a, named: undefined, name: 'Ściana zewnętrzna – nasza' };
    expect(followName(legacy, { ...legacy, layers: legacy.layers.slice(0, 1) }, mats).name).toBe('Ściana zewnętrzna – nasza');
  });
});
