// Furniture & fixtures – pure resolution of placements against the room geometry, checks and outputs.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { problemFix, readPart } from '../../sdk';
import { pushInside, wallPenetration } from '../../kernel/interiors/fit';
import {
  type Pt, type RoomContext, type RoomGeo, type WallGeo, add, bbox, convexOverlap, dot, doorSwing, mul, normDeg, onWall,
  openingZone, polygonInside, polygonsTouch, r1, readRooms, rectPoly, rot, roomById, sub, wallOf, hostWall, wallRot,
} from './kit';
import { type CatalogItem, type FurnishingPart, type Item, type ServiceNeed, PART, SERVICE_LABEL, catalogue } from './model';

export interface Resolved {
  item: Item;
  cat: CatalogItem;               // catalogue entry with the item's overrides applied
  room?: RoomGeo;
  wall?: WallGeo;
  placed: boolean;                // false: room or wall not found in the inputs
  center: Pt; rot: number;
  footprint: Pt[];
  front: Pt;                      // unit vector the item faces
  z0: number; z1: number;
  zone?: Pt[];                    // clearance zone in front (when the item needs one)
  uCenter?: number;               // hosted: axis position along the wall from its start corner
}

export interface Finding {
  code: string;                   // 'D-CEILING', 'D-ART-DR11', 'clash', 'clearance', 'door-swing', 'outside', 'unplaced'
  severity: 'error' | 'warning' | 'info';
  item: string; other?: string; room?: string;
  value_mm?: number;
  message: { pl: string; en: string };
  /** One-click fix (command type + payload), e.g. "Move inside" for an item reaching into a wall. */
  fix?: { label: string; type: string; payload: Record<string, unknown> };
}

export interface Analysis { ctx: RoomContext; resolved: Resolved[]; findings: Finding[]; catalog: CatalogItem[] }

const fallbackCat = (key: string): CatalogItem => ({ key, name: { pl: key, en: key }, category: 'other', size: { w: 600, d: 600, h: 850 }, mount: 'floor', z: 0, clearance: { front: 0, side: 0 }, services: [], symbol: 'box' });

export function effectiveCat(item: Item, catalog: CatalogItem[]): CatalogItem {
  const base = catalog.find(c => c.key === item.product) ?? fallbackCat(item.product);
  const services = item.services ?? base.services;
  return { ...base, size: item.size ?? base.size, clearance: item.clearance ?? base.clearance, services: item.mirror ? services.map(s => ({ ...s, dx: -s.dx })) : services, z: item.z ?? base.z };
}

export function resolveItem(item: Item, cat: CatalogItem, ctx: RoomContext): Resolved {
  const room = roomById(ctx, item.room);
  const { w, d, h } = cat.size;
  const z0 = item.z ?? cat.z, z1 = z0 + h;
  let center: Pt = item.at ?? [0, 0], angle = normDeg(item.rot), wall: WallGeo | undefined, uCenter: number | undefined, placed = !!room;
  if (item.host) {
    wall = hostWall(room, item.host.wall, item.host.onWall);
    if (wall) {
      uCenter = item.host.from === 'end' ? wall.length - item.host.u : item.host.u;
      center = onWall(wall, uCenter, item.host.gap + d / 2);
      angle = normDeg(wallRot(wall) + item.rot);
    } else {
      placed = false;
      if (room && !item.at) center = room.polygon[0];
    }
  } else if (!item.at && room) center = room.polygon[0];
  const front = rot([0, 1], angle);
  const footprint = rectPoly(center, w, d, angle);
  const fr = cat.clearance.front, sd = cat.clearance.side ?? 0;
  const zone = fr > 0 ? rectPoly(add(center, mul(front, d / 2 + fr / 2)), w + 2 * sd, fr, angle) : undefined;
  return { item, cat, ...(room ? { room } : {}), ...(wall ? { wall } : {}), placed, center: [r1(center[0]), r1(center[1])], rot: angle, footprint, front, z0, z1, ...(zone ? { zone } : {}), ...(uCenter !== undefined ? { uCenter: r1(uCenter) } : {}) };
}

const name = (r: Resolved, l: 'pl' | 'en') => r.item.label ?? `${r.cat.name[l]} ${r.item.id}`;
const zOverlap = (a: Resolved, b: Resolved) => Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.5;
const fmt = (v: number) => String(Math.round(v));
/** Door code for decision ids: the label when it is a code ('DR11'), else the opening id. */
export const doorCode = (o: { id: string; label: string }) => (/^[A-Z]{1,4}\d+[A-Z]?$/.test(o.label) ? o.label : o.id);

export function analyze(part: FurnishingPart, inputs: ResolvedInputs | undefined): Analysis {
  const ctx = readRooms(inputs);
  const catalog = catalogue(part, inputs);
  const resolved = part.items.map(it => resolveItem(it, effectiveCat(it, catalog), ctx));
  const findings: Finding[] = [];
  const doorZone = part.settings.doorZone_mm;
  for (const r of resolved) {
    if (!r.placed) {
      findings.push({ code: 'unplaced', severity: 'info', item: r.item.id, room: r.item.room, message: { pl: `${name(r, 'pl')}: brak pomieszczenia ${r.item.room}${r.item.host ? ` / ściany ${r.item.host.wall}` : ''} na wejściu`, en: `${name(r, 'en')}: room ${r.item.room}${r.item.host ? ` / wall ${r.item.host.wall}` : ''} not in the inputs` } });
      continue;
    }
    const room = r.room!;
    // D-CEILING – top of the item above the clear height of the room
    if (r.z1 > room.clearHeight + 0.5) {
      const over = r1(r.z1 - room.clearHeight);
      findings.push({ code: 'D-CEILING', severity: 'error', item: r.item.id, room: room.id, value_mm: over, message: {
        pl: `[D-CEILING] ${name(r, 'pl')}: góra na ${fmt(r.z1)} mm, sufit ${room.id} na ${fmt(room.clearHeight)} mm${room.clearHeightKnown ? '' : ' (przyjęty)'} – koliduje o ${fmt(over)} mm`,
        en: `[D-CEILING] ${name(r, 'en')}: top at ${fmt(r.z1)} mm, ceiling of ${room.id} at ${fmt(room.clearHeight)} mm${room.clearHeightKnown ? '' : ' (assumed)'} – clashes by ${fmt(over)} mm` } });
    }
    if (!polygonInside(r.footprint, room.polygon, 2)) {
      const depth = wallPenetration(room, r.footprint), t = pushInside(room, r.footprint);
      let fix: Finding['fix'];
      if (t && r.item.host && r.wall) {
        const du = dot(t, r.wall.dir) * (r.item.host.from === 'end' ? -1 : 1), dn = dot(t, r.wall.n);
        fix = { label: 'Move inside', type: 'furnishing.setOffset', payload: { id: r.item.id, u: r1(Math.max(0, r.item.host.u + du)), ...(dn > 0.5 ? { gap: r1(r.item.host.gap + dn) } : {}) } };
      } else if (t) fix = { label: 'Move inside', type: 'furnishing.move', payload: { id: r.item.id, at: [r1(r.center[0] + t[0]), r1(r.center[1] + t[1])], rot: r.rot } };
      findings.push({ code: 'outside', severity: 'warning', item: r.item.id, room: room.id, value_mm: depth, ...(fix ? { fix } : {}), message: { pl: `${name(r, 'pl')} wchodzi ${fmt(depth)} mm w ścianę ${room.id}`, en: `${name(r, 'en')} reaches ${fmt(depth)} mm into a wall of ${room.id}` } });
    }
    for (const o of room.openings) {
      // door swing collisions (items below the door head)
      const sw = part.settings.swingChecks ? doorSwing(room, o) : undefined;
      if (sw && r.z0 < o.head && (r.cat.mount === 'floor' || r.cat.size.d > 100) && polygonsTouch(sw, r.footprint))
        findings.push({ code: 'door-swing', severity: 'warning', item: r.item.id, other: o.id, room: room.id, message: { pl: `${name(r, 'pl')} w polu otwierania drzwi ${o.label}${o.swingKnown ? '' : ' (kierunek przyjęty)'}`, en: `${name(r, 'en')} is in the swing of door ${o.label}${o.swingKnown ? '' : ' (swing assumed)'}` } });
      // D-ART-<door>: a wall-mounted item projecting in front of a door/passage opening
      if (r.cat.mount === 'wall' && (o.kind === 'door' || o.kind === 'passage') && o.wall && r.z0 < o.head && r.z1 > o.sill) {
        const wz = openingZone(room, o, Math.max(r.cat.size.d, 1) + doorZone);
        if (wz && convexOverlap(wz, r.footprint) > 0) {
          const w = wallOf(room, o.wall)!;
          const us = r.footprint.map(p => dot(sub(p, w.a), w.dir));
          const over = r1(Math.max(0, Math.min(Math.max(...us), o.u1) - Math.max(Math.min(...us), o.u0)));
          if (over > 0.5) findings.push({ code: `D-ART-${doorCode(o)}`, severity: 'warning', item: r.item.id, other: o.id, room: room.id, value_mm: over, message: {
            pl: `[D-ART-${doorCode(o)}] ${name(r, 'pl')} wchodzi ${fmt(over)} mm przed światło ${o.kind === 'door' ? 'drzwi' : 'przejścia'} ${doorCode(o)}${o.label !== doorCode(o) ? ` (${o.label})` : ''}`,
            en: `[D-ART-${doorCode(o)}] ${name(r, 'en')} projects ${fmt(over)} mm in front of the clear opening of ${o.kind === 'door' ? 'door' : 'passage'} ${doorCode(o)}` } });
        }
      }
    }
  }
  // pairwise: clashes and clearance zones
  for (let i = 0; i < resolved.length; i++) for (let j = 0; j < resolved.length; j++) {
    const a = resolved[i], b = resolved[j];
    if (i === j || !a.placed || !b.placed || a.room?.id !== b.room?.id) continue;
    if (i < j && zOverlap(a, b)) {
      const depth = convexOverlap(a.footprint, b.footprint);
      if (depth > 0) findings.push({ code: 'clash', severity: 'error', item: a.item.id, other: b.item.id, room: a.room!.id, value_mm: depth, message: { pl: `Kolizja: ${name(a, 'pl')} i ${name(b, 'pl')} (${fmt(depth)} mm)`, en: `Clash: ${name(a, 'en')} and ${name(b, 'en')} (${fmt(depth)} mm)` } });
    }
    if (a.zone && b.z0 < Math.max(a.z1, 1200) && convexOverlap(a.zone, b.footprint) > 0)
      findings.push({ code: 'clearance', severity: 'warning', item: a.item.id, other: b.item.id, room: a.room!.id, value_mm: a.cat.clearance.front, message: { pl: `Strefa ${fmt(a.cat.clearance.front)} mm przed ${name(a, 'pl')} zajęta przez ${name(b, 'pl')}`, en: `${fmt(a.cat.clearance.front)} mm zone in front of ${name(a, 'en')} blocked by ${name(b, 'en')}` } });
  }
  for (const a of resolved) {
    if (!a.placed || !a.zone) continue;
    if (!polygonInside(a.zone, a.room!.polygon, 2)) findings.push({ code: 'clearance', severity: 'warning', item: a.item.id, room: a.room!.id, value_mm: a.cat.clearance.front, message: { pl: `Strefa ${fmt(a.cat.clearance.front)} mm przed ${name(a, 'pl')} wychodzi poza pomieszczenie`, en: `${fmt(a.cat.clearance.front)} mm zone in front of ${name(a, 'en')} leaves the room` } });
    for (const o of a.room!.openings) {
      const sw = part.settings.swingChecks ? doorSwing(a.room!, o) : undefined;
      if (sw && polygonsTouch(sw, a.zone) && a.cat.category === 'sanitary') findings.push({ code: 'clearance', severity: 'info', item: a.item.id, other: o.id, room: a.room!.id, message: { pl: `Strefa przed ${name(a, 'pl')} w polu otwierania drzwi ${o.label}`, en: `Zone in front of ${name(a, 'en')} overlaps the swing of door ${o.label}` } });
    }
  }
  return { ctx, resolved, findings, catalog };
}

/** Findings that make a clearance zone "violated" (hatched in the editor). */
export const zoneViolated = (a: Analysis, id: string) => a.findings.some(f => f.item === id && f.code === 'clearance' && f.severity !== 'info');

// ---------- outputs ----------
const urnOf = (ctx: ComputeContext, id: string) => `${ctx.workspace}/${ctx.componentId}#${id}`;
const roomUrn = (r: Resolved) => r.room?.urn ?? r.item.room;
const status = (r: Resolved) => (r.placed ? r.item.status : 'to_verify');

export function servicePoint(r: Resolved, need: ServiceNeed): Pt {
  if (r.wall && r.uCenter !== undefined) {
    const s = Math.sign(dot(rot([1, 0], r.rot), r.wall.dir)) || 1;
    return onWall(r.wall, r.uCenter + need.dx * s, 0);
  }
  const back = add(r.center, mul(r.front, -r.cat.size.d / 2));
  const p = add(back, mul(rot([1, 0], r.rot), need.dx));
  return [r1(p[0]), r1(p[1])];
}

function analysisOf(parts: Parts, inputs: ResolvedInputs): Analysis {
  return analyze(readPart<FurnishingPart>(parts, PART), inputs);
}

export function requestsPayload(ctx: ComputeContext, a: Analysis) {
  const points: Record<string, unknown>[] = [];
  for (const r of a.resolved) {
    if (!r.placed) continue;
    const counts = new Map<string, number>();
    for (const need of r.cat.services) {
      const k = (counts.get(need.kind) ?? 0) + 1; counts.set(need.kind, k);
      const sid = `${r.item.id}.req.${need.kind}${k > 1 ? k : ''}`;
      points.push({
        urn: urnOf(ctx, sid), kind: need.kind, room: roomUrn(r), ...(r.wall ? { surface: r.wall.surface } : {}), position: servicePoint(r, need), height_mm: need.h,
        status: 'to_verify', request: true, for: urnOf(ctx, r.item.id), label: `${SERVICE_LABEL[need.kind].en} – ${r.item.label ?? r.cat.name.en}`,
        ...(r.wall && r.uCenter !== undefined ? { u_mm: r1(r.uCenter + need.dx * (Math.sign(dot(rot([1, 0], r.rot), r.wall.dir)) || 1)), corner: r.wall.corners[0] } : {}),
      });
    }
  }
  return { points, status: points.length ? 'to_verify' as const : 'project' as const };
}

const MAT: Record<string, string> = { sanitary: '#F8FAFC', kitchen: '#D6C7A1', storage: '#C9B48A', bed: '#B8C4D6', seating: '#94A3B8', table: '#A47D55', appliance: '#E5E7EB', decor: '#BE185D', other: '#9CA3AF' };

export const outputs: Record<string, OutputDef> = {
  placements: {
    dependsOn: { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'products'] },
    compute(ctx, parts, inputs) {
      const a = analysisOf(parts, inputs);
      const placements = a.resolved.map(r => ({
        urn: urnOf(ctx, r.item.id), product: r.item.product, room: roomUrn(r),
        transform: { x_mm: r.center[0], y_mm: r.center[1], z_mm: r.z0, rotDeg: r.rot },
        ...(r.cat.clearance.front > 0 ? { clearance_mm: r.cat.clearance.front } : {}),
        status: status(r),
        // additive fields (requested: PlacementSet 1.1, D-R2-02)
        id: r.item.id, label: r.item.label ?? r.cat.name.en, category: r.cat.category, mount: r.cat.mount, size_mm: r.cat.size, footprint: r.footprint,
        ...(r.item.host ? { host: { surface: r.wall?.surface ?? `${r.item.room}.${r.item.host.wall}`, u_mm: r.item.host.u, from: r.item.host.from, gap_mm: r.item.host.gap } } : {}),
        ...(r.cat.services.length ? { services: r.cat.services.map(s => s.kind) } : {}),
      }));
      return { placements, status: placements.some(p => p.status === 'to_verify') ? 'to_verify' : 'project' };
    },
  },
  requests: {
    dependsOn: { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'products'] },
    compute: (ctx, parts, inputs) => requestsPayload(ctx, analysisOf(parts, inputs)),
  },
  quantities: {
    dependsOn: { parts: [PART], inputs: ['products'] },
    compute(ctx, parts, inputs) {
      const part = readPart<FurnishingPart>(parts, PART);
      const catalog = catalogue(part, inputs);
      const by = new Map<string, Item[]>();
      for (const it of part.items) by.set(it.product, [...(by.get(it.product) ?? []), it]);
      const lines = [...by.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([key, items]) => {
        const c = catalog.find(x => x.key === key);
        return {
          id: `furn.${key.replace(/[^A-Za-z0-9]+/g, '-')}`, item: c?.name.pl ?? key, ...(key.startsWith('generic:') ? {} : { product: key }), unit: 'pcs' as const, qty: items.length,
          scope: items.map(i => urnOf(ctx, i.id)), status: items.every(i => i.status === 'ordered') ? 'ordered' as const : 'project' as const,
          derivation: c?.price !== undefined ? `${items.length} szt. × ${c.price} zł = ${items.length * c.price} zł` : `${items.length} szt.`,
        };
      });
      return { lines, status: 'project' };
    },
  },
  scene: {
    dependsOn: { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'products'] },
    compute(ctx, parts, inputs) {
      const a = analysisOf(parts, inputs);
      const m = (v: number) => Math.round(v) / 1000;
      const nodes = a.resolved.filter(r => r.placed).map(r => ({
        id: `furn-${r.item.id}`, name: r.item.label ?? r.cat.name.pl, layer: 'furniture',
        geometry: { kind: 'extrusion' as const, outline: r.footprint.map(p => [m(p[0]), m(p[1])] as [number, number]), z0: m(r.room!.elevation + r.z0), z1: m(r.room!.elevation + r.z1) },
        material: `furn-${r.cat.category}`, pick: urnOf(ctx, r.item.id), element: urnOf(ctx, r.item.id), owner: ctx.componentId, level: r.room!.level, kind: 'other' as const,
        status: r.item.status, product: r.item.product,
      }));
      const used = [...new Set(a.resolved.filter(r => r.placed).map(r => r.cat.category))].sort();
      const pts = a.resolved.filter(r => r.placed).flatMap(r => r.footprint);
      const zs = a.resolved.filter(r => r.placed).flatMap(r => [r.room!.elevation + r.z0, r.room!.elevation + r.z1]);
      const b = bbox(pts);
      return {
        units: 'm', nodes, materials: used.map(c => ({ id: `furn-${c}`, color: MAT[c] ?? '#9CA3AF', roughness: 0.7 })),
        ...(nodes.length ? { bounds: [[m(b[0]), m(b[1]), m(Math.min(...zs))], [m(b[2]), m(b[3]), m(Math.max(...zs))]] } : {}), status: 'project',
      };
    },
  },
  checks: {
    dependsOn: { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'products'] },
    compute(_ctx, parts, inputs) {
      const a = analysisOf(parts, inputs);
      return checksTable(a.findings);
    },
  },
  view: {
    dependsOn: { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'products'] },
    compute(ctx, parts, inputs) { return planDrawing(ctx, analysisOf(parts, inputs)); },
  },
};

export function checksTable(findings: Finding[]) {
  return {
    title: { pl: 'Kontrole wyposażenia', en: 'Furnishing checks' },
    columns: [
      { id: 'code', label: { pl: 'Kod', en: 'Code' }, type: 'string' as const },
      { id: 'severity', label: { pl: 'Waga', en: 'Severity' }, type: 'string' as const },
      { id: 'item', label: { pl: 'Element', en: 'Item' }, type: 'string' as const },
      { id: 'other', label: { pl: 'Z czym', en: 'With' }, type: 'string' as const },
      { id: 'room', label: { pl: 'Pomieszczenie', en: 'Room' }, type: 'string' as const },
      { id: 'value_mm', label: { pl: 'Wartość', en: 'Value' }, type: 'number' as const, unit: 'mm', digits: 0 },
      { id: 'message_pl', label: { pl: 'Opis', en: 'Description (PL)' }, type: 'string' as const },
      { id: 'message_en', label: { pl: 'Opis (EN)', en: 'Description' }, type: 'string' as const },
      { id: 'fix', label: { pl: 'Poprawka', en: 'Fix' }, type: 'string' as const },
    ],
    rows: findings.map((f, i) => ({ id: `${f.code}:${f.item}${f.other ? ':' + f.other : ''}:${i}`, cells: { code: f.code, severity: f.severity, item: f.item, other: f.other ?? null, room: f.room ?? null, value_mm: f.value_mm ?? null, message_pl: f.message.pl, message_en: f.message.en, fix: f.fix ? JSON.stringify(f.fix) : null } })),
    status: 'derived' as const,
  };
}

/** How each finding is told in the Check pane: title line, explanation, basis (none = the drawing itself is
 *  inconsistent → To fix). Short texts built from parameters (boot budget: no prose per element). */
const BASIS_PRACTICE = { kind: 'practice' as const, label: 'Good practice, not a regulation' };
const RULES: Record<string, { why: string; basis?: typeof BASIS_PRACTICE }> = {
  'D-CEILING': { why: 'Lower the item or check the clear height of the room.' },
  clash: { why: 'Two items take the same place – move one of them.' },
  outside: { why: 'Fixtures and furniture stand inside the room, against the finished wall face.', basis: BASIS_PRACTICE },
  clearance: { why: 'Keep the free space in front of it (e.g. 600 mm before a WC, 700 mm before a basin or bath).', basis: { kind: 'practice', label: 'Good practice (free space in front of a fixture), not a regulation' } },
  'door-swing': { why: 'The door would hit it when opening – move the item or change the door swing.', basis: BASIS_PRACTICE },
  'D-ART': { why: 'Keep wall-mounted items out of the clear opening of a door.', basis: BASIS_PRACTICE },
};
const ruleOf = (code: string) => RULES[code] ?? (code.startsWith('D-ART') ? RULES['D-ART'] : undefined);

/** Checks registered by the plugin: every finding row becomes a Problem (D-CEILING, D-ART-*, clashes…). */
export const checks: CheckDef[] = [{
  id: 'furnishing.findings',
  run(ctx, _parts, outs): Problem[] {
    const t = outs.checks as ReturnType<typeof checksTable> | undefined;
    return (t?.rows ?? []).filter(r => r.cells.severity !== 'info' || String(r.cells.code).startsWith('D-')).map(r => {
      const rule = ruleOf(String(r.cells.code));
      const fix = r.cells.fix ? JSON.parse(String(r.cells.fix)) as NonNullable<Finding['fix']> : undefined;
      return {
        id: `${r.cells.code}/${r.cells.item}${r.cells.other ? '/' + r.cells.other : ''}`, severity: r.cells.severity as Problem['severity'], component: ctx.componentId,
        urn: `${ctx.workspace}/${ctx.componentId}#${r.cells.item}`, message: String(r.cells.message_en),
        text: { en: `${String(r.cells.message_en).replace(/^\[[^\]]+\]\s*/, '')}${rule ? '\n' + rule.why : ''}` },
        ...(rule?.basis ? { basis: rule.basis } : {}),
        ...(fix ? { fix: problemFix(fix.label, ctx.workspace, ctx.componentId, fix.type, fix.payload as never) } : {}),
      };
    });
  },
}];

// ---------- Drawing2D: furniture plan ----------
export function planDrawing(ctx: ComputeContext, a: Analysis) {
  const items: { id: string; layer: string; kind: 'polygon' | 'polyline' | 'text' | 'hatch'; points: Pt[]; text?: string; style?: Record<string, unknown>; pick?: string }[] = [];
  for (const room of a.ctx.rooms) {
    items.push({ id: `room-${room.id}`, layer: 'rooms', kind: 'polygon', points: room.polygon, style: { stroke: '#111827', width_mm: 0.5 } });
    for (const o of room.openings) { const sw = doorSwing(room, o); if (sw) items.push({ id: `swing-${room.id}-${o.id}`, layer: 'doors', kind: 'polyline', points: sw, style: { stroke: '#6B7280', width_mm: 0.18, dash: [3, 2] } }); }
  }
  for (const r of a.resolved.filter(x => x.placed)) {
    items.push({ id: `item-${r.item.id}`, layer: 'furniture', kind: 'polygon', points: r.footprint, style: { stroke: '#0F766E', width_mm: 0.35, ...(r.cat.mount === 'wall' ? { dash: [4, 2] } : {}) }, pick: urnOf(ctx, r.item.id) });
    items.push({ id: `label-${r.item.id}`, layer: 'labels', kind: 'text', points: [r.center], text: r.item.label ?? r.cat.name.pl });
    if (r.zone) items.push({ id: `zone-${r.item.id}`, layer: 'clearance', kind: zoneViolated(a, r.item.id) ? 'hatch' : 'polygon', points: r.zone, style: { stroke: zoneViolated(a, r.item.id) ? '#9B1C1C' : '#9CA3AF', width_mm: 0.18, dash: [2, 2] } });
  }
  return {
    units: 'mm' as const,
    layers: [{ id: 'rooms', name: 'Pomieszczenia', visible: true }, { id: 'doors', name: 'Drzwi', visible: true }, { id: 'furniture', name: 'Wyposażenie', visible: true }, { id: 'clearance', name: 'Strefy dojścia', visible: true }, { id: 'labels', name: 'Opisy', visible: true }],
    items, status: 'project' as const,
  };
}
