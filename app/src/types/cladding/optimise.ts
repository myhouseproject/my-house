// "Optimise start point" as one command (architect M6): the kernel search (fewest cuts below the minimum, then fewest
// tiles, then fewest cuts) plus the symmetric starts a tiler would try first – a tile or a joint on the centre line of
// each axis. Among equally good layouts the symmetric one wins (equal cuts at opposite edges), so the result is both
// economical and calm to look at. Pure and deterministic; the editor applies the result as one undoable change.
import type { BandSpec, LayoutOptions, P, Shape } from '../../kernel/tiles';
import { bboxOf, optimiseOrigin, scoreBand } from '../../kernel/tiles';

export interface StartScore { small: number; tiles: number; cuts: number; asym: number }
export interface StartResult { origin: P; before: StartScore; after: StartScore; changed: boolean; symmetric: boolean }

const r1 = (x: number) => Math.round(x * 10) / 10;
const mod = (a: number, p: number) => ((a % p) + p) % p;

/** Pitches along u and v for a straight grid (no rotation, grid-like pattern), else undefined. */
function pitchOf(band: BandSpec): [number, number] | undefined {
  if (!band.tile) return undefined;
  const rot = mod(band.rotationDeg ?? 0, 180);
  if (rot !== 0 && rot !== 90) return undefined;
  const j = band.joint_mm ?? 0;
  let a = band.tile.length_mm + j, b = band.tile.width_mm + j;
  if (band.orientation === 'vertical') [a, b] = [b, a];
  if (rot === 90) [a, b] = [b, a];
  return [a, b];
}

/** Edge-cut asymmetry (mm): |first cut − last cut| per axis over the region's bounding box. 0 for patterns where the
 *  idea does not apply (diagonal, herringbone). */
export function asymmetry(region: readonly Shape[], band: BandSpec, origin: P): number {
  const pt = pitchOf(band);
  if (!pt || !region.length) return 0;
  const b = region.map(s => bboxOf(s.outer)).reduce((x, y) => [Math.min(x[0], y[0]), Math.min(x[1], y[1]), Math.max(x[2], y[2]), Math.max(x[3], y[3])]);
  const tol = (band.joint_mm ?? 0) + 0.5;
  const axis = (lo: number, hi: number, o: number, p: number) => {
    const first = mod(o - lo, p), last = mod(hi - o, p);
    const f = first < tol || p - first < tol ? p : first, l = last < tol || p - last < tol ? p : last;
    return Math.abs(f - l);
  };
  // brick-like rows shift every other row, so only the axis across the rows is compared (v for horizontal rows)
  const brick = /brick|offset|1\/\d/.test(band.pattern ?? '');
  const u = brick ? 0 : axis(b[0], b[2], origin[0], pt[0]), v = axis(b[1], b[3], origin[1], pt[1]);
  return r1(u + v);
}

/** Symmetric candidates: tile or joint centred on each axis of the region. */
function symmetricStarts(region: readonly Shape[], band: BandSpec, best: P): P[] {
  const pt = pitchOf(band);
  if (!pt || !region.length) return [];
  const b = region.map(s => bboxOf(s.outer)).reduce((x, y) => [Math.min(x[0], y[0]), Math.min(x[1], y[1]), Math.max(x[2], y[2]), Math.max(x[3], y[3])]);
  const cu = (b[0] + b[2]) / 2, cv = (b[1] + b[3]) / 2, j = band.joint_mm ?? 0;
  const us = [cu - (pt[0] - j) / 2, cu + j / 2, best[0]], vs = [cv - (pt[1] - j) / 2, cv + j / 2, best[1]];
  return us.flatMap(u => vs.map(v => [r1(u), r1(v)] as P));
}

const rank = (a: StartScore, b: StartScore) => a.small - b.small || a.tiles - b.tiles || (a.asym > 2 ? 1 : 0) - (b.asym > 2 ? 1 : 0) || a.cuts - b.cuts || a.asym - b.asym;

/** Best start point for one band. `changed` is false when the current start is already as good as it gets. */
export function optimiseStart(region: readonly Shape[], band: BandSpec, opts: LayoutOptions & { lines?: { u: number[]; v: number[] } } = {}): StartResult {
  const o0: P = band.origin ?? [0, 0];
  const score = (o: P): StartScore => { const s = scoreBand(region, { ...band, origin: o }, opts); return { small: s.small, tiles: s.tiles, cuts: s.cuts, asym: asymmetry(region, band, o) }; };
  const before = score(o0);
  if (!band.tile || !region.length) return { origin: o0, before, after: before, changed: false, symmetric: before.asym <= 2 };
  const k = optimiseOrigin(region, band, opts).origin;
  let best = { origin: o0, s: before };
  for (const o of [k, ...symmetricStarts(region, band, k)]) {
    const s = score(o);
    if (rank(s, best.s) < 0) best = { origin: o, s };
  }
  return { origin: best.origin, before, after: best.s, changed: best.origin !== o0, symmetric: best.s.asym <= 2 };
}

/** One sentence for the status bar: what the command did, in tiler's words. */
export function optimiseReport(surface: string, r: StartResult): string {
  if (!r.changed) return `${surface}: the start point is already the best one (${r.after.small} narrow cuts, ${r.after.cuts} cut tiles).`;
  const parts = [
    r.before.small !== r.after.small ? `narrow cuts ${r.before.small} → ${r.after.small}` : '',
    r.before.cuts !== r.after.cuts ? `cut tiles ${r.before.cuts} → ${r.after.cuts}` : '',
    r.before.tiles !== r.after.tiles ? `tiles ${r.before.tiles} → ${r.after.tiles}` : '',
  ].filter(Boolean);
  return `${surface}: start point optimised${parts.length ? ` – ${parts.join(', ')}` : ''}${r.symmetric ? '; equal cuts at opposite edges' : ''}.`;
}
