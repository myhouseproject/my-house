import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../../sdk';
import model from '../index';
import type { Scene3D } from '../model';
import { normaliseScene, levelAt } from './adapter';
import { SceneComposer } from './composer';
import { buildGeometry, toViewer } from './geometry';
import { capsOf, clipPolygonToRect, lineIntervals } from './caps';

const cases = (await model.fixtures!()).cases;
const sceneOf = (i: number): Scene3D => computeOutput(model, cases[i].component, 'scene', cases[i].inputs) as Scene3D;
const ONE = sceneOf(0), TWO = sceneOf(1);
const demo = (): Scene3D => JSON.parse(JSON.stringify(ONE));
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe('geometry', () => {
  it('box: 12 triangles with outward normals, 12 edges, viewer bounds are y-up', () => {
    const g = buildGeometry({ kind: 'box', min: [0, 0, 0], max: [2, 1, 3] })!;
    expect(g.position.length / 9).toBe(12);
    expect(g.edges.length / 6).toBe(12);
    expect(g.min).toEqual([0, 0, 0]); expect(g.max).toEqual([2, 3, 1]);
    // every triangle's winding agrees with its normal
    for (let t = 0; t < 12; t++) {
      const p = (k: number) => new THREE.Vector3().fromArray(g.position, t * 9 + k * 3);
      const n = new THREE.Vector3().fromArray(g.normal, t * 9);
      const c = p(1).sub(p(0)).cross(p(2).sub(p(0)));
      expect(c.dot(n)).toBeGreaterThan(0);
      // normal points away from the box centre
      expect(p(0).add(p(1)).add(p(2)).divideScalar(3).sub(new THREE.Vector3(1, 1.5, 0.5)).dot(n)).toBeGreaterThan(0);
    }
  });
  it('extrusion of an L outline: caps + sides, outward normals for either orientation', () => {
    const L: [number, number][] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
    for (const outline of [L, [...L].reverse()]) {
      const g = buildGeometry({ kind: 'extrusion', outline, z0: 0, z1: 1 })!;
      expect(g.position.length / 9).toBe(4 * 2 + 6 * 2);
      const side = Array.from({ length: g.position.length / 9 }, (_, t) => t).filter(t => Math.abs(g.normal[t * 9 + 1]) < 0.5);
      for (const t of side) {
        const n = new THREE.Vector3().fromArray(g.normal, t * 9), p = new THREE.Vector3().fromArray(g.position, t * 9).add(new THREE.Vector3().fromArray(g.position, t * 9 + 3)).add(new THREE.Vector3().fromArray(g.position, t * 9 + 6)).divideScalar(3);
        // a point just outside along the normal is outside the L (in plan)
        const q = p.clone().addScaledVector(n, 0.01), x = q.x, y = q.z;
        const inside = x > 0 && y > 0 && x < 2 && y < 2 && !(x > 1 && y > 1);
        expect(inside).toBe(false);
      }
    }
  });
  it('degenerate geometry is rejected', () => {
    expect(buildGeometry({ kind: 'box', min: [0, 0, 0], max: [0, 1, 1] })).toBeNull();
    expect(buildGeometry({ kind: 'polygon', outline: [[0, 0], [1, 0], [2, 0]], z: 0 })).toBeNull();
  });
  it('project → viewer maps z up to y', () => expect(toViewer([1, 2, 3])).toEqual([1, 3, 2]));
});

describe('adapter', () => {
  it('derives owner component and element from the pick URN; levels by base height', () => {
    const n = normaliseScene(demo(), [{ id: 'L0', elevation: 0 }, { id: 'L1', elevation: 3 }]);
    const wall = n.items.find(i => i.id === 'demo/plan-l0#N')!;
    expect(wall).toMatchObject({ owner: 'plan-l0', element: 'N', level: 'L0', category: 'structure' });
    expect(n.items.find(i => i.id.endsWith(':glass'))!.category).toBe('openings');
    expect(levelAt(3.0, [{ id: 'L0', elevation: 0 }, { id: 'L1', elevation: 3 }])).toBe('L1');
    expect(n.materials.get('glass')!.opacity).toBeLessThan(1);
  });
  it('prefers the additive node fields (owner component, level id, material ids) when present', () => {
    const s = demo() as unknown as { nodes: Record<string, unknown>[] };
    s.nodes[0] = { ...s.nodes[0], ownerComponent: 'ws/plan-x', levelId: 'LX', material: undefined, materials: ['brick'] };
    const i = normaliseScene(s).items[0];
    expect(i).toMatchObject({ owner: 'plan-x', level: 'LX', material: 'brick' });
  });
  it('skips nodes it cannot build and duplicate ids', () => {
    const s = demo() as unknown as { nodes: Record<string, unknown>[] };
    s.nodes.push({ id: 'm', geometry: { kind: 'mesh', buffer: 'x' } }, { ...s.nodes[0] });
    expect(normaliseScene(s).skipped).toBe(2);
  });
});

describe('composer diff by URN', () => {
  it('adds, updates only changed meshes, removes, and disposes everything (no leaks)', () => {
    const c = new SceneComposer();
    const a = normaliseScene(demo());
    const r1 = c.update(a);
    expect(r1.added.length).toBe(a.items.length);
    expect(c.stats.geometriesCreated).toBe(a.items.length);
    const batches = c.stats.batches;
    expect(batches).toBeLessThan(a.items.length);                   // batched per material

    // identical scene: nothing touched
    const r2 = c.update(normaliseScene(clone(demo())));
    expect(r2).toMatchObject({ added: [], removed: [], updated: [] });
    expect(c.stats.geometriesCreated).toBe(a.items.length);

    // move one wall: only that node (plus nothing else) is rebuilt
    const moved = clone(demo());
    const n = moved.nodes.find(x => x.id === 'demo/plan-l0#N')!;
    if (n.geometry.kind === 'box') { n.geometry.min[1] += 0.05; n.geometry.max[1] += 0.05; }
    const r3 = c.update(normaliseScene(moved));
    expect(r3.updated).toEqual(['demo/plan-l0#N']);
    expect(r3.unchanged).toBe(a.items.length - 1);
    expect(c.stats.geometriesCreated).toBe(a.items.length + 1);
    expect(c.stats.geometriesDisposed).toBe(1);

    // remove a node
    const fewer = clone(moved); fewer.nodes = fewer.nodes.filter(x => x.id !== 'demo/plan-l0#S:s0');
    const r4 = c.update(normaliseScene(fewer));
    expect(r4.removed).toEqual(['demo/plan-l0#S:s0']);
    expect(c.stats.geometriesDisposed).toBe(2);

    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
    expect(c.stats.batchesDisposed).toBe(c.stats.batchesCreated);
    expect(c.stats.materialsDisposed).toBe(c.stats.materialsCreated);
  });
  it('materials are cached and shared; a material colour change updates in place without new geometry', () => {
    const c = new SceneComposer();
    c.update(normaliseScene(demo()));
    const created = c.stats.materialsCreated;
    const s = clone(demo()); s.materials = s.materials.map(m => m.id === 'floor' ? { ...m, color: '#ff0000' } : m);
    const r = c.update(normaliseScene(s));
    expect(r.updated).toEqual([]);
    expect(c.stats.materialsCreated).toBe(created);
    expect(created).toBe(new Set(demo().nodes.map(n => n.material)).size);
    c.dispose();
  });
  it('grows batches past their initial capacity and still picks the right URN', () => {
    const c = new SceneComposer();
    const nodes = Array.from({ length: 300 }, (_, i) => ({ id: `ws/p#B${i}`, pick: `ws/p#B${i}`, layer: 'structure', material: 'wall_core',
      geometry: { kind: 'box', min: [i * 2, 0, 0], max: [i * 2 + 1, 1, 1] } }));
    c.update(normaliseScene({ units: 'm', nodes, materials: [{ id: 'wall_core', color: '#eeeeee', roughness: 0.9 }] }));
    expect(c.stats.batches).toBe(1);
    expect(c.stats.batchesCreated).toBeGreaterThan(1);              // rebuilt to grow
    expect(c.stats.batchesDisposed).toBe(c.stats.batchesCreated - 1);
    c.root.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(2 * 137 + 0.5, 0.5, 10), new THREE.Vector3(0, 0, -1));
    expect(c.pick(ray)?.item.pick).toBe('ws/p#B137');
    c.setVisibility(i => i.pick !== 'ws/p#B137');
    expect(c.pick(ray)).toBeNull();
    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(300);
  });
  it('re-render cycles do not leak (100 alternating scenes)', () => {
    const c = new SceneComposer();
    const a = normaliseScene(demo()), b = clone(demo());
    b.nodes = b.nodes.slice(3);
    const nb = normaliseScene(b);
    for (let i = 0; i < 100; i++) c.update(i % 2 ? nb : a);
    const live = c.stats.geometriesCreated - c.stats.geometriesDisposed;
    expect(live).toBe(c.stats.items);
    expect(c.stats.batchesCreated - c.stats.batchesDisposed).toBe(c.stats.batches);
    c.dispose();
  });
  it('preview offset moves the picked element (matrix) and edges follow', () => {
    const c = new SceneComposer();
    c.update(normaliseScene(demo()));
    c.root.updateMatrixWorld(true);
    c.setPreview('demo/plan-l0#N', [0, 0, 1]);
    c.syncEdges();
    const ray = new THREE.Raycaster(new THREE.Vector3(4, 0.5, 20), new THREE.Vector3(0, 0, -1));   // below the window sills
    expect(c.pick(ray)?.item.pick).toBe('demo/plan-l0#S');      // S at y≈6 m is hit before N moved to ~1 m
    c.dispose();
  });
});

describe('B fixture: two storeys, gable roof, stair (Scene3D@1.2)', () => {
  const n = normaliseScene(TWO, [{ id: 'L0', elevation: 0 }, { id: 'L1', elevation: 2.95 }]);
  it('uses node owner/level/kind; model-owned elements route to the model', () => {
    const roof = n.items.filter(i => i.kind === 'roof');
    expect(roof.length).toBeGreaterThanOrEqual(2);
    expect(roof.every(i => i.category === 'roof' && i.owner === 'model' && i.level === 'L1' && i.transform)).toBe(true);
    expect(n.items.find(i => i.id === 'demo/plan-l1#N')).toMatchObject({ owner: 'plan-l1', level: 'L1' });
    expect(n.items.filter(i => i.kind === 'stair').every(i => i.owner === 'model')).toBe(true);
  });
  it('roof planes are placed by their transform above the attic knee walls; gable ends stand vertical', () => {
    const c = new SceneComposer();
    c.update(n);
    const roof = c.boundsOf(n.items.filter(i => i.kind === 'roof').map(i => i.pick))!;
    expect(roof.max.y).toBeGreaterThan(2.95 + 1.2 + 1);              // ridge well above the knee walls
    expect(roof.min.y).toBeLessThan(2.95 + 1.2 + 0.01);               // eaves at/below the wall top (overhang)
    const g = n.items.find(i => i.kind === 'gable')!;
    const built = buildGeometry(g.geometry, g.transform)!;
    for (let k = 0; k < built.normal.length; k += 3) expect(Math.abs(built.normal[k + 1])).toBeLessThan(1e-6);   // vertical plane
    c.dispose();
    expect(c.stats.geometriesDisposed).toBe(c.stats.geometriesCreated);
  });
  it('extrusion holes (stair voids) are cut: no cap triangle covers the hole centre', () => {
    const g = buildGeometry({ kind: 'extrusion', outline: [[0, 0], [4, 0], [4, 4], [0, 4]], z0: 0, z1: 0.2, holes: [[[1, 1], [2, 1], [2, 3], [1, 3]]] })!;
    const hit = (px: number, pz: number) => {
      for (let t = 0; t < g.position.length; t += 9) {
        if (Math.abs(g.normal[t + 1]) < 0.5) continue;
        const a = [g.position[t], g.position[t + 2]], b = [g.position[t + 3], g.position[t + 5]], c2 = [g.position[t + 6], g.position[t + 8]];
        const s = (p: number[], q: number[]) => (px - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (pz - q[1]);
        const d1 = s(a, b), d2 = s(b, c2), d3 = s(c2, a);
        if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return true;
      }
      return false;
    };
    expect(hit(1.5, 2)).toBe(false); expect(hit(3, 3)).toBe(true);
    expect(g.position.length / 9).toBe(2 * 8 + 4 * 2 + 4 * 2);        // two holed caps (8 tris each) + 4 outer + 4 inner sides
    const caps = capsOf({ kind: 'extrusion', outline: [[0, 0], [4, 0], [4, 4], [0, 4]], z0: 0, z1: 0.2, holes: [[[1, 1], [2, 1], [2, 3], [1, 3]]] },
      { min: [-Infinity, 2, -Infinity], max: [Infinity, Infinity, Infinity] });
    expect(caps.map(c => c.loop)).toEqual([[[0, 0], [1, 0], [1, 0.2], [0, 0.2]], [[2, 0], [4, 0], [4, 0.2], [2, 0.2]]]);
  });
});

describe('section caps', () => {
  it('clips polygons and finds line intervals', () => {
    expect(clipPolygonToRect([[0, 0], [4, 0], [4, 4], [0, 4]], 1, 1, 2, 5)).toHaveLength(4);
    expect(lineIntervals([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], 1, 1.5)).toEqual([[0, 1]]);
  });
  it('a wall box cut at 1.6 m gets one horizontal cap with its footprint', () => {
    const caps = capsOf({ kind: 'box', min: [0, 0, 0], max: [5, 0.3, 2.7] }, { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, 1.6] });
    expect(caps).toEqual([{ axis: 2, value: 1.6, loop: [[0, 0], [5, 0], [5, 0.3], [0, 0.3]] }]);
  });
  it('a vertical section plane through a wall yields a rectangle over its height; boxes outside give none', () => {
    const box = { min: [2, -Infinity, -Infinity] as [number, number, number], max: [Infinity, Infinity, Infinity] as [number, number, number] };
    expect(capsOf({ kind: 'box', min: [0, 0, 0], max: [5, 0.3, 2.7] }, box)).toEqual([{ axis: 0, value: 2, loop: [[0, 0], [0.3, 0], [0.3, 2.7], [0, 2.7]] }]);
    expect(capsOf({ kind: 'box', min: [0, 0, 0], max: [1, 0.3, 2.7] }, box)).toEqual([]);
    expect(capsOf({ kind: 'extrusion', outline: [[0, 0], [4, 0], [4, 1], [0, 1]], z0: 0, z1: 3 }, box)).toEqual([{ axis: 0, value: 2, loop: [[0, 0], [1, 0], [1, 3], [0, 3]] }]);
  });
});
