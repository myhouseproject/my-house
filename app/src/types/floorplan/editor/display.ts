// PlanSolution → display list (E15-F01-S01, E15-F03-S05): rooms, walls (hatched by kind), openings with door
// swings and window lines, room tags reading element values (number, name, area with provenance glyph), stored
// annotations, the ghost of the level below, the underlay and survey overlays. Pick ids are URNs.
// Hover / selection / snaps / previews live in the overlay list (overlay.ts) so this list only rebuilds on change.
import type { PlanSolution, Status } from '../../../kernel/api';
import type { DItem, DisplayList, Layer, Pt } from '../../../sdk/ui';
import { add, boxInPolygon, dist, LabelSet, mul, poleOfInaccessibility, polygonArea, STATUS_GLYPH, textWidthPx } from '../../../sdk/ui';
import { STATUS_COLOR, fmtNum } from '../../../sdk';
import type { StoredAnnotation } from './fromLegacy';
import { faceLine, faceOffset, frame, openingSpan } from './plan';
import { doorStrokes, type DoorStroke } from '../doorSymbol';
import { doorOperation } from '../../../kernel/doors';
import { roomCode } from '../../../sdk/roomCode';

export const PLAN_BG = '#FBFCFC';
const WALL_FILL: Record<string, string> = { exterior: '#2F3A3F', structural: '#3A474C', partition: '#6D7A7F', column: '#2F3A3F' };
const ROOM_FILL = '#F3EFE6', ROOM_STROKE = '#D8CFBD';
/** Room separator line: thin, dashed, darker than the room outline so it reads as a boundary, not a wall. */
const SEPARATOR_STROKE = '#7A6E58';

export interface PlanDisplayOptions {
  urn(id: string): string;
  locale: 'pl' | 'en';
  ghost?: PlanSolution | null;
  /** The plot under the walls (./plot.ts), drawn first. */
  plot?: DItem[];
  /** Stairs from the building model (./stairs.ts), over the rooms, not pickable. */
  stairs?: DItem[];
  underlay?: DItem[];
  underlayOpacity?: number;
  measurements?: DItem[];
  /** Stored driving dimensions (pickable). */
  dimensions?: DrivingDimView[];
  annotations?: StoredAnnotation[];
  /** Room separators (dashed lines that divide a room without a wall; pickable). */
  separators?: { id: string; a: Pt; b: Pt }[];
  /** Area before the running preview, to show the change (+0,25) in the room tags. */
  areaBefore?: Map<string, number>;
  /** Current zoom (px per mm) – labels are sized and decluttered for it. */
  k?: number;
  /** Stage slicer: walls and openings outside the chosen construction stage – drawn faded, not pickable. */
  outOfStage?: ReadonlySet<string>;
  /** Element ids hidden from the static layer (being previewed in the overlay). */
  hide?: ReadonlySet<string>;
  /** R2 Wysokości view: room fill by clear height (falls back to the plain room fill). */
  roomFill?(id: string): string | undefined;
  /** R2 heights: values and Δ badges near the tags (not pickable). A function receives the label set of the room
   *  tags (and door swings) so the values are placed where they collide with nothing (ux-v2 S3, finding M3). */
  heights?: DItem[] | ((placed: LabelSet) => DItem[]);
}

export function buildPlanDisplay(sol: PlanSolution, o: PlanDisplayOptions): DisplayList {
  const layers: Layer[] = [];
  const out = o.outOfStage;
  const hide = out?.size ? new Set([...(o.hide ?? []), ...out]) : o.hide ?? new Set<string>();
  if (o.plot?.length) layers.push({ id: 'plot', items: o.plot, opacity: 0.9, pickable: false });
  if (o.underlay?.length) layers.push({ id: 'underlay', items: o.underlay, opacity: o.underlayOpacity ?? 0.4, pickable: false });
  if (o.ghost) layers.push({ id: 'ghost', opacity: 0.15, pickable: false, items: wallItems(o.ghost, () => undefined, new Set()) });

  const rooms: DItem[] = sol.rooms.filter(r => !hide.has(r.id)).map(r => ({ k: 'path', id: o.urn(r.id), pts: r.polygon, closed: true, style: { fill: o.roomFill?.(r.id) ?? ROOM_FILL, stroke: ROOM_STROKE, width: 1 } }));
  layers.push({ id: 'rooms', items: rooms });
  if (o.stairs?.length) layers.push({ id: 'stairs', items: o.stairs, pickable: false });
  if (out?.size) {
    const notOut = new Set([...sol.walls, ...sol.openings, ...sol.frozen].map(e => e.id).filter(id => !out.has(id) || o.hide?.has(id)));
    layers.push({ id: 'out-of-stage', opacity: 0.2, pickable: false, items: [...wallItems(sol, () => undefined, notOut), ...openingItems(sol, () => '', notOut)] });
  }
  layers.push({ id: 'walls', items: wallItems(sol, o.urn, hide) });
  layers.push({ id: 'openings', items: openingItems(sol, o.urn, hide) });
  const seps = (o.separators ?? []).filter(s => !hide.has(s.id));
  if (seps.length) layers.push({ id: 'separators', items: seps.map(s => ({ k: 'path', id: o.urn(s.id), pts: [s.a, s.b], style: { stroke: SEPARATOR_STROKE, width: 1.5, dash: [8, 4] } })) });
  // one label set for the whole plan: door swings are obstacles, room tags avoid them, height values avoid both
  const placed = new LabelSet();
  for (const b of swingBoxes(sol, hide)) placed.add(b);
  layers.push({ id: 'tags', items: roomTags(sol, o, placed), pickable: false });
  const hs = typeof o.heights === 'function' ? o.heights(placed) : o.heights;
  if (hs?.length) layers.push({ id: 'heights', items: hs, pickable: false });
  const ann = annotationItems(o.annotations ?? [], o, sol);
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
      // acceptance-5 C: leaf AND swing arc (hinged), sliding and garage symbols – one definition (doorSymbol.ts)
      for (const st of doorSymbolOf(sol, op)) out.push({ k: 'path', id, pts: st.pts, style: DOOR_STYLE[st.pen] });
    } else if (op.kind === 'passage') {
      out.push({ k: 'path', id, pts: [offP(span.s, 1), offP(span.e, -1)], style: { stroke: '#9CA3AF', width: 0.75, dash: [2, 3] } });
    }
  }
  return out;
}

/** Door leaf and swing arc (world mm): the leaf opens to `side` (default +1); swing 'L' = hinge at the start of the
 *  gap, 'R' = at its end, 'none' = no arc. */
const DOOR_STYLE: Record<DoorStroke['pen'], { stroke: string; width: number; dash?: number[] }> = {
  leaf: { stroke: '#1F2937', width: 1.5 }, arc: { stroke: '#374151', width: 0.9 }, hidden: { stroke: '#374151', width: 0.9, dash: [6, 4] },
};

/** Strokes of a door symbol (world mm) from the opening's swing / side – the one definition (doorSymbol.ts). */
export function doorSymbolOf(sol: PlanSolution, op: PlanSolution['openings'][number]): DoorStroke[] {
  const span = openingSpan(sol, op);
  if (!span || op.kind !== 'door') return [];
  const f = frame(span.host);
  const names = op.rooms.map(r => sol.rooms.find(x => x.id === r)?.name);
  return doorStrokes({ s: span.s, e: span.e, dir: f.dir, n: f.n, faceOff: sd => faceOffset(span.host, sd), height: op.head.v - op.sill.v }, { swing: op.swing, side: op.side }, doorOperation({ swing: op.swing, width: dist(span.s, span.e) }, names));
}

/** Door leaf and swing arc (world mm): the leaf opens to `side` (default +1); swing 'L' = hinge at the start of the
 *  gap, 'R' = at its end, 'none' = no arc (sliding / garage door: its symbol stays in the wall face). */
export function doorSwing(sol: PlanSolution, op: PlanSolution['openings'][number]): { hinge: Pt; leafEnd: Pt; arc: Pt[] | null } | null {
  const strokes = doorSymbolOf(sol, op);
  if (!strokes.length) return null;
  // sliding / garage: the leaf in the wall face only (the dashed open panel is no label obstacle)
  const leaf = strokes[0].pts, arc = op.swing === 'none' ? undefined : strokes.find(x => x.pen === 'arc');
  return { hinge: leaf[0], leafEnd: leaf[1], arc: (arc?.pts ?? null) as Pt[] | null };
}

/** Bounding boxes of the door swings (label obstacles, finding M3: a room tag never sits on a door leaf). */
export function swingBoxes(sol: PlanSolution, hide: ReadonlySet<string> = new Set()): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const op of sol.openings) {
    if (op.kind !== 'door' || hide.has(op.id)) continue;
    const d = doorSwing(sol, op);
    if (!d) continue;
    const pts = [d.hinge, d.leafEnd, ...(d.arc ?? [])], xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    out.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return out;
}

export const glyphOf = (s: Status) => STATUS_GLYPH[s];

const poleCache = new WeakMap<object, { pt: Pt; dist: number }>();
const poleOf = (poly: Pt[]) => { let c = poleCache.get(poly); if (!c) { c = poleOfInaccessibility(poly); poleCache.set(poly, c); } return c; };

/** Room tags with decluttering (E15-F03-S05 polish): placed at the pole of inaccessibility, sized in screen px for the
 *  current zoom `k` (px/mm), and degraded per room until they fit inside the polygon without colliding:
 *  'R07 · Łazienka' + area → 'R07' + area → 'R07' → hidden. */
export function roomTags(sol: PlanSolution, o: Pick<PlanDisplayOptions, 'locale' | 'areaBefore' | 'k'>, placed = new LabelSet()): DItem[] {
  const out: DItem[] = [], k = o.k ?? 0.1;
  const p1 = Math.max(11, Math.min(15, 9 + k * 40)), p2 = Math.round(p1 * 0.82 * 10) / 10, lh1 = p1 * 1.25, lh2 = p2 * 1.25;
  const rooms = [...sol.rooms].sort((a, b) => b.area_m2.v - a.area_m2.v);
  for (const r of rooms) {
    if (r.polygon.length < 3) continue;
    const { pt: c } = poleOf(r.polygon);
    const prev = o.areaBefore?.get(r.id), diff = prev !== undefined ? r.area_m2.v - prev : 0, changed = Math.abs(diff) > 0.0005;
    const area = `${glyphOf(r.area_m2.status)} ${fmtNum(r.area_m2.v, o.locale, 2)} m²` + (changed ? ` (${diff > 0 ? '+' : ''}${fmtNum(diff, o.locale, 2)})` : '');
    // small rooms keep the name (not only the number) as long as it fits: number · name, name, number
    // round 7: the tag follows the room NUMBER the user set (7 → R07), not the internal id the room was created with
    const no = roomCode(r) ?? r.id;
    // round 9: long names ("Hol wejściowy", "Pokój dziecięcy") fell back to the bare number in small rooms – try the
    // name on two lines and in a smaller size before giving it up
    const words = r.name?.split(/\s+/) ?? [], half = Math.ceil(words.length / 2);
    const wrap = words.length > 1 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] as const : null;
    type V = { l1: string; l2: string | null; name2?: boolean; s?: number };
    const variants: V[] = r.name ? [
      { l1: `${no} · ${r.name}`, l2: area }, { l1: r.name, l2: area }, { l1: r.name, l2: null },
      ...(wrap ? [{ l1: wrap[0], l2: wrap[1], name2: true }] : []),
      { l1: r.name, l2: null, s: 0.8 }, ...(wrap ? [{ l1: wrap[0], l2: wrap[1], name2: true, s: 0.8 }] : []),
      { l1: no, l2: area }, { l1: no, l2: null },
    ] : [{ l1: no, l2: area }, { l1: no, l2: null }];
    // M3: the full tag at the pole, else moved off a door swing / another label (up, down, left, right), and only
    // then shortened
    tag: for (const { l1, l2, name2, s: sc = 1 } of variants) {
      const q1 = p1 * sc, q2 = name2 ? q1 : p2 * sc, m1 = lh1 * sc, m2 = name2 ? m1 : lh2 * sc;
      const wPx = Math.max(textWidthPx(l1, q1, 600), l2 ? textWidthPx(l2, q2, name2 ? 600 : 400) : 0) + 6, hPx = m1 + (l2 ? m2 : 0) + 2;
      const w = wPx / k, h = hPx / k;
      for (const [dx, dy] of [[0, 0], [0, -h], [0, h], [-w / 2, 0], [w / 2, 0]]) {
        const x = c[0] + dx, y = c[1] + dy;
        const box: [number, number, number, number] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        if (!boxInPolygon(box, r.polygon) || !placed.fits(box)) continue;
        placed.add(box);
        const top = y - h / 2 + (1 / k);
        out.push({ k: 'text', at: [x, top + m1 / 2 / k], text: l1, size: q1, weight: 600, color: '#3F4D53', halo: ROOM_FILL });
        if (l2) out.push({ k: 'text', at: [x, top + (m1 + m2 / 2) / k], text: l2, size: q2, ...(name2 ? { weight: 600, color: '#3F4D53' } : { color: changed ? '#B3261E' : '#5B6B71', weight: changed ? 700 : 400 }), halo: ROOM_FILL });
        break tag;
      }
    }
  }
  return out;
}

/** R1 C-03: a stored point bound to a wall face moves perpendicular onto the face's current line (keeps its position along). */
export function followFace(sol: PlanSolution, p: Pt, ref: { wall: string; side: -1 | 1; face?: 'core' | 'finish' | 'axis' } | undefined): Pt {
  const w = ref && sol.walls.find(x => x.id === ref.wall);
  if (!w) return p;
  const [f0, f1] = faceLine(w, ref!.side, ref!.face ?? 'core');
  const d = [f1[0] - f0[0], f1[1] - f0[1]], L2 = d[0] * d[0] + d[1] * d[1];
  if (!L2) return p;
  const t = ((p[0] - f0[0]) * d[0] + (p[1] - f0[1]) * d[1]) / L2;
  return [f0[0] + d[0] * t, f0[1] + d[1] * t];
}

function annotationItems(list: StoredAnnotation[], o: PlanDisplayOptions, sol?: PlanSolution): DItem[] {
  const out: DItem[] = [];
  for (const a0 of list) {
    const a = a0.kind === 'dimension' && sol && (a0.a || a0.b) ? { ...a0, at: followFace(sol, a0.at, a0.a), ...(a0.to ? { to: followFace(sol, a0.to, a0.b) } : {}) } : a0;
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

/** Plain-words door list for assistive tech and tests (acceptance-5 C): "D1 hinged, hinge left, opens into R01" –
 *  the same symbol the drawing shows; "opens outwards" when the leaf leaves every room. */
export function doorFacts(sol: PlanSolution): string[] {
  const out: string[] = [];
  for (const op of sol.openings) {
    if (op.kind !== 'door') continue;
    const st = doorSymbolOf(sol, op);
    if (!st.length) continue;
    const kind = op.swing === 'none' ? (st.some(x => x.pen === 'hidden') ? 'garage' : 'sliding') : 'hinged';
    const leaf = st[0].pts, tip: Pt = kind === 'hinged' ? leaf[1] : st.find(x => x.pen === 'hidden')?.pts[1] ?? leaf[1];
    // a point just inside the leaf tip (back towards the hinge)
    const probe: Pt = [tip[0] + (leaf[0][0] - tip[0]) * 0.1, tip[1] + (leaf[0][1] - tip[1]) * 0.1];
    const room = sol.rooms.find(r => r.polygon.length >= 3 && pip(probe, r.polygon as Pt[]));
    out.push(`${op.id} ${kind}${kind === 'hinged' ? `, hinge ${op.swing === 'R' ? 'right' : 'left'}` : ''}, ${room ? `opens into ${room.id}` : 'opens outwards'}`);
  }
  return out;
}
function pip(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
