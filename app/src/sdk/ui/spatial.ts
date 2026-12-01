// Spatial index over a display list: a uniform grid of item boxes for picking (click, Tab cycling) and
// window / crossing selection. Pure; rebuilt when the display list changes (cheap: O(items)).
import type { DItem, DisplayList } from './display';
import { dimGeometry, itemBox } from './display';
import type { Box, Pt } from './geom2d';
import { boxInside, boxOverlap, distToSegment, pointInPolygon, shapeHitsBox, boxUnion } from './geom2d';

interface Entry { id: string; item: DItem; box: Box; z: number; order: number }
export interface PickHit { id: string; d: number; z: number; area: number }

export class SpatialIndex {
  private cells = new Map<string, Entry[]>();
  private entries: Entry[] = [];
  private byId = new Map<string, Entry[]>();
  constructor(private cell = 1000) {}

  static of(list: DisplayList, mmPerPx = 1, cell = 1000): SpatialIndex {
    const ix = new SpatialIndex(cell);
    let order = 0;
    list.layers.forEach((l, li) => {
      if (l.pickable === false || l.visible === false) return;
      for (const item of l.items) if (item.id) ix.add({ id: item.id, item, box: itemBox(item, mmPerPx), z: li * 1000 + (item.z ?? 0), order: order++ });
    });
    return ix;
  }

  private keys(b: Box): string[] {
    const c = this.cell, out: string[] = [];
    const x0 = Math.floor(b[0] / c), x1 = Math.floor(b[2] / c), y0 = Math.floor(b[1] / c), y1 = Math.floor(b[3] / c);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) return ['*'];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(x + ',' + y);
    return out;
  }
  private add(e: Entry) {
    this.entries.push(e);
    (this.byId.get(e.id) ?? this.byId.set(e.id, []).get(e.id)!).push(e);
    for (const k of this.keys(e.box)) (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(e);
  }
  private near(b: Box): Set<Entry> {
    const out = new Set<Entry>(this.cells.get('*') ?? []);
    for (const k of this.keys(b)) for (const e of this.cells.get(k) ?? []) out.add(e);
    return out;
  }
  ids(): string[] { return [...this.byId.keys()]; }
  boxOf(id: string): Box | null { const es = this.byId.get(id); return es ? es.map(e => e.box).reduce(boxUnion) : null; }

  /** Candidates under `p` within `tol` mm, best first: highest layer/z, then nearest, then smallest. */
  pick(p: Pt, tol: number): PickHit[] {
    const best = new Map<string, PickHit>();
    for (const e of this.near([p[0] - tol, p[1] - tol, p[0] + tol, p[1] + tol])) {
      const d = distanceTo(e.item, p);
      if (d > tol) continue;
      const area = Math.max(1, (e.box[2] - e.box[0]) * (e.box[3] - e.box[1]));
      const prev = best.get(e.id);
      if (!prev || e.z > prev.z || (e.z === prev.z && d < prev.d)) best.set(e.id, { id: e.id, d, z: e.z, area });
    }
    return [...best.values()].sort((a, b) => b.z - a.z || (a.d === 0 && b.d === 0 ? a.area - b.area : a.d - b.d) || a.area - b.area || (a.id < b.id ? -1 : 1));
  }

  /** Window (fully inside) or crossing (touches) selection. */
  inBox(box: Box, mode: 'window' | 'crossing'): string[] {
    const out: string[] = [];
    for (const [id, es] of this.byId) {
      if (mode === 'window') { if (es.every(e => boxInside(e.box, box))) out.push(id); }
      else if (es.some(e => boxOverlap(e.box, box) && touches(e.item, box))) out.push(id);
    }
    return out.sort();
  }
}

function distanceTo(it: DItem, p: Pt): number {
  switch (it.k) {
    case 'path': {
      if (it.closed && it.pts.length > 2 && it.style.fill && pointInPolygon(p, it.pts) && !(it.holes ?? []).some(h => pointInPolygon(p, h))) return 0;
      let d = Infinity;
      const n = it.pts.length;
      for (let i = 0; i < (it.closed ? n : n - 1); i++) d = Math.min(d, distToSegment(p, it.pts[i], it.pts[(i + 1) % n]));
      return n === 1 ? Math.hypot(p[0] - it.pts[0][0], p[1] - it.pts[0][1]) : d;
    }
    case 'dim': { const g = dimGeometry(it); return Math.min(distToSegment(p, g.a2, g.b2), Math.hypot(p[0] - g.textAt[0], p[1] - g.textAt[1])); }
    default: { const b = itemBox(it); return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] ? 0 : Infinity; }
  }
}

function touches(it: DItem, box: Box): boolean {
  if (it.k === 'path') return shapeHitsBox(it.pts, !!it.closed, box);
  if (it.k === 'dim') { const g = dimGeometry(it); return shapeHitsBox([g.a2, g.b2], false, box); }
  return true;
}
