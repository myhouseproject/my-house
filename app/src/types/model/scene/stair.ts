// Stair tool (E16-F02-S03): a straight / L / U stair between two levels, generated from a start point, a direction,
// width and going; risers follow the floor-to-floor height (≤ 180 mm, Polish WT §68 for single-family houses allow
// ≤ 190 mm – the tool targets 175–180). Payload = the model's own model.putStair (path = walking line, mm).
import type { P3 } from '../model';
import type { ModelCommands, Pt } from './routing';

export type Dir = '+x' | '-x' | '+y' | '-y';
export interface StairDraft { id: string; from: string; to: string; kind: 'straight' | 'L' | 'U'; start: Pt; dir: Dir; turn: 'left' | 'right'; width: number; going: number; risers: number; railing?: 'auto' | 'both' | 'left' | 'right' | 'none' }
export type StairPayload = ModelCommands['model.putStair'];

const V: Record<Dir, Pt> = { '+x': [1, 0], '-x': [-1, 0], '+y': [0, 1], '-y': [0, -1] };
/** Plan turn: with y down on screen, "left" of +x is −y. */
const turnOf = (d: Pt, t: 'left' | 'right'): Pt => (t === 'left' ? [d[1], -d[0]] : [-d[1], d[0]]);
const at = (p: Pt, d: Pt, s: number): Pt => [Math.round((p[0] + d[0] * s) * 10) / 10, Math.round((p[1] + d[1] * s) * 10) / 10];

export const risersFor = (height: number, maxRiser = 180) => Math.max(2, Math.ceil(height / maxRiser));

/** Tread counts per flight (treads = risers − 1; the landing counts as a tread in L/U). */
export function flights(d: StairDraft): number[] {
  const treads = Math.max(1, d.risers - 1);
  if (d.kind === 'straight') return [treads];
  const n1 = Math.ceil((treads - 1) / 2), n2 = treads - 1 - n1;
  return [Math.max(0, n1), Math.max(0, n2)];
}

/** Walking line (centre of the flights), mm. */
export function stairPath(d: StairDraft): Pt[] {
  const dir = V[d.dir], f = flights(d);
  if (d.kind === 'straight') return [d.start, at(d.start, dir, f[0] * d.going)];
  const p1 = at(d.start, dir, f[0] * d.going + d.width / 2);
  const side = turnOf(dir, d.turn);
  if (d.kind === 'L') return [d.start, p1, at(p1, side, d.width / 2 + f[1] * d.going)];
  const p2 = at(p1, side, d.width);
  return [d.start, p1, p2, at(p2, [-dir[0], -dir[1]], d.width / 2 + f[1] * d.going)];
}

export function stairPayload(d: StairDraft): { ok: true; stair: StairPayload } | { ok: false; reason: 'width' | 'going' | 'risers' | 'same-level' } {
  if (d.from === d.to || !d.to) return { ok: false, reason: 'same-level' };
  if (!(d.width >= 600 && d.width <= 3000)) return { ok: false, reason: 'width' };
  if (!(d.going >= 200 && d.going <= 400)) return { ok: false, reason: 'going' };
  if (!(d.risers >= 2 && d.risers <= 40)) return { ok: false, reason: 'risers' };
  return { ok: true, stair: { id: d.id, from: d.from, to: d.to, kind: d.kind, path: stairPath(d), width_mm: d.width, going_mm: d.going, risers: d.risers, ...(d.railing && d.railing !== 'auto' ? { railing: d.railing } : {}) } };
}

/** Preview solids (project metres): one block per tread and landing, stacked to the riser height. */
export function stairPreview(d: StairDraft, z0: number, height: number): { min: P3; max: P3 }[] {
  const rh = height / d.risers, w2 = d.width / 2, out: { min: P3; max: P3 }[] = [];
  const box = (c: Pt, along: Pt, len: number, wid: number, zt: number) => {
    const ax = Math.abs(along[0]) > 0;
    const hx = ax ? len / 2 : wid / 2, hy = ax ? wid / 2 : len / 2;
    out.push({ min: [(c[0] - hx) / 1000, (c[1] - hy) / 1000, z0 / 1000], max: [(c[0] + hx) / 1000, (c[1] + hy) / 1000, zt / 1000] });
  };
  const path = stairPath(d), f = flights(d);
  let step = 0;
  for (let leg = 0; leg < f.length; leg++) {
    const dir = V[d.dir];
    const legDir: Pt = leg === 0 ? dir : d.kind === 'L' ? turnOf(dir, d.turn) : [-dir[0], -dir[1]];
    const start = leg === 0 ? d.start : at(path[d.kind === 'L' ? 1 : 2], legDir, w2);
    for (let i = 0; i < f[leg]; i++) { step++; box(at(start, legDir, (i + 0.5) * d.going), legDir, d.going, d.width, z0 + step * rh); }
    if (leg === 0 && d.kind !== 'straight') {
      step++;
      const landing = d.kind === 'L' ? path[1] : at(path[1], turnOf(dir, d.turn), w2);
      const lw = d.kind === 'U' ? d.width * 2 : d.width;
      box(landing, turnOf(dir, d.turn), lw, d.width, z0 + step * rh);
    }
  }
  return out;
}

const DIRS: Dir[] = ['+x', '-x', '+y', '-y'];
/** A stored model stair → draft: start, direction and turn recovered from the walking line. */
export function stairFromModel(s: { id: string; from: string; to: string; kind: StairDraft['kind']; path: Pt[]; width_mm: { value: number }; going_mm: { value: number }; risers?: number; railing?: StairDraft['railing'] }, fallbackRisers: number): StairDraft {
  const [a, b] = s.path, d: Pt = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
  const dir = DIRS.find(k => V[k][0] === d[0] && V[k][1] === d[1]) ?? '+x';
  let turn: 'left' | 'right' = 'left';
  if (s.path.length >= 3) {
    const c = s.path[2], e: Pt = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])], l = turnOf(V[dir], 'left');
    turn = e[0] === l[0] && e[1] === l[1] ? 'left' : 'right';
  }
  return { id: s.id, from: s.from, to: s.to, kind: s.kind, start: [a[0], a[1]], dir, turn, width: s.width_mm.value, going: s.going_mm.value, risers: s.risers ?? fallbackRisers, ...(s.railing && s.railing !== 'auto' ? { railing: s.railing } : {}) };
}
