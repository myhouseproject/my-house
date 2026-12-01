// Room sheet (E18-F01-S01..S04): one room – outline, walls, openings, net areas, surfaces with named corners,
// finishes, service points, fixtures, owned metadata – plus two Drawing2D views: the dimensioned plan (`view`) and
// the wall unfolding (`unfolding`, cross or strip), both in cm from the finished faces and named corners N1….
import type { OutputDef, Parts, ResolvedInputs } from '../../sdk';
import { elementOf, inputPayloads, readPart, weakest } from '../../sdk';
import { DrawingBuilder, bbox, fmtArea, fmtLen, unfoldRoom, type Drawing, type P, type PlacedSurface } from '../../sdk/drawing';
import type { SurfaceFinish } from '../../contracts/r2';
import { ROOM, type FinishLayoutIn, type Measurements, type PhotoSetIn, type PlacementSetIn, type RoomPart, type RoomSet, type RoomSheet, type ServicePointSetIn, type SheetSurface, type SurfaceSetIn } from './model';

const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
/** Short element id: RoomSet@1.1 `id`, else the URN fragment. */
const idOf = (x: { urn: string; id?: string }) => x.id ?? elementOf(x.urn) ?? x.urn;
const frag = (urn: string) => urn.split('#').pop() ?? urn;
const sameRoom = (a: string, b: string) => frag(a) === frag(b) || a === b;

/** The room of the sheet: the chosen one, else the only room of the input (an element-filtered connection). With
 *  several rooms and no choice there is no room – the editor asks; never silently the first room of the set. */
export function pickRoom(rooms: RoomSet['rooms'], choice: string | null) {
  if (choice) return rooms.find(r => r.urn === choice || idOf(r) === choice || idOf(r) === elementOf(choice));
  return rooms.length === 1 ? rooms[0] : undefined;
}

type Surf = SurfaceSetIn['surfaces'][number];
export const surfLabel = (urn: string) => { const f = frag(urn); const i = f.indexOf('.'); return i < 0 ? f : f.slice(i + 1); };
const wallNo = (s: Surf) => Number(/^S(\d+)$/.exec(surfLabel(s.urn))?.[1] ?? NaN);

/** Wall/floor/ceiling surfaces of a room in S1…Sn order. */
export function roomSurfaces(roomUrn: string, inputs: ResolvedInputs) {
  const all = inputPayloads<SurfaceSetIn>(inputs, 'surfaces').flatMap(s => s.surfaces).filter(s => sameRoom(s.room, roomUrn));
  const walls = all.filter(s => s.kind === 'wall' && Number.isFinite(wallNo(s))).sort((a, b) => wallNo(a) - wallNo(b));
  return { walls, floor: all.find(s => s.kind === 'floor'), ceiling: all.find(s => s.kind === 'ceiling'), reveals: all.filter(s => s.kind === 'reveal') };
}

/** Active-option finish per surface fragment. */
export function finishesFor(inputs: ResolvedInputs): Map<string, SurfaceFinish> {
  const out = new Map<string, SurfaceFinish>();
  for (const fl of inputPayloads<FinishLayoutIn>(inputs, 'finishes')) {
    const active = fl.options?.find(o => o.active)?.id ?? fl.options?.[0]?.id ?? 'A';
    for (const f of fl.finishes) if ((f.option ?? 'A') === active) out.set(frag(f.surface), f);
  }
  return out;
}

const n2 = (v: [number, number, number] | undefined): P => { if (!v) return [1, 0]; const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const holesOf = (s: Surf) => s.holes.map((h, i) => ({ outline: h as P[], ...(s.openings?.[i] ? { urn: s.openings[i].urn, label: frag(s.openings[i].urn) } : {}) }));

/** Placed surfaces (plan frames) for the unfolding. */
export function placedSurfaces(roomUrn: string, inputs: ResolvedInputs): { walls: PlacedSurface[]; floor?: PlacedSurface; ceiling?: PlacedSurface } {
  const { walls, floor, ceiling } = roomSurfaces(roomUrn, inputs);
  const fin = finishesFor(inputs);
  const pts = inputPayloads<ServicePointSetIn>(inputs, 'services').flatMap(p => p.points).filter(p => sameRoom(p.room, roomUrn));
  const n = walls.length;
  const W = walls.map((s): PlacedSurface => {
    const o: P = s.frame3d ? [s.frame3d.origin[0], s.frame3d.origin[1]] : [0, 0], U = n2(s.frame3d?.u);
    const w = bbox(s.polygon2d)[2];
    const services = pts.filter(p => (p.surface && frag(p.surface) === frag(s.urn)) || (!p.surface && Math.abs((p.position[0] - o[0]) * -U[1] + (p.position[1] - o[1]) * U[0]) < 150))
      // ServicePointSet points of interiors carry `u_mm` (distance along the surface from its start corner) – preferred over projecting the plan position
      .map(p => ({ urn: p.urn, kind: p.kind, u: typeof p.u_mm === 'number' ? p.u_mm : (p.position[0] - o[0]) * U[0] + (p.position[1] - o[1]) * U[1], v: p.height_mm, ...(p.label ? { label: p.label } : {}) }))
      .filter(p => p.u >= -1 && p.u <= w + 1);
    const k = wallNo(s);
    return { urn: s.urn, label: surfLabel(s.urn), kind: 'wall', outline: s.polygon2d as P[], holes: holesOf(s), corners: [`N${k}`, `N${(k % n) + 1}`], status: s.status, services, origin: o, U, datum: s.datum, ...(fin.get(frag(s.urn)) ? { finish: fin.get(frag(s.urn)) } : {}) };
  });
  const flat = (s: Surf | undefined): PlacedSurface | undefined => s && ({
    urn: s.urn, label: surfLabel(s.urn), kind: s.kind as 'floor' | 'ceiling', outline: s.polygon2d as P[], holes: holesOf(s), status: s.status,
    origin: s.frame3d ? [s.frame3d.origin[0], s.frame3d.origin[1]] : [0, 0], U: n2(s.frame3d?.u), V: n2(s.frame3d?.v), ...(fin.get(frag(s.urn)) ? { finish: fin.get(frag(s.urn)) } : {}),
  });
  return { walls: W, ...(floor ? { floor: flat(floor) } : {}), ...(ceiling ? { ceiling: flat(ceiling) } : {}) };
}

export function roomSheet(part: RoomPart, inputs: ResolvedInputs): RoomSheet {
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(rs => rs.rooms);
  const readings = inputPayloads<Measurements>(inputs, 'measurements').flatMap(m => m.readings.map(r => ({ key: r.key, label: r.label, value_mm: r.value_mm, status: r.status, ...(r.expression ? { expression: r.expression } : {}) })));
  const r = pickRoom(rooms, part.room);
  if (!r) return { room: null, walls: [], openings: [], readings };
  const p = r.polygon, h = r.clearHeight_mm ?? 0;
  const openings = r.openings.map(o => {
    const sill = o.sill_mm ?? 0, height = o.height_mm ?? Math.max(0, (o.head_mm ?? sill) - sill);
    return { urn: o.urn, id: idOf(o), type: o.type, width_mm: o.width_mm, height_mm: height, sill_mm: sill };
  });
  const walls = p.map((a, i) => { const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); return { index: i + 1, from: a, to: b, length_mm: Math.round(len * 10) / 10, gross_m2: round((len * h) / 1e6) }; });
  const gross = (r.perimeter_mm * h) / 1e6, open = openings.reduce((s, o) => s + o.width_mm * o.height_mm, 0) / 1e6;
  const fin = finishesFor(inputs);
  const { walls: ws, floor, ceiling, reveals } = roomSurfaces(r.urn, inputs);
  const n = ws.length;
  const surfaces: SheetSurface[] = [...ws, ...(floor ? [floor] : []), ...(ceiling ? [ceiling] : []), ...reveals].map(s => {
    const b = bbox(s.polygon2d), k = wallNo(s), f = fin.get(frag(s.urn));
    const band = f?.bands.find(x => x.kind !== 'none');
    return {
      urn: s.urn, label: surfLabel(s.urn), kind: s.kind, ...(Number.isFinite(k) && n ? { corners: [`N${k}`, `N${(k % n) + 1}`] as [string, string] } : {}),
      width_mm: round(b[2] - b[0], 1), height_mm: round(b[3] - b[1], 1), gross_m2: round(s.grossArea_m2 ?? ((b[2] - b[0]) * (b[3] - b[1])) / 1e6, 3), net_m2: round(s.netArea_m2, 3),
      openings: (s.openings ?? []).map(o => frag(o.urn)), ...(band ? { finish: `${band.kind}${band.product ? ` ${frag(band.product)}` : ''}${band.joint ? `, fuga ${band.joint.width_mm} mm` : ''}` } : {}), status: s.status,
    };
  });
  const services = inputPayloads<ServicePointSetIn>(inputs, 'services').flatMap(x => x.points).filter(x => sameRoom(x.room, r.urn)).map(x => ({ urn: x.urn, kind: x.kind, ...(x.surface ? { surface: x.surface } : {}), height_mm: x.height_mm, status: x.status }));
  // site photos linked to the room or to one of its elements ('<room>.S2', …) – B-06
  const rf = frag(r.urn);
  const photos = inputPayloads<PhotoSetIn>(inputs, 'photos').flatMap(x => x.photos).filter(p => (p.elements ?? []).some(e => { const f = frag(e); return f === rf || f.startsWith(`${rf}.`); }))
    .map(p => ({ urn: p.urn, blob: p.blob, name: p.name, ...(p.caption ? { caption: p.caption } : {}), ...(p.takenAt ? { takenAt: p.takenAt } : {}), ...(p.status ? { status: p.status } : {}) }));
  const fixtures = inputPayloads<PlacementSetIn>(inputs, 'placements').flatMap(x => x.placements).filter(x => sameRoom(x.room, r.urn)).map(x => ({ urn: x.urn, product: x.product, status: x.status }));
  const status = weakest([r.status, ...readings.map(x => x.status), ...surfaces.map(s => s.status)]);
  const meta = { ...(part.function ? { function: part.function } : {}), ...(part.notes ? { notes: part.notes } : {}), ...(part.requiredFinishes?.length ? { requiredFinishes: part.requiredFinishes } : {}), ...(part.checklist?.length ? { checklist: part.checklist } : {}) };
  return {
    room: { urn: r.urn, id: idOf(r), number: r.number, name: r.name, level: r.level, polygon: p, area_m2: r.area_m2, perimeter_m: round(r.perimeter_mm / 1000), clearHeight_mm: h, grossWall_m2: round(gross), netWall_m2: round(gross - open) },
    walls, openings, readings, ...(status ? { status } : {}),
    ...(surfaces.length ? { surfaces } : {}), ...(services.length ? { services } : {}), ...(fixtures.length ? { fixtures } : {}), ...(photos.length ? { photos } : {}), ...(Object.keys(meta).length ? { meta } : {}),
  };
}

// ---------- drawings ----------
const SERVICE: Record<string, string> = { socket: 'G', switch: 'W', light: 'L', data: 'D', water_cold: 'ZW', water_hot: 'CW', waste: 'K', gas: 'Gaz', heating: 'CO', other: '•' };
interface LevelIn { walls?: { urn: string; kind: string; footprint: P[] }[] }

function emptyDrawing(title: string): Drawing { return { units: 'mm', layers: [], items: [], title }; }

/** Plan of the room (floor-plan orientation), dimensioned in cm from the finished faces with corners N1…. */
export function roomPlan(part: RoomPart, inputs: ResolvedInputs): Drawing {
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(rs => rs.rooms);
  const r = pickRoom(rooms, part.room);
  if (!r) return emptyDrawing('—');
  const unit = part.units ?? 'cm';
  const b = new DrawingBuilder('rp');
  const poly = r.polygon as P[], [x0, y0, x1, y1] = bbox(poly), c: P = [(x0 + x1) / 2, (y0 + y1) / 2];
  // neighbouring walls (cut) from the level geometry, when connected
  const lv = inputPayloads<LevelIn>(inputs, 'level');
  const near = (q: P[]) => { const bb = bbox(q); return bb[2] > x0 - 600 && bb[0] < x1 + 600 && bb[3] > y0 - 600 && bb[1] < y1 + 600; };
  for (const L of lv) for (const w of L.walls ?? []) if (near(w.footprint)) b.polygon('walls', w.footprint, { pen: 'cut', hatch: w.kind === 'partition' ? 'partition' : 'masonry', pick: w.urn, cat: 'structure' });
  b.polygon('room', poly, { pen: lv.length ? 'outline' : 'cut', fill: '#F7F5F0', pick: r.urn, cat: 'structure' });
  const { walls } = placedSurfaces(r.urn, inputs);
  const off = lv.length ? 16 : 9;
  const assumed: NonNullable<Drawing['assumed']> = [];
  if (walls.length) {
    for (const w of walls) {
      const W = bbox(w.outline)[2], A = w.origin, B: P = [A[0] + w.U[0] * W, A[1] + w.U[1] * W];
      const nrm: P = [w.U[1], -w.U[0]];     // left of a→b on the y-down plan (= paper)
      const mid: P = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      const outward = (mid[0] + nrm[0] - c[0]) ** 2 + (mid[1] + nrm[1] - c[1]) ** 2 > (mid[0] - nrm[0] - c[0]) ** 2 + (mid[1] - nrm[1] - c[1]) ** 2 ? 1 : -1;
      const along = [0, ...w.holes.flatMap(h => { const hb = bbox(h.outline); return [hb[0], hb[2]]; }), W].sort((p, q) => p - q);
      const pts = along.map(u => [A[0] + w.U[0] * u, A[1] + w.U[1] * u] as P);
      b.chain('dims', pts, off * outward, unit, (off + 7) * outward);
      for (const h of w.holes) {
        const hb = bbox(h.outline), p0: P = [A[0] + w.U[0] * hb[0], A[1] + w.U[1] * hb[0]], p1: P = [A[0] + w.U[0] * hb[2], A[1] + w.U[1] * hb[2]];
        b.line('openings', p0, p1, 'cut', { cat: 'openings', ...(h.urn ? { pick: h.urn } : {}) });
        const inn: P = [-nrm[0] * outward, -nrm[1] * outward];
        b.text('openings', [(p0[0] + p1[0]) / 2 + inn[0] * 180, (p0[1] + p1[1]) / 2 + inn[1] * 180], `${h.label ?? ''} ${fmtLen(hb[2] - hb[0], unit)}/${fmtLen(hb[3] - hb[1], unit)}${hb[1] > 0.5 ? ` p. ${fmtLen(hb[1], unit)}` : ''}`.trim(), { size: 2, cat: 'openings' });
      }
      // corner name slightly inside the room
      const toC: P = [c[0] - A[0], c[1] - A[1]], l = Math.hypot(toC[0], toC[1]) || 1;
      b.text('corners', [A[0] + (toC[0] / l) * 250, A[1] + (toC[1] / l) * 250], w.corners![0], { size: 3, bold: true });
      b.text('walls', [mid[0] - nrm[0] * outward * 300, mid[1] - nrm[1] * outward * 300], w.label, { size: 2.5, color: '#555' });
      if (w.status === 'assumed' || w.status === 'to_verify') assumed.push({ urn: w.urn, label: `${r.id} ${w.label}: ${'wymiary'}`, status: w.status });
    }
  } else {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], q = poly[(i + 1) % poly.length], nrm: P = [q[1] - a[1], -(q[0] - a[0])], mid: P = [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2];
      const outward = (mid[0] + nrm[0] * 1e-3 - c[0]) ** 2 + (mid[1] + nrm[1] * 1e-3 - c[1]) ** 2 > (mid[0] - c[0]) ** 2 + (mid[1] - c[1]) ** 2 ? 1 : -1;
      b.dim('dims', a, q, off * outward, unit);
      b.text('corners', [a[0] + (c[0] - a[0]) * 0.08, a[1] + (c[1] - a[1]) * 0.08], `N${i + 1}`, { size: 3, bold: true });
    }
  }
  for (const sp of inputPayloads<ServicePointSetIn>(inputs, 'services').flatMap(x => x.points).filter(x => sameRoom(x.room, r.urn))) {
    b.circle('services', sp.position, 1.6, { paper: true, pen: 'outline', fill: '#fff', pick: sp.urn, cat: 'services' });
    b.text('services', sp.position, SERVICE[sp.kind] ?? '•', { size: 1.6, bold: true, cat: 'services' });
  }
  for (const f of inputPayloads<PlacementSetIn>(inputs, 'placements').flatMap(x => x.placements).filter(x => sameRoom(x.room, r.urn))) {
    b.circle('fixtures', [f.transform.x_mm, f.transform.y_mm], 1.2, { paper: true, pen: 'thin', pick: f.urn, cat: 'furniture' });
    b.text('fixtures', [f.transform.x_mm, f.transform.y_mm], `   ${frag(f.product)}`, { size: 1.8, anchor: 'start', cat: 'furniture' });
  }
  b.text('tag', c, `${r.id ?? frag(r.urn)} ${r.name}`, { size: 3.5, bold: true, baseline: 'bottom' });
  b.text('tag', c, `${fmtArea(r.area_m2)} m²${r.clearHeight_mm ? ` · h = ${fmtLen(r.clearHeight_mm, unit)}` : ''}`, { size: 2.5, baseline: 'top' });
  if (r.status === 'assumed' || r.status === 'to_verify') assumed.push({ urn: r.urn, label: `${r.id ?? frag(r.urn)}: ${'obrys pomieszczenia'}`, status: r.status });
  return b.drawing({ title: `${r.id ?? frag(r.urn)} ${r.name} – rzut`, datum: 'lico wykończenia, narożniki N1…', status: r.status, scale: 50, ...(assumed.length ? { assumed } : {}) });
}

/** Wall unfolding (cross or strip). */
export function roomUnfolding(part: RoomPart, inputs: ResolvedInputs): Drawing {
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(rs => rs.rooms);
  const r = pickRoom(rooms, part.room);
  if (!r) return emptyDrawing('—');
  const { walls, floor, ceiling } = placedSurfaces(r.urn, inputs);
  const u = part.unfolding ?? { layout: 'cross' as const, start: 0, direction: 'cw' as const };
  if (!walls.length) {
    const b = new DrawingBuilder('uf');
    b.polygon('room', r.polygon as P[], { pen: 'outline' });
    b.text('note', r.polygon[0] as P, 'Podłącz powierzchnie (Model budynku → Powierzchnie), aby rozwinąć ściany.', { size: 3, anchor: 'start' });
    return b.drawing({ title: `${r.id ?? frag(r.urn)} – rozwinięcie`, status: r.status });
  }
  const d = unfoldRoom({ urn: r.urn, label: r.id ?? frag(r.urn), name: r.name, floor: r.polygon as P[], walls, ...(floor ? { floorSurface: floor } : {}), ...(ceiling ? { ceiling } : {}) },
    { layout: u.layout, start: u.start, direction: u.direction, unit: part.units ?? 'cm', detail: u.layout === 'strip' ? 'room' : 'overview' });
  const st = weakest([r.status, ...walls.map(w => w.status as never)]);
  const assumed = walls.filter(w => w.status === 'assumed' || w.status === 'to_verify').map(w => ({ urn: w.urn, label: `${r.id ?? frag(r.urn)} ${w.label}: wymiary ściany`, status: w.status! }));
  return { ...d, title: `${r.id ?? frag(r.urn)} ${r.name} – rozwinięcie ścian (${u.layout === 'cross' ? 'krzyżowe' : 'pasmowe'})`, datum: 'lico wykończenia, narożniki N1…', ...(st ? { status: st } : {}), scale: 50, ...(assumed.length ? { assumed } : {}) };
}

const deps = ['rooms', 'measurements', 'surfaces', 'finishes', 'services', 'placements', 'photos'];
export const outputs: Record<string, OutputDef> = {
  room: { dependsOn: { parts: [ROOM], inputs: deps }, compute: (_ctx, parts: Parts, inputs) => roomSheet(readPart<RoomPart>(parts, ROOM), inputs) },
  view: { dependsOn: { parts: [ROOM], inputs: ['rooms', 'surfaces', 'services', 'placements', 'level'] }, compute: (_ctx, parts: Parts, inputs) => roomPlan(readPart<RoomPart>(parts, ROOM), inputs) },
  unfolding: { dependsOn: { parts: [ROOM], inputs: ['rooms', 'surfaces', 'finishes', 'services'] }, compute: (_ctx, parts: Parts, inputs) => roomUnfolding(readPart<RoomPart>(parts, ROOM), inputs) },
};
