// 'Optimise start point' (E19-F02-S05): search the grid origin that minimises small cuts, then tiles, then cuts.
// Coordinate descent over u and v with candidates from a coarse sweep of one period plus feature-aligned offsets
// (joints on outline corners, opening edges and given snap lines; tiles centred on them). Deterministic.
import type { P, Shape } from './geom';
import { bboxOf } from './geom';
import type { BandSpec, LayoutOptions } from './layout';
import { layoutBand } from './layout';
import { findPattern, latticeFor, patternRotation } from './patterns';

export interface LayoutScore { small: number; tiles: number; cuts: number; full: number }
export interface OptimiseResult { origin: P; before: LayoutScore; after: LayoutScore; evaluated: number }

export function scoreBand(region: readonly Shape[], band: BandSpec, opts: LayoutOptions = {}): LayoutScore {
  const l = layoutBand(region, band, { ...opts, countsOnly: true });
  const small = l.pieces.filter(p => p.small).length;
  return { small, tiles: l.fullCells + l.cutCells, cuts: l.cutCells, full: l.fullCells };
}
const better = (a: LayoutScore, b: LayoutScore) => a.small - b.small || a.tiles - b.tiles || a.cuts - b.cuts;

export function optimiseOrigin(region: readonly Shape[], band: BandSpec, opts: LayoutOptions & { lines?: { u: number[]; v: number[] }; sweep?: number } = {}): OptimiseResult {
  const o0: P = band.origin ?? [0, 0];
  const before = scoreBand(region, band, opts);
  if (!band.tile || !region.length) return { origin: o0, before, after: before, evaluated: 1 };
  const pat = findPattern(band.pattern ?? 'grid', opts.patterns) ?? findPattern('grid')!;
  const j = band.joint_mm ?? 0, Lp = band.tile.length_mm + j, Wp = band.tile.width_mm + j;
  const rot = (band.rotationDeg ?? 0) + patternRotation(pat);
  const lat = latticeFor(pat, Lp, Wp, pat.id === 'diagonal' ? 'horizontal' : band.orientation ?? 'horizontal');
  const square = Math.abs(rot % 90) < 1e-9;
  const swap = square && Math.round(rot / 90) % 2 !== 0;
  const per = lat.rowBased && square ? (swap ? [lat.b[1], lat.a[0]] : [lat.a[0], lat.b[1]]) : [2 * Math.max(Lp, Wp), 2 * Math.max(Lp, Wp)];
  const feats: [number[], number[]] = [[], []];
  for (const s of region) for (const r of [s.outer, ...s.holes]) for (const p of r) { feats[0].push(p[0]); feats[1].push(p[1]); }
  const b = region.map(s => bboxOf(s.outer)).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
  feats[0].push((b[0] + b[2]) / 2); feats[1].push((b[1] + b[3]) / 2);
  if (opts.lines) { feats[0].push(...opts.lines.u); feats[1].push(...opts.lines.v); }
  const N = opts.sweep ?? 24;
  const cand = (ax: 0 | 1, cur: number): number[] => {
    const P = per[ax], tile = ax === 0 ? (swap ? Wp : Lp) : (swap ? Lp : Wp), set = new Set<number>();
    const norm = (x: number) => { const r = Math.round((((x - cur) % P) + P) % P * 10) / 10; return r >= P ? 0 : r; };
    for (let i = 0; i < N; i++) set.add(norm(cur + (P * i) / N));
    for (const f of feats[ax]) { set.add(norm(f)); set.add(norm(f - tile / 2)); set.add(norm(f + j / 2)); }
    return [...set].sort((x, y) => x - y).map(d => Math.round((cur + d) * 10) / 10);
  };
  let best = { origin: o0, score: before }, evaluated = 1;
  for (let round = 0; round < 2; round++) {
    for (const ax of [0, 1] as const) {
      for (const c of cand(ax, best.origin[ax])) {
        const o: P = ax === 0 ? [c, best.origin[1]] : [best.origin[0], c];
        if (o[0] === best.origin[0] && o[1] === best.origin[1]) continue;
        const s = scoreBand(region, { ...band, origin: o }, opts); evaluated++;
        if (better(s, best.score) < 0) best = { origin: o, score: s };
      }
    }
  }
  return { origin: best.origin, before, after: best.score, evaluated };
}
