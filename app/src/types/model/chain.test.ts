// Integration (R2): the real producers feed the 3D – library (ProductRef 1.1 with a texture) → cladding (A's real
// FinishLayout on the model's own surfaces, options A/B/C) → model scene; furnishing (D's PlacementSet 1.1) → model.
// Types never import each other: the producers are reached through the built-in registry (sdk/catalog).
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { applyCommand, computeOutput, type ComponentTypePlugin, type LoadedComponent } from '../../sdk';
import { createBuiltinRegistry } from '../../sdk/catalog';
import model from './index';
import type { P2, Scene3D, SurfaceSet } from './model';
import { normaliseScene, defaultOptions } from './scene/adapter';
import { SceneComposer } from './scene/composer';

const reg = createBuiltinRegistry();
const get = (id: string) => reg.get(id) as ComponentTypePlugin;
const cladding = get('myhouse.cladding'), library = get('myhouse.library'), furnishing = get('myhouse.furnishing');
const mc = (await model.fixtures!()).cases[3];
const base: LoadedComponent = { ...mc.component, component: { ...mc.component.component, connectors: mc.component.component.connectors.filter(c => c.target.port === 'levels') } };
const levels = mc.inputs.levels;
const surfaces = computeOutput(model, base, 'surfaces', { levels }) as SurfaceSet;
const ROOM = 'demo/plan-l0#R02';

// library: demo catalogue + a texture on the 120×60 tile (texture covering 2 × 1 tiles)
const libCase = (await library.fixtures!()).cases[0];
const libParts = applyCommand(library, libCase.component, 'library.attachAsset', { id: 'demo-marmur-120x60', asset: { kind: 'texture', blob: 'blobs/demo/tex-stone-light.png' }, texture_mm: [2396, 598] });
const products = computeOutput(library, { ...libCase.component, parts: libParts }, 'products', libCase.inputs);
const TILE = 'demo/lib#demo-marmur-120x60';

// cladding: A's synthetic bathroom design re-targeted at the model's room R02 and the library tile
const clCase = (await cladding.fixtures!()).cases[0];
const retarget = <T,>(x: T): T => JSON.parse(JSON.stringify(x).replaceAll('model-demo#R90', ROOM).replaceAll('lib-demo#tile-60x120', TILE));
const clComp: LoadedComponent = retarget(clCase.component);
const roomSurfaces: SurfaceSet = { ...surfaces, surfaces: surfaces.surfaces.filter(s => s.room === ROOM) };
const clInputs = { surfaces: [{ connectorId: 'c-surfaces', payload: roomSurfaces }], products: [{ connectorId: 'c-tile', payload: products }] };
const layout = computeOutput(cladding, clComp, 'layout', clInputs) as { options: { id: string }[]; finishes: { surface: string; option: string; bands: { kind: string; product?: string }[]; pieces: { product: string; rotationDeg?: number }[] }[] };

// furnishing: D's furnished fixture house
const fuCase = (await furnishing.fixtures!()).cases[0];
const placements = computeOutput(furnishing, fuCase.component, 'placements', fuCase.inputs) as { placements: { urn: string; size_mm?: unknown; footprint?: P2[] }[] };

const inputs = { levels, finishes: [{ connectorId: 'c-tiles', payload: layout }], products: [{ connectorId: 'c-lib', payload: products }], placements: [{ connectorId: 'c-furn', payload: placements }] };
const scene = computeOutput(model, base, 'scene', inputs) as Scene3D;
if (process.env.E_DUMP) writeFileSync(process.env.E_DUMP, JSON.stringify(scene));

describe('real producers → 3D (R2 integration)', () => {
  it('A publishes a FinishLayout on the model surfaces with options and pieces', () => {
    expect(contracts.resolve('FinishLayout@1.0.0')!.schema.safeParse(layout).success).toBe(true);
    expect(layout.options.map(o => o.id)).toEqual(['A', 'B', 'C']);
    expect(layout.finishes.length).toBeGreaterThan(8);
    expect(layout.finishes.every(f => f.surface.startsWith(ROOM))).toBe(true);
    expect(layout.finishes.flatMap(f => f.pieces).length).toBeGreaterThan(100);
  });
  it('every finish lands on a model surface; tiled bands become one node each with the pieces inside', () => {
    const fin = scene.nodes.filter(n => n.id.startsWith('fin:'));
    const surfaceSet = new Set(roomSurfaces.surfaces.map(s => s.urn));
    expect(fin.every(n => surfaceSet.has(n.pick))).toBe(true);
    const tiled = fin.filter(n => (n.geometry as { pieces?: unknown[] }).pieces?.length);
    const tiledBands = layout.finishes.reduce((a, f) => a + f.bands.filter(b => b.kind === 'tiles' && f.pieces.length).length, 0);
    expect(tiled.length).toBe(tiledBands);
    const pieces = tiled.reduce((a, n) => a + (n.geometry as { pieces: unknown[] }).pieces.length, 0);
    expect(pieces).toBe(layout.finishes.reduce((a, f) => a + f.pieces.length, 0));
    expect(scene.options?.[0].options.map(o => o.id)).toEqual(['A', 'B', 'C']);
  });
  it('the library tile brings its texture (repeat covering 2 × 1 tiles), size, finish and colour', () => {
    const mat = scene.materials.find(m => m.id.startsWith(`fin:tile:${TILE}`)) as unknown as Record<string, unknown>;
    expect(mat).toMatchObject({ map: 'blobs/demo/tex-stone-light.png', tile: [1.198, 0.598], texSize: [2.396, 0.598], productName: 'Demo Marmur Biały 120×60 mat' });
    expect(mat.roughness).toBeCloseTo(0.8, 6);                       // 'mat'
  });
  it('D placements: size and footprint from PlacementSet 1.1 become furniture nodes', () => {
    const fur = scene.nodes.filter(n => n.layer === 'furniture');
    expect(fur.length).toBe(placements.placements.length);
    const withFp = placements.placements.filter(p => p.footprint?.length);
    expect(fur.filter(n => n.geometry.kind === 'extrusion').length).toBe(withFp.length);
  });
  it('the composer builds it: one mesh per tiled band, option switch is visibility only, no leaks', () => {
    const ns = normaliseScene(scene), c = new SceneComposer();
    c.update(ns);
    c.setOptions(defaultOptions(ns.options));
    const created = c.stats.geometriesCreated;
    for (const o of ['B', 'C', 'A']) c.setOptions(new Map([[ns.options[0].group, o]]));
    expect(c.stats.geometriesCreated).toBe(created);
    expect(c.stats.rich).toBeGreaterThan(0);
    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
    expect(c.stats.materialsDisposed).toBe(c.stats.materialsCreated);
  });
});
