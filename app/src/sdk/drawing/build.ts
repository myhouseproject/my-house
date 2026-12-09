// Drawing builder: accumulates Drawing2D items (model mm) with stable ids, layers and categories.
import type { Anchor, Baseline, Category, DItem, Drawing, HatchId, P, Pen } from './types';
import { fmtLen, type DrawUnit } from './units';

export interface TextOpts { size?: number; anchor?: Anchor; baseline?: Baseline; rot?: number; bold?: boolean; pick?: string; color?: string; cat?: Category }

export class DrawingBuilder {
  readonly items: DItem[] = [];
  private layers = new Map<string, string>();
  private n = 0;
  constructor(private prefix = 'i') {}

  layer(id: string, name = id) { if (!this.layers.has(id)) this.layers.set(id, name); return this; }
  private id(hint?: string) { return hint ?? `${this.prefix}${++this.n}`; }
  private push(it: DItem) { this.layer(it.layer); this.items.push(it); return it; }

  line(layer: string, a: P, b: P, pen: Pen = 'outline', o: { pick?: string; cat?: Category; id?: string } = {}) {
    return this.push({ id: this.id(o.id), layer, kind: 'line', points: [a, b], pen, ...(o.pick ? { pick: o.pick } : {}), ...(o.cat ? { cat: o.cat } : {}) });
  }
  polyline(layer: string, pts: P[], pen: Pen = 'outline', o: { pick?: string; cat?: Category } = {}) {
    return this.push({ id: this.id(), layer, kind: 'polyline', points: pts, pen, ...(o.pick ? { pick: o.pick } : {}), ...(o.cat ? { cat: o.cat } : {}) });
  }
  polygon(layer: string, pts: P[], o: { pen?: Pen | null; fill?: string; hatch?: HatchId; holes?: P[][]; pick?: string; cat?: Category; id?: string } = {}) {
    return this.push({
      id: this.id(o.id), layer, kind: 'polygon', points: pts,
      ...(o.pen !== null ? { pen: o.pen ?? 'outline' } : {}), ...(o.fill ? { style: { fill: o.fill } } : {}),
      ...(o.hatch ? { hatch: o.hatch } : {}), ...(o.holes?.length ? { holes: o.holes } : {}), ...(o.pick ? { pick: o.pick } : {}), ...(o.cat ? { cat: o.cat } : {}),
    });
  }
  rect(layer: string, x0: number, y0: number, x1: number, y1: number, o: Parameters<DrawingBuilder['polygon']>[2] = {}) {
    return this.polygon(layer, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], o);
  }
  circle(layer: string, c: P, r: number, o: { pen?: Pen; fill?: string; paper?: boolean; pick?: string; cat?: Category } = {}) {
    return this.push({ id: this.id(), layer, kind: 'circle', points: [c], r, ...(o.paper ? { paperR: true } : {}), pen: o.pen ?? 'thin', ...(o.fill ? { style: { fill: o.fill } } : {}), ...(o.pick ? { pick: o.pick } : {}), ...(o.cat ? { cat: o.cat } : {}) });
  }
  arc(layer: string, c: P, r: number, a0: number, a1: number, pen: Pen = 'thin', cat?: Category) {
    return this.push({ id: this.id(), layer, kind: 'arc', points: [c], r, a0, a1, pen, ...(cat ? { cat } : {}) });
  }
  text(layer: string, at: P, text: string, o: TextOpts = {}) {
    return this.push({
      id: this.id(), layer, kind: 'text', points: [at], text, size: o.size ?? 2.5, anchor: o.anchor ?? 'middle', baseline: o.baseline ?? 'middle',
      ...(o.rot ? { rot: o.rot } : {}), ...(o.bold ? { bold: true } : {}), ...(o.pick ? { pick: o.pick } : {}), ...(o.color ? { style: { fill: o.color } } : {}), cat: o.cat ?? 'annotation',
    });
  }
  /** Linear dimension between a and b; `offset` paper mm (+ = left of a→b as drawn on paper). */
  dim(layer: string, a: P, b: P, offset: number, unit: DrawUnit = 'cm', o: { text?: string; pick?: string } = {}) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return this.push({ id: this.id(), layer, kind: 'dimension', points: [a, b], offset, text: o.text ?? fmtLen(len, unit), pen: 'dim', cat: 'dimensions', ...(o.pick ? { pick: o.pick } : {}) });
  }
  /** Dimension chain through sorted points on a line (Polish practice: chain + overall above it). */
  chain(layer: string, pts: P[], offset: number, unit: DrawUnit = 'cm', overall?: number, minGap = 0.5) {
    const uniq: P[] = [];
    for (const p of pts) if (!uniq.length || Math.hypot(p[0] - uniq[uniq.length - 1][0], p[1] - uniq[uniq.length - 1][1]) > minGap) uniq.push(p);
    for (let i = 0; i + 1 < uniq.length; i++) this.dim(layer, uniq[i], uniq[i + 1], offset, unit);
    if (overall !== undefined && uniq.length > 2) this.dim(layer, uniq[0], uniq[uniq.length - 1], overall, unit);
  }
  /** Height mark (▼ +1,20) used on sections/elevations. `paper` size in mm. */
  levelMark(layer: string, at: P, label: string, left = false) {
    this.text(layer, at, '▼', { size: 2.2, anchor: 'middle', baseline: 'bottom' });
    this.text(layer, at, `   ${label}   `, { size: 2.5, anchor: left ? 'end' : 'start', baseline: 'bottom' });
  }

  /** North arrow at `c`: true north `deg` clockwise from plan up (y down); `pm` paper mm → model mm. Returns its items. */
  northArrow(layer: string, c: P, deg: number, pm: (mm: number) => number): DItem[] {
    // polygon points rounded to 0.1 mm, the letter not (the floor plan's payload as it always was)
    const t = (deg * Math.PI) / 180, at = (u: number, r: number): P => [c[0] + Math.sin(t) * pm(u) + Math.cos(t) * pm(r), c[1] - Math.cos(t) * pm(u) + Math.sin(t) * pm(r)];
    const r1 = (q: P): P => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10];
    return [this.circle(layer, c, 6, { paper: true, pen: 'thin', cat: 'annotation' }), this.polygon(layer, [at(6, 0), at(-4, 2.2), c, at(-4, -2.2)].map(r1), { pen: 'thin', fill: '#000', cat: 'annotation' }),
      this.text(layer, at(9, 0), 'N', { size: 3, bold: true })];
  }

  drawing(extra: Partial<Drawing> = {}): Drawing {
    return { units: 'mm', layers: [...this.layers].map(([id, name]) => ({ id, name, visible: true })), items: this.items, ...extra };
  }
}

// ---------- small geometry helpers ----------
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
export const len = (a: P) => Math.hypot(a[0], a[1]);
export const norm = (a: P): P => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export function bbox(pts: P[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
export function drawingBounds(d: Drawing): [number, number, number, number] {
  if (d.bounds) return d.bounds;
  const pts = d.items.filter(i => i.kind !== 'text').flatMap(i => (i.kind === 'circle' && !i.paperR && i.r ? [[i.points[0][0] - i.r, i.points[0][1] - i.r], [i.points[0][0] + i.r, i.points[0][1] + i.r]] as P[] : i.points));
  return pts.length ? bbox(pts) : [0, 0, 1000, 1000];
}
export function polygonArea(p: P[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}
