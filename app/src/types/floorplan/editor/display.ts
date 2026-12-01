// PlanSolution → display list (E15-F01-S01, E15-F03-S05): rooms, walls (hatched by kind), openings with door
// swings and window lines, room tags reading element values (number, name, area with provenance glyph), stored
// annotations, the ghost of the level below, the underlay and survey overlays. Pick ids are URNs.
// Hover / selection / snaps / previews live in the overlay list (overlay.ts) so this list only rebuilds on change.
import type { PlanSolution, Status } from '../../../kernel/api';
import type { DItem, DisplayList, Layer, Pt } from '../../../sdk/ui';
import { add, centroid, dist, mul, polygonArea, STATUS_GLYPH } from '../../../sdk/ui';
import { STATUS_COLOR, fmtNum } from '../../../sdk';
import type { StoredAnnotation } from './fromLegacy';
import { faceLine, faceOffset, frame, openingSpan } from './plan';

export const PLAN_BG = '#FBFCFC';
const WALL_FILL: Record<string, string> = { exterior: '#2F3A3F', structural: '#3A474C', partition: '#6D7A7F', column: '#2F3A3F' };
const ROOM_FILL = '#F3EFE6', ROOM_STROKE = '#D8CFBD';

export interface PlanDisplayOptions {
  urn(id: string): string;
  locale: 'pl' | 'en';
  ghost?: PlanSolution | null;
  underlay?: DItem[];
  underlayOpacity?: number;
  measurements?: DItem[];
  /** Stored driving dimensions (pickable). */
  dimensions?: DrivingDimView[];
  annotations?: StoredAnnotation[];
  /** Area before the running preview, to show the change (+0,25) in the room tags. */
  areaBefore?: Map<string, number>;
  /** Element ids hidden from the static layer (being previewed in the overlay). */
  hide?: ReadonlySet<string>;
}

export function buildPlanDisplay(sol: PlanSolution, o: PlanDisplayOptions): DisplayList {
  const layers: Layer[] = [];
  const hide = o.hide ?? new Set<string>();
  if (o.underlay?.length) layers.push({ id: 'underlay', items: o.underlay, opacity: o.underlayOpacity ?? 0.4, pickable: false });
  if (o.ghost) layers.push({ id: 'ghost', opacity: 0.15, pickable: false, items: wallItems(o.ghost, () => undefined, new Set()) });

  const rooms: DItem[] = sol.rooms.filter(r => !hide.has(r.id)).map(r => ({ k: 'path', id: o.urn(r.id), pts: r.polygon, closed: true, style: { fill: ROOM_FILL, stroke: ROOM_STROKE, width: 1 } }));
  layers.push({ id: 'rooms', items: rooms });
  layers.push({ id: 'walls', items: wallItems(sol, o.urn, hide) });
  layers.push({ id: 'openings', items: openingItems(sol, o.urn, hide) });
  layers.push({ id: 'tags', items: roomTags(sol, o), pickable: false });
  const ann = annotationItems(o.annotations ?? [], o);
  if (ann.length) layers.push({ id: 'annotations', items: ann });
  if (o.dimensions?.length) layers.push({ id: 'dimensions', items: drivingDimItems(sol, o.dimensions, o.urn, o.locale) });
  if (o.measurements?.length) layers.push({ id: 'measurements', items: o.measurements });
  return { layers };
}

function wallItems(sol: PlanSolution, urn: (id: string) => string | undefined, hide: ReadonlySet<string>): DItem[] {
  const out: DItem[] = [];
  for (const w of sol.walls) {
    if (hide.has(w.id)) continue;
    const fill = WALL_FILL[w.kind] ?? WALL_FILL.structural;
    out.push({ k: 'path', id: urn(w.id), pts: w.outline, closed: true, style: { fill, stroke: w.status === 'measured' ? STATUS_COLOR.measured : fill, width: w.status === 'measured' ? 1.5 : 0.5, ...(w.kind !== 'partition' ? { hatch: { kind: 'diagonal', color: 'rgba(255,255,255,0.22)', spacing: 6 } } : {}) } });
  }
  for (const f of sol.frozen) {
    if (hide.has(f.id)) continue;
    out.push({ k: 'path', id: urn(f.id), pts: f.footprint, closed: true, style: { fill: '#8A949A', stroke: '#4B5563', width: 1, dash: [4, 3], hatch: { kind: 'cross', color: 'rgba(255,255,255,0.35)', spacing: 6 } } });
  }
  return out;
}

function openingItems(sol: PlanSolution, urn: (id: string) => string, hide: ReadonlySet<string>): DItem[] {
  const out: DItem[] = [];
  for (const op of sol.openings) {
    if (hide.has(op.id)) continue;
    const id = urn(op.id);
    out.push({ k: 'path', id, pts: op.gap, closed: true, style: { fill: PLAN_BG, stroke: '#4B5563', width: 0.75 } });
    const span = openingSpan(sol, op);
    if (!span) continue;
    const f = frame(span.host);
    const offP = (p: Pt, side: -1 | 1) => add(p, mul(f.n, faceOffset(span.host, side)));
    if (op.kind === 'window') {
      for (const k of [-0.15, 0, 0.15]) {
        const t = span.host.thickness.v * k;
        out.push({ k: 'path', id, pts: [add(span.s, mul(f.n, t)), add(span.e, mul(f.n, t))], style: { stroke: '#1F2937', width: k === 0 ? 1.25 : 0.75 } });
      }
    } else if (op.kind === 'door') {
      // leaf + quarter swing on side +1, hinge at the start (default until swing data is in the solution)
      const hinge = offP(span.s, 1), w = dist(span.s, span.e), leafEnd = add(hinge, mul(f.n, w));
      out.push({ k: 'path', id, pts: [hinge, leafEnd], style: { stroke: '#1F2937', width: 1.25 } });
      const arc: Pt[] = [];
      for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; arc.push(add(hinge, add(mul(f.n, w * Math.cos(a)), mul(f.dir, w * Math.sin(a))))); }
      out.push({ k: 'path', id, pts: arc, style: { stroke: '#6B7280', width: 0.75, dash: [3, 3] } });
    } else if (op.kind === 'passage') {
      out.push({ k: 'path', id, pts: [offP(span.s, 1), offP(span.e, -1)], style: { stroke: '#9CA3AF', width: 0.75, dash: [2, 3] } });
    }
  }
  return out;
}

export const glyphOf = (s: Status) => STATUS_GLYPH[s];

function roomTags(sol: PlanSolution, o: PlanDisplayOptions): DItem[] {
  const out: DItem[] = [];
  for (const r of sol.rooms) {
    const c = centroid(r.polygon), xs = r.polygon.map(p => p[0]), ys = r.polygon.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const sizeMm = Math.max(60, Math.min(w / Math.max(r.name.length * 0.62, 5), h / 4.5, 260));
    const prev = o.areaBefore?.get(r.id), diff = prev !== undefined ? r.area_m2.v - prev : 0;
    const area = fmtNum(r.area_m2.v, o.locale, 2) + ' m²' + (Math.abs(diff) > 0.0005 ? ` (${diff > 0 ? '+' : ''}${fmtNum(diff, o.locale, 2)})` : '');
    out.push({ k: 'text', at: [c[0], c[1] - sizeMm * 0.75], text: `${r.id} · ${r.name}`, size: 12, sizeMm, weight: 600, color: '#3F4D53', halo: ROOM_FILL });
    out.push({ k: 'text', at: [c[0], c[1] + sizeMm * 0.55], text: `${glyphOf(r.area_m2.status)} ${area}`, size: 11, sizeMm: sizeMm * 0.85, color: Math.abs(diff) > 0.0005 ? '#B3261E' : '#5B6B71', weight: Math.abs(diff) > 0.0005 ? 700 : 400, halo: ROOM_FILL });
  }
  return out;
}

function annotationItems(list: StoredAnnotation[], o: PlanDisplayOptions): DItem[] {
  const out: DItem[] = [];
  for (const a of list) {
    const id = o.urn('ann:' + a.id);
    if (a.kind === 'text') out.push({ k: 'text', id, at: a.at, text: a.text ?? '', size: 12, sizeMm: 120, anchor: 'start', color: '#111827', halo: PLAN_BG });
    else if (a.kind === 'dimension' && a.to) out.push({ k: 'dim', id, a: a.at, b: a.to, offset: 0, text: fmtNum(dist(a.at, a.to), o.locale) });
    else if (a.kind === 'leader' && a.to) { out.push({ k: 'path', id, pts: [a.at, a.to], style: { stroke: '#111827', width: 1 } }); if (a.text) out.push({ k: 'text', id, at: a.to, text: a.text, size: 12, anchor: 'start', halo: PLAN_BG }); }
  }
  return out;
}

/** Signed polygon area helper re-exported for room previews. */
export const areaM2 = (p: Pt[]) => Math.abs(polygonArea(p)) / 1e6;

/** Stored driving dimensions (walls.yaml `dimensions`) drawn between their faces; pick id 'ddim:<id>' → click to edit. */
export interface DrivingDimView { id: string; a: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }; b: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }; axis: 'x' | 'y'; target: { value: number; status: string }; drives?: string }
export function dimensionGeometry(sol: PlanSolution, d: Pick<DrivingDimView, 'a' | 'b' | 'axis'>): { p: Pt; q: Pt; actual: number } | null {
  const wa = sol.walls.find(w => w.id === d.a.wall), wb = sol.walls.find(w => w.id === d.b.wall);
  if (!wa || !wb) return null;
  const [a0, a1] = faceLine(wa, d.a.side, d.a.face), [b0, b1] = faceLine(wb, d.b.side, d.b.face);
  const k = d.axis === 'x' ? 0 : 1, o = 1 - k;
  // place the dimension where both faces overlap across the measured axis
  const lo = Math.max(Math.min(a0[o], a1[o]), Math.min(b0[o], b1[o])), hi = Math.min(Math.max(a0[o], a1[o]), Math.max(b0[o], b1[o]));
  const m = lo <= hi ? (lo + hi) / 2 : (a0[o] + a1[o] + b0[o] + b1[o]) / 4;
  const p: Pt = k === 0 ? [(a0[0] + a1[0]) / 2, m] : [m, (a0[1] + a1[1]) / 2];
  const q: Pt = k === 0 ? [(b0[0] + b1[0]) / 2, m] : [m, (b0[1] + b1[1]) / 2];
  return { p, q, actual: Math.abs(q[k] - p[k]) };
}
export function drivingDimItems(sol: PlanSolution, dims: DrivingDimView[], urn: (id: string) => string, locale: 'pl' | 'en'): DItem[] {
  const out: DItem[] = [];
  for (const d of dims) {
    const g = dimensionGeometry(sol, d);
    if (!g) continue;
    const res = sol.dimensions.find(x => x.id === d.id), off = Math.abs(res?.residual_mm ?? g.actual - d.target.value) > 0.5;
    out.push({ k: 'dim', id: urn('ddim:' + d.id), a: g.p, b: g.q, offset: 0, emphasis: true, color: off ? '#B91C1C' : '#7C3AED',
      text: `${STATUS_GLYPH[(d.target.status as Status) ?? 'assumed'] ?? ''} ${fmtNum(d.target.value, locale)}${off ? ` ≠ ${fmtNum(g.actual, locale)}` : ''}` });
  }
  return out;
}
