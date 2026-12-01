// Annotated plan drawing for documentation (architect review B4): Drawing2D@1.2 "Rzut – rysunek" – what a Polish
// architectural floor plan needs at 1:100 / 1:50:
//   walls cut at the openings, hatched per layer and wall kind (masonry / reinforced concrete / insulation layer of
//   exterior walls / partitions), the wall contour with the cut pen;
//   door leaves with swings (garage / overhead doors without a swing: dashed), window symbols, opening tags
//   "O1 90/150" (structural width / height in cm);
//   room tags: number, name, area m², optional floor finish, the room's floor level;
//   three exterior dimension chains per side (openings, wall segments / projections, overall) + clear room dimensions;
//   storey levels, north arrow, scale bar, hatch legend.
// Pure: PlanSolution + parts → Drawing (paper sizes are given in paper mm and converted with the scale).
import type { Parts, Status } from '../../sdk';
import { urnOf, weakest } from '../../sdk';
import { DrawingBuilder, HATCHES, fmtArea, fmtLen, fmtLevel, type DItem, type Drawing, type HatchId, type P } from '../../sdk/drawing';
import { poleOfInaccessibility } from '../../sdk/ui/labels';
import { outerEdges, type PlanSolution, type SolvedOpening, type SolvedWall } from '../../kernel';
import { planParts } from './plan-model';

export type Role = 'dimension-chain' | 'room-tag' | 'opening-tag' | 'level-mark' | 'section-mark' | 'north-arrow' | 'scale-bar' | 'legend';
export interface PlanItem extends DItem { group?: string; role?: Role }
export interface PlanDrawing extends Drawing { items: PlanItem[]; legend: { hatch: string; label: string }[] }
export interface PlanDrawingOptions {
  ws: string; comp: string;
  /** scale denominator (100 or 50; default 100). */
  scale?: number;
  /** north direction: degrees clockwise from "up" on the plan (default 0). */
  northDeg?: number;
  /** storey levels to list (name, elevation); default: the plan's own levels. */
  levels?: { name: string; elevation_mm: number }[];
}

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Wall frame as the editor draws it: n = side +1 (+y for horizontal, +x for vertical walls, else (−dy, dx)). */
function frameOf(w: Pick<SolvedWall, 'a' | 'b'>): { dir: P; n: P; L: number } {
  const d = sub(w.b as P, w.a as P), L = Math.hypot(d[0], d[1]) || 1, dir: P = [d[0] / L, d[1] / L];
  const n: P = Math.abs(dir[1]) < 1e-9 ? [0, 1] : Math.abs(dir[0]) < 1e-9 ? [1, 0] : [-dir[1], dir[0]];
  return { dir, n, L };
}
const faceOff = (w: SolvedWall, side: -1 | 1) => w.faces[`finish:${side}`]?.v ?? side * w.thickness.v / 2;

/** Sutherland–Hodgman: keep the part of `poly` where s·(dot(p − o, d) − t) ≥ 0. */
function clipHalf(poly: P[], o: P, d: P, t: number, s: 1 | -1): P[] {
  const f = (p: P) => s * (dot(sub(p, o), d) - t);
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const k = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
  }
  return out.length >= 3 ? out.map(p => [r1(p[0]), r1(p[1])] as P) : [];
}

function layerHatch(w: SolvedWall, l: SolvedWall['layers'][number]): HatchId | null {
  if (l.fn === 'insulation') return 'insulation';
  if (l.fn !== 'core') return null;
  if (/żelbet|beton(?! komórk)|rc\b/i.test(l.material)) return 'rc';
  return w.kind === 'partition' ? 'partition' : 'masonry';
}

/** Interval of an opening along its host (from host.a), from its cut polygon. */
function spanOf(w: SolvedWall, o: SolvedOpening): [number, number] | null {
  if (o.gap.length < 3) return null;
  const { dir } = frameOf(w), ts = o.gap.map(p => dot(sub(p as P, w.a as P), dir));
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  return t1 - t0 > 1 ? [t0, t1] : null;
}

function pointInPoly(p: P, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Clear span of a room along a horizontal (axis 0) or vertical (axis 1) line through p. */
function clearSpan(poly: readonly (readonly [number, number])[], p: P, axis: 0 | 1): [number, number] | null {
  const k = axis, o = 1 - axis, xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a[o] > p[o]) !== (b[o] > p[o])) xs.push(a[k] + ((p[o] - a[o]) / (b[o] - a[o])) * (b[k] - a[k]));
  }
  xs.sort((x, y) => x - y);
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i] <= p[k] && p[k] <= xs[i + 1]) return [xs[i], xs[i + 1]];
  return null;
}

const mLabel = (mm: number) => String(+(mm / 1000).toFixed(2)).replace('.', ',');
const uniqSorted = (xs: number[], gap = 0.5) => [...xs].sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1] > gap);

export function planDrawing(parts: Readonly<Parts>, s: PlanSolution, o: PlanDrawingOptions): PlanDrawing {
  const S = o.scale && o.scale > 0 ? o.scale : 100, pm = (mm: number) => mm * S;          // paper mm → model mm
  const pp = planParts(parts), urn = (id: string) => urnOf(o.ws, o.comp, id);
  const b = new DrawingBuilder('rz');
  b.layer('walls', 'Ściany').layer('openings', 'Stolarka').layer('rooms', 'Pomieszczenia').layer('dims', 'Wymiary').layer('notes', 'Opisy').layer('symbols', 'Symbole');
  const tag = <T extends DItem>(it: T, group: string, role?: Role): T => Object.assign(it, { group, ...(role ? { role } : {}) });
  const used = new Set<HatchId>();
  const assumed: { urn: string; label: string; status: string }[] = [];

  // ───── walls: layer pieces between the openings, hatched; contour with the cut pen ─────
  const byHost = new Map<string, SolvedOpening[]>();
  for (const op of s.openings) if (op.kind !== 'niche') byHost.set(op.host, [...(byHost.get(op.host) ?? []), op]);
  for (const w of s.walls) {
    if (w.outline.length < 3) continue;
    if (w.status === 'assumed') assumed.push({ urn: urn(w.id), label: `${w.id}: ściana`, status: w.status });
    const { dir } = frameOf(w), a = w.a as P;
    const cuts = (byHost.get(w.id) ?? []).map(op => spanOf(w, op)).filter((x): x is [number, number] => !!x).sort((x, y) => x[0] - y[0]);
    const pieces: [number, number][] = [];
    let lo = -Infinity;
    for (const [t0, t1] of cuts) { if (t0 > lo) pieces.push([lo, t0]); lo = Math.max(lo, t1); }
    pieces.push([lo, Infinity]);
    const clip = (poly: P[], [p0, p1]: [number, number]) => {
      let q = poly;
      if (Number.isFinite(p0)) q = clipHalf(q, a, dir, p0, 1);
      if (q.length && Number.isFinite(p1)) q = clipHalf(q, a, dir, p1, -1);
      return q;
    };
    for (const l of w.layers) {
      const h = layerHatch(w, l);
      if (!h || l.outline.length < 3) continue;
      used.add(h);
      for (const pc of pieces) { const q = clip(l.outline as P[], pc); if (q.length) b.polygon('walls', q, { pen: 'thin', hatch: h, cat: 'structure' }); }
    }
    for (const pc of pieces) { const q = clip(w.outline as P[], pc); if (q.length) b.polygon('walls', q, { pen: 'cut', pick: urn(w.id), cat: 'structure' }); }
  }
  for (const f of s.frozen) if (f.footprint.length >= 3) { used.add('masonry'); b.polygon('walls', f.footprint as P[], { pen: 'cut', hatch: 'masonry', pick: urn(f.id), cat: 'structure' }); }

  // ───── openings: symbols and tags ─────
  const roomPolys = s.rooms.filter(r => r.polygon.length >= 3).map(r => r.polygon);
  const inRoom = (p: P) => roomPolys.some(poly => pointInPoly(p, poly));
  for (const op of s.openings) {
    const w = s.walls.find(x => x.id === op.host);
    const sp = w && spanOf(w, op);
    if (!w || !sp) continue;
    if (op.status === 'assumed') assumed.push({ urn: urn(op.id), label: `${op.id}: otwór`, status: op.status });
    const { dir, n } = frameOf(w), mid = (faceOff(w, -1) + faceOff(w, 1)) / 2, T = w.thickness.v;
    const at = (t: number, off: number): P => add(add(w.a as P, mul(dir, t)), mul(n, off));
    const width = sp[1] - sp[0], pick = urn(op.id);
    if (op.kind === 'window') {
      for (const k of [-0.12, 0, 0.12]) b.line('openings', at(sp[0], mid + k * T), at(sp[1], mid + k * T), k === 0 ? 'outline' : 'thin', { pick, cat: 'openings' });
    } else if (op.kind === 'door') {
      const side = op.side ?? 1, hingeT = op.swing === 'R' ? sp[1] : sp[0], along: P = op.swing === 'R' ? mul(dir, -1) : dir;
      const hinge = at(hingeT, faceOff(w, side)), nn = mul(n, side);
      if (op.swing === 'none') {
        // overhead / sliding door (garage): the leaf drawn dashed in the wall
        b.line('openings', at(sp[0], mid), at(sp[1], mid), 'hidden', { pick, cat: 'openings' });
      } else {
        b.line('openings', hinge, add(hinge, mul(nn, width)), 'outline', { pick, cat: 'openings' });
        const arc: P[] = [];
        for (let i = 0; i <= 16; i++) { const ang = (i / 16) * Math.PI / 2; arc.push(add(hinge, add(mul(nn, width * Math.cos(ang)), mul(along, width * Math.sin(ang))))); }
        b.polyline('openings', arc.map(p => [r1(p[0]), r1(p[1])] as P), 'thin', { pick, cat: 'openings' });
      }
    } else if (op.kind === 'passage') {
      b.line('openings', at(sp[0], faceOff(w, -1)), at(sp[1], faceOff(w, -1)), 'hidden', { pick, cat: 'openings' });
      b.line('openings', at(sp[0], faceOff(w, 1)), at(sp[1], faceOff(w, 1)), 'hidden', { pick, cat: 'openings' });
    }
    if (op.kind === 'passage' || op.kind === 'niche') continue;
    // tag "O1 90/150" outside (exterior walls) or on the side away from the leaf
    const probe = (side: -1 | 1) => at((sp[0] + sp[1]) / 2, faceOff(w, side) + side * 300);
    const side: -1 | 1 = !inRoom(probe(-1)) ? -1 : !inRoom(probe(1)) ? 1 : (op.kind === 'door' ? (-(op.side ?? 1) as -1 | 1) : 1);
    const txt = `${op.id} ${fmtLen(op.width.v, 'cm')}/${fmtLen(op.head.v - op.sill.v, 'cm')}`;
    let rot = (Math.atan2(-dir[1], dir[0]) * 180) / Math.PI;
    if (rot > 90.5 || rot <= -89.5) rot = rot > 0 ? rot - 180 : rot + 180;
    tag(b.text('notes', at((sp[0] + sp[1]) / 2, faceOff(w, side) + side * pm(3)), txt, { size: 2, rot: Math.round(rot * 1000) / 1000, pick, cat: 'annotation' }), `tag:${op.id}`, 'opening-tag');
  }

  // ───── rooms: tags (number, name, area, floor finish, level) and clear dimensions ─────
  const lvl = s.level.elevation.v;
  const finishOf = new Map(pp.rooms.rooms.map(r => [r.id, r.finishes?.floor ?? r.finishes?.posadzka ?? r.finishes?.podłoga]));
  for (const r of s.rooms) {
    if (r.polygon.length < 3) continue;
    const poly = r.polygon as P[], c = poleOfInaccessibility(poly).pt as P, g = `tag:${r.id}`, pick = urn(r.id);
    if (r.status === 'assumed') assumed.push({ urn: pick, label: `${r.id}: pomieszczenie`, status: r.status });
    tag(b.circle('rooms', [c[0], c[1] - pm(5)], 2.6, { paper: true, pen: 'thin', cat: 'annotation' }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] - pm(5)], String(r.number), { size: 2.5, bold: true, pick }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] - pm(1.2)], r.name, { size: 2.5, pick }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] + pm(2.4)], `${fmtArea(r.area_m2.v)} m²`, { size: 2.5, bold: true, pick }), g, 'room-tag');
    const fin = finishOf.get(r.id);
    if (fin) tag(b.text('rooms', [c[0], c[1] + pm(5.6)], fin, { size: 2, pick }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] + pm(fin ? 8.6 : 5.6)], `▼ ${fmtLevel(lvl)}`, { size: 2 }), `level:${r.id}`, 'level-mark');
    // clear room dimensions (w świetle) along lines through the tag, kept off the tag text
    const hy: P = [c[0], c[1] + pm(11)], vx: P = [c[0] + pm(14), c[1]];
    const hs = clearSpan(poly, pointInPoly(hy, poly) ? hy : c, 0), vs = clearSpan(poly, pointInPoly(vx, poly) ? vx : c, 1);
    const yH = pointInPoly(hy, poly) ? hy[1] : c[1], xV = pointInPoly(vx, poly) ? vx[0] : c[0];
    if (hs) tag(b.dim('dims', [r1(hs[0]), r1(yH)], [r1(hs[1]), r1(yH)], 0, 'cm'), `room:${r.id}:x`);
    if (vs) tag(b.dim('dims', [r1(xV), r1(vs[0])], [r1(xV), r1(vs[1])], 0, 'cm'), `room:${r.id}:y`);
  }

  // ───── exterior dimension chains: openings / wall segments & projections / overall, on all four sides ─────
  const edges = outerEdges(s);
  let bx: [number, number, number, number] | null = null;
  if (edges.length) {
    const xs = edges.flatMap(e => [e.a[0], e.b[0]]), ys = edges.flatMap(e => [e.a[1], e.b[1]]);
    bx = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const [x0, y0, x1, y1] = bx;
    const gaps = s.openings.filter(op => op.kind !== 'niche' && op.gap.length >= 3);
    const onEdge = (p: P, e: (typeof edges)[number]) => {
      const d = sub(e.b, e.a), L2 = dot(d, d), t = Math.max(0, Math.min(1, dot(sub(p, e.a), d) / L2));
      return Math.hypot(p[0] - e.a[0] - d[0] * t, p[1] - e.a[1] - d[1] * t) <= 1;
    };
    const sides = [
      { id: 'N', k: 0 as const, face: (e: (typeof edges)[number]) => e.n[1] < -0.5, line: y0, lim: [x0, x1], sign: 1 },
      { id: 'S', k: 0 as const, face: (e: (typeof edges)[number]) => e.n[1] > 0.5, line: y1, lim: [x0, x1], sign: -1 },
      { id: 'W', k: 1 as const, face: (e: (typeof edges)[number]) => e.n[0] < -0.5, line: x0, lim: [y0, y1], sign: -1 },
      { id: 'E', k: 1 as const, face: (e: (typeof edges)[number]) => e.n[0] > 0.5, line: x1, lim: [y0, y1], sign: 1 },
    ];
    for (const sd of sides) {
      const fe = edges.filter(sd.face);
      if (!fe.length) continue;
      const pt = (v: number): P => (sd.k === 0 ? [r1(v), r1(sd.line)] : [r1(sd.line), r1(v)]);
      const segs = uniqSorted([sd.lim[0], sd.lim[1], ...fe.flatMap(e => [e.a[sd.k], e.b[sd.k]])]);
      const opens = uniqSorted([...segs, ...gaps.flatMap(op => op.gap.filter(p => fe.some(e => onEdge(p as P, e))).map(p => p[sd.k]))]);
      // overall; wall segments / projections (omitted when the side is one straight face); openings (when any)
      const chains: [number, number[]][] = [[3, [sd.lim[0], sd.lim[1]]]];
      if (segs.length > 2) chains.push([2, segs]);
      if (opens.length > segs.length) chains.push([1, opens]);
      for (const [lv, pts] of chains) {
        const g = `chain:${sd.id}:${lv}`, off = sd.sign * (4 + 6 * lv);
        for (let i = 0; i + 1 < pts.length; i++) tag(b.dim('dims', pt(pts[i]), pt(pts[i + 1]), off, 'cm'), g, 'dimension-chain');
      }
    }
  }

  // ───── storey levels, north arrow, scale bar ─────
  const [X0, Y0, X1, Y1] = bx ?? [0, 0, 10000, 10000];
  const levels = o.levels ?? pp.levels.levels.map(l => ({ name: l.name, elevation_mm: l.elevation_mm }));
  tag(b.text('notes', [X0, Y0 - pm(32)], `Poziomy: ${levels.map(l => `${l.name} ${fmtLevel(l.elevation_mm)}`).join(' · ')}`, { size: 2.5, anchor: 'start' }), 'levels', 'level-mark');
  const nc: P = [X1 + pm(24), Y0 - pm(24)], th = ((o.northDeg ?? 0) * Math.PI) / 180, up: P = [Math.sin(th), -Math.cos(th)], rt: P = [-up[1], up[0]];
  tag(b.circle('symbols', nc, 6, { paper: true, pen: 'thin', cat: 'annotation' }), 'north', 'north-arrow');
  tag(b.polygon('symbols', [add(nc, mul(up, pm(6))), add(nc, add(mul(rt, pm(2.2)), mul(up, -pm(4)))), nc, add(nc, add(mul(rt, -pm(2.2)), mul(up, -pm(4))))].map(p => [r1(p[0]), r1(p[1])] as P), { pen: 'thin', fill: '#000', cat: 'annotation' }), 'north', 'north-arrow');
  tag(b.text('symbols', add(nc, mul(up, pm(9))), 'N', { size: 3, bold: true }), 'north', 'north-arrow');
  const seg = pm(10), sy = Y1 + pm(32), sx = X0;
  for (let i = 0; i < 5; i++) {
    tag(b.rect('symbols', sx + i * seg, sy, sx + (i + 1) * seg, sy + pm(1.5), { pen: 'thin', ...(i % 2 === 0 ? { fill: '#000' } : {}), cat: 'annotation' }), 'scale', 'scale-bar');
    tag(b.text('symbols', [sx + i * seg, sy + pm(4)], mLabel(i * seg), { size: 2 }), 'scale', 'scale-bar');
  }
  tag(b.text('symbols', [sx + 5 * seg, sy + pm(4)], `${mLabel(5 * seg)} m`, { size: 2 }), 'scale', 'scale-bar');
  tag(b.text('symbols', [sx + 5 * seg + pm(6), sy + pm(1)], `1:${S}`, { size: 2.5, anchor: 'start', bold: true }), 'scale', 'scale-bar');

  const legend = [...used].map(h => ({ hatch: h, label: HATCHES[h].label.pl }));
  const status = weakest([...s.walls.map(w => w.status), ...s.openings.map(x => x.status), ...s.rooms.map(r => r.status)] as Status[]);
  const d = b.drawing({
    title: `Rzut – ${s.level.name}`, scale: S, bounds: [X0 - pm(40), Y0 - pm(40), X1 + pm(40), Y1 + pm(45)],
    datum: `wymiary w cm; ±0,00 = poziom posadzki; kondygnacja ${fmtLevel(lvl)}`, ...(status ? { status } : {}), ...(assumed.length ? { assumed } : {}),
  });
  return { ...d, items: d.items as PlanItem[], legend };
}
