// SYNTHETIC FinishLayout@1 generator for fixtures, tests and demos (the real producer is the cladding plugin):
// a running-bond-free grid of w×h tiles with a joint, clipped to a rectangular surface minus rectangular openings.
// Pieces cut by an opening become L / notch outlines (orthogonal polygons). Never real house data.
import type { FinishLayout, SurfaceFinish } from '../../contracts/r2';
import type { P } from './types';

export interface SynthSurface { surface: string; room: string; w: number; h: number; holes?: [number, number, number, number][]; startCorner?: string; status?: SurfaceFinish['status'] }
export interface SynthOpts { tile: [number, number]; joint?: number; product?: string; origin?: P; minCut?: number; packPcs?: number; wastePct?: number; option?: string; bandTo?: number }

type R = [number, number, number, number];
const inter = (a: R, b: R): R | null => { const r: R = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]; return r[2] - r[0] > 0.05 && r[3] - r[1] > 0.05 ? r : null; };

/** Rect minus rect as an orthogonal polygon (counter-clockwise), via 3×3 cells and boundary tracing. */
export function rectMinus(r: R, hole: R): P[][] {
  const xs = [...new Set([r[0], Math.min(Math.max(hole[0], r[0]), r[2]), Math.min(Math.max(hole[2], r[0]), r[2]), r[2]])].sort((a, b) => a - b);
  const ys = [...new Set([r[1], Math.min(Math.max(hole[1], r[1]), r[3]), Math.min(Math.max(hole[3], r[1]), r[3]), r[3]])].sort((a, b) => a - b);
  const edges = new Map<string, [P, P]>();
  const key = (a: P, b: P) => `${a[0]},${a[1]}>${b[0]},${b[1]}`;
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    if (cx > hole[0] && cx < hole[2] && cy > hole[1] && cy < hole[3]) continue;
    const c: P[] = [[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]];
    for (let k = 0; k < 4; k++) {
      const a = c[k], b = c[(k + 1) % 4], rev = key(b, a);
      if (edges.has(rev)) edges.delete(rev); else edges.set(key(a, b), [a, b]);
    }
  }
  const byStart = new Map<string, [P, P]>();
  for (const e of edges.values()) byStart.set(`${e[0][0]},${e[0][1]}`, e);
  const rings: P[][] = [];
  while (byStart.size) {
    const [k0, e0] = byStart.entries().next().value as [string, [P, P]];
    byStart.delete(k0);
    const ring: P[] = [e0[0]];
    let cur = e0[1];
    while (`${cur[0]},${cur[1]}` !== k0) { ring.push(cur); const n = byStart.get(`${cur[0]},${cur[1]}`); if (!n) break; byStart.delete(`${cur[0]},${cur[1]}`); cur = n[1]; }
    // drop collinear vertices
    rings.push(ring.filter((p, i) => { const a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])); }));
  }
  return rings;
}

export function synthFinish(s: SynthSurface, o: SynthOpts): SurfaceFinish {
  const [tw, th] = o.tile, j = o.joint ?? 2, product = o.product ?? `tile-${tw}x${th}`, min = o.minCut ?? 50;
  const top = Math.min(s.h, o.bandTo ?? s.h);
  const area: R = [0, 0, s.w, top];
  const holes = (s.holes ?? []).map(h => [h[0], h[1], h[0] + h[2], h[1] + h[3]] as R);
  const org = o.origin ?? [0, 0];
  const pieces: SurfaceFinish['pieces'] = [];
  const pitchX = tw + j, pitchY = th + j;
  const c0 = Math.floor((0 - org[0]) / pitchX) - 1, c1 = Math.ceil((s.w - org[0]) / pitchX) + 1;
  const r0 = Math.floor((0 - org[1]) / pitchY) - 1, r1 = Math.ceil((top - org[1]) / pitchY) + 1;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const t: R = [org[0] + c * pitchX, org[1] + r * pitchY, org[0] + c * pitchX + tw, org[1] + r * pitchY + th];
    const clip = inter(t, area);
    if (!clip) continue;
    let outline: P[] = [[clip[0], clip[1]], [clip[2], clip[1]], [clip[2], clip[3]], [clip[0], clip[3]]];
    let kind: 'straight' | 'L' | 'notch' | 'complex' = 'straight', holed = false;
    for (const h of holes) {
      const hi = inter(clip, h);
      if (!hi) continue;
      if (hi[0] <= clip[0] && hi[1] <= clip[1] && hi[2] >= clip[2] && hi[3] >= clip[3]) { outline = []; break; }
      const rings = rectMinus(clip, h);
      if (rings.length !== 1) { kind = 'complex'; holed = true; continue; }
      outline = rings[0]; holed = true;
      kind = outline.length === 4 ? 'straight' : outline.length === 6 ? 'L' : 'notch';
    }
    if (outline.length < 3) continue;
    const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const full = !holed && Math.abs(bw - tw) < 0.05 && Math.abs(bh - th) < 0.05;
    const minDim = Math.min(bw, bh);
    const round = (v: number) => Math.round(v * 10) / 10;
    pieces.push({
      id: `r${r - r0}c${c - c0}`, outline: outline.map(([x, y]) => [round(x), round(y)] as [number, number]), full, product, rotationDeg: 0,
      ...(full ? {} : { cut: { minDim_mm: round(minDim), small: minDim < min, kind } }),
    });
  }
  const net = (s.w * top - holes.reduce((a, h) => { const i = inter(h, area); return a + (i ? (i[2] - i[0]) * (i[3] - i[1]) : 0); }, 0)) / 1e6;
  const fullN = pieces.filter(p => p.full).length, waste = o.wastePct ?? 10;
  const boxes = o.packPcs ? Math.ceil(pieces.length * (1 + waste / 100) / o.packPcs) : undefined;
  return {
    surface: s.surface, room: s.room, option: o.option ?? 'A', outline: [[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]], holes: holes.map(h => [[h[0], h[1]], [h[2], h[1]], [h[2], h[3]], [h[0], h[3]]] as [number, number][]),
    bands: [
      { id: 'B1', kind: 'tiles', product, from_mm: 0, to_mm: top, pattern: 'grid', origin: org, rotationDeg: 0, joint: { width_mm: j } },
      ...(top < s.h ? [{ id: 'B2', kind: 'paint' as const, from_mm: top, to_mm: s.h, rotationDeg: 0 }] : []),
    ],
    pieces, ...(s.startCorner ? { startCorner: s.startCorner } : {}),
    quantities: [{ product, area_m2: Math.round(net * 1000) / 1000, pieces: pieces.length, fullPieces: fullN, cutPieces: pieces.length - fullN, smallCuts: pieces.filter(p => p.cut?.small).length, ...(boxes !== undefined ? { boxes } : {}), wastePct: waste }],
    status: s.status ?? 'project',
  };
}

export function synthLayout(surfaces: SynthSurface[], o: SynthOpts): FinishLayout {
  return { options: [{ id: o.option ?? 'A', name: o.option ?? 'A', active: true }], finishes: surfaces.map(s => synthFinish(s, o)), status: 'project' };
}

/** A synthetic small bathroom: 4 walls (window, door), floor; rectangle W×D, height H. */
export function synthBathroom(prefix = 'demo/plan-l0#R03', W = 2650, D = 2400, H = 2550): SynthSurface[] {
  const room = prefix;
  return [
    { surface: `${prefix}.S1`, room, w: W, h: H, holes: [[300, 0, 800, 2050]], startCorner: 'N1' },
    { surface: `${prefix}.S2`, room, w: D, h: H, holes: [], startCorner: 'N2' },
    { surface: `${prefix}.S3`, room, w: W, h: H, holes: [[1000, 1500, 600, 600]], startCorner: 'N3' },
    { surface: `${prefix}.S4`, room, w: D, h: H, holes: [], startCorner: 'N4', status: 'assumed' },
  ];
}
