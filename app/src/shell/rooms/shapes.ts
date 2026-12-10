// Room shapes and the room specification (owner request 2026-12-10): a room can start from a shape of the library
// (rectangle, L, U, T, cut corner) or from sizes typed in cells, also readable as YAML. Both give the same spec,
// which becomes walls, one room, a door and a window on the room's own floor plan – plain floor plan commands in ONE
// changeset, so undo, history and every editor keep working. Pure: no runtime, no React.
// Coordinates: mm, y down (as the floor plan), outline clockwise from the top-left corner; walls are lettered A, B,
// C… in that order (the wall table of the start view).

export type ShapeId = 'rect' | 'L' | 'U' | 'T' | 'cut' | 'custom';
/** Shapes of the library (the picker); 'custom' comes from the wall table (feature 1). */
export const SHAPES: ShapeId[] = ['rect', 'L', 'U', 'T', 'cut'];
type P = [number, number];

export interface RoomSpec {
  name: string;
  shape: ShapeId;
  /** Interior size, mm: overall width (x) and length (y). */
  width: number;
  length: number;
  /** The cut-out of L / U / T / cut corner, mm: its width (x) and depth (y). For the cut corner only `cutW`. */
  cutW: number;
  cutL: number;
  /** Clear height, mm. */
  ceiling: number;
  /** Door and window on a wall (index from 0 = wall A), centred on the wall; null = none. */
  door: { wall: number; width: number } | null;
  window: { wall: number; width: number; sill: number } | null;
  /** Custom shape (feature 1, wall table): each wall's interior length and the inside angle at its END corner (90 =
   *  square, 135 = a cut corner, 270 = an inside corner), clockwise from wall A. The last wall closes the outline:
   *  its length and both angles touching it follow from the others. */
  turns?: { len: number; angle: number }[];
  /** Per wall (index = wall letter): its height (top above the floor) and total thickness, mm, when not the default. */
  wallProps?: ({ height?: number; thickness?: number } | null)[];
}

/** Which cut-out sizes a shape uses (the cells show only these). */
export const SHAPE_CUTS: Record<ShapeId, ('cutW' | 'cutL')[]> = { rect: [], L: ['cutW', 'cutL'], U: ['cutW', 'cutL'], T: ['cutW', 'cutL'], cut: ['cutW'], custom: [] };

/** A sensible spec for a shape and a starting size (cut-outs about a third of the room). */
export function defaultSpec(name: string, shape: ShapeId, size: [number, number], ceiling = 2600): RoomSpec {
  const [w, l] = size, r = (v: number) => Math.round(v / 100) * 100;
  const s: RoomSpec = { name, shape, width: w, length: l, ceiling, cutW: shape === 'T' || shape === 'U' ? r(w / 3) : shape === 'cut' ? r(Math.min(w, l) * 0.4) : r(w * 0.4), cutL: r(l * 0.4), door: null, window: null };
  // window on the longest wall, door on the longest other wall where one fits (as wide as possible up to 90 cm)
  const walls = wallsOf(s).map((x, i) => ({ ...x, i })).sort((a, b) => b.length - a.length || a.i - b.i);
  const win = walls[0], withWin: RoomSpec = { ...s, window: { wall: win.i, width: Math.min(1500, r(win.length * 0.4)), sill: 900 } };
  for (const w of walls.slice(1)) for (let dw = 900; dw >= 600; dw -= 50) {
    const c = { ...withWin, door: { wall: w.i, width: dw } };
    if (!validateSpec(c).door) return c;
  }
  return withWin;
}

/** Interior outline (finished faces), clockwise from the top-left corner. Assumes a valid spec. */
export function outline(s: RoomSpec): P[] {
  const { width: W, length: L, cutW: C, cutL: D } = s;
  switch (s.shape) {
    case 'custom': return customOutline(s.turns ?? []);
    case 'rect': return [[0, 0], [W, 0], [W, L], [0, L]];
    case 'L': return [[0, 0], [W - C, 0], [W - C, D], [W, D], [W, L], [0, L]];                       // cut top right
    case 'U': { const a = (W - C) / 2, b = (W + C) / 2;                                               // notch in the bottom middle
      return [[0, 0], [W, 0], [W, L], [b, L], [b, L - D], [a, L - D], [a, L], [0, L]]; }
    case 'T': { const a = (W - C) / 2, b = (W + C) / 2;                                               // bar of depth D on top, stem below
      return [[0, 0], [W, 0], [W, D], [b, D], [b, L], [a, L], [a, D], [0, D]]; }
    case 'cut': return [[0, 0], [W - C, 0], [W, C], [W, L], [0, L]];                                  // 45° corner top right
  }
}

/** Custom outline from the wall table: walk from (0,0) heading +x; after each wall turn right by 180° − angle (y down,
 *  clockwise). The last given wall is replaced by the closing one, so the outline always closes. Rounded to 0.1 mm. */
export function customOutline(turns: { len: number; angle: number }[]): P[] {
  const pts: P[] = [[0, 0]];
  let h = 0, x = 0, y = 0;
  for (let i = 0; i < turns.length - 1; i++) {
    x += turns[i].len * Math.cos(h); y += turns[i].len * Math.sin(h);
    pts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    h += ((180 - turns[i].angle) * Math.PI) / 180;
  }
  return pts;
}

/** The wall table of any spec as lengths and inside angles (end corner of each wall), from its outline. */
export function turnsOf(s: RoomSpec): { len: number; angle: number }[] { return turnsFromPoints(outline(s)); }

/** Lengths and inside angles of a clockwise outline (y down), wall by wall from its first corner. */
export function turnsFromPoints(o: P[]): { len: number; angle: number }[] {
  const n = o.length;
  return o.map((a, i) => {
    const b = o[(i + 1) % n], c = o[(i + 2) % n];
    const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let turn = ((h2 - h1) * 180) / Math.PI; while (turn <= -180) turn += 360; while (turn > 180) turn -= 360;
    return { len: Math.round(len(a, b)), angle: Math.round((180 - turn) * 10) / 10 };
  });
}

/** The same room as a custom shape (the wall table becomes the source of the outline). Keeps doors, windows, props. */
export function toCustom(s: RoomSpec): RoomSpec {
  if (s.shape === 'custom') return s;
  return { ...s, shape: 'custom', turns: turnsOf(s) };
}

/** Set one wall's length or angle in the table (turns the spec custom; the bounding size follows). */
export function setTurn(s: RoomSpec, i: number, patch: { len?: number; angle?: number }): RoomSpec {
  const c = toCustom(s);
  const turns = (c.turns ?? []).map((t, j) => (j === i ? { ...t, ...patch } : t));
  const next = { ...c, turns };
  const o = outline(next), xs = o.map(p => p[0]), ys = o.map(p => p[1]);
  return { ...next, width: Math.round(Math.max(...xs) - Math.min(...xs)), length: Math.round(Math.max(...ys) - Math.min(...ys)) };
}

const thicknessOf = (s: RoomSpec, i: number) => s.wallProps?.[i]?.thickness ?? ROOM_WALL.thickness;

export const wallLetter = (i: number) => String.fromCharCode(65 + (i % 26));
const len = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The wall table: letter and interior length of each wall, in outline order. */
export function wallsOf(s: RoomSpec): { letter: string; length: number }[] {
  const o = outline(s);
  return o.map((a, i) => ({ letter: wallLetter(i), length: Math.round(len(a, o[(i + 1) % o.length])) }));
}

export const area_m2 = (s: RoomSpec) => { const o = outline(s); let a = 0; for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2 / 1e6; };

/** Problems of a spec, by field (empty = can be built). Messages are i18n keys. */
export function validateSpec(s: RoomSpec): Partial<Record<keyof RoomSpec, string>> {
  const e: Partial<Record<keyof RoomSpec, string>> = {};
  const MIN = 600;
  if (s.shape === 'custom') {
    const o = outline(s), n = o.length;
    if (n < 3 || (s.turns ?? []).slice(0, -1).some(t => !(t.len >= 300) || t.len > 50000 || !(t.angle > 0 && t.angle < 360))) e.turns = 'room.err.walls';
    else if (o.some((a, i) => len(a, o[(i + 1) % n]) < 300) || selfCrossing(o) || signedArea(o) <= 0) e.turns = 'room.err.close';
    if (!(s.ceiling >= 1800) || s.ceiling > 8000) e.ceiling = 'room.err.ceiling';
    for (const w of s.wallProps ?? []) if (w && ((w.thickness !== undefined && !(w.thickness >= 60 && w.thickness <= 600)) || (w.height !== undefined && !(w.height >= 300 && w.height <= 8000)))) e.wallProps = 'room.err.wallProps';
    if (!e.turns) openingErrors(s, e);
    return e;
  }
  for (const w of s.wallProps ?? []) if (w && ((w.thickness !== undefined && !(w.thickness >= 60 && w.thickness <= 600)) || (w.height !== undefined && !(w.height >= 300 && w.height <= 8000)))) e.wallProps = 'room.err.wallProps';
  if (!(s.width >= MIN) || s.width > 50000) e.width = 'room.err.size';
  if (!(s.length >= MIN) || s.length > 50000) e.length = 'room.err.size';
  if (!(s.ceiling >= 1800) || s.ceiling > 8000) e.ceiling = 'room.err.ceiling';
  // a cut-out leaves at least 45 cm of room beside it (on both sides for U and T)
  const side = 450, cuts = SHAPE_CUTS[s.shape];
  const maxW = s.shape === 'U' || s.shape === 'T' ? s.width - 2 * side : s.shape === 'cut' ? Math.min(s.width, s.length) - 300 : s.width - side;
  if (cuts.includes('cutW') && !(s.cutW >= 300 && s.cutW <= maxW)) e.cutW = 'room.err.cut';
  if (cuts.includes('cutL') && !(s.cutL >= 300 && s.cutL <= s.length - side)) e.cutL = 'room.err.cut';
  if (!e.width && !e.length && !e.cutW && !e.cutL) openingErrors(s, e);
  return e;
}

function openingErrors(s: RoomSpec, e: Partial<Record<keyof RoomSpec, string>>) {
    // an opening fits within the shorter of the wall's finished face and its axis (the axis stops half a wall short
    // of the face next to an inside corner), with 5 cm to spare at each end
    const o = outline(s), ax = axisOutline(o, o.map((_, i) => thicknessOf(s, i))), n = o.length;
    const room = (i: number) => len(o[i], o[(i + 1) % n]) - 100;
    const fits = (i: number, w: number) => { if (!(i >= 0 && i < n) || w > room(i)) return false; const a = alongOf(o, ax, i, w); return a >= 50 && a + w <= len(ax[i], ax[(i + 1) % n]) - 50; };
    if (s.door && (s.door.width < 600 || !fits(s.door.wall, s.door.width))) e.door = 'room.err.opening';
    if (s.window && (s.window.width < 300 || !fits(s.window.wall, s.window.width) || s.window.sill < 0 || s.window.sill > s.ceiling - 500)) e.window = 'room.err.opening';
    if (s.door && s.window && s.door.wall === s.window.wall && s.door.width + s.window.width > room(s.door.wall) - 200) e.window = 'room.err.sameWall';
  }

const signedArea = (o: P[]) => { let a = 0; for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
/** Do two non-adjacent edges of the outline cross or touch (a corner on another wall, walls overlapping)? */
function selfCrossing(o: P[]): boolean {
  const n = o.length, E = 0.5;
  const cr = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const onSeg = (a: P, b: P, p: P) => Math.abs(cr(a, b, p)) <= E * len(a, b) && p[0] >= Math.min(a[0], b[0]) - E && p[0] <= Math.max(a[0], b[0]) + E && p[1] >= Math.min(a[1], b[1]) - E && p[1] <= Math.max(a[1], b[1]) + E;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    const a = o[i], b = o[(i + 1) % n], c = o[j], d = o[(j + 1) % n];
    const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    if (onSeg(c, d, a) || onSeg(c, d, b) || onSeg(a, b, c) || onSeg(a, b, d)) return true;
  }
  return false;
}

/** Wall type of a room drawn on its own floor: a 12 cm partition (150 mm with plaster both sides). */
export const ROOM_WALL = { type: 'DZ-12', thickness: 150 } as const;

/** Wall axes: the interior outline moved out by half the wall thickness (edge lines offset, then intersected). */
export function axisOutline(o: P[], t: number | number[]): P[] {
  const n = o.length;
  const lines = o.map((a, i) => {
    const h = (Array.isArray(t) ? t[i] ?? ROOM_WALL.thickness : t) / 2;
    const b = o[(i + 1) % n], d = len(a, b), u: P = [(b[0] - a[0]) / d, (b[1] - a[1]) / d], nn: P = [u[1], -u[0]];   // outward for clockwise, y down
    return { p: [a[0] + nn[0] * h, a[1] + nn[1] * h] as P, u };
  });
  return lines.map((l1, i) => {
    const l0 = lines[(i - 1 + n) % n];
    const den = l0.u[0] * l1.u[1] - l0.u[1] * l1.u[0];
    if (Math.abs(den) < 1e-9) return l1.p;
    const k = ((l1.p[0] - l0.p[0]) * l1.u[1] - (l1.p[1] - l0.p[1]) * l1.u[0]) / den;
    return [Math.round((l0.p[0] + l0.u[0] * k) * 10) / 10, Math.round((l0.p[1] + l0.u[1] * k) * 10) / 10] as P;
  });
}

/** Distance along wall i's axis to the start of an opening of width w centred on the wall's finished face. */
function alongOf(o: P[], ax: P[], i: number, w: number): number {
  const n = o.length, a = ax[i], b = ax[(i + 1) % n], d = len(a, b), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  const m = [(o[i][0] + o[(i + 1) % n][0]) / 2, (o[i][1] + o[(i + 1) % n][1]) / 2];
  return Math.round((m[0] - a[0]) * u[0] + (m[1] - a[1]) * u[1] - w / 2);
}

/** Seed point of the room: inside the solid top-left part of every shape. */
function seedOf(s: RoomSpec): P {
  if (s.shape === 'custom') {
    // a point 200 mm inside the middle of the longest wall that lies inside the outline
    const o = outline(s), n = o.length;
    const inside = (p: P) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const a = o[i], b = o[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    const order = o.map((a, i) => ({ i, l: len(a, o[(i + 1) % n]) })).sort((x, y) => y.l - x.l);
    for (const { i } of order) {
      const a = o[i], b = o[(i + 1) % n], d = len(a, b), u: P = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
      const k = Math.min(200, d / 4), p: P = [Math.round((a[0] + b[0]) / 2 - u[1] * k), Math.round((a[1] + b[1]) / 2 + u[0] * k)];
      if (inside(p)) return p;
    }
    return o[0];
  }
  const a = s.shape === 'L' || s.shape === 'cut' ? s.width - s.cutW : s.shape === 'U' ? (s.width - s.cutW) / 2 : s.width;
  const b = s.shape === 'T' ? s.cutL : s.length;
  return [Math.round(Math.min(400, a / 2)), Math.round(Math.min(400, b / 2))];
}

export interface Cmd { type: string; target: string; payload: Record<string, unknown> }

/** Floor plan commands that build the room on an empty plan (target `ws/planId`). */
export function specCommands(s: RoomSpec, target: string): Cmd[] {
  const o = outline(s), ax = axisOutline(o, o.map((_, i) => thicknessOf(s, i))), n = o.length;
  const cmds: Cmd[] = ax.map((a, i) => ({ type: 'floorplan.addWall', target, payload: { id: `W${i + 1}`, kind: 'partition', type: ROOM_WALL.type, a, b: ax[(i + 1) % n], reference: 'axis' } }));
  cmds.push({ type: 'floorplan.addRoom', target, payload: { id: 'R01', number: 1, name: s.name, seed: seedOf(s) } });
  // the level follows the room: walls 25 cm above the ceiling (slab), so a tall room is not taller than its walls
  cmds.push({ type: 'floorplan.setLevel', target, payload: { ceiling: Math.round(s.ceiling), wallTop: Math.round(s.ceiling) + 250 } });
  cmds.push({ type: 'floorplan.setRoom', target, payload: { room: 'R01', clearHeight: Math.round(s.ceiling) } });
  // feature 1: walls of another thickness (core = total minus 2 × 15 mm plaster) or a lower top than the level's
  for (let i = 0; i < n; i++) {
    const w = s.wallProps?.[i];
    if (w?.thickness !== undefined && w.thickness !== ROOM_WALL.thickness) cmds.push({ type: 'floorplan.setThickness', target, payload: { wall: `W${i + 1}`, value: Math.max(30, Math.round(w.thickness) - 30) } });
    if (w?.height !== undefined) cmds.push({ type: 'floorplan.setWallHeights', target, payload: { wall: `W${i + 1}`, top: Math.round(w.height) } });
  }
  const along = (i: number, w: number) => alongOf(o, ax, i, w);
  if (s.door) cmds.push({ type: 'floorplan.addOpening', target, payload: { id: 'D1', host: `W${s.door.wall + 1}`, kind: 'door', along: along(s.door.wall, s.door.width), width: s.door.width, sill: 0, head: Math.min(2050, s.ceiling - 100), swing: 'L', side: 1 } });
  if (s.window) cmds.push({ type: 'floorplan.addOpening', target, payload: { id: 'O1', host: `W${s.window.wall + 1}`, kind: 'window', along: along(s.window.wall, s.window.width), width: s.window.width, sill: s.window.sill, head: Math.min(s.window.sill + 1500, s.ceiling - 200) } });
  return cmds;
}

// ---------- the spec as text (YAML view of the cells) ----------
const cm = (mm: number) => Math.round(mm / 10);
/** Plain object written as YAML in the start view (sizes in cm, walls by letter). */
export function specToDoc(s: RoomSpec): Record<string, unknown> {
  return {
    room: s.name, shape: s.shape,
    width_cm: cm(s.width), length_cm: cm(s.length),
    ...(SHAPE_CUTS[s.shape].includes('cutW') ? { cut_width_cm: cm(s.cutW) } : {}),
    ...(SHAPE_CUTS[s.shape].includes('cutL') ? { cut_depth_cm: cm(s.cutL) } : {}),
    ceiling_cm: cm(s.ceiling),
    door: s.door ? { wall: wallLetter(s.door.wall), width_cm: cm(s.door.width) } : 'none',
    window: s.window ? { wall: wallLetter(s.window.wall), width_cm: cm(s.window.width), sill_cm: cm(s.window.sill) } : 'none',
    ...(s.shape === 'custom' || s.wallProps?.some(Boolean) ? { walls: (s.shape === 'custom' ? s.turns ?? [] : wallsOf(s).map(w => ({ len: w.length, angle: 0 }))).map((t, i) => ({
      wall: wallLetter(i), ...(s.shape === 'custom' ? { length_cm: cm(t.len), angle: t.angle } : {}),
      ...(s.wallProps?.[i]?.height !== undefined ? { height_cm: cm(s.wallProps[i]!.height!) } : {}),
      ...(s.wallProps?.[i]?.thickness !== undefined ? { thickness_cm: cm(s.wallProps[i]!.thickness!) } : {}),
    })) } : {}),
  };
}

/** Back from the text: unknown or missing keys keep the current values; a wrong value throws (shown in the view). */
export function docToSpec(doc: unknown, base: RoomSpec): RoomSpec {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('room.err.yaml');
  const d = doc as Record<string, unknown>;
  const num = (v: unknown, fb: number) => { if (v === undefined) return fb; const x = Number(v); if (!Number.isFinite(x)) throw new Error('room.err.yaml'); return Math.round(x * 10); };
  const wall = (v: unknown, fb: number) => { if (v === undefined) return fb; const i = String(v).trim().toUpperCase().charCodeAt(0) - 65; if (!(i >= 0 && i < 26)) throw new Error('room.err.yaml'); return i; };
  const shape = d.shape === undefined ? base.shape : String(d.shape);
  if (!(SHAPES as string[]).includes(shape) && shape !== 'custom') throw new Error('room.err.yaml');
  // walls: [{ wall: A, length_cm, angle, height_cm, thickness_cm }] – lengths and angles for a custom shape
  let turns = base.turns, wallProps = base.wallProps;
  if (d.walls !== undefined) {
    if (!Array.isArray(d.walls)) throw new Error('room.err.yaml');
    const rows = d.walls.map(r => (r && typeof r === 'object' ? r as Record<string, unknown> : (() => { throw new Error('room.err.yaml'); })()));
    const fbT = base.shape === 'custom' ? base.turns ?? [] : turnsOf(base);
    if (shape === 'custom') turns = rows.map((r, i) => ({ len: num(r.length_cm, fbT[i]?.len ?? 3000), angle: r.angle === undefined ? fbT[i]?.angle ?? 90 : (() => { const a = Number(r.angle); if (!Number.isFinite(a)) throw new Error('room.err.yaml'); return a; })() }));
    wallProps = rows.map((r, i) => {
      const h = r.height_cm === undefined ? undefined : num(r.height_cm, 0), t = r.thickness_cm === undefined ? undefined : num(r.thickness_cm, 0);
      return h === undefined && t === undefined ? (base.wallProps?.[i] ?? null) : { ...(h !== undefined ? { height: h } : {}), ...(t !== undefined ? { thickness: t } : {}) };
    });
  } else if (shape === 'custom' && base.shape !== 'custom') turns = turnsOf(base);
  const open = (v: unknown) => v === undefined ? undefined : v === null || v === 'none' || v === false ? null : typeof v === 'object' ? v as Record<string, unknown> : (() => { throw new Error('room.err.yaml'); })();
  const dr = open(d.door), wn = open(d.window);
  const bd = base.door ?? { wall: 0, width: 900 }, bw = base.window ?? { wall: 0, width: 1200, sill: 900 };
  return {
    name: typeof d.room === 'string' && d.room.trim() ? d.room.trim() : base.name,
    shape: shape as ShapeId,
    width: num(d.width_cm, base.width), length: num(d.length_cm, base.length),
    cutW: num(d.cut_width_cm, base.cutW), cutL: num(d.cut_depth_cm, base.cutL), ceiling: num(d.ceiling_cm, base.ceiling),
    door: dr === undefined ? base.door : dr === null ? null : { wall: wall(dr.wall, bd.wall), width: num(dr.width_cm, bd.width) },
    window: wn === undefined ? base.window : wn === null ? null : { wall: wall(wn.wall, bw.wall), width: num(wn.width_cm, bw.width), sill: num(wn.sill_cm, bw.sill) },
    ...(shape === 'custom' && turns ? { turns } : {}),
    ...(wallProps?.some(Boolean) ? { wallProps } : {}),
  };
}
