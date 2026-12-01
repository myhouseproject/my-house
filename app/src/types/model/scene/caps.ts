// Section caps: where the clip region (section box ∩ level cutaway) cuts through a solid, fill the cut with a flat
// poché face so walls never look hollow. Computed analytically from the inline geometry (boxes and plan
// extrusions), in project metres; the viewer triangulates the loops.
import type { P2, P3 } from '../model';
import { cleanOutline, type InlineGeometry } from './geometry';

export interface ClipBox { min: P3; max: P3 }              // project metres; ±Infinity = open
export interface CapLoop { axis: 0 | 1 | 2; value: number; loop: P2[]; holes?: P2[][] }   // loop in the two other project axes (ascending order)

const EPS = 1e-6;

/** Sutherland–Hodgman clip of a plan polygon to an axis-aligned rectangle. */
export function clipPolygonToRect(poly: P2[], x0: number, y0: number, x1: number, y1: number): P2[] {
  let out = poly;
  const edges: [(p: P2) => boolean, (a: P2, b: P2) => P2][] = [
    [p => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [p => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [p => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  for (const [inside, cut] of edges) {
    if (!out.length) break;
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[(i + src.length - 1) % src.length], b = src[i];
      const ia = inside(a), ib = inside(b);
      if (ib) { if (!ia) out.push(cut(a, b)); out.push(b); } else if (ia) out.push(cut(a, b));
    }
  }
  return cleanOutline(out);
}

/** Intervals where the line {axis = c} crosses a plan polygon (axis 0 → returns y-intervals at x = c). */
export function lineIntervals(poly: P2[], axis: 0 | 1, c: number): [number, number][] {
  const o = 1 - axis, xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a[axis] <= c && b[axis] > c) || (b[axis] <= c && a[axis] > c)) xs.push(a[o] + ((b[o] - a[o]) * (c - a[axis])) / (b[axis] - a[axis]));
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > EPS) out.push([xs[i], xs[i + 1]]);
  return out;
}

/** Intervals `a` minus the union of intervals `b`. */
export function subtractIntervals(a: [number, number][], b: [number, number][]): [number, number][] {
  let cur = a;
  for (const [s, e] of b) cur = cur.flatMap(([x, y]): [number, number][] => (e <= x || s >= y ? [[x, y]] : [...(s > x ? [[x, s] as [number, number]] : []), ...(e < y ? [[e, y] as [number, number]] : [])]));
  return cur.filter(([x, y]) => y - x > EPS);
}

const rect = (a0: number, b0: number, a1: number, b1: number): P2[] => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
const strictlyInside = (v: number, lo: number, hi: number) => v > lo + EPS && v < hi - EPS;

/** Cap loops of one solid against the clip box (only planes that are finite and actually cut it). */
export function capsOf(g: InlineGeometry, box: ClipBox): CapLoop[] {
  const out: CapLoop[] = [];
  if (g.kind === 'polygon') return out;
  if (g.kind === 'box') {
    const lo: P3 = [Math.max(g.min[0], box.min[0]), Math.max(g.min[1], box.min[1]), Math.max(g.min[2], box.min[2])];
    const hi: P3 = [Math.min(g.max[0], box.max[0]), Math.min(g.max[1], box.max[1]), Math.min(g.max[2], box.max[2])];
    if (lo.some((v, k) => hi[k] - v <= EPS)) return out;
    for (const axis of [0, 1, 2] as const) {
      const [p, q] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
      for (const v of [box.min[axis], box.max[axis]]) {
        if (Number.isFinite(v) && strictlyInside(v, g.min[axis], g.max[axis])) out.push({ axis, value: v, loop: rect(lo[p], lo[q], hi[p], hi[q]) });
      }
    }
    return out;
  }
  const z0 = Math.max(Math.min(g.z0, g.z1), box.min[2]), z1 = Math.min(Math.max(g.z0, g.z1), box.max[2]);
  if (z1 - z0 <= EPS) return out;
  const outline = cleanOutline(g.outline), holes = (g.holes ?? []).map(cleanOutline).filter(h => h.length >= 3);
  // horizontal planes
  for (const v of [box.min[2], box.max[2]]) {
    if (!Number.isFinite(v) || !strictlyInside(v, Math.min(g.z0, g.z1), Math.max(g.z0, g.z1))) continue;
    const c = clipPolygonToRect(outline, box.min[0], box.min[1], box.max[0], box.max[1]);
    const hs = holes.map(h => clipPolygonToRect(h, box.min[0], box.min[1], box.max[0], box.max[1])).filter(h => h.length >= 3);
    if (c.length >= 3) out.push({ axis: 2, value: v, loop: c, ...(hs.length ? { holes: hs } : {}) });
  }
  // vertical planes
  for (const axis of [0, 1] as const) {
    const o = 1 - axis;
    for (const v of [box.min[axis], box.max[axis]]) {
      if (!Number.isFinite(v)) continue;
      for (const [a, b] of subtractIntervals(lineIntervals(outline, axis, v), holes.flatMap(h => lineIntervals(h, axis, v)))) {
        const s = Math.max(a, box.min[o]), e = Math.min(b, box.max[o]);
        if (e - s > EPS) out.push({ axis, value: v, loop: rect(s, z0, e, z1) });
      }
    }
  }
  return out;
}

/** Lift a cap loop to project 3D points. */
export function capPoints(c: CapLoop): P3[] {
  return c.loop.map(([a, b]): P3 => (c.axis === 0 ? [c.value, a, b] : c.axis === 1 ? [a, c.value, b] : [a, b, c.value]));
}

export const intersectBoxes = (a: ClipBox, b: ClipBox): ClipBox => ({
  min: [Math.max(a.min[0], b.min[0]), Math.max(a.min[1], b.min[1]), Math.max(a.min[2], b.min[2])],
  max: [Math.min(a.max[0], b.max[0]), Math.min(a.max[1], b.max[1]), Math.min(a.max[2], b.max[2])],
});
export const OPEN_BOX: ClipBox = { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, Infinity] };
export const isOpen = (b: ClipBox) => [...b.min, ...b.max].every(v => !Number.isFinite(v));
