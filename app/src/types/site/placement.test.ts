// Placement helpers: rotation about the footprint centre, centred placement, default bearing, WT 2026 § 11 check.
// Synthetic parcels and footprints only.
import { describe, expect, it } from 'vitest';
import { projectToGrid, trueNorthOnPlanDeg, type XY } from '../../contracts/geo';
import { frameOf } from './compute';
import { SAMPLE } from './fixtures';
import { angleDiff, defaultRotation, footprintCentre, longAxis, placeCentred, planNorthOf, rotateKeepingCentre, rotationForNorth, withRotation } from './placement';

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const HOUSE = rect(0, 0, 12000, 9000);   // PCS mm, long along plan x
const close = (a: XY, b: XY, eps = 0.002) => { expect(a[0]).toBeCloseTo(b[0], 2); expect(Math.abs(a[1] - b[1])).toBeLessThan(eps); };

describe('one project north: the default placement follows the floor plan north arrow', () => {
  it('rotationForNorth is the inverse of trueNorthOnPlanDeg (convergence included); plan north 0 → plan up is north', () => {
    for (const [crs, at] of [['EPSG:2180', [500000, 459300]], ['EPSG:2180', [250000, 600000]], ['EPSG:2177', [6500000, 5800000]]] as const)
      for (const n of [0, 30, 90, 271.5]) {
        const rotationDeg = rotationForNorth(crs, at as unknown as XY, n);
        expect(Math.abs(angleDiff(trueNorthOnPlanDeg({ crs, origin: { e: at[0], n: at[1], h: 0 }, rotationDeg }), n))).toBeLessThan(0.002);
      }
    // at the PL-1992 central meridian the convergence is ~0: north up = plan x due east (bearing 90°, the site fixture)
    expect(rotationForNorth('EPSG:2180', [500000, 459300], 0)).toBeCloseTo(90, 1);
  });
  it('planNorthOf: lowest storey publishing northDeg; 0 for an older plan; null without a plan', () => {
    expect(planNorthOf([])).toBeNull();
    expect(planNorthOf([{ level: { elevation_mm: 0 } }])).toBe(0);
    expect(planNorthOf([{ level: { elevation_mm: 2800 }, northDeg: 10 }, { level: { elevation_mm: 0 }, northDeg: -20 }])).toBe(340);
    expect(angleDiff(359, 1)).toBe(-2); expect(angleDiff(1, 359)).toBe(2);
  });
});

describe('rotation pivots on the footprint centre', () => {
  it('centroid of a rectangle and of an L shape', () => {
    expect(footprintCentre(HOUSE)).toEqual([6000, 4500]);
    const L: XY[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
    const c = footprintCentre(L);
    expect(c[0]).toBeCloseTo(5 / 6, 9); expect(c[1]).toBeCloseTo(5 / 6, 9);
  });
  it('±deg and an absolute bearing keep the centre in place on the map', () => {
    const g = SAMPLE.geo!, c = footprintCentre(HOUSE), before = projectToGrid(frameOf(g), c);
    for (const d of [1, -1, 0.1, 37.5, -90]) {
      const r = rotateKeepingCentre(g, d, c);
      expect(r.rotationDeg).toBeCloseTo(((g.rotationDeg + d) % 360 + 360) % 360, 6);
      close(projectToGrid(frameOf(r), c), before);
    }
    const abs = withRotation(g, 12.25, c);
    expect(abs.rotationDeg).toBe(12.25);
    close(projectToGrid(frameOf(abs), c), before);
  });
  it('placing by click puts the footprint centre on the clicked point', () => {
    const at: XY = [500020, 459317];
    const g = { ...placeCentred('EPSG:2180', at, 33, footprintCentre(HOUSE), 120) };
    close(projectToGrid(frameOf(g), footprintCentre(HOUSE)), at);
  });
});

describe('default bearing follows the parcel', () => {
  it('long axis of rectangles', () => {
    const a = longAxis(rect(0, 0, 10, 40))!;
    expect(Math.abs(a.dir[1])).toBeCloseTo(1, 9);
    expect(a.long).toBeCloseTo(40); expect(a.short).toBeCloseTo(10);
  });
  it('narrow N–S parcel → house long axis (plan x) runs N–S', () => {
    const narrow = rect(500000, 459300, 500015, 459350);
    expect([0, 180]).toContain(defaultRotation(narrow, HOUSE));
    // footprint long along plan y → plan x across: 90° off
    expect(defaultRotation(narrow, rect(0, 0, 9000, 12000))).toBe(90);
  });
  it('wide E–W parcel → bearing 90; tilted parcel → its bearing; no parcel → 0', () => {
    expect(defaultRotation(rect(500000, 459300, 500050, 459315), HOUSE)).toBe(90);
    const th = (30 * Math.PI) / 180, u: XY = [Math.sin(th), Math.cos(th)], v: XY = [Math.cos(th), -Math.sin(th)];
    const tilted: XY[] = [[0, 0], [50, 0], [50, 15], [0, 15]].map(([a, b]) => [500000 + a * u[0] + b * v[0], 459300 + a * u[1] + b * v[1]]);
    expect(defaultRotation(tilted, HOUSE)).toBeCloseTo(30, 6);
    expect(defaultRotation(null, HOUSE)).toBe(0);
    expect(defaultRotation(tilted, null)).toBeCloseTo(30, 6);
  });
});

