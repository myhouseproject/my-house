import { describe, expect, it } from 'vitest';
import { demoParts } from '../fixtures';
import { solvePlanView } from './fromLegacy';
import { buildPlanDisplay, followFace } from './display';
import { faceLine } from './plan';
import { applyCommand } from '../test-utils';
import floorplan from '../index';
import { demoComponent } from '../fixtures';

describe('associative annotation dimensions (R1 C-03)', () => {
  it('a dimension end bound to a wall face follows the face when the wall moves', () => {
    const sol0 = solvePlanView(demoParts(), { level: 'L0' });
    const comp0 = demoComponent(floorplan);
    // a wall that actually moves under moveWall (some demo walls are held by driving dimensions)
    const w = sol0.walls.find(x => {
      try {
        const s1 = solvePlanView(applyCommand(floorplan, comp0, 'floorplan.moveWall', { wall: x.id, delta: 200 }), { level: 'L0' });
        const a = faceLine(x, 1, 'core')[0], b = faceLine(s1.walls.find(y => y.id === x.id)!, 1, 'core')[0];
        return Math.hypot(a[0] - b[0], a[1] - b[1]) > 100;
      } catch { return false; }
    })!;
    expect(w).toBeTruthy();
    const [f0, f1] = faceLine(w, 1, 'core');
    const mid: [number, number] = [(f0[0] + f1[0]) / 2, (f0[1] + f1[1]) / 2];
    const comp = demoComponent(floorplan);
    let parts = applyCommand(floorplan, comp, 'floorplan.addAnnotation', { kind: 'dimension', at: mid, to: [mid[0] + 500, mid[1] + 500], a: { wall: w.id, side: 1, face: 'core' } });
    const ann = (parts['annotations.yaml'] as { annotations: { a?: unknown }[] }).annotations.at(-1)!;
    expect(ann.a).toEqual({ wall: w.id, side: 1, face: 'core' });
    parts = applyCommand(floorplan, { ...comp, parts }, 'floorplan.moveWall', { wall: w.id, delta: 200 });
    const sol1 = solvePlanView(parts, { level: 'L0' });
    const moved = followFace(sol1, mid, { wall: w.id, side: 1, face: 'core' });
    const [g0, g1] = faceLine(sol1.walls.find(x => x.id === w.id)!, 1, 'core');
    // on the moved face line (cross product ~ 0) and no longer at the old point
    const cross = (g1[0] - g0[0]) * (moved[1] - g0[1]) - (g1[1] - g0[1]) * (moved[0] - g0[0]);
    expect(Math.abs(cross) / Math.hypot(g1[0] - g0[0], g1[1] - g0[1])).toBeLessThan(0.01);
    expect(Math.hypot(moved[0] - mid[0], moved[1] - mid[1])).toBeGreaterThan(100);
    expect(buildPlanDisplay(sol1, { urn: id => id, locale: 'pl', annotations: [ann as never] }).layers.some(l => l.id === 'annotations')).toBe(true);
  });
});
