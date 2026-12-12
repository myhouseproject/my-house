// Annotated plan drawing for documentation (architect review B4): Drawing2D@1.2 "Rzut – rysunek" – what a Polish
// architectural floor plan needs at 1:100 / 1:50:
//   walls cut at the openings, hatched per layer with its material (masonry / aerated concrete / reinforced concrete /
//   drywall / insulation layer of exterior walls – partitions too), the wall contour with the cut pen;
//   door leaves with swing arcs, sliding and garage (overhead) door symbols (doorSymbol.ts), window symbols, opening tags
//   "O1 90/150" (structural width / height in cm; windows with the sill height "O1 150/150 h=85");
//   room tags: number, name, area m², optional floor finish, the room's floor level;
//   three exterior dimension chains per side (openings, wall segments / projections, overall) + clear room dimensions;
//   storey levels, north arrow, scale bar, hatch legend.
// Pure: PlanSolution + parts → Drawing (paper sizes are given in paper mm and converted with the scale).
import type { Parts, Status } from '../../sdk';
import { urnOf, weakest } from '../../sdk';
import { DrawingBuilder, HATCHES, fmtArea, fmtLen, fmtLevel, textWidth, type DItem, type Drawing, type HatchId, type P } from '../../sdk/drawing';
import { poleOfInaccessibility } from '../../sdk/ui/pole';
import { outerEdges, type PlanSolution, type SolvedOpening, type SolvedWall } from '../../kernel';
import { planParts } from './plan-model';
import { doorStrokes } from './doorSymbol';
import { doorOperation } from '../../kernel/doors';
import { arrowHead, type StairPlan } from './stairs';
import type { FurniturePlan } from './furniture';
import type { FloorTiles } from './finishes';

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
  /** stairs of this storey from the building model (./stairs.ts) */
  stairs?: StairPlan[];
  /** furniture, fixtures and kitchen units placed in the fit-out items (./furniture.ts) */
  furniture?: FurniturePlan[];
  /** floor tiles laid in the Finishes item (./finishes.ts) */
  floorTiles?: FloorTiles[];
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

/** Hatch of a structural layer from its material (Polish drawing customs); null when the material says nothing. */
export function materialHatch(material: string): HatchId | null {
  const m = material.toLowerCase();
  if (/komórk|gazobet|ytong|suporex|\baac\b|aerated/.test(m)) return 'aac';
  if (/g-k|gipsowo|stelaż|profil|drywall|\bcw\d/.test(m)) return 'drywall';
  if (/żelbet|beton|\brc\b|concrete/.test(m)) return 'rc';
  if (/silikat|cegł|ceramik|pustak|brick|sand-lime|ceramic|block|bloczek|kamień|\bmur\b|masonry/.test(m)) return 'masonry';
  return null;
}
function layerHatch(w: SolvedWall, l: SolvedWall['layers'][number]): HatchId | null {
  if (l.fn === 'insulation') return 'insulation';
  if (l.fn !== 'core') return null;
  // every wall – partitions too – is hatched with its material; the generic hatch only when the material is unknown
  return materialHatch(l.material) ?? (w.kind === 'partition' ? 'partition' : 'masonry');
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

/** A line across the room (axis 0: horizontal at y = v, axis 1: vertical at x = v) usable for a clear dimension:
 *  inside the room over the tag's extent [lo, hi] and at least 300 mm from the walls it runs along. */
function clearLine(poly: P[], axis: 0 | 1, v: number, lo: number, hi: number): boolean {
  const p = (t: number): P => (axis === 0 ? [t, v] : [v, t]);
  if (![lo, (lo + hi) / 2, hi].every(t => pointInPoly(p(t), poly))) return false;
  const q = (t: number, d: number): P => (axis === 0 ? [t, v + d] : [v + d, t]);
  return [-300, 300].every(d => pointInPoly(q((lo + hi) / 2, d), poly));
}
/** Anchor of a room tag: the pole of inaccessibility when the tag box (half width hw, top / bottom extents) fits the
 *  room there, else the nearest position inside the room where it fits (small rooms: the tag is nudged off the
 *  walls); the pole when it fits nowhere. */
export function tagAnchor(poly: P[], pole: P, hw: number, top: number, bottom: number): P {
  const fitsAt = (c: P) => [[-hw, -top], [hw, -top], [hw, bottom], [-hw, bottom], [0, -top], [0, bottom], [-hw, 0], [hw, 0]].every(([dx, dy]) => pointInPoly([c[0] + dx, c[1] + dy], poly));
  if (fitsAt(pole)) return pole;
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best: P | null = null, bd = Infinity;
  for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) {
    const c: P = [x0 + ((x1 - x0) * i) / 16, y0 + ((y1 - y0) * j) / 16], d = Math.hypot(c[0] - pole[0], c[1] - pole[1]);
    if (d < bd && fitsAt(c)) { best = c; bd = d; }
  }
  return best ? [r1(best[0]), r1(best[1])] : pole;
}

const mLabel = (mm: number) => String(+(mm / 1000).toFixed(2));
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
    if (w.status === 'assumed') assumed.push({ urn: urn(w.id), label: `${w.id}: wall`, status: w.status });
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
    if (op.status === 'assumed') assumed.push({ urn: urn(op.id), label: `${op.id}: opening`, status: op.status });
    const { dir, n } = frameOf(w), mid = (faceOff(w, -1) + faceOff(w, 1)) / 2, T = w.thickness.v;
    const at = (t: number, off: number): P => add(add(w.a as P, mul(dir, t)), mul(n, off));
    const pick = urn(op.id);
    if (op.kind === 'window') {
      for (const k of [-0.12, 0, 0.12]) b.line('openings', at(sp[0], mid + k * T), at(sp[1], mid + k * T), k === 0 ? 'outline' : 'thin', { pick, cat: 'openings' });
    } else if (op.kind === 'door') {
      // acceptance-5 C: leaf + quarter arc (hinged), sliding and garage symbols – one definition (doorSymbol.ts)
      const pen = { leaf: 'outline', arc: 'thin', hidden: 'hidden' } as const;
      for (const st of doorStrokes({ s: at(sp[0], 0), e: at(sp[1], 0), dir, n, faceOff: sd => faceOff(w, sd), height: op.head.v - op.sill.v }, { swing: op.swing, side: op.side },
        doorOperation({ swing: op.swing, width: sp[1] - sp[0] }, op.rooms.map(r => s.rooms.find(x => x.id === r)?.name)))) {
        const pts = st.pts.map(p => [r1(p[0]), r1(p[1])] as P);
        if (pts.length === 2) b.line('openings', pts[0], pts[1], pen[st.pen], { pick, cat: 'openings' });
        else b.polyline('openings', pts, pen[st.pen], { pick, cat: 'openings' });
      }
    } else if (op.kind === 'passage') {
      b.line('openings', at(sp[0], faceOff(w, -1)), at(sp[1], faceOff(w, -1)), 'hidden', { pick, cat: 'openings' });
      b.line('openings', at(sp[0], faceOff(w, 1)), at(sp[1], faceOff(w, 1)), 'hidden', { pick, cat: 'openings' });
    }
    if (op.kind === 'passage' || op.kind === 'niche') continue;
    // tag "O1 90/150" outside (exterior walls) or on the side away from the leaf
    const probe = (side: -1 | 1) => at((sp[0] + sp[1]) / 2, faceOff(w, side) + side * 300);
    const side: -1 | 1 = !inRoom(probe(-1)) ? -1 : !inRoom(probe(1)) ? 1 : (op.kind === 'door' ? (-(op.side ?? 1) as -1 | 1) : 1);
    const txt = `${op.id} ${fmtLen(op.width.v, 'cm')}/${fmtLen(op.head.v - op.sill.v, 'cm')}${op.kind === 'window' ? ` h=${fmtLen(op.sill.v, 'cm')}` : ''}`;
    let rot = (Math.atan2(-dir[1], dir[0]) * 180) / Math.PI;
    if (rot > 90.5 || rot <= -89.5) rot = rot > 0 ? rot - 180 : rot + 180;
    tag(b.text('notes', at((sp[0] + sp[1]) / 2, faceOff(w, side) + side * pm(3)), txt, { size: 2, rot: Math.round(rot * 1000) / 1000, pick, cat: 'annotation' }), `tag:${op.id}`, 'opening-tag');
  }

  // ───── rooms: tags (number, name, area, floor finish, level) and clear dimensions ─────
  const lvl = s.level.elevation.v;
  const finishOf = new Map(pp.rooms.rooms.map(r => [r.id, r.finishes?.floor ?? r.finishes?.posadzka ?? r.finishes?.podłoga]));
  for (const r of s.rooms) {
    if (r.polygon.length < 3) continue;
    const poly = r.polygon as P[], g = `tag:${r.id}`, pick = urn(r.id);
    if (r.status === 'assumed') assumed.push({ urn: pick, label: `${r.name || r.id}: room`, status: r.status });
    const fin = finishOf.get(r.id), area = `${fmtArea(r.area_m2.v)} m²`;
    // tag box in paper mm around its anchor c: number circle on top … level mark at the bottom
    const half = Math.max(textWidth(r.name, 2.5), textWidth(area, 2.5, true), fin ? textWidth(fin, 2) : 0, textWidth(`▼ ${fmtLevel(lvl)}`, 2), 5.2) / 2 + 0.8;
    const top = 7.9, bottom = (fin ? 8.6 : 5.6) + 1.2;
    const c = tagAnchor(poly, poleOfInaccessibility(poly).pt as P, pm(half), pm(top), pm(bottom));
    const box = { x0: c[0] - pm(half), x1: c[0] + pm(half), y0: c[1] - pm(top), y1: c[1] + pm(bottom) };
    tag(b.circle('rooms', [c[0], c[1] - pm(5)], 2.6, { paper: true, pen: 'thin', cat: 'annotation' }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] - pm(5)], String(r.number), { size: 2.5, bold: true, pick }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] - pm(1.2)], r.name, { size: 2.5, pick }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] + pm(2.4)], area, { size: 2.5, bold: true, pick }), g, 'room-tag');
    if (fin) tag(b.text('rooms', [c[0], c[1] + pm(5.6)], fin, { size: 2, pick }), g, 'room-tag');
    tag(b.text('rooms', [c[0], c[1] + pm(fin ? 8.6 : 5.6)], `▼ ${fmtLevel(lvl)}`, { size: 2 }), `level:${r.id}`, 'level-mark');
    // clear room dimensions (w świetle): on a line clear of the tag box – below / above it (the text sits above the
    // line), right / left of it (the text sits left of the line); none when the room has no such line
    const hLine = [box.y1 + pm(4.5), box.y0 - pm(1)].find(y => clearLine(poly, 0, y, box.x0, box.x1));
    const vLine = [box.x1 + pm(4.5), box.x0 - pm(1)].find(x => clearLine(poly, 1, x, box.y0, box.y1));
    const hs = hLine !== undefined ? clearSpan(poly, [c[0], hLine], 0) : null, vs = vLine !== undefined ? clearSpan(poly, [vLine, c[1]], 1) : null;
    if (hs && hLine !== undefined) tag(b.dim('dims', [r1(hs[0]), r1(hLine)], [r1(hs[1]), r1(hLine)], 0, 'cm'), `room:${r.id}:x`);
    if (vs && vLine !== undefined) tag(b.dim('dims', [r1(vLine), r1(vs[0])], [r1(vLine), r1(vs[1])], 0, 'cm'), `room:${r.id}:y`);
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

  // ───── stairs (from the building model): treads, cut line, walking line with the arrow up ─────
  for (const st of o.stairs ?? []) {
    for (const t of st.solid) tag(b.polygon('symbols', t, { pen: 'outline', pick: st.urn, cat: 'structure' }), `stair:${st.urn}`);
    for (const t of st.hidden) tag(b.polygon('symbols', t, { pen: 'hidden', pick: st.urn, cat: 'structure' }), `stair:${st.urn}`);
    if (st.cut) tag(b.line('symbols', st.cut[0], st.cut[1], 'outline', { pick: st.urn, cat: 'structure' }), `stair:${st.urn}`);
    if (st.walk.length >= 2) {
      tag(b.polyline('symbols', st.walk, 'thin', { pick: st.urn, cat: 'annotation' }), `stair:${st.urn}`);
      tag(b.circle('symbols', st.walk[0], pm(0.8), { pen: 'thin', fill: '#000', pick: st.urn, cat: 'annotation' }), `stair:${st.urn}`);
      const h = arrowHead(st.walk, pm(3));
      if (h) tag(b.polyline('symbols', h, 'thin', { pick: st.urn, cat: 'annotation' }), `stair:${st.urn}`);
    }
  }

  // ───── floor tiles (from the Finishes item): the laid pieces, under the furniture ─────
  for (const f of o.floorTiles ?? []) for (const pc of f.pieces) tag(b.polygon('symbols', pc, { pen: 'tile', cat: 'tiles' }), `tiles:${f.surface}`);

  // ───── furniture and fixtures (from the fit-out items): thin outlines ─────
  for (const f of o.furniture ?? []) {
    tag(b.polygon('symbols', f.outline, { pen: 'thin', pick: f.urn, cat: 'furniture' }), `furniture:${f.urn}`);
    if (f.labelAt) tag(b.text('notes', f.labelAt, f.label, { size: 1.8, pick: f.urn, cat: 'furniture' }), `furniture:${f.urn}`);
  }

  // ───── storey levels, north arrow, scale bar ─────
  const [X0, Y0, X1, Y1] = bx ?? [0, 0, 10000, 10000];
  const levels = o.levels ?? pp.levels.levels.map(l => ({ name: l.name, elevation_mm: l.elevation_mm }));
  tag(b.text('notes', [X0, Y0 - pm(32)], `Levels: ${levels.map(l => `${l.name} ${fmtLevel(l.elevation_mm)}`).join(' · ')}`, { size: 2.5, anchor: 'start' }), 'levels', 'level-mark');
  for (const it of b.northArrow('symbols', [X1 + pm(24), Y0 - pm(24)], o.northDeg ?? 0, pm)) tag(it, 'north', 'north-arrow');
  const seg = pm(10), sy = Y1 + pm(32), sx = X0;
  for (let i = 0; i < 5; i++) {
    tag(b.rect('symbols', sx + i * seg, sy, sx + (i + 1) * seg, sy + pm(1.5), { pen: 'thin', ...(i % 2 === 0 ? { fill: '#000' } : {}), cat: 'annotation' }), 'scale', 'scale-bar');
    tag(b.text('symbols', [sx + i * seg, sy + pm(4)], mLabel(i * seg), { size: 2 }), 'scale', 'scale-bar');
  }
  tag(b.text('symbols', [sx + 5 * seg, sy + pm(4)], `${mLabel(5 * seg)} m`, { size: 2 }), 'scale', 'scale-bar');
  tag(b.text('symbols', [sx + 5 * seg + pm(6), sy + pm(1)], `1:${S}`, { size: 2.5, anchor: 'start', bold: true }), 'scale', 'scale-bar');

  const legend = [...used].map(h => ({ hatch: h, label: HATCHES[h].label.en }));
  const status = weakest([...s.walls.map(w => w.status), ...s.openings.map(x => x.status), ...s.rooms.map(r => r.status)] as Status[]);
  const d = b.drawing({
    title: `Plan – ${s.level.name}`, scale: S, bounds: [X0 - pm(40), Y0 - pm(40), X1 + pm(40), Y1 + pm(45)],
    datum: `wymiary w cm; ±0,00 = poziom posadzki; kondygnacja ${fmtLevel(lvl)}`, ...(status ? { status } : {}), ...(assumed.length ? { assumed } : {}),
  });
  return { ...d, items: d.items as PlanItem[], legend };
}
