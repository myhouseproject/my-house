// 3D openings (architect review B4): every wall – rectangular or with layered L-joins – is cut at its openings,
// windows get a frame + pane, doors a frame + leaf reaching the floor, garage doors one panel.
import { describe, expect, it } from 'vitest';
import type { PlanSolution } from '../../kernel/api';
import { assembleBuilding } from '../../kernel/building/assemble';
import { lShapedPlan, twoRoomPlan } from '../../kernel/fixtures';
import { solvePlan } from '../../kernel/solve';
import type { P3, SceneNode } from './model';
import { buildScene, clipBand } from './scene3d';

const urn = (_l: string, el: string) => `demo/plan#${el}`;
const sceneOf = (sol: PlanSolution) => buildScene({ building: assembleBuilding([sol], { autoSlabs: false }), urn, cut: null });
/** World-space bounding box of a node (mm), boxes and extrusions. */
function bboxMm(n: SceneNode): [P3, P3] {
  const g = n.geometry as { kind: string; min?: P3; max?: P3; outline?: [number, number][]; z0?: number; z1?: number };
  if (g.kind === 'box') return [g.min!.map(v => v * 1000) as P3, g.max!.map(v => v * 1000) as P3];
  const xs = g.outline!.map(p => p[0] * 1000), ys = g.outline!.map(p => p[1] * 1000);
  return [[Math.min(...xs), Math.min(...ys), g.z0! * 1000], [Math.max(...xs), Math.max(...ys), g.z1! * 1000]];
}
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.6);

describe('3D openings', () => {
  it('a layered wall with L-joins (non-rectangular outline) gets a window hole of the right size', () => {
    const sol = solvePlan(lShapedPlan());
    const z6 = sol.walls.find(w => w.id === 'Z6')!, w1 = sol.openings.find(o => o.id === 'W1')!;
    expect(z6.outline.length).toBeGreaterThan(4);                       // the case the old box splitter skipped
    const scene = sceneOf(sol);
    const wall = scene.nodes.filter(n => n.element === urn('L0', 'Z6'));
    expect(wall.map(n => n.id)).toEqual(['demo/plan#Z6:s0', 'demo/plan#W1:below', 'demo/plan#W1:above', 'demo/plan#Z6:s1']);
    const gy = w1.gap.map(p => p[1]), y0 = Math.min(...gy), y1 = Math.max(...gy);
    expect(y1 - y0).toBeCloseTo(1500, 0);
    const [s0, s1] = [bboxMm(wall[0]), bboxMm(wall[3])].sort((a, b) => a[0][1] - b[0][1]);
    near(s0[1][1], y0); near(s1[0][1], y1);                              // full-height pieces stop at the jambs
    const below = bboxMm(wall[1]), above = bboxMm(wall[2]);
    near(below[1][2], 850); near(above[0][2], 2150);                     // sill / head
    near(below[0][1], y0); near(below[1][1], y1);
    // frame + pane fill the hole
    const infill = scene.nodes.filter(n => n.element === urn('L0', 'W1') && n.layer === 'openings');
    expect(infill.map(n => n.id.split(':')[1]).sort()).toEqual(['frame-b', 'frame-l', 'frame-r', 'frame-t', 'glass']);
    const glass = bboxMm(infill.find(n => n.material === 'glass')!);
    near(glass[0][2], 850 + 60); near(glass[1][2], 2150 - 60);
    near(glass[0][1], y0 + 60); near(glass[1][1], y1 - 60);
    expect(infill.find(n => n.material === 'glass')!.kind).toBe('glass');
    expect(infill.filter(n => n.material === 'frame').every(n => n.kind === 'opening')).toBe(true);
  });
  it('a door reaches the floor: no wall below it, the leaf starts at the floor', () => {
    const scene = sceneOf(solvePlan(twoRoomPlan()));
    const door = scene.nodes.filter(n => n.id.startsWith('demo/plan#D1:'));
    expect(door.some(n => n.id.endsWith(':below'))).toBe(false);
    const leaf = door.find(n => n.material === 'door_leaf')!;
    expect(bboxMm(leaf)[0][2]).toBe(0);
    near(bboxMm(leaf)[1][2], 2050 - 60);
    expect(door.filter(n => n.material === 'frame')).toHaveLength(3);    // jambs + head, no threshold
    expect(bboxMm(door.find(n => n.id.endsWith(':above'))!)[0][2]).toBe(2050);
  });
  it('a wide door is a garage door: one panel; niches stay solid; the scene stays small', () => {
    const m = twoRoomPlan();
    m.openings.push({ id: 'G1', host: 'N', kind: 'door', from: { along: { value: 3000, status: 'project' } }, width: { value: 2500, status: 'project' }, sill: { value: 0, status: 'project' }, head: { value: 2125, status: 'project' } });
    const scene = sceneOf(solvePlan(m));
    const g = scene.nodes.filter(n => n.id.startsWith('demo/plan#G1:'));
    expect(g.map(n => n.id.split(':')[1]).sort()).toEqual(['above', 'panel']);
    expect(bboxMm(g.find(n => n.material === 'garage_door')!)[0][2]).toBe(0);
    const l = sceneOf(solvePlan(lShapedPlan()));
    expect(l.nodes.some(n => n.id.startsWith('demo/plan#N1:'))).toBe(false);
    expect(l.nodes.length).toBeLessThan(80);
    expect(l.materials.map(x => x.id)).toEqual(expect.arrayContaining(['frame', 'glass', 'door_leaf']));
  });
  it('clipBand keeps the part of an outline between two stations', () => {
    expect(clipBand([[0, 0], [10, 0], [10, 2], [0, 2]], 3, 5)).toEqual([[3, 0], [5, 0], [5, 2], [3, 2]]);
  });
});
