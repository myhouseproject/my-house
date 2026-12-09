// First set of building checks (WT 2026 + practice packs) on the data a floor plan already publishes: rooms with
// clear heights and names, openings with widths, heights and the rooms on each side. Pure and deterministic.
// Findings name the element, the rule (pack id + § reference, "do weryfikacji" where the pack says verify), a plain
// Polish message and a fix hint; law rules are errors, practice rules warnings – none of them blocks anything.
import { classifyRoom, ROOM_USE_LABEL, ROOM_USE_SYSTEM, VENT_MARKER, type RoomUse } from './classify';
import { citation, DERIVED, needsVerify, RULES, type RuleMeta, type RuleSeverity } from './pack';

export interface RoomFact {
  urn: string; id: string; name: string; area_m2: number; clearHeight_mm: number;
  uses: RoomUse[]; useSource: 'classification' | 'name' | 'none';
  /** Ventilation as set in the room inspector (Geometry.Level@1.4 `ventilation`); absent = not stated. */
  ventilation?: 'gravity' | 'mechanical' | 'none';
  /** Room is ventilated: the stated ventilation (gravity/mechanical) or – when not stated – a marker in the name,
   *  the classification code 'vent' or an opening label (fallback). */
  ventMarker: boolean;
  /** Additive (rebuild bug 6): rooms this one is open to – they share a boundary with no wall in between (a room
   *  separator, e.g. a kitchen zone in the living room). Daylight is checked for the open space as a whole. */
  openTo?: string[];
}
export interface OpeningFact {
  urn: string; id: string; kind: 'window' | 'door' | 'passage'; width_mm: number; height_mm: number;
  /** Ids of the rooms on each side (0–2). */
  rooms: string[];
  /** In an exterior wall (one room side, outside on the other). */
  exterior: boolean;
  label?: string;
}
export interface BuildingFacts { rooms: RoomFact[]; openings: OpeningFact[] }

export interface RuleOptions {
  /** Practice-pack rules on (default true). */
  practice?: boolean;
  /** The whole house has mechanical ventilation (MVHR / extract) – no "brak wentylacji" warnings. */
  mechanicalVentilation?: boolean;
}

/** Fix intent; the producer maps it to its own command (e.g. floorplan.setOpeningParam). */
export type FixIntent =
  | { kind: 'opening-width'; opening: string; value_mm: number }
  | { kind: 'room-height'; room: string; value_mm: number };

export interface Finding {
  /** Stable key, unique per producer: '<rule>:<element>[:<variant>]'. */
  key: string;
  rule: RuleMeta;
  severity: RuleSeverity;
  /** Element id (room or opening). */
  element: string;
  elementUrn: string;
  message: { pl: string; en: string };
  hint: { pl: string; en: string };
  source: { pl: string; en: string; verify: boolean };
  fix?: { label: { pl: string; en: string }; intent: FixIntent };
}

// ───────────── facts ─────────────
type Cls = readonly { system: string; code: string }[] | undefined;
/** The Geometry.Level@1.4 payload shape the rules read (structural – the contract type lives with its producer). */
export interface LevelLike {
  rooms: { urn: string; id: string; number: number; name: string; area_m2: number; clearHeight_mm: number; classification?: Cls; ventilation?: 'gravity' | 'mechanical' | 'none'; polygon?: readonly (readonly [number, number])[] }[];
  openings: { urn: string; id: string; type: 'window' | 'door' | 'passage'; host: string; width_mm: number; sill_mm: number; head_mm: number; rooms: number[]; label?: string }[];
  walls: { id: string; kind: string }[];
  /** Kernel PlanSolution (optional) – exterior walls are read from its wall kinds when present. */
  solution?: unknown;
}

export function factsFromLevel(g: LevelLike): BuildingFacts {
  const byNumber = new Map(g.rooms.map(r => [r.number, r.id]));
  const sol = g.solution as { walls?: { id: string; kind: string }[] } | undefined;
  const wallKind = new Map<string, string>([...g.walls.map(w => [w.id, w.kind] as const), ...(sol?.walls ?? []).map(w => [w.id, w.kind] as const)]);
  const openings: OpeningFact[] = g.openings.map(o => {
    const rooms = [...new Set(o.rooms.map(n => byNumber.get(n)).filter((x): x is string => !!x))];
    const hostKind = wallKind.get(o.host);
    const exterior = hostKind === 'exterior' || (rooms.length === 1 && hostKind !== 'partition');
    return { urn: o.urn, id: o.id, kind: o.type, width_mm: o.width_mm, height_mm: Math.max(0, o.head_mm - o.sill_mm), rooms, exterior, ...(o.label ? { label: o.label } : {}) };
  });
  const rooms: RoomFact[] = g.rooms.map(r => {
    const c = classifyRoom(r.name, r.classification ?? undefined);
    const code = r.classification?.find(x => x.system === ROOM_USE_SYSTEM)?.code ?? '';
    const v = r.ventilation === 'gravity' || r.ventilation === 'mechanical' || r.ventilation === 'none' ? r.ventilation : undefined;
    const ventMarker = v ? v !== 'none'
      : VENT_MARKER.test(r.name) || /\bvent\b/.test(code.replace(/[,+]/g, ' ')) || openings.some(o => o.rooms.includes(r.id) && !!o.label && VENT_MARKER.test(o.label));
    return { urn: r.urn, id: r.id, name: r.name, area_m2: r.area_m2, clearHeight_mm: r.clearHeight_mm, uses: c.uses, useSource: c.source, ...(v ? { ventilation: v } : {}), ventMarker };
  });
  const open = openNeighbours(g.rooms);
  for (const r of rooms) { const n = open.get(r.id); if (n?.length) r.openTo = n; }
  return { rooms, openings };
}

/** Length (mm) along which two room outlines touch (collinear, overlapping edges within 1 mm): rooms split only by a
 *  separator share their boundary line; rooms with a wall between them are a wall thickness apart. */
function sharedLength(p: readonly (readonly [number, number])[], q: readonly (readonly [number, number])[]): number {
  let t = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 1) continue;
    const ux = dx / L, uy = dy / L;
    for (let j = 0; j < q.length; j++) {
      const c = q[j], d = q[(j + 1) % q.length];
      const dc = Math.abs((c[0] - a[0]) * uy - (c[1] - a[1]) * ux), dd = Math.abs((d[0] - a[0]) * uy - (d[1] - a[1]) * ux);
      if (dc > 1 || dd > 1) continue;
      const tc = (c[0] - a[0]) * ux + (c[1] - a[1]) * uy, td = (d[0] - a[0]) * ux + (d[1] - a[1]) * uy;
      t += Math.max(0, Math.min(L, Math.max(tc, td)) - Math.max(0, Math.min(tc, td)));
    }
  }
  return t;
}
/** Room id → ids of the rooms it is open to (shared outline of at least 300 mm). */
function openNeighbours(rs: LevelLike['rooms']): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    const p = rs[i].polygon, q = rs[j].polygon;
    if (!p || !q || p.length < 3 || q.length < 3 || sharedLength(p, q) < 300) continue;
    out.set(rs[i].id, [...(out.get(rs[i].id) ?? []), rs[j].id]); out.set(rs[j].id, [...(out.get(rs[j].id) ?? []), rs[i].id]);
  }
  return out;
}
/** Open-plan spaces of a storey: room id → the space's key (its room ids sorted, joined with '+'), only for rooms
 *  open to at least one other room (a shared outline of 300 mm or more, e.g. a kitchen split off by a separator). */
export function openSpaceKeys(rs: { id: string; polygon?: readonly (readonly [number, number])[] }[]): Map<string, string> {
  const nb = openNeighbours(rs as LevelLike['rooms']), out = new Map<string, string>();
  for (const r of rs) {
    if (out.has(r.id) || !nb.has(r.id)) continue;
    const seen = new Set([r.id]), todo = [r.id];
    while (todo.length) for (const id of nb.get(todo.pop()!) ?? []) if (!seen.has(id)) { seen.add(id); todo.push(id); }
    const key = [...seen].sort().join('+');
    for (const id of seen) out.set(id, key);
  }
  return out;
}
/** The open space a room belongs to: the room and every room reachable through `openTo`, ids sorted. */
export function openSpace(r: RoomFact, byId: ReadonlyMap<string, RoomFact>): RoomFact[] {
  const seen = new Set([r.id]), todo = [r];
  while (todo.length) for (const id of todo.pop()!.openTo ?? []) { const x = byId.get(id); if (x && !seen.has(id)) { seen.add(id); todo.push(x); } }
  return [...seen].sort().map(id => byId.get(id)!);
}

// ───────────── helpers ─────────────
const m = (mm: number, d = 2) => (mm / 1000).toFixed(d);
const mPl = (mm: number, d = 2) => m(mm, d).replace('.', ',');
const num = (v: number, d = 2) => ({ pl: v.toFixed(d).replace('.', ','), en: v.toFixed(d) });
const EPS = 0.5;   // mm

/** Daylight verdict of one room: window area (width × height of each window opening) against 1/8 of the floor. */
export function daylight(windowArea_m2: number, floorArea_m2: number, minRatio = RULES.daylightRatio.params.min_ratio): { ratio: number; ok: boolean; required_m2: number } {
  const ratio = floorArea_m2 > 0 ? windowArea_m2 / floorArea_m2 : 0;
  return { ratio, ok: floorArea_m2 <= 0 || windowArea_m2 + 1e-9 >= floorArea_m2 * minRatio, required_m2: floorArea_m2 * minRatio };
}
/** Rooms that need daylight under the 1:8 rule: habitable rooms (rooms for people to stay in) only. */
export const needsDaylight = (uses: readonly RoomUse[]) => uses.includes('habitable');
/** 1:8 on the schedule's "Okna / podłoga [%]" number (the same figure the room schedule shows). */
export const daylightOkPct = (windowFloor_pct: number, minRatio = RULES.daylightRatio.params.min_ratio) => windowFloor_pct + 1e-9 >= minRatio * 100;

const label = (r: RoomFact | undefined) => (r ? `${r.id}${r.name ? ` ${r.name}` : ''}` : '');

// ───────────── checks ─────────────
export function checkBuilding(f: BuildingFacts, opts: RuleOptions = {}): Finding[] {
  const out: Finding[] = [];
  const practice = opts.practice !== false;
  const roomById = new Map(f.rooms.map(r => [r.id, r]));
  const has = (r: RoomFact | undefined, u: RoomUse) => !!r && r.uses.includes(u);
  const add = (rule: RuleMeta, element: { id: string; urn: string }, message: Finding['message'], hint: Finding['hint'], extra: Partial<Finding> = {}, variant = '') => {
    if (rule.kind === 'practice' && !practice) return;
    // policy: practice rules never report errors
    const severity: RuleSeverity = extra.severity ?? (rule.kind === 'practice' && rule.severity === 'error' ? 'warning' : rule.severity);
    out.push({ key: `${rule.id}:${element.id}${variant ? `:${variant}` : ''}`, rule, element: element.id, elementUrn: element.urn, message, hint,
      source: { pl: citation(rule, 'pl'), en: citation(rule, 'en'), verify: needsVerify(rule) }, ...extra, severity });
  };
  const windowsOf = (r: RoomFact) => f.openings.filter(o => o.kind === 'window' && o.rooms.includes(r.id));

  // 1. clear height of rooms for people (attic rules out of scope)
  {
    const R = RULES.hHabitable, min = R.params.min_m * 1000;
    for (const r of f.rooms) if (has(r, 'habitable') && r.clearHeight_mm > 0 && r.clearHeight_mm + EPS < min)
      add(R, r, { pl: `${label(r)}: wysokość w świetle ${mPl(r.clearHeight_mm)} m – dla pokoju wymagane co najmniej ${mPl(min)} m.`, en: `${label(r)}: clear height ${m(r.clearHeight_mm)} m – a habitable room needs at least ${m(min)} m.` },
        { pl: 'Podnieś wysokość pomieszczenia (strop, warstwy podłogi, sufit podwieszany) albo zmień jego funkcję.', en: 'Raise the room height (slab, floor build-up, suspended ceiling) or change its use.' },
        { fix: { label: { pl: `Ustaw wysokość ${mPl(min)} m`, en: `Set height ${m(min)} m` }, intent: { kind: 'room-height', room: r.id, value_mm: min } } });
  }

  // 2. daylight 1:8
  {
    const R = RULES.daylightRatio;
    for (const r of f.rooms) {
      if (!needsDaylight(r.uses) || r.area_m2 <= 0) continue;
      // an open space (rooms split only by separators, e.g. kitchen + living room) is lit as one room (rebuild bug 6)
      const space = openSpace(r, roomById), floor = space.reduce((t, x) => t + x.area_m2, 0);
      // one remark per open space: on its first room that needs daylight
      if (space.find(x => needsDaylight(x.uses) && x.area_m2 > 0) !== r) continue;
      const ws = f.openings.filter(o => o.kind === 'window' && o.rooms.some(id => space.some(x => x.id === id)));
      const area = ws.reduce((a, o) => a + (o.width_mm * o.height_mm) / 1e6, 0), d = daylight(area, floor);
      if (d.ok) continue;
      const a = num(area), req = num(d.required_m2), ratio = d.ratio > 0 ? `1:${(1 / d.ratio).toFixed(1)}` : '0';
      const with_ = space.length > 1 ? { pl: ` (razem z ${space.filter(x => x !== r).map(label).join(', ')})`, en: ` (together with ${space.filter(x => x !== r).map(label).join(', ')})` } : { pl: '', en: '' };
      add(R, r, ws.length
        ? { pl: `${label(r)}${with_.pl}: okna ${a.pl} m² przy podłodze ${num(floor).pl} m² (${ratio.replace('.', ',')}) – wymagane co najmniej 1:8, czyli ${req.pl} m².`, en: `${label(r)}${with_.en}: windows ${a.en} m² for ${num(floor).en} m² of floor (${ratio}) – at least 1:8 required, i.e. ${req.en} m².` }
        : { pl: `${label(r)}${with_.pl}: brak okna – pomieszczenie na pobyt ludzi wymaga okien o powierzchni co najmniej 1/8 podłogi (${num(floor).pl} m² → ${req.pl} m²).`, en: `${label(r)}${with_.en}: no window – a room for people needs windows of at least 1/8 of the floor (${num(floor).en} m² → ${req.en} m²).` },
        { pl: 'Powiększ okna lub dodaj okno (także dachowe). Liczy się powierzchnia otworu okiennego w świetle.', en: 'Enlarge the windows or add one (roof windows count). The clear window opening counts.' });
    }
    // a kitchen (not part of a habitable room) with no window at all
    const D = RULES.daylightDirect;
    for (const r of f.rooms) if (has(r, 'kitchen') && !has(r, 'habitable') && !openSpace(r, roomById).some(x => windowsOf(x).length))
      add(D, r, { pl: `${label(r)}: kuchnia bez okna – wymagane bezpośrednie światło dzienne.`, en: `${label(r)}: kitchen without a window – direct daylight required.` },
        { pl: 'Dodaj okno albo połącz kuchnię z pokojem z oknem (aneks).', en: 'Add a window or merge the kitchen into a room with a window.' });
  }

  // 3. doors: entrance, rooms for people and kitchens, bathrooms/WC
  const doors = f.openings.filter(o => o.kind === 'door');
  const entrance = (() => {
    const ext = doors.filter(o => o.exterior && !o.rooms.some(id => has(roomById.get(id), 'garage')));
    return ext.find(o => o.label && /wej|entr|główn|glown/i.test(o.label))
      ?? ext.find(o => o.rooms.some(id => has(roomById.get(id), 'circulation')))
      ?? [...ext].sort((a, b) => b.width_mm - a.width_mm || a.id.localeCompare(b.id))[0];
  })();
  // widths: the clear width of a door leaf = wall opening − frame allowance (library convention); heights are compared as
  // drawn (head − sill), leniently, because older plans store the leaf height there
  const doorCheck = (R: RuleMeta, o: OpeningFact, what: { pl: string; en: string }, variant = '') => {
    const w = R.params.w_m * 1000, h = R.params.h_m * 1000, frame = DERIVED.doorFrameAllowance_mm;
    const clear = Math.max(0, o.width_mm - frame);
    const narrow = clear + EPS < w, low = o.height_mm > 0 && o.height_mm + EPS < h;
    if (!narrow && !low) return;
    const size = { pl: `${mPl(clear)} × ${mPl(o.height_mm)} m (otwór w murze ${mPl(o.width_mm)} m)`, en: `${m(clear)} × ${m(o.height_mm)} m (wall opening ${m(o.width_mm)} m)` };
    const cm = Math.round(w / 10);
    add(R, o, { pl: `${what.pl} ${o.id}: światło ${size.pl} – wymagane co najmniej ${mPl(w)} × ${mPl(h)} m.`, en: `${what.en} ${o.id}: clear opening ${size.en} – at least ${m(w)} × ${m(h)} m required.` },
      { pl: `Zastosuj drzwi „${cm}” lub szersze (światło ościeżnicy ≥ ${mPl(w)} m, otwór w murze ≥ ${mPl(w + frame)} m).`, en: `Use a '${cm}' door or wider (frame clear width ≥ ${m(w)} m, wall opening ≥ ${m(w + frame)} m).` },
      narrow ? { fix: { label: { pl: `Zmień na drzwi ${cm} (otwór ${Math.round((w + frame) / 10)} cm)`, en: `Change to a ${cm} door (opening ${Math.round((w + frame) / 10)} cm)` }, intent: { kind: 'opening-width', opening: o.id, value_mm: w + frame } } } : {}, variant);
  };
  if (entrance) doorCheck(RULES.doorEntrance, entrance, { pl: 'Drzwi wejściowe', en: 'Entrance door' });
  for (const o of doors) {
    if (o === entrance) continue;
    const rs = o.rooms.map(id => roomById.get(id));
    const sanitary = rs.find(r => has(r, 'bathroom') || has(r, 'wc'));
    if (sanitary) { doorCheck(RULES.doorSanitary, o, { pl: `Drzwi do ${label(sanitary)}`, en: `Door to ${label(sanitary)}` }); continue; }
    const room = rs.find(r => has(r, 'habitable') || has(r, 'kitchen'));
    if (room) doorCheck(RULES.doorHabitable, o, { pl: `Drzwi do ${label(room)}`, en: `Door to ${label(room)}` });
  }

  // 4. garage: a vehicle door in an exterior wall; no door straight into a room for people
  for (const g of f.rooms.filter(r => has(r, 'garage'))) {
    const own = f.openings.filter(o => o.kind !== 'window' && o.rooms.includes(g.id));
    const gates = own.filter(o => o.exterior && (o.width_mm + EPS >= DERIVED.vehicleDoorMin_mm || (!!o.label && /bram|gara|garage/i.test(o.label))));
    const R = RULES.garageDoor, w = R.params.w_m * 1000, h = R.params.h_m * 1000;
    const req = { pl: `${mPl(w)} × ${mPl(h)} m`, en: `${m(w)} × ${m(h)} m` };
    const preset = { pl: `„Brama garażowa ${Math.round(w / 10)} × 212”`, en: `'Garage door ${Math.round(w / 10)} × 212'` };
    if (!gates.length)
      add(R, g, { pl: `${label(g)}: brak bramy wjazdowej – garaż potrzebuje wjazdu lub bramy w ścianie zewnętrznej o wymiarach w świetle co najmniej ${req.pl}.`, en: `${label(g)}: no vehicle entrance – a garage needs an entrance or door in an exterior wall of at least ${req.en} in the clear.` },
        { pl: `Wstaw bramę garażową (np. ${preset.pl}) w ścianie zewnętrznej garażu – narzędzie Otwór, rodzaj Drzwi.`, en: `Insert a garage door (e.g. ${preset.en}) in an exterior wall of the garage – Opening tool, kind Door.` },
        {}, 'no-gate');
    else for (const o of gates) {
      const narrow = o.width_mm + EPS < w, low = o.height_mm > 0 && o.height_mm + EPS < h;
      if (!narrow && !low) continue;
      add(R, o, { pl: `Brama ${o.id} garażu ${label(g)}: ${mPl(o.width_mm)} × ${mPl(o.height_mm)} m – wymagane co najmniej ${req.pl} w świetle.`, en: `Garage door ${o.id} of ${label(g)}: ${m(o.width_mm)} × ${m(o.height_mm)} m – at least ${req.en} in the clear required.` },
        { pl: `Zastosuj bramę o wymiarach w świetle co najmniej ${req.pl} (np. ${preset.pl} lub szerszą).`, en: `Use a door of at least ${req.en} in the clear (e.g. ${preset.en} or wider).` },
        narrow ? { fix: { label: { pl: `Poszerz bramę do ${mPl(w)} m`, en: `Widen the door to ${m(w)} m` }, intent: { kind: 'opening-width', opening: o.id, value_mm: w } } } : {});
    }
    for (const o of own.filter(x => !x.exterior)) {
      const other = o.rooms.map(id => roomById.get(id)).find(r => r && r.id !== g.id && has(r, 'habitable'));
      if (!other) continue;
      const S = RULES.garageSeparation;
      add(S, o, { pl: `Drzwi ${o.id} prowadzą z garażu ${label(g)} wprost do ${label(other)} – wymagane drzwi EI ${S.params.ei} i oddzielenie REI ${S.params.rei}; zwykle wejście przez przedsionek lub komunikację.`, en: `Door ${o.id} leads from garage ${label(g)} straight into ${label(other)} – an EI ${S.params.ei} door and REI ${S.params.rei} separation are required; usually via a lobby or hall.` },
        { pl: 'Przenieś drzwi do korytarza/przedsionka albo zastosuj drzwi EI 30 samozamykające i ściany REI 60.', en: 'Move the door to a hall/lobby or use a self-closing EI 30 door and REI 60 walls.' },
        { severity: 'warning' }, 'to-habitable');
      if (practice) add(RULES.garageDoorPractice, o, { pl: `Drzwi ${o.id} garaż–dom: sprawdź klasę EI 30 i samozamykacz; pokój otwarty do garażu nie jest zalecany.`, en: `Garage-to-house door ${o.id}: check EI 30 and a self-closer; a room opening into the garage is not recommended.` },
        { pl: 'Zalecane EI 30, uszczelnione przejścia, brak sypialni otwartej do garażu.', en: 'Recommended EI 30, sealed penetrations, no bedroom opening into the garage.' });
    }
  }

  // 5. ventilation of bathrooms, WCs and kitchens (WT 2026 §146 ust. 2, §149 ust. 2): a window or a stated/marked
  // ventilation clears it; a room explicitly set to "brak" is reported even with a window (it is the extract side)
  if (!opts.mechanicalVentilation) {
    const R = RULES.ventWetRooms;
    const setIt = { pl: 'Zaznacz pomieszczenie na rzucie i ustaw „Wentylacja”: grawitacyjna (kanał wywiewny) lub mechaniczna (wentylator, rekuperacja).', en: 'Select the room on the plan and set "Ventilation": gravity (extract duct) or mechanical (fan, MVHR).' };
    for (const r of f.rooms) {
      if (!(has(r, 'bathroom') || has(r, 'wc') || has(r, 'kitchen'))) continue;
      const what = has(r, 'kitchen') ? { pl: 'kuchnia', en: 'kitchen' } : { pl: 'pomieszczenie sanitarne', en: 'sanitary room' };
      if (r.ventilation === 'none')
        add(R, r, { pl: `${label(r)}: wentylacja ustawiona na „brak” – ${what.pl} wymaga wywiewu (powietrze przepływa z pokoi do kuchni i pomieszczeń sanitarnych).`, en: `${label(r)}: ventilation set to "none" – the ${what.en} needs extract (air flows from the rooms to the kitchen and sanitary rooms).` },
          { pl: `Dodaj kanał wentylacji grawitacyjnej lub wentylator wywiewny. ${setIt.pl}`, en: `Add a gravity duct or an extract fan. ${setIt.en}` }, { severity: 'warning' }, 'none');
      else if (!r.ventMarker && !windowsOf(r).length)
        add(R, r, { pl: `${label(r)}: brak wentylacji – ${what.pl} nie ma okna ani ustawionej wentylacji (wywiewu).`, en: `${label(r)}: no ventilation – the ${what.en} has no window and no ventilation set (extract).` },
          { pl: `${setIt.pl} Bez kanału lub wentylatora dodaj go w projekcie.`, en: `${setIt.en} Without a duct or fan, add one to the design.` },
          { severity: 'warning' });
    }
  }

  // 6. rooms the rules cannot classify (one info per room)
  for (const r of f.rooms) if (r.useSource === 'none')
    out.push({ key: `rules.unclassified:${r.id}`, rule: { ...RULES.hHabitable, id: 'rules.room-use', kind: 'practice', severity: 'info', confidence: 'high', title: { pl: 'Funkcja pomieszczenia', en: 'Room use' }, params: {} },
      severity: 'info', element: r.id, elementUrn: r.urn,
      message: { pl: `${r.id}: nieznana funkcja pomieszczenia – wybierz „Funkcja pomieszczenia” we Właściwościach albo nadaj nazwę (np. „Sypialnia”, „Łazienka”, „Garaż”), aby sprawdzić wymagania WT.`, en: `${r.id}: unknown room use – pick "Room use" in Properties or name the room (e.g. "Bedroom", "Bathroom", "Garage") so the WT requirements can be checked.` },
      hint: { pl: `Rozpoznawane funkcje: ${Object.values(ROOM_USE_LABEL).map(x => x.pl).join(', ')}.`, en: `Recognised uses: ${Object.values(ROOM_USE_LABEL).map(x => x.en).join(', ')}.` },
      source: { pl: 'my-house · klasyfikacja pomieszczeń', en: 'my-house · room classification', verify: false } });

  const rank = { error: 0, warning: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.key.localeCompare(b.key));
}
