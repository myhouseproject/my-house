// R2 building model: finishes (FinishLayout) and furniture (PlacementSet) in the scene, rich tile meshes, option
// switching, materials/textures without leaks, saved views as commands, per-edge roofs.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { finishLayout as contractFinishLayout } from '../../contracts/fixtures/demo-house';
import { applyCommand, computeOutput } from '../../sdk';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import { formatReport, runConformance } from '../../sdk/conformance';
import { finishScene, furnitureScene, nominalSize, productIndex, surfaceTransform, roomCentres } from './finish';
import { BATH_PRODUCTS } from './fixtures-interiors';
import model from './index';
import { CATEGORIES, type ModelPart, type P2, type Scene3D, type SurfaceSet } from './model';
import { edgeRoof, kindOfEdges } from './roofedges';
import { CATEGORIES as VIEWER_CATEGORIES, defaultOptions, normaliseScene, optionVisible } from './scene/adapter';
import { SceneComposer } from './scene/composer';
import { buildRichGeometry, seeded } from './scene/shared/finishmesh';
import { MaterialFactory } from './scene/shared/materials';
import type { FinishLayout } from '../../contracts/r2';

const cases = (await model.fixtures!()).cases;
const bath = cases[3];
const scene = computeOutput(model, bath.component, 'scene', bath.inputs) as Scene3D;
const surfaces = (computeOutput(model, bath.component, 'surfaces', bath.inputs) as SurfaceSet).surfaces;
const layout = bath.inputs.finishes[0].payload as FinishLayout;
const products = productIndex(BATH_PRODUCTS);
type PNode = Scene3D['nodes'][number] & { geometry: { pieces?: { o: P2[]; s: number; r: number }[] } };

describe('finishes in the scene (E19-F03-S02)', () => {
  it('Scene3D stays valid (1.2) and carries the R2 additive fields', () => {
    const r = contracts.resolve('Scene3D@1.2.0')!.schema.safeParse(scene);
    expect(r.success).toBe(true);
    expect(scene.options!.filter(o => o.group === 'c-tiles')).toEqual([{ group: 'c-tiles', label: 'Łazienka', options: [{ id: 'A', name: 'A · 60×120 + farba', active: true }, { id: 'B', name: 'B · 30×60 cegiełka', active: false }] }]);
    expect(scene.cameras?.[0]).toMatchObject({ id: 'V1', fovDeg: 62, lens_mm: 20, verticalCorrection: true });
  });
  it('never one mesh per tile: one node per surface band (+ its joint backing), the pieces travel inside', () => {
    const fin = scene.nodes.filter(n => n.id.startsWith('fin:c-tiles:')) as PNode[];
    const tiled = fin.filter(n => n.geometry.pieces?.length);
    const pieces = tiled.reduce((a, n) => a + n.geometry.pieces!.length, 0);
    const layoutPieces = layout.finishes.reduce((a, f) => a + f.pieces.length, 0);
    expect(pieces).toBe(layoutPieces);
    expect(pieces).toBeGreaterThan(400);
    expect(tiled).toHaveLength(10);                                  // 4 walls + floor, × 2 options
    expect(fin.filter(n => n.material.startsWith('fin:paint'))).toHaveLength(4);   // option A paint above 1.2 m
    expect(fin.filter(n => n.material.startsWith('fin:joint'))).toHaveLength(10);
    for (const n of fin) expect(n.option?.group).toBe('c-tiles');
  });
  it('placed with the surface frame and pushed towards the room (walls, floor)', () => {
    const centres = roomCentres(surfaces);
    for (const n of scene.nodes.filter(x => x.id.startsWith('fin:') && !x.id.endsWith(':j') && !/:T\d/.test(x.id))) {
      const t = n.transform!, c = centres.get(n.id.includes('#R01') ? 'demo/plan-l0#R01' : 'demo/plan-l0#R02')!;
      const nrm = [t[8], t[9], t[10]], o = [t[12] * 1000, t[13] * 1000, t[14] * 1000];
      expect(nrm[0] * (c[0] - o[0]) + nrm[1] * (c[1] - o[1]) + nrm[2] * (c[2] - o[2]), n.id).toBeGreaterThan(0);
    }
  });
  it('a 10 mm move of a tile piece moves the node content key (3D updates), other bands unchanged', () => {
    const moved = JSON.parse(JSON.stringify(layout)) as FinishLayout;
    const f = moved.finishes.find(x => x.option === 'B' && x.surface.endsWith('R02.S2'))!;
    f.pieces[0].outline = f.pieces[0].outline.map(([x, y]) => [x + 10, y]);
    const a = normaliseScene(scene), b = normaliseScene(computeOutput(model, bath.component, 'scene', { ...bath.inputs, finishes: [{ connectorId: 'c-tiles', payload: moved }] }));
    const changed = b.items.filter(i => a.items.find(j => j.id === i.id)?.key !== i.key).map(i => i.id);
    expect(changed).toEqual(['fin:c-tiles:B:demo/plan-l0#R02.S2:B1']);
  });
  it('surface URNs match across workspace prefixes; unknown surfaces are reported, not drawn', () => {
    const bare: FinishLayout = { ...layout, finishes: [{ ...layout.finishes[0], surface: 'plan-l0#R02.S1' }, { ...layout.finishes[1], surface: 'elsewhere#R99.S1' }] };
    const r = finishScene(surfaces, [{ connectorId: 'g', payload: bare }], products, () => undefined);
    expect(r.unmatched).toEqual(['elsewhere#R99.S1']);
    expect(r.nodes.some(n => n.pick === 'demo/plan-l0#R02.S1')).toBe(true);
  });
  it('the frozen contract fixture renders (procedural size from the product id) and a band without pieces gets procedural joints', () => {
    const s = [{ ...surfaces.find(x => x.urn.endsWith('R02.S2'))!, urn: 'plan#R03.S1', room: 'plan#R03' }];
    const r = finishScene(s, [{ connectorId: 'x', payload: contractFinishLayout }], new Map(), () => 'R03');
    expect(r.materials.find(m => m.kind === 'tile')!.tile).toEqual([0.6, 0.3]);
    const noPieces = { ...contractFinishLayout, finishes: [{ ...contractFinishLayout.finishes[0], pieces: [], bands: [{ ...contractFinishLayout.finishes[0].bands[0], pattern: 'brick-1/2' }] }] };
    const p = finishScene(s, [{ connectorId: 'x', payload: noPieces }], new Map(), () => 'R03');
    expect(p.materials.find(m => m.pattern)!.pattern).toMatchObject({ kind: 'brick', offset: 0.5 });
    expect(nominalSize('60×120')).toEqual({ w: 600, h: 1200 });
  });
  it('bands clip the outline; a door spanning the band stays a valid polygon with holes inside', () => {
    const wall = layout.finishes.find(f => f.option === 'A' && f.surface.endsWith('R02.S1'))!;   // has the door
    const r = finishScene(surfaces, [{ connectorId: 'g', payload: { ...layout, finishes: [wall] } }], products, () => undefined);
    const tiles = r.nodes.find(n => n.material.startsWith('fin:tile'))!;
    const g = tiles.geometry as { outline: P2[]; holes?: P2[][] };
    expect(Math.max(...g.outline.map(p => p[1]))).toBeCloseTo(1.2, 6);
    for (const h of g.holes ?? []) for (const p of h) expect(p[1]).toBeLessThan(1.2);
  });
});

describe('furniture in the model (PlacementSet)', () => {
  it('a box per placement with the product size and colour, rotated and placed; GLB path when the product has a model', () => {
    const f = furnitureScene([{ placements: [
      { urn: 'w/f#WC', product: 'library/demo-fixtures#WC1', room: 'r', transform: { x_mm: 1000, y_mm: 2000, z_mm: 0, rotDeg: 90 } },
      { urn: 'w/f#X', product: 'library/x#BATH', room: 'r', transform: { x_mm: 0, y_mm: 0 } },
    ] }], productIndex([...BATH_PRODUCTS, { product: { urn: 'library/x#BATH', name: 'Wanna demo', assets: [{ kind: 'model', blob: 'blobs/demo/bath.glb' }] } }]));
    const wc = f.nodes[0];
    expect(wc.geometry).toEqual({ kind: 'box', min: [-0.18, -0.27, 0], max: [0.18, 0.27, 0.4] });
    expect(wc.transform!.slice(12, 15)).toEqual([1, 2, 0]);
    expect(wc.transform![0]).toBeCloseTo(0, 9); expect(wc.transform![1]).toBeCloseTo(1, 9);
    expect(f.materials.find(m => m.id === wc.material)).toMatchObject({ color: '#fbfbfa', kind: 'product' });
    expect(f.nodes[1]).toMatchObject({ model: 'blobs/demo/bath.glb', layer: 'furniture' });
    expect((f.nodes[1].geometry as { max: number[] }).max).toEqual([0.85, 0.375, 0.56]);    // default bath size by name
  });
  it('bath fixture: WC and basin in the scene, inside the bounds', () => {
    const fur = scene.nodes.filter(n => n.layer === 'furniture');
    expect(fur.map(n => n.id)).toEqual(['demo/furnishing#WC', 'demo/furnishing#BASIN']);
    expect(normaliseScene(scene).items.filter(i => i.category === 'furniture')).toHaveLength(2);
  });
  it('viewer categories equal the model categories', () => { expect([...VIEWER_CATEGORIES]).toEqual([...CATEGORIES]); });
});

describe('rich finish geometry (one buffer per band, per-piece UVs, seeded variation)', () => {
  const ns = normaliseScene(scene);
  const item = ns.items.find(i => i.id === 'fin:c-tiles:B:demo/plan-l0#R02.S2:B1')!;
  const def = ns.materials.get(item.material)!;
  const g = item.geometry as Extract<typeof item.geometry, { kind: 'polygon' }>;
  const r = buildRichGeometry(g, item.transform, def)!;
  it('triangles = Σ(n − 2) over the pieces; UVs inside one tile; deterministic', () => {
    expect(r.triangles).toBe(g.pieces!.reduce((a, p) => a + p.o.length - 2, 0));
    for (let i = 0; i < r.uv.length; i++) { expect(r.uv[i]).toBeGreaterThanOrEqual(-1e-6); expect(r.uv[i]).toBeLessThanOrEqual(1 + 1e-6); }
    expect(buildRichGeometry(g, item.transform, def)!.color).toEqual(r.color);
    expect(seeded(7, 1)).toBe(seeded(7, 1)); expect(seeded(7, 1)).not.toBe(seeded(8, 1));
  });
  it('variation stays within ±variation and differs between tiles; normals face the room', () => {
    const shades = new Set<number>();
    for (let i = 0; i < r.color.length; i += 3) { expect(Math.abs(r.color[i] - 1)).toBeLessThanOrEqual(def.variation! + 1e-6); shades.add(Math.round(r.color[i] * 1e4)); }
    expect(shades.size).toBeGreaterThan(20);
    const t = item.transform!;
    expect([r.normal[0], r.normal[1], r.normal[2]]).toEqual([t[8], t[10], t[9]]);           // viewer (x, z, y)
    for (let k = 0; k < r.position.length; k += 9) {
      const p = (j: number) => new THREE.Vector3().fromArray(r.position, k + j * 3);
      expect(p(1).sub(p(0)).cross(p(2).sub(p(0))).dot(new THREE.Vector3().fromArray(r.normal, k))).toBeGreaterThan(0);
    }
  });
});

describe('composer: option switch, rich meshes, no leaks', () => {
  it('one mesh per band; switching the option is a visibility change (no geometry built)', () => {
    const all = normaliseScene(scene);
    const ns = { ...all, items: all.items.filter(i => !i.option || i.option.group === 'c-tiles'), options: all.options.filter(o => o.group === 'c-tiles') };
    const c = new SceneComposer();
    c.update(ns);
    expect(c.stats.rich).toBe(10);
    const meshes = c.root.children.filter(o => o.name.startsWith('finish:')) as THREE.Mesh[];
    expect(meshes).toHaveLength(10);
    expect(c.stats.tiles).toBe(layout.finishes.reduce((a, f) => a + f.pieces.length, 0));
    const created = c.stats.geometriesCreated;
    c.setOptions(defaultOptions(ns.options));
    const vis = (o: string) => meshes.filter(m => m.visible && m.name.includes(`:${o}:`)).length;
    expect([vis('A'), vis('B')]).toEqual([5, 0]);
    const t0 = performance.now();
    c.setOptions(new Map([['c-tiles', 'B']]));
    expect(performance.now() - t0).toBeLessThan(150);              // visibility only (CI-noise tolerant)
    expect([vis('A'), vis('B')]).toEqual([0, 5]);
    expect(c.stats.geometriesCreated).toBe(created);
    expect(ns.items.filter(i => c.isVisible(i) && i.option).every(i => optionVisible(i, new Map([['c-tiles', 'B']])))).toBe(true);
    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
    expect(c.stats.materialsDisposed).toBe(c.stats.materialsCreated);
    expect(c.stats.rich).toBe(0); expect(c.stats.tiles).toBe(0);
  });
  it('selection on a textured finish swaps material variants and releases them', () => {
    const ns = normaliseScene(scene);
    const c = new SceneComposer();
    c.update(ns);
    const live = () => c.stats.materialsCreated - c.stats.materialsDisposed;
    const before = c.stats.materialsCreated, liveBefore = live();
    c.setSelection(['demo/plan-l0#R02.S1']);
    expect(c.stats.materialsCreated).toBeGreaterThan(before);          // selected variant of the tile / paint materials
    c.setSelection([]);
    expect(live()).toBe(liveBefore);                                    // variants released again
    c.update({ ...ns, items: [] });
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
    expect(c.stats.materialsDisposed).toBe(c.stats.materialsCreated);
    c.dispose();
  });
  it('100 re-renders alternating options and scenes leave no live geometry, material or texture', () => {
    const ns = normaliseScene(scene), one = normaliseScene(computeOutput(model, cases[0].component, 'scene', cases[0].inputs));
    const c = new SceneComposer();
    for (let i = 0; i < 100; i++) { c.update(i % 3 ? ns : one); c.setOptions(new Map([['c-tiles', i % 2 ? 'A' : 'B']])); c.setSelection(i % 4 ? [] : ['demo/plan-l0#R02.S3']); }
    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
    expect(c.stats.materialsDisposed).toBe(c.stats.materialsCreated);
    expect(c.factory.liveTextures).toBe(0);
  });
  it('textures are shared by URL, reference counted and disposed with the last material (sRGB, repeat)', () => {
    const f = new MaterialFactory({ resolve: p => `blob:${p}` });
    (f as unknown as { loader: { load: () => void } }).loader = { load: () => undefined };
    const d = { id: 'm', color: '#ffffff', roughness: 0.5, metalness: 0, opacity: 1, map: 'blobs/demo/t.png' };
    const a = f.create(d), b = f.create(d);
    expect(a.map).toBe(b.map);
    expect(a.map!.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(f.stats.texturesCreated).toBe(1);
    f.release(a); expect(f.liveTextures).toBe(1);
    f.release(b); expect(f.liveTextures).toBe(0);
    expect(f.stats.texturesDisposed).toBe(1);
    expect(f.stats.materialsDisposed).toBe(f.stats.materialsCreated);
  });
});

describe('saved views as commands (R1 E-2, E30-F01-S02)', () => {
  const view = { id: 'V2', name: 'Elewacja', camera: { target: [5, 3, 1] as [number, number, number], position: [5, -8, 2] as [number, number, number], fovDeg: 40 }, section: null, categories: ['structure' as const], level: null, cutaway: false, options: { 'c-tiles': 'B' } };
  it('saveView upserts, deleteView removes, both undoable through the bus; cameras are published', () => {
    const p1 = applyCommand(model, bath.component, 'model.saveView', { view });
    const views = (p1['model.yaml'] as ModelPart).views;
    expect(views.map(v => v.id)).toEqual(['V1', 'V2']);
    const s1 = computeOutput(model, { ...bath.component, parts: p1 }, 'scene', bath.inputs) as Scene3D;
    expect(s1.cameras!.find(c => c.id === 'V2')).toMatchObject({ lens_mm: 33, options: { 'c-tiles': 'B' } });
    const p2 = applyCommand(model, { ...bath.component, parts: p1 }, 'model.saveView', { view: { ...view, name: 'Elewacja płd.' } });
    expect((p2['model.yaml'] as ModelPart).views.map(v => v.name)).toEqual(['Łazienka od drzwi', 'Elewacja płd.']);
    const p3 = applyCommand(model, { ...bath.component, parts: p2 }, 'model.deleteView', { id: 'V1' });
    expect((p3['model.yaml'] as ModelPart).views.map(v => v.id)).toEqual(['V2']);
    expect(() => applyCommand(model, { ...bath.component, parts: p3 }, 'model.deleteView', { id: 'V1' })).toThrow(/no view/);
  });
  it('rejects malformed views (fov out of range, bad id)', () => {
    expect(() => applyCommand(model, bath.component, 'model.saveView', { view: { ...view, camera: { ...view.camera, fovDeg: 170 } } })).toThrow();
    expect(() => applyCommand(model, bath.component, 'model.saveView', { view: { ...view, id: 'a b' } })).toThrow();
  });
});

describe('per-edge roofs (R1 E-3)', () => {
  const plate: P2[] = [[0, 0], [8000, 0], [8000, 6000], [0, 6000]];
  const E = (n: [boolean, number, number], e: [boolean, number, number], s: [boolean, number, number], w: [boolean, number, number]) =>
    ([['N', n], ['E', e], ['S', s], ['W', w]] as const).map(([side, [slope, pitchDeg, overhang_mm]]) => ({ side, slope, pitchDeg, overhang_mm }));
  it('equal pitches N + S = the gable: 2 planes, 2 gable ends, ridge at half depth', () => {
    const r = edgeRoof(plate, 3000, E([true, 40, 500], [false, 0, 300], [true, 40, 500], [false, 0, 300]));
    expect(r.planes).toHaveLength(2); expect(r.gables).toHaveLength(2);
    expect(r.ridge).toBeCloseTo(3000 + Math.tan((40 * Math.PI) / 180) * 3000, 0);
    expect(kindOfEdges(E([true, 40, 500], [false, 0, 500], [true, 40, 500], [false, 0, 500]))).toMatchObject({ kind: 'gable', ridgeAxis: 'x', exact: true });
  });
  it('different pitches move the ridge towards the steeper side; per-edge overhangs grow the footprint', () => {
    const r = edgeRoof(plate, 3000, E([true, 45, 800], [false, 0, 200], [true, 30, 400], [false, 0, 200]));
    const ridgeY = (() => { const top = r.planes.flatMap(p => p.outline3d).filter(p => Math.abs(p[2] - r.ridge) < 1); return top[0][1]; })();
    expect(ridgeY).toBeLessThan(3000);                               // steeper N slope reaches the ridge sooner
    const xs = r.planes.flatMap(p => p.plan.map(q => q[0])), ys = r.planes.flatMap(p => p.plan.map(q => q[1]));
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([-200, 8200, -800, 6400]);
    expect(kindOfEdges(E([true, 45, 800], [false, 0, 200], [true, 30, 400], [false, 0, 200])).exact).toBe(false);
  });
  it('two adjacent slopes (N + E) and hip and flat', () => {
    expect(edgeRoof(plate, 3000, E([true, 35, 300], [true, 35, 300], [false, 0, 300], [false, 0, 300])).planes).toHaveLength(2);
    expect(edgeRoof(plate, 3000, E([true, 35, 300], [true, 35, 300], [false, 0, 300], [false, 0, 300])).gables).toHaveLength(2);
    expect(edgeRoof(plate, 3000, E([true, 30, 300], [true, 30, 300], [true, 30, 300], [true, 30, 300])).planes).toHaveLength(4);
    const flat = edgeRoof(plate, 3000, E([false, 0, 300], [false, 0, 300], [false, 0, 300], [false, 0, 300]));
    expect(flat.planes).toHaveLength(1); expect(flat.gables).toHaveLength(0);
  });
  it('model.putRoof with edges: stored N/E/S/W, the scene draws the exact shape, kernel gets the closest kind', () => {
    const c = cases[1];
    const edges = E([true, 45, 600], [false, 0, 300], [true, 30, 300], [false, 0, 300]);
    const parts = applyCommand(model, c.component, 'model.putRoof', { id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: 40, overhang_mm: 500, edges: [...edges].reverse() });
    expect((parts['model.yaml'] as ModelPart).roofs[0].edges!.map(e => e.side)).toEqual(['N', 'E', 'S', 'W']);
    const s = computeOutput(model, { ...c.component, parts }, 'scene', c.inputs) as Scene3D;
    const before = computeOutput(model, c.component, 'scene', c.inputs) as Scene3D;
    const planes = (x: Scene3D) => x.nodes.filter(n => n.kind === 'roof').map(n => JSON.stringify(n.geometry));
    expect(planes(s)).toHaveLength(2);
    expect(planes(s)).not.toEqual(planes(before));
    expect(() => applyCommand(model, c.component, 'model.putRoof', { id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: 40, overhang_mm: 500, edges: [edges[0], edges[0], edges[2], edges[3]] })).toThrow();
  });
});

describe('model – kits', () => {
  it('conformance kit (every fixture case incl. the bathroom)', async () => {
    const r = await runConformance(model);
    expect(r.ok, formatReport(r)).toBe(true);
  }, 60_000);
  it('300-step fuzz on the bathroom case (saved views, roofs with edges, finishes recomputed every step)', () => {
    const r = runFuzz(model, { fixture: { component: bath.component, inputs: bath.inputs }, steps: 300, seed: 23 });
    expect(r.ok, formatFuzzReport(r)).toBe(true);
    expect(r.covered).toEqual(expect.arrayContaining(['model.saveView', 'model.deleteView', 'model.putRoof']));
  }, 120_000);
  it('surface transform: unit frame columns, metres', () => {
    const s = surfaces.find(x => x.urn.endsWith('R02.F'))!;
    const t = surfaceTransform(s, undefined, 3);
    expect(t.slice(8, 11)).toEqual([0, 0, 1]); expect(t[14]).toBeCloseTo(0.003, 9);
  });
});
