// Site 3D preview geometry: camera framing, flat drape quad, gable roof cue (synthetic shapes).
import { describe, expect, it } from 'vitest';
import type { XY } from '../../contracts/geo';
import { drapeQuad, frameCamera, gableRoof } from './scene3d';

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

describe('3D camera framing', () => {
  it('targets the box centre, keeps everything inside the view cone, looks down ~35°', () => {
    const pts = rect(-10000, -5000, 30000, 30000);   // a 40 × 35 m parcel in PCS mm
    const f = frameCamera(pts, 45, 1.5);
    expect(f.target[0]).toBeCloseTo(10); expect(f.target[2]).toBeCloseTo(12.5);
    const d = [f.position[0] - f.target[0], f.position[1] - f.target[1], f.position[2] - f.target[2]];
    const len = Math.hypot(...d);
    expect(len).toBeCloseTo(f.distance, 6);
    expect((Math.asin(d[1] / len) * 180) / Math.PI).toBeCloseTo(35, 6);
    // the bounding sphere fits the narrower (vertical) half-angle
    expect(f.radius / f.distance).toBeLessThan(Math.sin((22.5 * Math.PI) / 180));
    expect(f.distance).toBeGreaterThan(30); expect(f.distance).toBeLessThan(200);
  });
  it('falls back to a sensible box without points; small plots get a minimum radius', () => {
    expect(frameCamera([]).target).toEqual([0, 0, 0]);
    expect(frameCamera(rect(0, 0, 1000, 1000)).radius).toBe(8);
  });
});

describe('flat drape and roof', () => {
  it('drape quad maps grid corners through toPcs with north at v = 1', () => {
    const q = drapeQuad([100, 200, 150, 250], p => [p[0] * 1000, -p[1] * 1000]);
    expect(q.corners[0]).toEqual([100000, -200000]);
    expect(q.uv[2]).toEqual([1, 1]);
    expect(q.corners[2]).toEqual([150000, -250000]);
  });
  it('gable roof: ridge along the long side, at eaves + tan(pitch)·half-depth', () => {
    const tris = gableRoof(rect(0, 0, 12000, 9000), 3000, 45);
    expect(tris).toHaveLength(6);
    const zs = tris.flat().map(p => p[2]);
    expect(Math.min(...zs)).toBe(3000);
    expect(Math.max(...zs)).toBeCloseTo(3000 + (9000 + 800) / 2, 6);
    const ridge = tris.flat().filter(p => p[2] > 3001);
    expect(new Set(ridge.map(p => Math.round(p[1])))).toEqual(new Set([4500]));   // ridge runs along x (long side)
    expect(gableRoof([[0, 0], [1, 1]], 3000)).toEqual([]);
  });
});
