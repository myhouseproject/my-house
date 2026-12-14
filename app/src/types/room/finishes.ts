// Room finishes (owner priority, R2 addendum): finishes schedule table, floor finishes plan (hatch per kind, laying
// direction, start point, door transitions) and reflected ceiling plan (ceiling zones with heights, coves, lights
// from the electrical plan). Plan orientation (y down) like the floor plan; legend drawn beside the room.
import type { ResolvedInputs } from '../../sdk';
import { inputPayloads, weakest } from '../../sdk';
import { DrawingBuilder, bbox, finishKind, finishLegend, finishSchedule, fmtArea, fmtLen, type Drawing, type FinishBand, type P, type ProductInfo } from '../../sdk/drawing';
import type { SurfaceFinish } from '../../contracts/r2';
import { productsOf } from '../../contracts/r2b';
import { finishesFor, pickRoom, roomSurfaces } from './compute';
import type { RoomPart, RoomSet, ServicePointSetIn, SurfaceSetIn } from './model';
import { roomCode, roomTitle } from '../../sdk/roomCode';

const frag = (u: string) => u.split('#').pop() ?? u;
type Surf = SurfaceSetIn['surfaces'][number];
const unit2 = (v?: [number, number, number]): P => { if (!v) return [1, 0]; const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const toPlan = (s: Surf) => { const o: P = s.frame3d ? [s.frame3d.origin[0], s.frame3d.origin[1]] : [0, 0], U = unit2(s.frame3d?.u), V = unit2(s.frame3d?.v); return (p: P): P => [o[0] + p[0] * U[0] + p[1] * V[0], o[1] + p[0] * U[1] + p[1] * V[1]]; };

function productLookup(inputs: ResolvedInputs): (id: string) => ProductInfo | undefined {
  const m = new Map<string, ProductInfo>();
  for (const x of inputs.products ?? []) for (const p of productsOf(x.payload as never) as unknown as (ProductInfo & { urn: string; id?: string })[]) { m.set(p.urn, p); m.set(frag(p.urn), p); if (p.id) m.set(p.id, p); }
  return id => m.get(id) ?? m.get(frag(id));
}

function legend(b: DrawingBuilder, kinds: string[], at: P, scale: number, title: string) {
  const items = finishLegend(kinds);
  if (!items.length) return;
  const sw = 8 * scale, sh = 4 * scale, step = 5.5 * scale;
  b.text('legend', [at[0], at[1] - 2 * scale], title, { size: 2.5, bold: true, anchor: 'start', baseline: 'bottom', cat: 'annotation' });
  items.forEach((it, i) => {
    const y = at[1] + i * step;
    b.rect('legend', at[0], y, at[0] + sw, y + sh, { pen: 'thin', hatch: it.hatch, cat: 'annotation' });
    b.text('legend', [at[0] + sw + 2 * scale, y + sh / 2], it.label, { size: 2.2, anchor: 'start', cat: 'annotation' });
  });
}

function arrow(b: DrawingBuilder, from: P, dir: P, len: number, label: string) {
  const to: P = [from[0] + dir[0] * len, from[1] + dir[1] * len], n: P = [-dir[1], dir[0]], h = len * 0.12;
  b.line('direction', from, to, 'outline', { cat: 'finishes' });
  b.polyline('direction', [[to[0] - dir[0] * h + n[0] * h * 0.5, to[1] - dir[1] * h + n[1] * h * 0.5], to, [to[0] - dir[0] * h - n[0] * h * 0.5, to[1] - dir[1] * h - n[1] * h * 0.5]], 'outline', { cat: 'finishes' });
  b.text('direction', [(from[0] + to[0]) / 2 + n[0] * h, (from[1] + to[1]) / 2 + n[1] * h], label, { size: 2, cat: 'finishes' });
}

/** Draw one horizontal surface (floor or ceiling) with its bands in plan coordinates; returns the kinds drawn. */
function horizontal(b: DrawingBuilder, s: Surf, f: SurfaceFinish | undefined, poly: P[], product: (id: string) => ProductInfo | undefined, ceiling: boolean, unit: 'cm' | 'mm', clear?: number): string[] {
  const map = toPlan(s), kinds: string[] = [];
  const bands = (f?.bands ?? []) as FinishBand[];
  const whole = bands.filter(x => !x.outline && x.kind !== 'none'), zones = bands.filter(x => x.outline && x.outline.length >= 3);
  const base = whole[0];
  if (base) {
    // boards: hatch lines follow the laying direction in plan
    let hatch = finishKind(base.kind).hatch;
    if (hatch === 'f-boards') { const d = base.direction === 'v' ? unit2(s.frame3d?.v) : unit2(s.frame3d?.u), r = ((base.rotationDeg ?? 0) * Math.PI) / 180; const dy = d[0] * Math.sin(r) + d[1] * Math.cos(r), dx = d[0] * Math.cos(r) - d[1] * Math.sin(r); if (Math.abs(dy) > Math.abs(dx)) hatch = 'f-boards-v'; }
    b.polygon('finish', poly, { pen: null, hatch, pick: s.urn, cat: 'finishes' }); kinds.push(base.kind);
  }
  for (const z of zones) {
    const pts = z.outline!.map(map);
    b.polygon('finish', pts, { pen: z.kind === 'cove' ? 'hidden' : 'thin', hatch: finishKind(z.kind).hatch, pick: s.urn, cat: 'finishes' });
    kinds.push(z.kind);
    const zb = bbox(pts), c: P = [(zb[0] + zb[2]) / 2, (zb[1] + zb[3]) / 2];
    b.text('finish', c, `${z.id} ${finishKind(z.kind).label.pl}${z.height_mm ? ` h=${fmtLen(z.height_mm, unit)}` : ''}`, { size: 2, cat: 'finishes' });
  }
  const c: P = [(bbox(poly)[0] + bbox(poly)[2]) / 2, (bbox(poly)[1] + bbox(poly)[3]) / 2];
  if (base) {
    const p = base.product ? product(base.product) : undefined;
    const colour = base.colour ?? base.color ?? p?.colour;
    b.text('finish', [c[0], c[1] + (bbox(poly)[3] - bbox(poly)[1]) * 0.08], `${finishKind(base.kind).label.pl}${p ? ` – ${p.name}` : base.product ? ` – ${frag(base.product)}` : ''}${colour ? ` (${colour})` : ''}`, { size: 2.2, cat: 'finishes' });
    if (ceiling) b.text('finish', [c[0], c[1] + (bbox(poly)[3] - bbox(poly)[1]) * 0.14], `h = ${fmtLen(base.height_mm ?? clear ?? 0, unit)}`, { size: 2.2, cat: 'finishes' });
    if (!ceiling && (base.kind === 'boards' || base.kind === 'tiles' || base.kind === 'laminate' || base.direction || base.rotationDeg)) {
      // laying direction: boards along `direction` (u/v of the floor frame) rotated by rotationDeg
      const U = unit2(s.frame3d?.u), V = unit2(s.frame3d?.v), d0 = base.direction === 'v' ? V : U, r = ((base.rotationDeg ?? 0) * Math.PI) / 180;
      const dir: P = [d0[0] * Math.cos(r) - d0[1] * Math.sin(r), d0[0] * Math.sin(r) + d0[1] * Math.cos(r)];
      const L = Math.min(bbox(poly)[2] - bbox(poly)[0], bbox(poly)[3] - bbox(poly)[1]) * 0.35;
      arrow(b, [c[0] - dir[0] * L / 2, c[1] - dir[1] * L / 2 - (bbox(poly)[3] - bbox(poly)[1]) * 0.12], dir, L, 'laying direction');
      if (base.origin) { const o = map(base.origin as P); b.circle('start', o, 1.5, { paper: true, pen: 'highlight', fill: '#CDEBD8', cat: 'finishes' }); b.text('start', o, '   start', { size: 2, anchor: 'start', color: '#0B7A3E', cat: 'finishes' }); }
    }
  }
  return kinds;
}

export function floorPlan(part: RoomPart, inputs: ResolvedInputs): Drawing {
  const r = pickRoom(inputPayloads<RoomSet>(inputs, 'rooms').flatMap(x => x.rooms), part.room);
  if (!r) return { units: 'mm', layers: [], items: [], title: '—' };
  const unit = part.units ?? 'cm', scale = 50;
  const b = new DrawingBuilder('fl');
  const { floor, walls } = roomSurfaces(r.urn, inputs);
  const fin = finishesFor(inputs), product = productLookup(inputs);
  const poly = r.polygon as P[];
  const kinds = floor ? horizontal(b, floor, fin.get(frag(floor.urn)), poly, product, false, unit) : [];
  b.polygon('room', poly, { pen: 'cut', pick: r.urn, cat: 'structure' });
  // transitions at doors (thresholds between floor finishes)
  for (const w of walls) {
    const o: P = w.frame3d ? [w.frame3d.origin[0], w.frame3d.origin[1]] : [0, 0], U = unit2(w.frame3d?.u);
    (w.openings ?? []).forEach(op => {
      if (op.y > 1) return;   // windows: no transition
      const a: P = [o[0] + U[0] * op.x, o[1] + U[1] * op.x], q: P = [o[0] + U[0] * (op.x + op.w), o[1] + U[1] * (op.x + op.w)];
      b.line('transitions', a, q, 'highlight', { cat: 'finishes', pick: op.urn });
      b.text('transitions', [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2], `threshold / transition ${frag(op.urn)}`, { size: 1.8, baseline: 'bottom', cat: 'finishes' });
    });
  }
  const fb = bbox(poly);
  b.text('title', [(fb[0] + fb[2]) / 2, fb[1] - 18 * scale], `${roomCode(r) ?? frag(r.urn)} ${r.name} – rzut posadzki`, { size: 3.5, bold: true });
  b.text('tag', [(fb[0] + fb[2]) / 2, (fb[1] + fb[3]) / 2], `${fmtArea(r.area_m2)} m²`, { size: 2.5 });
  legend(b, [...kinds, 'skirting'].filter((k, i, a) => a.indexOf(k) === i && (k !== 'skirting' || (floor && (fin.get(frag(floor.urn))?.bands as FinishBand[] | undefined)?.some(x => x.kind === k)))), [fb[2] + 15 * scale, fb[1] + 6 * scale], scale, 'Finishes legend');
  return b.drawing({ title: `${roomTitle(r) || frag(r.urn)} – floor finishes plan`, datum: 'finished faces', scale, status: r.status });
}

export function ceilingPlan(part: RoomPart, inputs: ResolvedInputs): Drawing {
  const r = pickRoom(inputPayloads<RoomSet>(inputs, 'rooms').flatMap(x => x.rooms), part.room);
  if (!r) return { units: 'mm', layers: [], items: [], title: '—' };
  const unit = part.units ?? 'cm', scale = 50;
  const b = new DrawingBuilder('rc');
  const { ceiling } = roomSurfaces(r.urn, inputs);
  const fin = finishesFor(inputs), product = productLookup(inputs);
  const poly = r.polygon as P[];
  const kinds = ceiling ? horizontal(b, ceiling, fin.get(frag(ceiling.urn)), poly, product, true, unit, r.clearHeight_mm) : [];
  if (!ceiling || !fin.get(frag(ceiling.urn))) b.text('finish', [(bbox(poly)[0] + bbox(poly)[2]) / 2, (bbox(poly)[1] + bbox(poly)[3]) / 2 + 400], `h = ${fmtLen(r.clearHeight_mm ?? 0, unit)}`, { size: 2.2, cat: 'finishes' });
  b.polygon('room', poly, { pen: 'cut', pick: r.urn, cat: 'structure' });
  // lights (electrical plan, agent D): ceiling outlets as circle-with-cross (PN-EN 60617)
  let lights = 0;
  for (const pt of inputPayloads<ServicePointSetIn>(inputs, 'services').flatMap(x => x.points).filter(x => frag(x.room) === frag(r.urn) && x.kind === 'light')) {
    lights++;
    b.circle('lights', pt.position, 2, { paper: true, pen: 'outline', fill: '#fff', pick: pt.urn, cat: 'services' });
    b.text('lights', pt.position, '×', { size: 3.2, bold: true, cat: 'services' });
    b.text('lights', pt.position, `      ${pt.label ?? frag(pt.urn)}`, { size: 1.8, anchor: 'start', cat: 'services' });
  }
  const fb = bbox(poly);
  b.text('title', [(fb[0] + fb[2]) / 2, fb[1] - 18 * scale], `${roomCode(r) ?? frag(r.urn)} ${r.name} – reflected ceiling plan`, { size: 3.5, bold: true });
  legend(b, kinds, [fb[2] + 15 * scale, fb[1] + 6 * scale], scale, 'Legend');
  if (lights) b.text('legend', [fb[2] + 15 * scale, fb[1] + (6 + 5.5 * Math.max(1, finishLegend(kinds).length) + 4) * scale], `⊗ ceiling light point (${lights})`, { size: 2.2, anchor: 'start', cat: 'annotation' });
  return b.drawing({ title: `${roomTitle(r) || frag(r.urn)} – reflected ceiling plan`, scale, status: r.status });
}

/** Finishes schedule of the room as Table@1.1 (also printed on sheets). */
import type { OutputDef, Parts } from '../../sdk';
import { readPart } from '../../sdk';
import { ROOM } from './model';
export function finishesTable(part: RoomPart, inputs: ResolvedInputs) {
  const r = pickRoom(inputPayloads<RoomSet>(inputs, 'rooms').flatMap(x => x.rooms), part.room);
  const all: SurfaceFinish[] = [];
  for (const fl of inputPayloads<{ options?: { id: string; active: boolean }[]; finishes: SurfaceFinish[] }>(inputs, 'finishes')) {
    const active = fl.options?.find(o => o.active)?.id ?? fl.options?.[0]?.id ?? 'A';
    all.push(...fl.finishes.filter(f => (f.option ?? 'A') === active && (!r || frag(f.room) === frag(r.urn))));
  }
  const rows = finishSchedule(all, productLookup(inputs));
  const G = { floor: 'Floor', walls: 'Walls', ceiling: 'Ceiling' } as const;
  return {
    title: { pl: `Zestawienie wykończeń${r ? ` – ${roomCode(r) ?? frag(r.urn)} ${r.name}` : ''}`, en: `Finishes schedule${r ? ` – ${roomCode(r) ?? frag(r.urn)} ${r.name}` : ''}` },
    columns: [
      { id: 'group', label: { pl: 'Element', en: 'Element' }, type: 'string' as const }, { id: 'kind', label: { pl: 'Wykończenie', en: 'Finish' }, type: 'string' as const },
      { id: 'product', label: { pl: 'Produkt', en: 'Product' }, type: 'string' as const }, { id: 'colour', label: { pl: 'Kolor / kod', en: 'Colour / code' }, type: 'string' as const },
      { id: 'buildUp', label: { pl: 'Układ warstw', en: 'Build-up' }, type: 'string' as const }, { id: 'area', label: { pl: 'Ilość', en: 'Quantity' }, type: 'number' as const, unit: 'm²', digits: 2 },
      { id: 'surfaces', label: { pl: 'Powierzchnie', en: 'Surfaces' }, type: 'string' as const },
    ],
    rows: rows.map((x, i) => ({ id: `${x.group}-${i + 1}`, cells: { group: G[x.group], kind: `${finishKind(x.kind).label.en}${x.length_m ? ' [m]' : ''}`, product: x.productName, colour: x.colour, buildUp: x.buildUp, area: x.length_m ?? x.area_m2, surfaces: x.surfaces.join(', ') }, ...(x.status === 'assumed' || x.status === 'to_verify' ? { status: x.status as 'assumed' } : {}) })),
    ...(rows.length ? { status: weakest(rows.map(x => x.status as never)) ?? 'project' } : {}),
  };
}

const fdeps = ['rooms', 'surfaces', 'finishes', 'products'];
export const finishOutputs: Record<string, OutputDef> = {
  finishes: { dependsOn: { parts: [ROOM], inputs: ['rooms', 'finishes', 'products'] }, compute: (_c, parts: Parts, inputs) => finishesTable(readPart<RoomPart>(parts, ROOM), inputs) },
  floor: { dependsOn: { parts: [ROOM], inputs: fdeps }, compute: (_c, parts: Parts, inputs) => floorPlan(readPart<RoomPart>(parts, ROOM), inputs) },
  ceiling: { dependsOn: { parts: [ROOM], inputs: [...fdeps, 'services'] }, compute: (_c, parts: Parts, inputs) => ceilingPlan(readPart<RoomPart>(parts, ROOM), inputs) },
};
