// Migracja document/1 (eksport z dotychczasowego YAML) → document/2.
// Zasada: nic nie dopasowujemy po cichu. Ściana, której nie da się rozłożyć na odcinki,
// zostaje „zamrożonym” wielokątem z powodem; raport migracji wylicza wszystkie takie przypadki.
import type { Claim, Doc, FrozenWall, Opening, Param, Provenance, Room, Status, Wall, WallEnd } from './schema';
import { param } from './schema';
import { wallRect, type Pt, type Rect } from './derive';

type V1Point = [number, number];
interface V1Wall { id: string; kind: Wall['kind']; level: string; footprint_mm: V1Point[]; z_bottom_mm: number; z_top_mm: number; provenance: Provenance; project_footprint_mm?: V1Point[] }
interface V1Opening { id: string; type: Opening['type']; level: string; rect_mm: [V1Point, V1Point]; sill_mm: number; top_mm: number; label?: string | null; rooms: (number | null)[]; height_status?: Status; provenance: Provenance; project_rect_mm?: [V1Point, V1Point] }
interface V1Room { id: string; number: number; name: string; level: string; polygon_mm: V1Point[]; reported_area_m2?: number | null; clear_height_mm?: number | null; provenance: Provenance; project_polygon_mm?: V1Point[] }
export interface V1Doc { schema: string; project: { id: string; name: string }; levels: Doc['levels']; walls: V1Wall[]; openings: V1Opening[]; rooms: V1Room[]; issues: Doc['issues'] }

export interface MigrationReport { segments: number; straightened: { id: string; max_mm: number }[]; frozen: { id: string; reason: string }[]; unhosted: string[]; looseHosts: string[]; boundEdges: number; totalEdges: number }

const TOL = 0.6;           // mm – tolerancja styku przy wykrywaniu połączeń
const r1 = (v: number) => Math.round(v * 10) / 10;

function isOrthogonal(p: V1Point[]) {
  return p.every((a, i) => { const b = p[(i + 1) % p.length]; return Math.abs(a[0] - b[0]) < 0.05 || Math.abs(a[1] - b[1]) < 0.05; });
}
function pointInPolygon(x: number, y: number, p: V1Point[]) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function polyArea(p: V1Point[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return Math.abs(a) / 2;
}

/** Wyrównanie szumu ekstrakcji: krawędź prawie pionowa/pozioma (odchyłka < 1 mm) staje się dokładna. */
export function straighten(p: V1Point[]): { poly: V1Point[]; max: number } {
  const q = p.map(v => [v[0], v[1]] as V1Point);
  let max = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length], dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
    if (dx > 0.05 && dx < 1 && dy > dx) { max = Math.max(max, dx); b[0] = a[0]; }
    else if (dy > 0.05 && dy < 1 && dx > dy) { max = Math.max(max, dy); b[1] = a[1]; }
  }
  return { poly: q, max };
}

/** Rozkład wielokąta ortogonalnego na prostokąty: zachłannie najdłuższy możliwy prostokąt (ściana „biegnie”). */
export function decompose(poly: V1Point[]): Rect[] {
  const xs = [...new Set(poly.map(p => r1(p[0])))].sort((a, b) => a - b);
  const ys = [...new Set(poly.map(p => r1(p[1])))].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  const cell: boolean[][] = [];
  for (let i = 0; i < nx; i++) {
    cell.push([]);
    for (let j = 0; j < ny; j++) cell[i].push(pointInPolygon((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, poly));
  }
  const out: Rect[] = [];
  for (let guard = 0; guard < nx * ny; guard++) {
    let best: { i0: number; i1: number; j0: number; j1: number; long: number; area: number } | null = null;
    for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) {
      if (!cell[i0][j0]) continue;
      for (let i1 = i0; i1 < nx && cell[i1][j0]; i1++) {
        for (let j1 = j0; j1 < ny; j1++) {
          let ok = true;
          for (let i = i0; i <= i1 && ok; i++) if (!cell[i][j1]) ok = false;
          if (!ok) break;
          const w = xs[i1 + 1] - xs[i0], h = ys[j1 + 1] - ys[j0], long = Math.max(w, h), area = w * h;
          if (!best || long > best.long + 1e-6 || (Math.abs(long - best.long) < 1e-6 && area > best.area)) best = { i0, i1, j0, j1, long, area };
        }
      }
    }
    if (!best) break;
    for (let i = best.i0; i <= best.i1; i++) for (let j = best.j0; j <= best.j1; j++) cell[i][j] = false;
    out.push([xs[best.i0], ys[best.j0], xs[best.i1 + 1], ys[best.j1 + 1]]);
  }
  return out;
}

function rectToSegment(r: Rect) {
  const w = r[2] - r[0], h = r[3] - r[1];
  return w >= h
    ? { axis: 'x' as const, line: r1((r[1] + r[3]) / 2), thickness: r1(h), lo: r[0], hi: r[2] }
    : { axis: 'y' as const, line: r1((r[0] + r[2]) / 2), thickness: r1(w), lo: r[1], hi: r[3] };
}

function claimFor(p: Provenance): Partial<Claim> {
  return { ...(p.source_id ? { source_id: p.source_id } : {}) };
}

/** Parametr z ewentualną wartością projektową pod spodem (stos: projekt → pomiar). */
function stacked(value: number, status: Status, prov: Provenance, projectValue: number | undefined, datum?: Param['datum']): Param {
  if (projectValue === undefined || Math.abs(projectValue - value) < 0.05) return param(value, status, claimFor(prov), datum);
  return {
    value, status, ...(datum ? { datum } : {}),
    claims: [{ value: projectValue, status: 'project' }, { value, status, ...claimFor(prov) }],
  };
}

export function migrate(v1: V1Doc): { doc: Doc; report: MigrationReport } {
  const report: MigrationReport = { segments: 0, straightened: [], frozen: [], unhosted: [], looseHosts: [], boundEdges: 0, totalEdges: 0 };
  const walls: Wall[] = [], frozen: FrozenWall[] = [];
  const segInfo = new Map<string, { lo: number; hi: number }>();

  for (let w of v1.walls) {
    const base = { group: w.id, kind: w.kind, level: w.level, z_bottom_mm: w.z_bottom_mm, z_top_mm: w.z_top_mm, provenance: w.provenance };
    if (!isOrthogonal(w.footprint_mm)) {
      const fixed = straighten(w.footprint_mm);
      if (isOrthogonal(fixed.poly)) {
        report.straightened.push({ id: w.id, max_mm: r1(fixed.max) });
        w = { ...w, footprint_mm: fixed.poly };
      }
    }
    if (!isOrthogonal(w.footprint_mm)) {
      frozen.push({ id: w.id, ...base, footprint_mm: w.footprint_mm.map(p => [r1(p[0]), r1(p[1])] as [number, number]), reason: 'Obrys nieortogonalny – edycja wierzchołków, bez parametrów' });
      report.frozen.push({ id: w.id, reason: 'nieortogonalny' });
      continue;
    }
    const rects = decompose(w.footprint_mm);
    const covered = rects.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
    if (Math.abs(covered - polyArea(w.footprint_mm)) > 5) {
      frozen.push({ id: w.id, ...base, footprint_mm: w.footprint_mm, reason: 'Rozkład na odcinki nie pokrywa obrysu' });
      report.frozen.push({ id: w.id, reason: 'rozkład niepełny' });
      continue;
    }
    const projectSegs = w.project_footprint_mm && isOrthogonal(w.project_footprint_mm) ? decompose(w.project_footprint_mm).map(rectToSegment) : [];
    rects.forEach((r, k) => {
      const s = rectToSegment(r), id = rects.length === 1 ? w.id : `${w.id}.${k + 1}`;
      const match = projectSegs.filter(p => p.axis === s.axis && Math.abs(p.hi - p.lo - (s.hi - s.lo)) < 200)
        .sort((a, b) => Math.abs(a.line - s.line) - Math.abs(b.line - s.line))[0];
      walls.push({
        id, ...base, axis: s.axis,
        line: stacked(s.line, w.provenance.status, w.provenance, match?.line, 'centerline'),
        thickness: stacked(s.thickness, w.provenance.status, w.provenance, match?.thickness, 'core'),
        start: { at: r1(s.lo) }, end: { at: r1(s.hi) },
      });
      segInfo.set(id, { lo: s.lo, hi: s.hi });
      report.segments++;
    });
  }

  // połączenia: koniec odcinka leżący na licu odcinka prostopadłego → przypięcie (koniec podąża za licem)
  for (const s of walls) {
    for (const which of ['start', 'end'] as const) {
      const e = (s[which] as { at: number }).at, outward = which === 'start' ? 1 : -1;
      const s0 = s.line.value - s.thickness.value / 2, s1 = s.line.value + s.thickness.value / 2;
      for (const t of walls) {
        if (t === s || t.axis === s.axis) continue;
        const side = outward as -1 | 1;                // lico T zwrócone w stronę ciała S
        const f = t.line.value + side * t.thickness.value / 2;
        const tr = segInfo.get(t.id)!;
        if (Math.abs(f - e) < TOL && Math.min(s1, tr.hi) - Math.max(s0, tr.lo) > -TOL) {
          (s as { [k: string]: unknown })[which] = { attach: { wall: t.id, side } } satisfies WallEnd;
          break;
        }
      }
    }
  }

  const docWalls = { walls } as unknown as Doc;
  const openings: Opening[] = [];
  for (const o of v1.openings) {
    const [[x0, y0], [x1, y1]] = o.rect_mm, axis = x1 - x0 >= y1 - y0 ? 'x' : 'y';
    const c0 = axis === 'x' ? y0 : x0, c1 = axis === 'x' ? y1 : x1, a0 = axis === 'x' ? x0 : y0, a1 = axis === 'x' ? x1 : y1;
    let best: { w: Wall; d: number } | null = null;
    for (const w of walls) {
      if (w.axis !== axis) continue;
      const f0 = w.line.value - w.thickness.value / 2, f1 = w.line.value + w.thickness.value / 2;
      if (Math.min(f1, c1) - Math.max(f0, c0) < Math.min(c1 - c0, f1 - f0) * 0.5) continue; // ta sama ściana w przekroju
      const r = wallRect(docWalls, w), lo = axis === 'x' ? r[0] : r[1], hi = axis === 'x' ? r[2] : r[3];
      const d = Math.max(0, lo - a1, a0 - hi);
      if (!best || d < best.d) best = { w, d };
    }
    let loose = false;
    if (!best || best.d > 50) {
      // brak ściany w tej samej osi: najbliższy stykający się odcinek, otwór zachowuje własną oś i przekrój
      for (const w of walls) {
        const r = wallRect(docWalls, w);
        const d = Math.max(0, r[0] - x1, x0 - r[2], r[1] - y1, y0 - r[3]);
        if (!best || d < best.d) best = { w, d };
      }
      loose = true;
    }
    if (!best || best.d > 50) { report.unhosted.push(o.id); continue; }
    if (loose) report.looseHosts.push(o.id);
    const pr = o.project_rect_mm, pa = pr ? (axis === 'x' ? pr[0][0] : pr[0][1]) : undefined;
    openings.push({
      id: o.id, type: o.type, level: o.level, host: best.w.id,
      along: stacked(r1(a0), o.provenance.status, o.provenance, pa, 'world'),
      width: param(r1(a1 - a0), o.provenance.status === 'measured' ? 'measured' : 'project', claimFor(o.provenance)),
      sill: param(o.sill_mm, o.height_status ?? 'derived', {}, 'floor'),
      head: param(o.top_mm, o.height_status ?? 'derived', {}, 'floor'),
      ...(loose ? { axis, cross_mm: [r1(c0), r1(c1)] as [number, number] } : {}),
      ...(o.label ? { label: o.label } : {}),
      rooms: o.rooms.filter((n): n is number => typeof n === 'number'),
      provenance: o.provenance,
    });
  }

  const rooms: Room[] = v1.rooms.map(r => {
    const v = r.polygon_mm.map(p => [r1(p[0]), r1(p[1])] as Pt);
    const edges = v.map((a, i) => {
      const b = v[(i + 1) % v.length], axis: 'x' | 'y' = Math.abs(a[0] - b[0]) < 0.05 ? 'x' : 'y';
      const c = axis === 'x' ? a[0] : a[1], lo = Math.min(axis === 'x' ? a[1] : a[0], axis === 'x' ? b[1] : b[0]), hi = Math.max(axis === 'x' ? a[1] : a[0], axis === 'x' ? b[1] : b[0]);
      let bind: Room['edges'][number]['bind'], overlap = 1;
      for (const w of walls) {
        if (w.axis === axis) continue; // krawędź x = c leży na licu ściany o osi 'y'
        for (const side of [-1, 1] as const) {
          if (Math.abs(w.line.value + side * w.thickness.value / 2 - c) > TOL) continue;
          const wr = wallRect(docWalls, w), wlo = axis === 'x' ? wr[1] : wr[0], whi = axis === 'x' ? wr[3] : wr[2];
          const ov = Math.min(hi, whi) - Math.max(lo, wlo);
          if (ov > overlap) { overlap = ov; bind = { wall: w.id, side }; }
        }
      }
      report.totalEdges++;
      if (bind) report.boundEdges++;
      return { axis, c, ...(bind ? { bind } : {}) };
    });
    return {
      id: r.id, number: r.number, name: r.name, level: r.level, edges, vertices_mm: v,
      ...(r.reported_area_m2 != null ? { reported_area_m2: r.reported_area_m2 } : {}),
      ...(r.clear_height_mm != null ? { clear_height_mm: r.clear_height_mm } : {}),
      provenance: r.provenance,
    };
  });

  const doc: Doc = {
    schema: 'myhouse.document/2',
    project: { id: v1.project.id, name: v1.project.name, units: 'mm' },
    levels: v1.levels, walls, frozen_walls: frozen, openings, rooms,
    issues: v1.issues.map(i => Object.fromEntries(Object.entries(i).filter(([, x]) => x != null)) as Doc['issues'][number]),
    workspaces: [{ id: 'main', name: v1.project.name }], items: [], specs: [],
  };
  return { doc, report };
}
