// Walls (E11-F02-S01..S03): wall types as layer assemblies with per-wall measured overrides, the wall graph
// (axis-aligned fast path + arbitrary angles, attach-to-face ends, nodes, points), and layer-aware joins:
//   T  – the stem's core/insulation stop at the host's core face, its finish layers at the host's finish face
//        on the side facing the stem (explicit `attach`, or detected when an end lies on a host's axis);
//   L  – two ends meeting at one point: the higher priority wall's core runs through to the other's outer core
//        face; the lower one butts against it; finish layers wrap (inner finishes meet, outer layers run to the
//        outer face); ties broken by id;
//   X / multi – collinear continuations pass, the rest tee onto the strongest wall.
// Side −1/+1: for axis walls by coordinate (−1 = smaller x or y, as in document/2); for other walls +1 is the
// left of the direction start → end. Offsets of layers and faces are measured from the reference line along
// the +1 normal. 'axis' reference = centre of the core run.
import type { Cell, FaceKind, FaceRef, KWall, Layer, LayerFunction, Loop, PValue, SolvedLayer, SolvedWall, Status, WallNode, WallType } from './api';
import { cell, src, weakestStatus } from './cells';
import { add, cross, dist, distToSegment, dot, lineIntersect, mul, simplifyLoop, signedArea, sub, unit, type V } from './geom';
import { fmt, fmtPl, type Problems } from './problems';
import { COINCIDE_Q, JOIN_Q, Q, qmm, toQ } from './tolerance';
import { lookupType } from './library';

export const KIND_PRIORITY: Record<KWall['kind'], number> = { exterior: 30, structural: 20, column: 20, partition: 10 };

export interface RLayer { name: string; material: string; fn: LayerFunction; t: number; st: Status; path: string; o0: number; o1: number; zone: -1 | 0 | 1 }
export interface RType { id: string; name: string; priority: number; layers: RLayer[]; T: number; faces: Record<string, number>; known: boolean }

export interface Line { p: V; d: V }
export interface WCtx {
  w: KWall; type: RType;
  a0: V; b0: V;                       // authored reference end points (after end resolution, before joins)
  a: V; b: V;                         // after joins
  d: V; n: V; len: number;
  line: number;                       // effective line coordinate (axis walls)
  ok: boolean;                        // false: zero length or unresolved
  endSt: Status[];
  cuts: [Line[], Line[]];             // per layer: start cut, end cut
  joins: [string, string];            // join kind at start/end (for diagnostics)
}

/** A free wall end this close in front of another wall's face joins it (round 7: 50 mm; round 8: a partition typed
 *  ~100 mm short still left three bedrooms merged, so 150 mm – well under any door or passage width). */
export const TEE_GAP_MM = 150;

const FN: LayerFunction[] = ['core', 'finish', 'insulation', 'membrane', 'air'];

/** Resolve a wall type plus per-wall overrides into layers with offsets from the reference line. */
export function resolveType(w: KWall, types: Map<string, WallType>, probs: Problems): RType {
  const t = lookupType(types, w.type);
  let layers: Layer[];
  let known = true;
  if (!t || !t.layers.length) {
    known = false;
    probs.error('unknown-type', [w.id], `${w.id}: unknown wall type "${w.type}" – a 100 mm core is assumed`, `${w.id}: nieznany typ ściany „${w.type}” – przyjęto rdzeń 100 mm`);
    layers = [{ name: 'core', material: 'unknown', thickness: { value: 100, status: 'assumed' }, fn: 'core' }];
  } else layers = t.layers.map(l => ({ ...l }));
  let ci = layers.findIndex(l => l.fn === 'core');
  if (ci < 0) {
    probs.warn('type-no-core', [w.id], `${w.id}: type "${w.type}" has no core layer – the thickest layer is used as core`, `${w.id}: typ „${w.type}” nie ma warstwy nośnej – przyjęto najgrubszą warstwę`);
    let k = 0; layers.forEach((l, i) => { if (l.thickness.value > layers[k].thickness.value) k = i; });
    layers[k] = { ...layers[k], fn: 'core' }; ci = k;
  }
  let ce = ci; while (ce + 1 < layers.length && layers[ce + 1].fn === 'core') ce++;
  if (layers.slice(ce + 1).some(l => l.fn === 'core')) probs.warn('type-core-split', [w.id], `${w.id}: core layers are not contiguous`, `${w.id}: warstwy nośne nie są ciągłe`);
  const path = (i: number) => `types/${w.type}/layers/${i}`;
  const rl = layers.map((l, i): Omit<RLayer, 'o0' | 'o1'> => ({ name: l.name, material: l.material, fn: l.fn, t: Math.max(0, l.thickness.value), st: l.thickness.status, path: l.thickness.ref ?? path(i), zone: i < ci ? -1 : i > ce ? 1 : 0 }));
  // overrides: '<fn>:<side>' = outermost layer of fn on side (added when missing), 'core' = whole core run
  for (const [key, val] of Object.entries(w.layerOverrides ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const opath = val.ref ?? `walls/${w.id}/layers/${key}`;
    if (!Number.isFinite(val.value) || val.value < 0) { probs.error('bad-layer', [w.id], `${w.id}: layer ${key} must be ≥ 0`, `${w.id}: warstwa ${key} musi być ≥ 0`); continue; }
    if (key === 'core') {
      const core = rl.filter(l => l.zone === 0), sum = core.reduce((s, l) => s + l.t, 0);
      for (const l of core) { l.t = sum > 0 ? (l.t * val.value) / sum : val.value / core.length; l.st = val.status; l.path = opath; }
      continue;
    }
    const m = /^(core|finish|insulation|membrane|air):(-1|1)$/.exec(key);
    if (!m || m[1] === 'core') { probs.warn('bad-layer', [w.id], `${w.id}: unknown layer override "${key}"`, `${w.id}: nieznana warstwa „${key}”`); continue; }
    const fn = m[1] as LayerFunction, side = Number(m[2]) as -1 | 1;
    const idx = side < 0 ? rl.findIndex(l => l.zone === -1 && l.fn === fn) : rl.map(l => l.zone === 1 && l.fn === fn).lastIndexOf(true);
    if (idx >= 0) { rl[idx] = { ...rl[idx], t: val.value, st: val.status, path: opath }; continue; }
    const added = { name: fn === 'finish' ? 'tynk' : fn, material: fn === 'finish' ? 'tynk' : fn, fn, t: val.value, st: val.status, path: opath, zone: side };
    if (side < 0) rl.unshift(added); else rl.push(added);
  }
  const T = rl.reduce((s, l) => s + l.t, 0);
  let s = 0;
  const pos = rl.map(l => { const a = s; s += l.t; return [a, s] as const; });
  const cs = pos[rl.findIndex(l => l.zone === 0)][0], ceS = pos[rl.map(l => l.zone === 0).lastIndexOf(true)][1];
  const refS = w.reference === 'core:-1' ? cs : w.reference === 'core:1' ? ceS : w.reference === 'finish:-1' ? 0 : w.reference === 'finish:1' ? T : (cs + ceS) / 2;
  const layersOut: RLayer[] = rl.map((l, i) => ({ ...l, o0: pos[i][0] - refS, o1: pos[i][1] - refS }));
  const faces: Record<string, number> = { 'core:-1': cs - refS, 'core:1': ceS - refS, 'finish:-1': -refS, 'finish:1': T - refS, 'axis:-1': 0, 'axis:1': 0 };
  return { id: w.type, name: t?.name ?? w.type, priority: t?.priority ?? KIND_PRIORITY[w.kind] ?? 10, layers: layersOut, T, faces, known };
}

/** Status of a face offset: the layers between the reference line and the face. */
export function faceStatus(t: RType, key: string): Status {
  const off = t.faces[key] ?? 0;
  const lo = Math.min(0, off), hi = Math.max(0, off);
  return weakestStatus(t.layers.filter(l => l.o1 > lo && l.o0 < hi).map(l => l.st));
}
export const faceKey = (f: Pick<FaceRef, 'face' | 'side'>): string => `${f.face}:${f.side}`;

/** Unit normal pointing to side +1. */
function normalOf(axis: KWall['axis'], d: V): V {
  if (axis === 'x') return [0, 1];
  if (axis === 'y') return [1, 0];
  return [-d[1], d[0]];
}

export interface WallSet {
  ctx: Map<string, WCtx>;
  order: WCtx[];
}

/** Resolve reference lines (ends: at / node / pt / attach) for all walls. `lines` holds driven line values. */
export function resolveWalls(walls: KWall[], types: Map<string, WallType>, nodes: WallNode[], lines: Map<string, number>, probs: Problems): WallSet {
  const byId = new Map<string, KWall>();
  for (const w of walls) {
    if (byId.has(w.id)) probs.error('duplicate-id', [w.id], `Duplicate wall id ${w.id}`, `Powtórzony identyfikator ściany ${w.id}`);
    else byId.set(w.id, w);
  }
  const nodeAt = new Map(nodes.map(n => [n.id, [n.at[0].value, n.at[1].value] as V]));
  const rtypes = new Map<string, RType>();
  const typeOf = (w: KWall) => { let t = rtypes.get(w.id); if (!t) { t = resolveType(w, types, probs); rtypes.set(w.id, t); } return t; };
  const lineOf = (w: KWall) => lines.get(w.id) ?? w.line?.value ?? 0;
  const done = new Map<string, WCtx>();
  const visiting = new Set<string>();

  const faceLine = (h: WCtx, f: FaceRef): Line => ({ p: add(h.a0, mul(h.n, h.type.faces[faceKey(f)] ?? 0)), d: h.d });

  function resolve(w: KWall): WCtx {
    const got = done.get(w.id);
    if (got) return got;
    const type = typeOf(w);
    const endSt: Status[] = [];
    let ok = true;
    const fail = () => { ok = false; };
    if (visiting.has(w.id)) {
      probs.error('cycle', [w.id], `${w.id}: wall ends attach to each other in a cycle`, `${w.id}: końce ścian przypięte cyklicznie`);
      return placeholder(w, type);
    }
    visiting.add(w.id);
    let a: V, b: V;
    if (w.axis === 'x' || w.axis === 'y') {
      const ax = w.axis, line = lineOf(w);
      if (!w.line) { probs.error('wall-no-line', [w.id], `${w.id}: axis wall without a line value`, `${w.id}: ściana osiowa bez położenia osi`); }
      const coord = (end: KWall['start']): number => {
        if ('at' in end) { endSt.push(end.at.status); return end.at.value; }
        if ('node' in end) { const p = nodeAt.get(end.node); if (!p) { probs.error('unresolved-node', [w.id], `${w.id}: unknown node ${end.node}`, `${w.id}: nieznany węzeł ${end.node}`); fail(); return 0; } return ax === 'x' ? p[0] : p[1]; }
        if ('pt' in end) { endSt.push(end.pt[0].status, end.pt[1].status); return ax === 'x' ? end.pt[0].value : end.pt[1].value; }
        const hw = byId.get(end.attach.wall);
        if (!hw || hw.id === w.id) { probs.error('unresolved-attach', [w.id], `${w.id}: attached to unknown wall ${end.attach.wall}`, `${w.id}: przypięta do nieznanej ściany ${end.attach.wall}`); fail(); return 0; }
        const h = resolve(hw);
        endSt.push(h.w.line?.status ?? 'derived', faceStatus(h.type, faceKey(end.attach)));
        const fl = faceLine(h, end.attach);
        const p0: V = ax === 'x' ? [0, line] : [line, 0], d: V = ax === 'x' ? [1, 0] : [0, 1];
        const x = lineIntersect(p0, d, fl.p, fl.d);
        if (!x) { probs.error('unresolved-attach', [w.id, hw.id], `${w.id}: attached to ${hw.id}, which is parallel`, `${w.id}: przypięta do równoległej ściany ${hw.id}`); fail(); return ax === 'x' ? h.a0[0] : h.a0[1]; }
        return ax === 'x' ? x[0] : x[1];
      };
      const s = coord(w.start), e = coord(w.end);
      a = ax === 'x' ? [s, line] : [line, s];
      b = ax === 'x' ? [e, line] : [line, e];
    } else {
      const point = (end: KWall['start'], other: KWall['start'] | null): V | null => {
        if ('pt' in end) { endSt.push(end.pt[0].status, end.pt[1].status); return [end.pt[0].value, end.pt[1].value]; }
        if ('node' in end) { const p = nodeAt.get(end.node); if (!p) { probs.error('unresolved-node', [w.id], `${w.id}: unknown node ${end.node}`, `${w.id}: nieznany węzeł ${end.node}`); return null; } return p; }
        if ('at' in end) { probs.error('wall-no-axis', [w.id], `${w.id}: 'at' end needs an axis wall`, `${w.id}: koniec 'at' wymaga ściany osiowej`); return null; }
        if (!other || 'attach' in other) { probs.error('unresolved-attach', [w.id], `${w.id}: both ends attached – give one end a point`, `${w.id}: oba końce przypięte – podaj punkt jednego końca`); return null; }
        const hw = byId.get(end.attach.wall);
        if (!hw || hw.id === w.id) { probs.error('unresolved-attach', [w.id], `${w.id}: attached to unknown wall ${end.attach.wall}`, `${w.id}: przypięta do nieznanej ściany ${end.attach.wall}`); return null; }
        const h = resolve(hw);
        const o = point(other, null);
        if (!o) return null;
        const fl = faceLine(h, end.attach);
        endSt.push(faceStatus(h.type, faceKey(end.attach)));
        const n: V = [-fl.d[1], fl.d[0]];
        return lineIntersect(o, n, fl.p, fl.d);
      };
      const pa = point(w.start, w.end), pb = point(w.end, w.start);
      if (!pa || !pb) fail();
      a = pa ?? [0, 0]; b = pb ?? [0, 0];
    }
    a = [qmm(a[0]), qmm(a[1])]; b = [qmm(b[0]), qmm(b[1])];
    const L = dist(a, b);
    if (toQ(L) < 1) {
      if (ok) probs.error('wall-zero-length', [w.id], `${w.id}: zero length`, `${w.id}: zerowa długość`);
      ok = false;
    }
    const d = L > 0 ? unit(sub(b, a)) : (w.axis === 'y' ? [0, 1] as V : [1, 0] as V);
    const ctx: WCtx = { w, type, a0: a, b0: b, a, b, d, n: normalOf(w.axis, d), len: L, line: lineOf(w), ok, endSt, cuts: [[], []], joins: ['free', 'free'] };
    visiting.delete(w.id);
    done.set(w.id, ctx);
    return ctx;
  }
  function placeholder(w: KWall, type: RType): WCtx {
    return { w, type, a0: [0, 0], b0: [0, 0], a: [0, 0], b: [0, 0], d: [1, 0], n: [0, 1], len: 0, line: 0, ok: false, endSt: [], cuts: [[], []], joins: ['free', 'free'] };
  }
  const order = [...byId.values()].map(resolve);
  return { ctx: done, order };
}

const perpCut = (c: WCtx, p: V): Line => ({ p, d: c.n });
const faceLineOf = (h: WCtx, key: string): Line => ({ p: add(h.a0, mul(h.n, h.type.faces[key] ?? 0)), d: h.d });
const sgn = (v: number): -1 | 1 | 0 => (v > 1e-9 ? 1 : v < -1e-9 ? -1 : 0);

/** Compute joins and per-layer cut lines for every wall end. */
export function computeJoins(ws: WallSet, probs: Problems): void {
  const live = ws.order.filter(c => c.ok);
  for (const c of ws.order) c.cuts = [c.type.layers.map(() => perpCut(c, c.a0)), c.type.layers.map(() => perpCut(c, c.b0))];
  type End = { c: WCtx; which: 0 | 1; p: V; away: V };
  const ends: End[] = [];
  for (const c of live) {
    const decl = [c.w.start, c.w.end];
    for (const which of [0, 1] as const) {
      const e = decl[which];
      const p = which === 0 ? c.a0 : c.b0, away = which === 0 ? c.d : mul(c.d, -1);
      if ('attach' in e) {
        const h = ws.ctx.get(e.attach.wall);
        if (h && h.ok) { tee(c, which, h, e.attach.side, p); c.joins[which] = `T:${h.w.id}`; }
        continue;
      }
      ends.push({ c, which, p, away });
    }
  }
  // group coincident free ends
  const key = (p: V) => `${toQ(p[0])},${toQ(p[1])}`;
  const used = new Set<End>();
  const groups: End[][] = [];
  const sorted = [...ends].sort((x, y) => key(x.p).localeCompare(key(y.p)) || x.c.w.id.localeCompare(y.c.w.id) || x.which - y.which);
  for (const e of sorted) {
    if (used.has(e)) continue;
    const g = sorted.filter(f => !used.has(f) && f.c !== e.c && Math.abs(toQ(f.p[0]) - toQ(e.p[0])) <= COINCIDE_Q && Math.abs(toQ(f.p[1]) - toQ(e.p[1])) <= COINCIDE_Q);
    const grp = [e, ...g.filter((f, i) => g.findIndex(x => x.c === f.c) === i)];
    grp.forEach(f => used.add(f));
    groups.push(grp);
  }
  const collinear = (x: WCtx, y: WCtx) => Math.abs(cross(x.d, y.d)) < 1e-6;
  for (const g of groups) {
    if (g.length >= 2) {
      const s = [...g].sort((x, y) => y.c.type.priority - x.c.type.priority || x.c.w.id.localeCompare(y.c.w.id));
      const A = s[0];
      const through = s.slice(1).some(x => collinear(x.c, A.c));
      const rest = s.slice(1).filter(x => !collinear(x.c, A.c));
      if (!through && rest.length >= 1) {
        const B = rest[0];
        lJoin(A, B); A.c.joins[A.which] = `L:${B.c.w.id}`; B.c.joins[B.which] = `L:${A.c.w.id}`;
        for (const x of rest.slice(1)) { const side = sgn(dot(A.c.n, x.away)); if (side) { tee(x.c, x.which, A.c, side, x.p); x.c.joins[x.which] = `T:${A.c.w.id}`; } }
      } else {
        for (const x of rest) { const side = sgn(dot(A.c.n, x.away)); if (side) { tee(x.c, x.which, A.c, side, x.p); x.c.joins[x.which] = `T:${A.c.w.id}`; } }
      }
      continue;
    }
    // single free end: auto T when it lies on another wall's reference line (within the join search distance)
    const e = g[0];
    let best: WCtx | null = null, bd = Infinity;
    for (const h of live) {
      if (h === e.c || collinear(h, e.c)) continue;
      const dd = distToSegment(e.p, h.a0, h.b0);
      if (dd * Q <= JOIN_Q && dd < bd && dist(e.p, h.a0) * Q > JOIN_Q && dist(e.p, h.b0) * Q > JOIN_Q) { bd = dd; best = h; }
    }
    if (best) { const side = sgn(dot(best.n, e.away)); if (side) { tee(e.c, e.which, best, side, e.p); e.c.joins[e.which] = `T:${best.w.id}`; } continue; }
    // Usability round 7: a partition drawn by typed length often ends inside the other wall or a few millimetres short
    // of its face (clear dimensions from the permit drawing, walls drawn on their axis). The end then did not join, the
    // room leaked through the gap, and the architect tester's living room swallowed the corridor. A free end of a
    // roughly perpendicular wall that lies within another wall's thickness, or at most TEE_GAP_MM in front of the face
    // it points at, tees onto it.
    let near: WCtx | null = null, nd = Infinity;
    for (const h of live) {
      if (h === e.c || !h.ok || Math.abs(dot(e.c.d, h.n)) < 0.7) continue;
      const rel = sub(e.p, h.a0), t = dot(rel, h.d), off = dot(rel, h.n);
      if (t * Q <= JOIN_Q || (h.len - t) * Q <= JOIN_Q) continue;
      const lo = Math.min(...h.type.layers.map(l => l.o0)), hi = Math.max(...h.type.layers.map(l => l.o1));
      const side = sgn(dot(h.n, e.away));                                  // the side of h the stem comes from
      const inBand = off >= lo && off <= hi;
      const gap = side > 0 ? off - hi : side < 0 ? lo - off : Infinity;     // distance in front of the facing face
      if (!inBand && !(gap > 0 && gap <= TEE_GAP_MM)) continue;
      const d = inBand ? 0 : gap;
      if (d < nd) { nd = d; near = h; }
    }
    if (near) { const side = sgn(dot(near.n, e.away)); if (side) { tee(e.c, e.which, near, side, e.p); e.c.joins[e.which] = `T:${near.w.id}`; } }
  }
  for (const c of live) {
    // reference end points after joins: intersection of the reference line with the core cut
    const ci = c.type.layers.findIndex(l => l.zone === 0);
    const cut = (which: 0 | 1) => { const ln = c.cuts[which][ci]; const x = ln ? lineIntersect(c.a0, c.d, ln.p, ln.d) : null; return x ? ([qmm(x[0]), qmm(x[1])] as V) : (which ? c.b0 : c.a0); };
    if (c.joins[0].startsWith('T') || c.joins[0].startsWith('L')) c.a = c.joins[0].startsWith('L') ? c.a0 : cut(0);
    if (c.joins[1].startsWith('T') || c.joins[1].startsWith('L')) c.b = c.joins[1].startsWith('L') ? c.b0 : cut(1);
  }
  void probs;
}

/** Stem `c` (end `which`) tees onto host `h`, whose side `side` faces the stem. */
function tee(c: WCtx, which: 0 | 1, h: WCtx, side: -1 | 1, _p: V) {
  const coreLine = faceLineOf(h, `core:${side}`), finLine = faceLineOf(h, `finish:${side}`);
  c.cuts[which] = c.type.layers.map(l => (l.fn === 'finish' && l.zone !== 0 ? finLine : coreLine));
}

/** L join: A wins (core through), B butts. */
function lJoin(A: { c: WCtx; which: 0 | 1; away: V }, B: { c: WCtx; which: 0 | 1; away: V }) {
  const a = A.c, b = B.c;
  const sB = sgn(dot(b.n, A.away)) || 1;          // side of B where A lies
  const sA = sgn(dot(a.n, B.away)) || 1;          // side of A where B lies
  a.cuts[A.which] = a.type.layers.map(l => {
    if (l.zone === 0) return faceLineOf(b, `core:${-sB}`);
    if (l.zone === sA) return faceLineOf(b, `finish:${sB}`);
    return faceLineOf(b, `finish:${-sB}`);
  });
  b.cuts[B.which] = b.type.layers.map(l => (l.zone === -sB ? faceLineOf(a, `core:${-sA}`) : faceLineOf(a, `core:${sA}`)));
}

const ccw = (p: V[]): V[] => (signedArea(p) < 0 ? [...p].reverse() : p);

/** Layer outlines and the wall outline (union of layers, staircase ends), quantised to 0.1 mm. */
export function wallOutlines(c: WCtx): { layers: V[][]; outline: V[] } {
  const L = c.type.layers;
  const at = (o: number, ln: Line, fallback: V): V => {
    const x = lineIntersect(add(c.a0, mul(c.n, o)), c.d, ln.p, ln.d);
    const p = x ?? add(fallback, mul(c.n, o));
    return [qmm(p[0]), qmm(p[1])];
  };
  const S = (i: number, o: number) => at(o, c.cuts[0][i] ?? perpCut(c, c.a0), c.a0);
  const E = (i: number, o: number) => at(o, c.cuts[1][i] ?? perpCut(c, c.b0), c.b0);
  const layers = L.map((l, i) => (l.t > 0 ? ccw([S(i, l.o0), E(i, l.o0), E(i, l.o1), S(i, l.o1)]) : []));
  const nz = L.map((l, i) => ({ l, i })).filter(x => x.l.t > 0);
  if (!nz.length) return { layers, outline: [] };
  // staircase: up along the end cuts layer by layer, back down along the start cuts
  const pts: V[] = [];
  for (const { l, i } of nz) pts.push(E(i, l.o0), E(i, l.o1));
  for (const { l, i } of [...nz].reverse()) pts.push(S(i, l.o1), S(i, l.o0));
  return { layers, outline: ccw(simplifyLoop(pts)) };
}

/** Solved wall for the output. */
export function solvedWall(c: WCtx, base: PValue, top: PValue, lineSt: Status, linePath: string): { solved: SolvedWall; outline: V[]; layerOutlines: V[][] } {
  const { layers, outline } = wallOutlines(c);
  const lineSrc = { status: lineSt, from: [linePath] };
  const layerSrc = c.type.layers.map(l => ({ status: l.st, from: [l.path] }));
  const endSrc = c.endSt.map(s => ({ status: s }));
  const faces: Record<string, Cell> = {};
  for (const [k, v] of Object.entries(c.type.faces)) faces[k] = cell(qmm(v), lineSrc, { status: faceStatus(c.type, k) });
  const st = weakestStatus([lineSt, ...c.type.layers.map(l => l.st), ...c.endSt, base.status, top.status]);
  const solved: SolvedWall = {
    id: c.w.id, group: c.w.group, kind: c.w.kind, type: c.w.type,
    a: [qmm(c.a[0]), qmm(c.a[1])], b: [qmm(c.b[0]), qmm(c.b[1])],
    length: cell(qmm(dist(c.a, c.b)), lineSrc, ...endSrc, ...layerSrc),
    thickness: cell(qmm(c.type.T), ...layerSrc),
    faces,
    outline: outline as Loop,
    layers: c.type.layers.map((l, i): SolvedLayer => ({ name: l.name, material: l.material, fn: l.fn, thickness: cell(qmm(l.t), layerSrc[i]), outline: (layers[i] ?? []) as Loop })),
    base: cell(base.value, src(base, `walls/${c.w.id}/base`)), top: cell(top.value, src(top, `walls/${c.w.id}/top`)),
    status: st,
  };
  return { solved, outline, layerOutlines: layers };
}

export const fmtMm = fmt;
export { fmtPl, FN };
export type { FaceKind };
