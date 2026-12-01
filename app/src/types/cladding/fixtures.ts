// Synthetic fixtures (no house data): a free-form wall, and a made-up 2.65 × 2.40 m bathroom with door and window,
// one library tile (ProductRef) and local paint, options A (grid), B (brick ½ + herringbone floor), C (vertical).
import type { ProductRef } from '../../contracts/library';
import type { SurfaceSet } from '../../contracts/building';
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { BandDesign, CladdingPart, OptionDef } from './model';
import { BandDesign as Band, CLADDING, FINISHES, OPTIONS, emptyCladding } from './model';

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const U = (e: string) => `model-demo#${e}`;

export const demoSurfaces: SurfaceSet = {
  surfaces: [
    { urn: U('R90.F'), room: U('R90'), kind: 'floor', polygon2d: rect(0, 0, 2650, 2400), holes: [], netArea_m2: 6.36, datum: 'finished', status: 'measured', perimeter_m: 10.1 },
    { urn: U('R90.S1'), room: U('R90'), kind: 'wall', polygon2d: rect(0, 0, 2650, 2550), holes: [rect(150, 0, 950, 2050)], openings: [{ urn: U('D90'), x: 150, y: 0, w: 800, h: 2050 }], netArea_m2: 5.118, status: 'measured' },
    { urn: U('R90.S2'), room: U('R90'), kind: 'wall', polygon2d: rect(0, 0, 2400, 2550), holes: [], netArea_m2: 6.12, status: 'measured' },
    { urn: U('R90.S3'), room: U('R90'), kind: 'wall', polygon2d: rect(0, 0, 2650, 2550), holes: [rect(1000, 1200, 1900, 2100)], openings: [{ urn: U('W90'), x: 1000, y: 1200, w: 900, h: 900 }], netArea_m2: 5.9475, status: 'measured' },
    { urn: U('R90.S4'), room: U('R90'), kind: 'wall', polygon2d: rect(0, 0, 2400, 2550), holes: [], netArea_m2: 6.12, status: 'to_verify' },
    { urn: U('R90.C'), room: U('R90'), kind: 'ceiling', polygon2d: rect(0, 0, 2650, 2400), holes: [], netArea_m2: 6.36, status: 'assumed' },
  ],
  status: 'to_verify',
};
export const demoTile: ProductRef = {
  product: { urn: 'lib-demo#tile-60x120', name: 'Płytka demo jasna', nominal: '60×120', actual_mm: { w: 597, h: 1197 }, thickness_mm: 9, pack: { pcs: 2, m2: 1.44 }, prices: [{ amount: 129, currency: 'PLN', unit: 'm2' }], assets: [] },
  status: 'project',
};

const band = (b: Partial<BandDesign> & Pick<BandDesign, 'id' | 'kind' | 'from_mm' | 'to_mm'>): BandDesign => Band.parse(b);
const wallBands = (pattern: string, orientation: 'horizontal' | 'vertical' = 'horizontal'): BandDesign[] => [
  band({ id: 'B1', kind: 'tiles', product: demoTile.product.urn, from_mm: 0, to_mm: 2400, pattern, orientation, origin: [0, 0], joint: { width_mm: 2, color: '#B8B2A7' } }),
  band({ id: 'B2', kind: 'paint', product: 'paint-white', from_mm: 2400, to_mm: 2550, coats: 2 }),
];
const walls = ['S1', 'S2', 'S3', 'S4'].map(s => U(`R90.${s}`));

export const demoCladding = (): CladdingPart => ({
  ...emptyCladding(), room: U('R90'),
  products: [
    { id: 'paint-white', name: 'Farba lateksowa biała', kind: 'paint', coverage: 10, pack: { l: 5 } },
    { id: 'skirting-white', name: 'Listwa biała 60 mm', kind: 'skirting', length_mm: 2500 },
  ],
});
export const demoOptionList = (): OptionDef[] => ([
    { id: 'A', name: 'A – układ prosty', finishes: [
      { surface: U('R90.F'), bands: [band({ id: 'B1', kind: 'tiles', product: demoTile.product.urn, from_mm: -1e5, to_mm: 1e5, origin: [25, 0] })], skirting: { product: 'skirting-white', height_mm: 60 } },
      ...walls.map(w => ({ surface: w, bands: wallBands('grid') })),
      { surface: U('R90.C'), bands: [band({ id: 'B1', kind: 'paint', product: 'paint-white', from_mm: -1e5, to_mm: 1e5, coats: 2 })] },
    ] },
    { id: 'B', name: 'B – jodełka i cegiełka', finishes: [
      { surface: U('R90.F'), bands: [band({ id: 'B1', kind: 'tiles', product: demoTile.product.urn, from_mm: -1e5, to_mm: 1e5, pattern: 'herringbone', origin: [0, 0] })] },
      ...walls.map(w => ({ surface: w, bands: wallBands('brick-1/2') })),
    ] },
    { id: 'C', name: 'C – płytki pionowo', finishes: walls.map(w => ({ surface: w, bands: wallBands('grid', 'vertical') })) },
]);
/** Option list → parts in the sdk/options swap layout (first option active: finishes.yaml; others: their own copy). */
export const optionParts = (list: OptionDef[]): Record<string, unknown> => ({
  [FINISHES]: { finishes: list[0].finishes },
  [OPTIONS]: { list: list.map((o, i) => ({ id: o.id, name: o.name, ...(i > 0 ? { parts: { [FINISHES]: { finishes: o.finishes } } } : {}) })) },
});

const comp = (plugin: ComponentTypePlugin, connectors: LoadedComponent['component']['connectors'], parts: Record<string, unknown>): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'cladding-demo', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Okładziny – łazienka demo',
    parts: partRefs(plugin), settings: {}, connectors,
    lifecycle: { created: { at: '2026-02-01T09:00:00Z', by: 'owner' }, modified: { at: '2026-02-01T09:00:00Z', by: 'owner' } },
  },
  parts: parts as LoadedComponent['parts'],
});

export const freeWallCase = (plugin: ComponentTypePlugin): FixtureSet['cases'][number] => ({
  name: 'free-form wall, nothing connected',
  component: comp(plugin, [], {
    [CLADDING]: { ...emptyCladding(), products: [{ id: 'tile-30x60', name: 'Płytka 30×60', kind: 'tile', length_mm: 598, width_mm: 298, pack: { pcs: 8 } }], surfaces: [{ id: 'F1', name: 'Ściana 2,40 × 2,10', kind: 'wall', outline: rect(0, 0, 2400, 2100), holes: [] }] },
    ...optionParts([{ id: 'A', name: 'A', finishes: [{ surface: 'free:F1', bands: [band({ id: 'B1', kind: 'tiles', product: 'tile-30x60', from_mm: 0, to_mm: 2100, origin: [0, 0] })] }] }]),
  }),
  inputs: {},
});

export const bathroomCase = (plugin: ComponentTypePlugin): FixtureSet['cases'][number] => ({
  name: 'synthetic bathroom with options A/B/C',
  component: comp(plugin, [
    { id: 'c-surfaces', target: { port: 'surfaces' }, source: { component: 'model-demo', port: 'surfaces' }, policy: 'review', filter: { kind: 'elements', urns: demoSurfaces.surfaces.map(s => s.urn) } },
    { id: 'c-tile', target: { port: 'products' }, source: { component: 'lib-demo', port: 'products' }, policy: 'pinned' },
  ], { [CLADDING]: demoCladding(), ...optionParts(demoOptionList()) }),
  inputs: { surfaces: [{ connectorId: 'c-surfaces', payload: demoSurfaces }], products: [{ connectorId: 'c-tile', payload: demoTile }] },
});

/** A component saved before cladding adopted sdk/options: options.yaml/1 in the old layout, no finishes.yaml. */
export const preOptionsComponent = (plugin: ComponentTypePlugin): LoadedComponent => {
  const c = comp(plugin, [], { [CLADDING]: freeWallCase(plugin).component.parts[CLADDING], [OPTIONS]: { active: 'B', options: [{ id: 'A', name: 'A', finishes: [] }, { id: 'B', name: 'B', finishes: (freeWallCase(plugin).component.parts[FINISHES] as { finishes: unknown[] }).finishes }] } });
  return { ...c, component: { ...c.component, parts: [{ path: CLADDING, schema: `${CLADDING}/1` }, { path: OPTIONS, schema: `${OPTIONS}/1` }] } };
};

/** Every finish family in one synthetic room (option A): laminate floor on a build-up with skirting and transitions,
 *  painted wall (NCS, primer), wallpaper with repeat, slats, tiles to 1200 + paint above, plasterboard ceiling with a
 *  drop, LED cove, hatch and cornice. Local products with prices so the cost panel has numbers. */
export const fullRoomCase = (plugin: ComponentTypePlugin): FixtureSet['cases'][number] => {
  const F = U('R90.F'), C = U('R90.C'), [S1, S2, S3, S4] = walls;
  const products = [
    { id: 'lam-oak', name: 'Panele laminowane dąb 1380×193', kind: 'laminate', length_mm: 1380, width_mm: 193, thickness_mm: 8, pack: { m2: 2.13 }, price: { amount: 59, unit: 'm2' }, color: '#C8A27A' },
    { id: 'paint-ncs', name: 'Farba lateksowa', kind: 'paint', coverage: 10, pack: { l: 2.5 }, price: { amount: 38, unit: 'l' } },
    { id: 'wall-paper', name: 'Tapeta flizelinowa', kind: 'wallpaper', roll: { width_mm: 530, length_mm: 10050 }, repeat_mm: 640, price: { amount: 120, unit: 'pcs' }, color: '#D9CBB0' },
    { id: 'slat-oak', name: 'Lamele dębowe 30×2700', kind: 'slat', length_mm: 2700, width_mm: 30, price: { amount: 45, unit: 'pcs' }, color: '#A0784F' },
    { id: 'gk-12', name: 'Płyta g-k 12,5', kind: 'plasterboard', price: { amount: 28, unit: 'pcs' } },
    { id: 'skirting-mdf', name: 'Listwa MDF 80', kind: 'skirting', length_mm: 2500, price: { amount: 12, unit: 'm' } },
    { id: 'cornice-pu', name: 'Listwa sufitowa PU', kind: 'cornice', length_mm: 2000, price: { amount: 18, unit: 'm' } },
    { id: 'threshold-alu', name: 'Listwa progowa alu', kind: 'profile', length_mm: 900 },
    { id: 'primer', name: 'Grunt głęboko penetrujący', kind: 'primer', coverage: 12, pack: { l: 5 } },
  ];
  const fin = [
    { surface: F, bands: [band({ id: 'B1', kind: 'boards', product: 'lam-oak', from_mm: -1e5, to_mm: 1e5, pattern: 'brick-1/3', joint: { width_mm: 0, color: '#B8B2A7' }, finish: 'laminate',
      layers: [{ material: 'Wylewka', thickness_mm: 50 }, { material: 'Styropian', thickness_mm: 30 }, { material: 'Folia', thickness_mm: 0 }] })],
      skirting: { product: 'skirting-mdf', height_mm: 80 }, trims: [{ kind: 'transition' as const, product: 'threshold-alu' }], expansionGap_mm: 10 },
    { surface: S1, bands: [band({ id: 'B1', kind: 'paint', product: 'paint-ncs', from_mm: 0, to_mm: 2550, coats: 2, primer: true, colour: { system: 'NCS', code: 'S 1005-Y20R', hex: '#E9E3D5' } })], trims: [{ kind: 'corner_bead' as const, product: 'threshold-alu' }] },
    { surface: S2, bands: [band({ id: 'B1', kind: 'wallpaper', product: 'wall-paper', from_mm: 0, to_mm: 2550, module: { width_mm: 530, repeat_mm: 640, match: 'offset' }, primer: true })] },
    { surface: S3, bands: [band({ id: 'B1', kind: 'slats', product: 'slat-oak', from_mm: 0, to_mm: 2550, module: { width_mm: 30, gap_mm: 15, length_mm: 2700 } })] },
    { surface: S4, bands: [band({ id: 'B1', kind: 'tiles', product: demoTile.product.urn, from_mm: 0, to_mm: 1200 }), band({ id: 'B2', kind: 'paint', product: 'paint-ncs', from_mm: 1200, to_mm: 2550 })] },
    { surface: C, bands: [band({ id: 'B1', kind: 'ceiling', product: 'gk-12', from_mm: -1e5, to_mm: 1e5, ceiling: { system: 'plasterboard', drop_mm: 100, levels: 2, cove: { width_mm: 150, led: true }, hatches: 1 } })], trims: [{ kind: 'cornice' as const, product: 'cornice-pu' }] },
  ];
  return {
    name: 'synthetic room with every finish family',
    component: comp(plugin, [
      { id: 'c-surfaces', target: { port: 'surfaces' }, source: { component: 'model-demo', port: 'surfaces' }, policy: 'live' },
      { id: 'c-tile', target: { port: 'products' }, source: { component: 'lib-demo', port: 'products' }, policy: 'pinned' },
    ], { [CLADDING]: { ...emptyCladding(), room: U('R90'), products }, ...optionParts([{ id: 'A', name: 'A – pełne wykończenie', finishes: fin }]) }),
    inputs: { surfaces: [{ connectorId: 'c-surfaces', payload: demoSurfaces }], products: [{ connectorId: 'c-tile', payload: demoTile }] },
  };
};

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    bathroomCase(plugin),
    freeWallCase(plugin),
    fullRoomCase(plugin),
    { name: 'new component, nothing connected', component: comp(plugin, [], { [CLADDING]: emptyCladding(), ...optionParts([{ id: 'A', name: 'A', finishes: [] }]) }), inputs: {} },
  ],
});
