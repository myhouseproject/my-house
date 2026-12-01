// Wall unfoldings (rozwinięcie ścian, E18-F01-S03): cross layout – floor in the centre (plan orientation), every
// wall folded out about its floor edge so its INSIDE face looks at the reader, the ceiling folded beyond the upper
// wall – and strip layout – walls side by side from a start wall in a chosen direction.
import type { SurfaceFinish } from '../../contracts/r2';
import { DrawingBuilder, bbox } from './build';
import { placeItems, surfaceDrawing, type SurfaceInput } from './surface';
import type { DItem, Drawing, P } from './types';
import type { DrawUnit } from './units';

export interface PlacedSurface extends SurfaceInput {
  /** affine frame in PLAN coordinates (floor plan orientation): origin + u·U + v·V. Walls: V is vertical, so only
   *  origin and U (unit, along the wall) are used. */
  origin: P; U: P; V?: P;
  finish?: SurfaceFinish;
}
export interface RoomUnfoldInput {
  urn: string; label: string; name?: string;
  floor: P[];                       // plan polygon (finished faces)
  walls: PlacedSurface[];           // S1…Sn in the room's own order
  floorSurface?: PlacedSurface;
  ceiling?: PlacedSurface;
}
export interface UnfoldOpts { layout: 'cross' | 'strip'; start?: number; direction?: 'cw' | 'ccw'; unit?: DrawUnit; detail?: 'room' | 'overview' | 'tiler'; locale?: 'pl' | 'en'; productName?: (id: string) => string; gap?: number }

const centroid = (p: P[]): P => { const b = bbox(p); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };

/** Walls in drawing order from the start wall (0-based) in the chosen direction. */
export function orderedWalls(walls: PlacedSurface[], start = 0, direction: 'cw' | 'ccw' = 'cw'): PlacedSurface[] {
  if (!walls.length) return [];
  const s = ((start % walls.length) + walls.length) % walls.length;
  const rot = [...walls.slice(s), ...walls.slice(0, s)];
  return direction === 'cw' ? rot : [rot[0], ...rot.slice(1).reverse()];
}

export function unfoldRoom(r: RoomUnfoldInput, o: UnfoldOpts): Drawing {
  return o.layout === 'strip' ? strip(r, o) : cross(r, o);
}

function strip(r: RoomUnfoldInput, o: UnfoldOpts): Drawing {
  const gap = o.gap ?? 700;
  const items: DItem[] = [];
  const layers = new Set<string>();
  let x = 0, top = 0;
  for (const w of orderedWalls(r.walls, o.start, o.direction)) {
    const d = surfaceDrawing(w, { unit: o.unit, detail: o.detail ?? 'room', finish: w.finish, locale: o.locale, productName: o.productName });
    const b = bbox(w.outline);
    const dx = x - b[0];
    items.push(...placeItems(d.items, ([u, v]) => [u + dx, v], true, true, `${w.label}/`));
    d.layers.forEach(l => layers.add(l.id));
    x += b[2] - b[0] + gap;
    top = Math.max(top, b[3]);
  }
  const bld = new DrawingBuilder('u');
  bld.text('title', [Math.max(0, x - gap) / 2, top + 450], `${r.label}${r.name ? ` · ${r.name}` : ''} – ${o.locale === 'en' ? 'wall unfolding (strip)' : 'rozwinięcie ścian (pasmowe)'}`, { size: 4, bold: true });
  return { units: 'mm', layers: [...layers, 'title'].map(id => ({ id, name: id, visible: true })), items: [...items, ...bld.items], yUp: true, title: r.label };
}

function cross(r: RoomUnfoldInput, o: UnfoldOpts): Drawing {
  const items: DItem[] = [];
  const layers = new Set<string>();
  const c = centroid(r.floor);
  const detail = o.detail ?? 'overview';
  const bld = new DrawingBuilder('x');
  // floor (plan orientation, model y down like the floor plan)
  if (r.floorSurface) {
    const f = r.floorSurface, V = f.V ?? [0, 1];
    const d = surfaceDrawing({ ...f, corners: undefined }, { unit: o.unit, detail, finish: f.finish, locale: o.locale, productName: o.productName, dims: false });
    items.push(...placeItems(d.items.filter(i => i.layer !== 'title'), ([u, v]) => [f.origin[0] + u * f.U[0] + v * V[0], f.origin[1] + u * f.U[1] + v * V[1]], true, false, 'F/'));
    d.layers.forEach(l => layers.add(l.id));
  } else bld.polygon('floor', r.floor, { pen: 'outline', fill: '#F7F5F0', cat: 'structure' });
  const fb = bbox(r.floor);
  bld.text('title', c, r.label, { size: 4, bold: true, baseline: 'bottom' });
  if (r.name) bld.text('title', [c[0], c[1] + (fb[3] - fb[1]) * 0.02], r.name, { size: 3, baseline: 'top' });

  // walls folded outward
  let topWall: { w: PlacedSurface; n: P; h: number } | undefined;
  for (const w of r.walls) {
    const U = w.U;
    let n: P = [U[1], -U[0]];   // left of U on the y-down plan
    const mid: P = [w.origin[0] + U[0] * 100, w.origin[1] + U[1] * 100];
    if ((mid[0] + n[0] - c[0]) ** 2 + (mid[1] + n[1] - c[1]) ** 2 < (mid[0] - n[0] - c[0]) ** 2 + (mid[1] - n[1] - c[1]) ** 2) n = [-n[0], -n[1]];
    const d = surfaceDrawing(w, { unit: o.unit, detail, finish: w.finish, locale: o.locale, productName: o.productName });
    items.push(...placeItems(d.items, ([u, v]) => [w.origin[0] + u * U[0] + v * n[0], w.origin[1] + u * U[1] + v * n[1]], true, false, `${w.label}/`));
    d.layers.forEach(l => layers.add(l.id));
    const h = bbox(w.outline)[3];
    if (!topWall || n[1] < topWall.n[1]) topWall = { w, n, h };
  }
  // ceiling folded beyond the upper wall: reflect across the wall base line, then shift by the wall height
  if (r.ceiling && topWall) {
    const { w, n, h } = topWall, C = r.ceiling, V = C.V ?? [0, 1];
    const refl = (p: P): P => {
      const d = (p[0] - w.origin[0]) * n[0] + (p[1] - w.origin[1]) * n[1];   // signed distance (outward +)
      return [p[0] - 2 * d * n[0] + h * n[0], p[1] - 2 * d * n[1] + h * n[1]];
    };
    const d = surfaceDrawing({ ...C, corners: undefined }, { unit: o.unit, detail, finish: C.finish, locale: o.locale, productName: o.productName, dims: false });
    items.push(...placeItems(d.items, ([u, v]) => refl([C.origin[0] + u * C.U[0] + v * V[0], C.origin[1] + u * C.U[1] + v * V[1]]), true, false, 'C/'));
    d.layers.forEach(l => layers.add(l.id));
  }
  bld.items.forEach(i => layers.add(i.layer));
  return { units: 'mm', layers: [...layers].map(id => ({ id, name: id, visible: true })), items: [...items, ...bld.items], yUp: false, title: r.label };
}
