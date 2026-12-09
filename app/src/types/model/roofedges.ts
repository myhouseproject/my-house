// Per-edge roofs (R1 E-3, carried into R2): each footprint edge N/E/S/W has its own slope flag, pitch and overhang.
// The roof surface is the lower envelope of the sloped edge planes (each passes through its wall-plate line at the
// wall-plate height and rises inwards with its pitch) over the footprint grown by the per-edge overhangs; a face is
// the region where its plane is the lowest (exact for rectangular footprints: gable, hip, mono, two adjacent slopes,
// different pitches). Non-sloped edges get a vertical gable infill up to the roof profile.
// The kernel (F) still solves the roof with a single kind/pitch/overhang for the semantic tables (closest kind, the
// largest pitch and overhang); the scene shows the exact per-edge shape (interface request R2 – E-3b).
import type { KRoof } from '../../kernel/api';
import { bbox, clipHalfPlane, simplify, area } from '../../kernel/building/geom';
import type { ModelRoof, P2, P3, RoofEdgeS } from './model';

type Eq = [number, number, number];          // z = a·x + b·y + c (mm)
export interface EdgeRoofGeometry { planes: { plan: P2[]; eq: Eq; outline3d: P3[] }[]; gables: P3[][]; ridge: number }

/** Model roof → kernel roof (closest single kind when edges are given). */
export function roofKernelOf(r: ModelRoof): KRoof & { level: string } {
  const base = { id: r.id, level: r.level, ...(r.footprint ? { footprint: r.footprint } : {}), ...(r.buildup_mm !== undefined ? { buildup: r.buildup_mm } : {}), ...(r.parapet_mm !== undefined ? { parapet: r.parapet_mm } : {}) };
  if (!r.edges) return { ...base, kind: r.kind, pitchDeg: r.pitchDeg, overhang: r.overhang_mm, ...(r.ridgeAxis ? { ridgeAxis: r.ridgeAxis } : {}) };
  const k = kindOfEdges(r.edges);
  return { ...base, kind: k.kind, pitchDeg: { ...r.pitchDeg, value: k.pitchDeg }, overhang: { ...r.overhang_mm, value: k.overhang }, ...(k.ridgeAxis ? { ridgeAxis: k.ridgeAxis } : {}) };
}

export function kindOfEdges(edges: RoofEdgeS[]): { kind: KRoof['kind']; pitchDeg: number; overhang: number; ridgeAxis?: 'x' | 'y'; exact: boolean } {
  const e = Object.fromEntries(edges.map(x => [x.side, x])) as Record<'N' | 'E' | 'S' | 'W', RoofEdgeS>;
  const sloped = edges.filter(x => x.slope && x.pitchDeg > 0);
  const pitchDeg = sloped.length ? Math.max(...sloped.map(x => x.pitchDeg)) : 0, overhang = Math.max(0, ...edges.map(x => x.overhang_mm));
  const uniform = new Set(sloped.map(x => x.pitchDeg)).size <= 1 && new Set(edges.map(x => x.overhang_mm)).size <= 1;
  if (!sloped.length) return { kind: 'flat', pitchDeg: 0, overhang, exact: uniform };
  if (sloped.length === 4) return { kind: 'hip', pitchDeg, overhang, exact: uniform };
  if (sloped.length === 1) return { kind: 'mono', pitchDeg, overhang, ridgeAxis: e.N?.slope || e.S?.slope ? 'x' : 'y', exact: uniform };
  if (sloped.length === 2 && ((e.N?.slope && e.S?.slope) || (e.E?.slope && e.W?.slope))) return { kind: 'gable', pitchDeg, overhang, ridgeAxis: e.N?.slope ? 'x' : 'y', exact: uniform };
  return { kind: 'hip', pitchDeg, overhang, exact: false };
}

const q = (v: number) => { const r = Math.round(v * 10) / 10; return Object.is(r, -0) ? 0 : r; };

/** Exact per-edge roof over the bounding rectangle of the wall plate (mm, project coordinates). */
export function edgeRoof(wallPlate: P2[], base: number, edges: RoofEdgeS[]): EdgeRoofGeometry {
  const [x0, y0, x1, y1] = bbox(wallPlate);
  const by = Object.fromEntries(edges.map(x => [x.side, x])) as Record<'N' | 'E' | 'S' | 'W', RoofEdgeS | undefined>;
  const o = (s: 'N' | 'E' | 'S' | 'W') => Math.max(0, by[s]?.overhang_mm ?? 0);
  const F: P2[] = [[x0 - o('W'), y0 - o('N')], [x1 + o('E'), y0 - o('N')], [x1 + o('E'), y1 + o('S')], [x0 - o('W'), y1 + o('S')]];
  const tan = (s: 'N' | 'E' | 'S' | 'W') => Math.tan((Math.min(75, Math.max(0, by[s]?.pitchDeg ?? 0)) * Math.PI) / 180);
  const eqs: { side: string; eq: Eq }[] = [];
  if (by.N?.slope && by.N.pitchDeg > 0) eqs.push({ side: 'N', eq: [0, tan('N'), base - tan('N') * y0] });
  if (by.S?.slope && by.S.pitchDeg > 0) eqs.push({ side: 'S', eq: [0, -tan('S'), base + tan('S') * y1] });
  if (by.W?.slope && by.W.pitchDeg > 0) eqs.push({ side: 'W', eq: [tan('W'), 0, base - tan('W') * x0] });
  if (by.E?.slope && by.E.pitchDeg > 0) eqs.push({ side: 'E', eq: [-tan('E'), 0, base + tan('E') * x1] });
  const lift = (pl: P2[], eq: Eq): P3[] => pl.map(([x, y]) => [q(x), q(y), q(eq[0] * x + eq[1] * y + eq[2])]);
  const planes: EdgeRoofGeometry['planes'] = [];
  if (!eqs.length) planes.push({ plan: F, eq: [0, 0, base], outline3d: lift(F, [0, 0, base]) });
  eqs.forEach((P, i) => {
    let region = F as [number, number][];
    eqs.forEach((Q, j) => {
      if (j === i || !region.length) return;
      const a = P.eq[0] - Q.eq[0], b = P.eq[1] - Q.eq[1], c = Q.eq[2] - P.eq[2];
      if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) { if (c < 0 || (c === 0 && j < i)) region = []; return; }
      region = clipHalfPlane(region, a, b, c);
    });
    const s = region.length ? simplify(region) : [];
    if (s.length >= 3 && area(s) > 1) planes.push({ plan: s.map(([x, y]) => [q(x), q(y)] as P2), eq: P.eq, outline3d: lift(s, P.eq) });
  });
  const zAt = (x: number, y: number) => (eqs.length ? Math.min(...eqs.map(e => e.eq[0] * x + e.eq[1] * y + e.eq[2])) : base);
  // gable infill on non-sloped edges: wall-plate line from base up to the roof profile
  const gables: P3[][] = [];
  const lines: [string, P2, P2][] = [['N', [x0, y0], [x1, y0]], ['E', [x1, y0], [x1, y1]], ['S', [x1, y1], [x0, y1]], ['W', [x0, y1], [x0, y0]]];
  for (const [side, a, b] of lines) {
    if (!eqs.length || (by[side as 'N']?.slope && (by[side as 'N']?.pitchDeg ?? 0) > 0)) continue;
    const ts = new Set([0, 1]);
    const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    // breakpoints: where two planes cross along the line
    for (let i = 0; i < eqs.length; i++) for (let j = i + 1; j < eqs.length; j++) {
      const f = (t: number) => { const p = at(t); return (eqs[i].eq[0] - eqs[j].eq[0]) * p[0] + (eqs[i].eq[1] - eqs[j].eq[1]) * p[1] + eqs[i].eq[2] - eqs[j].eq[2]; };
      const f0 = f(0), f1 = f(1);
      if (f0 !== f1) { const t = f0 / (f0 - f1); if (t > 0 && t < 1) ts.add(t); }
    }
    const prof = [...ts].sort((p, r) => p - r).map(t => { const p = at(t); return [q(p[0]), q(p[1]), q(zAt(p[0], p[1]))] as P3; });
    if (prof.every(p => p[2] <= base + 1)) continue;
    gables.push(([[q(a[0]), q(a[1]), q(base)], ...prof, [q(b[0]), q(b[1]), q(base)]] as P3[]).filter((p, i, xs) => i === 0 || p.some((v, k) => v !== xs[i - 1][k])));
  }
  const ridge = Math.max(base, ...planes.flatMap(p => p.outline3d.map(v => v[2])));
  return { planes, gables, ridge: q(ridge) };
}
