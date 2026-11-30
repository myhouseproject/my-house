// Silnik pochodnych: z dokumentu liczy obrysy ścian, otworów i pomieszczeń oraz pola.
// Czysty i deterministyczny (przeglądarka, testy, CI). Na razie pełne przeliczenie – dom ma < 100 elementów;
// inkrementalność i zapis zależności (lineage) dojdą w kolejnych krokach (§8.7).
import type { Doc, Opening, Room, Wall } from './schema';

export type Rect = [number, number, number, number];   // minx, miny, maxx, maxy
export type Pt = [number, number];

export interface Derived {
  walls: Map<string, Rect>;
  frozen: Map<string, Pt[]>;
  openings: Map<string, Rect>;
  rooms: Map<string, { polygon: Pt[]; area_m2: number }>;
}

const r1 = (v: number) => Math.round(v * 10) / 10;   // polityka: 0,1 mm

export function wallById(doc: Doc, id: string): Wall | undefined { return doc.walls.find(w => w.id === id); }

/** Lico odcinka po stronie `side` (−1 = mniejsza współrzędna, +1 = większa). */
export function face(w: Wall, side: -1 | 1): number { return w.line.value + side * w.thickness.value / 2; }

export function endCoord(doc: Doc, w: Wall, which: 'start' | 'end'): number {
  const end = w[which];
  if ('at' in end) return end.at;
  const host = wallById(doc, end.attach.wall);
  return host ? face(host, end.attach.side) : 0;
}

export function wallRect(doc: Doc, w: Wall): Rect {
  const a = endCoord(doc, w, 'start'), b = endCoord(doc, w, 'end');
  const lo = Math.min(a, b), hi = Math.max(a, b), l0 = face(w, -1), l1 = face(w, 1);
  return w.axis === 'x' ? [r1(lo), r1(l0), r1(hi), r1(l1)] : [r1(l0), r1(lo), r1(l1), r1(hi)];
}

export function openingRect(doc: Doc, o: Opening): Rect {
  const host = wallById(doc, o.host)!;
  const a = o.along.value, b = a + o.width.value;
  const axis = o.axis ?? host.axis, [l0, l1] = o.cross_mm ?? [face(host, -1), face(host, 1)];
  return axis === 'x' ? [r1(a), r1(l0), r1(b), r1(l1)] : [r1(l0), r1(a), r1(l1), r1(b)];
}

export function edgeCoord(doc: Doc, e: Room['edges'][number]): number {
  if (!e.bind) return e.c;
  const w = wallById(doc, e.bind.wall);
  return w ? face(w, e.bind.side) : e.c;
}

/** Wierzchołki pomieszczenia jako przecięcia kolejnych krawędzi (pomieszczenia ortogonalne). */
export function roomPolygon(doc: Doc, room: Room): Pt[] {
  const n = room.edges.length, cs = room.edges.map(e => edgeCoord(doc, e)), out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = room.edges[(i + n - 1) % n], next = room.edges[i];
    const pc = cs[(i + n - 1) % n], nc = cs[i], v = room.vertices_mm[i];
    if (prev.axis === 'x' && next.axis === 'y') out.push([r1(pc), r1(nc)]);
    else if (prev.axis === 'y' && next.axis === 'x') out.push([r1(nc), r1(pc)]);
    else out.push(prev.axis === 'x' ? [r1(pc), v[1]] : [v[0], r1(pc)]); // krawędzie współliniowe
  }
  return out;
}

export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return Math.abs(a) / 2;
}

export function derive(doc: Doc): Derived {
  const walls = new Map(doc.walls.map(w => [w.id, wallRect(doc, w)] as [string, Rect]));
  const frozen = new Map(doc.frozen_walls.map(w => [w.id, w.footprint_mm as Pt[]] as [string, Pt[]]));
  const openings = new Map(doc.openings.map(o => [o.id, openingRect(doc, o)] as [string, Rect]));
  const rooms = new Map(doc.rooms.map(r => {
    const polygon = roomPolygon(doc, r);
    return [r.id, { polygon, area_m2: polygonArea(polygon) / 1e6 }] as [string, { polygon: Pt[]; area_m2: number }];
  }));
  return { walls, frozen, openings, rooms };
}

/** Odcinki tej samej ściany na tej samej osi – przesuwane razem (np. ściana z drzwiami po obu stronach). */
export function wallRun(doc: Doc, id: string): Wall[] {
  const w = wallById(doc, id);
  if (!w) return [];
  return doc.walls.filter(x => x.group === w.group && x.axis === w.axis && Math.abs(x.line.value - w.line.value) < 0.5);
}
