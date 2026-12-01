// Survey → Floor plan mapping (E05-F04-S02): target catalogue from the plan's Geometry.Level payload, auto-match of
// readings (capture hints, naming, value proximity) with confidence, Δ against the plan, and the floor plan commands
// (FROZEN catalogue, types/floorplan/commands.api.ts) that turn accepted rows into bound claims. Pure – no React.
//
// Stored on the connector (consumer side, core.updateConnector):
//   mapping: { [readingKey]: 'side:R01.S1' | 'side:R01.S2,side:R01.S4' | 'height:R01' | 'thickness:P2' | 'width:D1' |
//              'sill:D1' | 'head:D1' | 'offset:D1@R01.N1' | '-' (deliberately not mapped) }
//   options: { tolerance_mm, rule: 'source' | 'ask' | 'keep', conflicts?: string[] }
import type { ClaimInput, CommandEnvelope, Json, Status } from '../../core/model';
import type { FloorplanCommands } from '../../types/floorplan/commands.api';
import { roomsOf, type PlanLevelLike, type RoomGeom, type RoomSide } from './plan';

export type TargetKind = 'side' | 'height' | 'thickness' | 'width' | 'sill' | 'head' | 'offset';
export interface MappingTarget {
  spec: string;                                  // 'side:R01.S1'
  kind: TargetKind;
  element: string;                               // 'R01.S1', 'R01', 'P2', 'D1'
  from?: string;                                 // corner for offsets
  room?: string;
  label: { pl: string; en: string };
  current?: number;                              // value in the plan now (mm)
}

/** A reading as published in Measurements@1 (+ the 1.1 superset fields; all optional). */
export interface ReadingLike {
  key: string; label: string; value_mm: number; status: string; datum?: string; expression?: string; note?: string;
  room?: string; target?: { element: string; quantity: string; from?: string; to?: string }; method?: string;
}

export type Confidence = 'manual' | 'high' | 'check' | 'none' | 'n/a';
export type Rule = 'source' | 'ask' | 'keep';
export interface MappingRow {
  key: string;
  reading: ReadingLike;
  targets: MappingTarget[];
  confidence: Confidence;
  why?: { pl: string; en: string };
  current?: number;
  delta?: number;
  over: boolean;
  apply: boolean;                                // default decision for the checkbox
  ignored?: boolean;                             // mapping '-'
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const idOf = (x: { id?: string; urn: string }) => x.id ?? x.urn.slice(x.urn.indexOf('#') + 1);

// ───────── target catalogue ─────────
export interface PlanIndex { level: PlanLevelLike; rooms: RoomGeom[]; targets: Map<string, MappingTarget> }

export function indexPlan(level: PlanLevelLike): PlanIndex {
  const rooms = roomsOf(level), targets = new Map<string, MappingTarget>();
  const add = (t: MappingTarget) => { if (!targets.has(t.spec)) targets.set(t.spec, t); };
  for (const r of rooms) {
    for (const s of r.sides) add({ spec: `side:${s.element}`, kind: 'side', element: s.element, room: r.id, label: { pl: `${r.id} ${s.name} długość w świetle`, en: `${r.id} ${s.name} clear length` }, current: s.length });
    add({ spec: `height:${r.id}`, kind: 'height', element: r.id, room: r.id, label: { pl: `${r.id} wysokość w świetle`, en: `${r.id} clear height` }, ...(r.clearHeight_mm !== undefined ? { current: r.clearHeight_mm } : {}) });
    r.sides.forEach((s, i) => {
      for (const o of s.openings) {
        const n = r.corners[i], m = r.corners[(i + 1) % r.corners.length];
        add({ spec: `offset:${o.id}@${n.element}`, kind: 'offset', element: o.id, from: n.element, room: r.id, label: { pl: `${o.id} od narożnika ${n.element}`, en: `${o.id} from corner ${n.element}` }, current: o.from });
        add({ spec: `offset:${o.id}@${m.element}`, kind: 'offset', element: o.id, from: m.element, room: r.id, label: { pl: `${o.id} od narożnika ${m.element}`, en: `${o.id} from corner ${m.element}` }, current: r1(s.length - o.to) });
      }
    });
  }
  const groups = new Map<string, number>();
  for (const w of level.walls) {
    const id = idOf(w);
    add({ spec: `thickness:${id}`, kind: 'thickness', element: id, label: { pl: `Ściana ${id} grubość`, en: `Wall ${id} thickness` }, ...(w.thickness_mm !== undefined ? { current: w.thickness_mm } : {}) });
    if (w.group && w.group !== id) groups.set(w.group, w.thickness_mm ?? NaN);
  }
  for (const [g, th] of groups) add({ spec: `thickness:${g}`, kind: 'thickness', element: g, label: { pl: `Ściana ${g} (wszystkie odcinki) grubość`, en: `Wall ${g} (all segments) thickness` }, ...(Number.isFinite(th) ? { current: th } : {}) });
  for (const o of level.openings) {
    const id = idOf(o);
    add({ spec: `width:${id}`, kind: 'width', element: id, label: { pl: `${id} szerokość`, en: `${id} width` }, ...(o.width_mm !== undefined ? { current: o.width_mm } : {}) });
    add({ spec: `sill:${id}`, kind: 'sill', element: id, label: { pl: `${id} parapet`, en: `${id} sill` }, ...(o.sill_mm !== undefined ? { current: o.sill_mm } : {}) });
    add({ spec: `head:${id}`, kind: 'head', element: id, label: { pl: `${id} nadproże`, en: `${id} head` }, ...(o.head_mm !== undefined ? { current: o.head_mm } : {}) });
  }
  return { level, rooms, targets };
}

export const parseSpecs = (v: string | undefined): string[] => (v ? v.split(',').map(s => s.trim()).filter(s => s && s !== '-') : []);

// ───────── auto-match ─────────
const QTY: Record<string, TargetKind> = { length: 'side', height: 'height', thickness: 'thickness', width: 'width', sill: 'sill', head: 'head', offset: 'offset' };

/** Spec from a capture hint ('R01.S1'/length → 'side:R01.S1'); undefined for checks-only quantities (diagonal). */
export function specFromHint(t: NonNullable<ReadingLike['target']>): string | undefined {
  const kind = QTY[t.quantity];
  if (!kind) return undefined;
  return kind === 'offset' ? (t.from ? `offset:${t.element}@${t.from}` : undefined) : `${kind}:${t.element}`;
}

/** Ids mentioned in a reading's label/key, e.g. 'Ściany S2 i S4' → sides [2, 4]; 's2_s4_finished_mm' → same. */
export function tokens(text: string) {
  const all = (re: RegExp) => [...text.matchAll(re)].map(m => m[1]);
  return {
    rooms: all(/(?:^|[^A-Za-z0-9])(R\d+[A-Za-z]?)(?![A-Za-z0-9])/gi).map(s => s.toUpperCase()),
    sides: all(/(?:^|[^A-Za-z0-9])S(\d+)(?![0-9])/gi).map(Number),
    corners: all(/(?:^|[^A-Za-z0-9])N(\d+)(?![0-9])/gi).map(Number),
    openings: all(/(?:^|[^A-Za-z0-9])((?:DR|DZ|OK|D|W|O)\d+[A-Za-z]?)(?![A-Za-z0-9])/gi).map(s => s.toUpperCase()),
    walls: all(/(?:^|[^A-Za-z0-9])(P\d+(?:\.\d+)?)(?![0-9])/gi).map(s => s.toUpperCase()),
    thickness: /grubo|rdze[nń]|thick|core/i.test(text),
    width: /szeroko|width|\bszer\b/i.test(text),
    height: /sufit|wysoko|ceiling|height/i.test(text),
    offset: /od\s+naro|narożnik|naroznik|from[_\s]+(corner|n\d)|_from_n\d/i.test(text),
    sill: /parapet|sill/i.test(text),
    head: /nadpro|head/i.test(text),
    niche: /wnęk|wnek|niche/i.test(text),
  };
}

/** Same element ids in different spellings: 'dr12' → 'DR12'; the plan decides the canonical case. */
function resolve(idx: PlanIndex, spec: string): MappingTarget | undefined {
  return idx.targets.get(spec) ?? [...idx.targets.values()].find(t => t.spec.toLowerCase() === spec.toLowerCase());
}

/** Heuristic specs from naming (label + key), using the survey's room as context ('Pomiary łazienki R01'). */
export function guessSpecs(r: ReadingLike, contextRoom: string | undefined): string[] {
  const text = `${r.label} ${r.key.replace(/_/g, ' ')} ${r.note ?? ''}`;
  const k = tokens(text);
  if (k.niche) return [];
  return [...new Set(guess(k, r, text, contextRoom))];
}

function guess(k: ReturnType<typeof tokens>, r: ReadingLike, text: string, contextRoom: string | undefined): string[] {
  const room = r.room ?? k.rooms[0] ?? contextRoom;
  const opening = k.openings[0];
  if (opening && k.corners.length && (k.offset || /od|from/i.test(text)) && room) return [`offset:${opening}@${room}.N${k.corners[0]}`];
  if (opening && k.sill) return [`sill:${opening}`];
  if (opening && k.head) return [`head:${opening}`];
  if (opening && (k.width || !k.thickness)) return [`width:${opening}`];
  if (k.walls.length && k.thickness) return k.walls.map(w => `thickness:${w}`);
  if (k.height && room && !k.sides.length) return [`height:${room}`];
  if (k.sides.length && room) return k.sides.map(n => `side:${room}.S${n}`);
  return [];
}

export function contextRoomOf(...texts: (string | undefined)[]): string | undefined {
  for (const t of texts) { const m = t ? tokens(t).rooms : []; if (m.length) return m[0]; }
  return undefined;
}

export interface MatchOptions { tolerance_mm: number; rule: Rule; contextRoom?: string }

/** One row per reading. Existing mapping wins (manual); then capture hints (high); then naming (check); then a unique
 *  value match within tolerance in the context room (check). Diagonals are checks, not plan parameters (n/a). */
export function autoMatch(readings: ReadingLike[], idx: PlanIndex, mapping: Record<string, string> | undefined, opts: MatchOptions): MappingRow[] {
  return readings.map(r => {
    let specs: string[] = [], confidence: Confidence = 'none', why: MappingRow['why'];
    const stored = mapping?.[r.key];
    if (stored === '-') return finish(r, [], 'manual', opts, { pl: 'pominięty', en: 'ignored' }, true);
    if (stored) { specs = parseSpecs(stored); confidence = 'manual'; why = { pl: 'zapisane mapowanie', en: 'saved mapping' }; }
    else if (r.target) {
      const s = specFromHint(r.target);
      if (!s) return finish(r, [], 'n/a', opts, { pl: 'kontrola (np. przekątna), nie parametr rzutu', en: 'a check (e.g. diagonal), not a plan parameter' });
      specs = [s]; confidence = 'high'; why = { pl: 'wskazane na budowie', en: 'tapped on site' };
    } else {
      specs = guessSpecs(r, opts.contextRoom);
      if (specs.length) { confidence = 'check'; why = { pl: 'z nazwy odczytu', en: 'from the reading name' }; }
    }
    let targets = specs.map(s => resolve(idx, s)).filter((t): t is MappingTarget => !!t);
    if (specs.length && targets.length < specs.length && confidence !== 'manual') {
      if (!targets.length) { confidence = 'none'; why = { pl: `brak w rzucie: ${specs.join(', ')}`, en: `not in the plan: ${specs.join(', ')}` }; }
      else confidence = 'check';
    }
    if (!targets.length && confidence !== 'manual') {
      // geometry/value proximity: a unique target of a length-like kind within tolerance, in the context room
      const room = r.room ?? opts.contextRoom;
      const cands = [...idx.targets.values()].filter(t => t.current !== undefined && (!room || t.room === room) && Math.abs(t.current - r.value_mm) <= Math.max(opts.tolerance_mm, r.value_mm * 0.002));
      if (cands.length === 1) { targets = cands; confidence = 'check'; why = { pl: 'wartość zgodna z rzutem', en: 'value agrees with the plan' }; }
    }
    if (targets.length && confidence === 'check') {
      // naming agrees with the value → high; naming with a large Δ stays 'check'
      const c = targets[0].current;
      if (c !== undefined && Math.abs(c - r.value_mm) <= Math.max(3 * opts.tolerance_mm, c * 0.02) && why?.en === 'from the reading name') confidence = 'high';
    }
    return finish(r, targets, targets.length ? confidence : confidence === 'manual' ? 'manual' : 'none', opts, why);
  });
}

function finish(r: ReadingLike, targets: MappingTarget[], confidence: Confidence, opts: MatchOptions, why?: MappingRow['why'], ignored = false): MappingRow {
  const current = targets.find(t => t.current !== undefined)?.current;
  const delta = current !== undefined ? r1(r.value_mm - current) : undefined;
  const over = delta !== undefined && Math.abs(delta) > opts.tolerance_mm;
  const verified = r.status !== 'to_verify';
  const apply = !ignored && targets.length > 0 && verified && (confidence === 'high' || confidence === 'manual') && (opts.rule === 'source' || !over);
  return { key: r.key, reading: r, targets, confidence, ...(why ? { why } : {}), ...(current !== undefined ? { current } : {}), ...(delta !== undefined ? { delta } : {}), over, apply, ...(ignored ? { ignored } : {}) };
}

/** The connector mapping after the review: every row with a target (or ignored), plus rows the user changed. */
export function mappingOf(rows: MappingRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (r.ignored) out[r.key] = '-';
    else if (r.targets.length && (r.confidence === 'manual' || r.confidence === 'high' || r.apply)) out[r.key] = r.targets.map(t => t.spec).join(',');
  }
  return out;
}

// ───────── commands ─────────
/** Bound-claim reference (kernel/bind.ts, A's R1-A5): the claim re-reads the reading on every refresh. */
export const bindRef = (survey: string, key: string, port = 'measurements') => `bind:${survey}:${port}/${key}`;

type PlanCommand = { [K in keyof FloorplanCommands]: { type: K; payload: FloorplanCommands[K] } }[keyof FloorplanCommands];
export type Envelope = Omit<CommandEnvelope, 'id' | 'at' | 'author'>;
export interface BuildResult { commands: Envelope[]; skipped: { key: string; reason: { pl: string; en: string } }[]; changes: { walls: Set<string>; openings: Set<string>; rooms: Set<string>; dimensions: number } }

const STATUS: Record<string, Status> = { measured: 'measured', ordered: 'ordered', project: 'project', assumed: 'assumed', derived: 'derived', to_verify: 'assumed' };
const faceOf = (datum: string | undefined): 'finish' | 'core' | 'axis' => (datum === 'core' ? 'core' : datum === 'centerline' ? 'axis' : 'finish');

/** Driving dimension of a room side: between the faces of the walls under the neighbouring sides. */
export function sideDimension(room: RoomGeom, side: RoomSide, face: 'finish' | 'core' | 'axis'): FloorplanCommands['floorplan.addDimension'] | null {
  const i = room.sides.indexOf(side), n = room.sides.length;
  const prev = room.sides[(i - 1 + n) % n], next = room.sides[(i + 1) % n];
  if (!prev.wall || !next.wall || prev.axis === side.axis || next.axis === side.axis) return null;
  return { a: { wall: prev.wall.id, side: prev.wall.side, face }, b: { wall: next.wall.id, side: next.wall.side, face }, axis: side.axis, target: 0 };
}

export interface BuildOptions {
  workspace: string; plan: string; survey: string;
  /** Ids of driving dimensions that already exist in the plan (re-apply → setDimension). */
  existingDimensions?: Set<string>;
}

/** Floor plan commands for the accepted rows. Each carries a claim bound to the reading: sourceId 'bind:<survey>:measurements/<key>'. */
export function buildCommands(rows: MappingRow[], accepted: Set<string>, idx: PlanIndex, o: BuildOptions): BuildResult {
  const out: Envelope[] = [], skipped: BuildResult['skipped'] = [];
  const changes = { walls: new Set<string>(), openings: new Set<string>(), rooms: new Set<string>(), dimensions: 0 };
  const seenFaces = new Set<string>();
  const target = `${o.workspace}/${o.plan}` as const;
  for (const row of rows) {
    if (!accepted.has(row.key) || row.ignored) continue;
    const r = row.reading;
    const claim: ClaimInput = {
      status: STATUS[r.status] ?? 'assumed', ...(r.status === 'measured' ? { intent: 'correction' as const } : {}),
      ...(r.expression ? { expression: r.expression } : {}), sourceId: bindRef(o.survey, r.key), note: r.label,
    };
    const push = (c: PlanCommand, label: string) => out.push({ type: c.type, target, payload: c.payload as unknown as Json, claim, label });
    for (const t of row.targets) {
      if (t.kind === 'side') {
        const room = idx.rooms.find(x => x.id === t.room), side = room?.sides.find(s => s.element === t.element);
        const dim = room && side ? sideDimension(room, side, faceOf(r.datum)) : null;
        if (!dim) { skipped.push({ key: r.key, reason: { pl: `${t.element}: nie znaleziono ścian na końcach`, en: `${t.element}: walls at both ends not found` } }); continue; }
        const faces = [dim.a, dim.b].map(f => `${f.wall}/${f.side}/${f.face}`).sort().join('~') + dim.axis;
        if (seenFaces.has(faces)) continue;                          // S2 and S4 of a rectangle are one dimension
        seenFaces.add(faces);
        const id = `M.${o.survey}.${r.key}`.replace(/[^A-Za-z0-9_.-]/g, '_');
        if (o.existingDimensions?.has(id)) push({ type: 'floorplan.setDimension', payload: { dimension: id, target: r.value_mm, ...(r.expression ? { expression: r.expression } : {}) } }, `${t.element} = ${r.value_mm}`);
        else push({ type: 'floorplan.addDimension', payload: { ...dim, id, target: r.value_mm, ...(r.expression ? { expression: r.expression } : {}) } }, `${t.element} = ${r.value_mm}`);
        changes.dimensions++; changes.walls.add(dim.a.wall); changes.walls.add(dim.b.wall); if (room) changes.rooms.add(room.id);
      } else if (t.kind === 'height') {
        push({ type: 'floorplan.setRoom', payload: { room: t.element, clearHeight: r.value_mm } }, `${t.element} h = ${r.value_mm}`);
        changes.rooms.add(t.element);
      } else if (t.kind === 'thickness') {
        const walls = idx.level.walls.filter(w => idOf(w) === t.element || (w.group === t.element));
        if (!walls.length) { skipped.push({ key: r.key, reason: { pl: `brak ściany ${t.element}`, en: `no wall ${t.element}` } }); continue; }
        for (const w of walls) { push({ type: 'floorplan.setThickness', payload: { wall: idOf(w), value: r.value_mm, ...(r.expression ? { expression: r.expression } : {}) } }, `${idOf(w)} = ${r.value_mm}`); changes.walls.add(idOf(w)); }
      } else if (t.kind === 'offset') {
        push({ type: 'floorplan.setOpeningFromCorner', payload: { opening: t.element, corner: t.from!, offset: r.value_mm, ...(r.expression ? { expression: r.expression } : {}) } }, `${t.element} ← ${t.from} ${r.value_mm}`);
        changes.openings.add(t.element);
      } else {
        push({ type: 'floorplan.setOpeningParam', payload: { opening: t.element, param: t.kind, value: r.value_mm, ...(r.expression ? { expression: r.expression } : {}) } }, `${t.element} ${t.kind} = ${r.value_mm}`);
        changes.openings.add(t.element);
      }
    }
  }
  return { commands: out, skipped, changes };
}

/** Faces used by 'finish' side dimensions that have no finish layer in the plan (wall type or per-wall override).
 *  On such a face the kernel's finish face IS the core face, so a "na gotowo" reading would be applied to the core –
 *  the dialog warns and offers an assumed plaster layer (floor plan v2 parts: walls.yaml { types, walls[].layers }). */
export function finishGaps(parts: Record<string, unknown>, commands: Envelope[], extraFaces: { wall: string; side: -1 | 1 }[] = []): { wall: string; side: -1 | 1 }[] {
  const w = parts['walls.yaml'] as { types?: { id: string; layers: { fn: string }[] }[]; walls?: { id: string; type?: string; layers?: Record<string, { value: number }> }[] } | undefined;
  if (!w?.walls) return [];
  const out = new Map<string, { wall: string; side: -1 | 1 }>();
  const faces: { wall: string; side: -1 | 1; face: string }[] = extraFaces.map(f => ({ ...f, face: 'finish' }));
  for (const c of commands) {
    if (c.type !== 'floorplan.addDimension' && c.type !== 'floorplan.setDimension') continue;
    const p = c.payload as unknown as { a?: { wall: string; side: -1 | 1; face: string }; b?: { wall: string; side: -1 | 1; face: string } };
    for (const f of [p.a, p.b]) if (f) faces.push(f);
  }
  {
    for (const f of faces) {
      if (f.face !== 'finish') continue;
      const wall = w.walls.find(x => x.id === f.wall); if (!wall) continue;
      if ((wall.layers?.[`finish:${f.side}`]?.value ?? 0) > 0) continue;
      const t = w.types?.find(x => x.id === wall.type), ci = t ? t.layers.findIndex(l => l.fn === 'core') : -1;
      const ce = t ? t.layers.map(l => l.fn === 'core').lastIndexOf(true) : -1;
      const has = t && ci >= 0 && (f.side < 0 ? t.layers.slice(0, ci) : t.layers.slice(ce + 1)).some(l => l.fn === 'finish');
      if (!has) out.set(`${f.wall}:${f.side}`, { wall: f.wall, side: f.side });
    }
  }
  return [...out.values()].sort((a, b) => a.wall.localeCompare(b.wall) || a.side - b.side);
}

/** All wall faces around the rooms that receive finished readings (plaster is assumed for the whole room, as on site). */
export function finishedRoomFaces(rows: MappingRow[], accepted: Set<string>, idx: PlanIndex): { wall: string; side: -1 | 1 }[] {
  const rooms = new Set<string>();
  for (const r of rows) if (accepted.has(r.key) && (r.reading.datum ?? 'finished') === 'finished') for (const t of r.targets) if ((t.kind === 'side' || t.kind === 'offset') && t.room) rooms.add(t.room);
  return idx.rooms.filter(r => rooms.has(r.id)).flatMap(r => r.sides.flatMap(s => s.walls.map(w => ({ wall: w.id, side: w.side }))));
}

/** Assumed plaster on the gaps (one setLayer per face), so finished readings land on finish faces. */
export function plasterCommands(gaps: { wall: string; side: -1 | 1 }[], mm: number, workspace: string, plan: string): Envelope[] {
  return gaps.map(g => ({ type: 'floorplan.setLayer', target: `${workspace}/${plan}` as const, payload: { wall: g.wall, key: `finish:${g.side}`, value: mm } as unknown as Json,
    claim: { status: 'assumed', note: `Tynk przyjęty ${mm} mm – wymiary z budowy są na gotowo / assumed plaster for finished readings` }, label: `${g.wall} tynk ${mm}` }));
}

/** Ids of driving dimensions found in any part of the plan component (`dimensions: [{ id }]`). */
export function dimensionIds(parts: Record<string, unknown>): Set<string> {
  const ids = new Set<string>();
  for (const p of Object.values(parts)) {
    const ds = (p as { dimensions?: { id?: unknown }[] } | null)?.dimensions;
    if (Array.isArray(ds)) for (const d of ds) if (typeof d?.id === 'string') ids.add(d.id);
  }
  return ids;
}
