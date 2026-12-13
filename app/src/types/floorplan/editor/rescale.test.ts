// Round 8: a corrected underlay scale offers to scale the walls traced on it.
import { describe, expect, it } from 'vitest';
import { rescaleOf, type Affine } from './overlays';

const at = (k: number, deg: number, e: number, f: number): Affine => { const r = (deg * Math.PI) / 180; return [k * Math.cos(r), k * Math.sin(r), -k * Math.sin(r), k * Math.cos(r), e, f]; };
const map = (t: Affine, p: [number, number]) => [t[0] * p[0] + t[2] * p[1] + t[4], t[1] * p[0] + t[3] * p[1] + t[5]];

describe('underlay rescale', () => {
  it('a page point traced before lands on the same page point after: factor and fixed point', () => {
    const a = at(10, 0, 1000, 2000), b = at(10.5, 0, 900, 2100), r = rescaleOf(a, b)!;
    expect(r.factor).toBeCloseTo(1.05, 6);
    for (const p of [[0, 0], [300, 120], [-50, 800]] as [number, number][]) {
      const q = map(a, p), q2 = [r.about[0] + (q[0] - r.about[0]) * r.factor, r.about[1] + (q[1] - r.about[1]) * r.factor];
      expect(q2[0]).toBeCloseTo(map(b, p)[0], 0); expect(q2[1]).toBeCloseTo(map(b, p)[1], 0);
    }
  });
  it('nothing when the scale stayed, or the page was turned as well', () => {
    expect(rescaleOf(at(10, 0, 0, 0), at(10.005, 0, 50, 0))).toBeNull();
    expect(rescaleOf(at(10, 0, 0, 0), at(11, 5, 0, 0))).toBeNull();
    expect(rescaleOf(at(10, 30, 0, 0), at(11, 30, 0, 0))!.factor).toBeCloseTo(1.1, 6);
  });
  it('nothing for a first calibration beyond what one command may scale (×0.2 … ×5)', () => {
    expect(rescaleOf(at(1, 0, 0, 0), at(100, 0, 0, 0))).toBeNull();
    expect(rescaleOf(at(10, 0, 0, 0), at(1, 0, 0, 0))).toBeNull();
  });
});
