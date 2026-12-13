// Floor plan commands – the catalogue of every command in commands.api.ts: type, schema, describe and examples (the
// palette, the bus and the AI tool schemas read them). The bodies are in commands.impl.ts.
import { z } from 'zod';
import type { ApplyContext, Parts } from '../../sdk';
import { defineCommand, fmtMm, lazyCommandBodies } from '../../sdk';
import type { FloorplanCommands as C } from './commands.api';
import { planParts } from './plan-model';
import { ROOM_USES } from '../../kernel/rules/classify';
import { BuildStageSchema } from '../../contracts/stages';

/** 'myhouse.use' code: comma-separated room uses (kernel/rules/classify.ts ROOM_USES), '' = read the use from the name. */
const USE_ONE = ROOM_USES.join('|'), USE_CODE = new RegExp(`^((${USE_ONE})(,(${USE_ONE}))*)?$`);
const VENT_PL = { gravity: 'grawitacyjna', mechanical: 'mechaniczna', none: 'brak', auto: 'nieokreślona' } as const;

/** The bodies (update/apply) live in commands.impl.ts, a lazy chunk loaded with the editor or right after a workspace
 *  opens (boot budget); this module keeps the catalogue: type, schema, describe, examples. */
export const bodies = lazyCommandBodies('Floor plan commands', () => import('./commands.impl'));

const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const Side = z.union([z.literal(-1), z.literal(1)]);
const Face = z.object({ wall: z.string(), side: Side, face: z.enum(['core', 'finish', 'axis']) });
const Kind = z.enum(['exterior', 'structural', 'partition', 'column']);
const Ref = z.enum(['axis', 'core:-1', 'core:1', 'finish:-1', 'finish:1']);
const Fn = z.enum(['core', 'finish', 'insulation', 'membrane', 'air']);
/** Additive: a Catalog wall type carried with the command that first uses it (copied into the plan by Edit.ensureType). */
const TypeDef = z.object({ id: z.string().min(1), name: z.string(), priority: z.number().finite(), layers: z.array(z.object({ name: z.string(), material: z.string(), thickness: z.number().finite().nonnegative(), fn: Fn })).min(1) });
const OKind = z.enum(['window', 'door', 'passage', 'niche']);
const len = z.number().finite();
const pos = z.number().finite().positive();
const sign = (v: number, l: 'pl' | 'en') => (v > 0 ? '+' : '') + fmtMm(v, l);
const L = (l: 'pl' | 'en', pl: string, en: string) => (l === 'pl' ? pl : en);
const first = <T>(xs: T[]): T[] => xs.slice(0, 1);
const parts0 = (parts: Readonly<Parts>) => planParts(parts);
const firstWall = (parts: Readonly<Parts>) => first(parts0(parts).walls.walls);
const firstAxisWall = (parts: Readonly<Parts>) => first(parts0(parts).walls.walls.filter(w => w.axis && w.line));
const firstOpening = (parts: Readonly<Parts>) => first(parts0(parts).openings.openings);
const firstRoom = (parts: Readonly<Parts>) => first(parts0(parts).rooms.rooms);

// ───────────── existing (R0) ─────────────
export const moveWall = defineCommand<C['floorplan.moveWall']>({
  type: 'floorplan.moveWall', schema: z.object({ wall: z.string(), delta: len }),
  apply: bodies.apply('floorplan.moveWall'),
  describe: (p, l) => L(l, `Przesuń ${p.wall} o ${sign(p.delta, l)}`, `Move ${p.wall} by ${sign(p.delta, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, delta: 52.6 })),
});
export const setWallLine = defineCommand<C['floorplan.setWallLine']>({
  type: 'floorplan.setWallLine', schema: z.object({ wall: z.string(), value: len, expression: z.string().optional() }),
  apply: bodies.apply('floorplan.setWallLine'),
  describe: (p, l) => L(l, `Oś ${p.wall} = ${fmtMm(p.value, l)}`, `${p.wall} axis = ${fmtMm(p.value, l)}`),
  examples: parts => firstAxisWall(parts).map(w => ({ wall: w.id, value: w.line!.value + 100 })),
});
export const setThickness = defineCommand<C['floorplan.setThickness']>({
  type: 'floorplan.setThickness', schema: z.object({ wall: z.string(), value: pos, expression: z.string().optional() }),
  apply: bodies.apply('floorplan.setThickness'),
  describe: (p, l) => L(l, `Grubość muru ${p.wall} = ${fmtMm(p.value, l)}`, `${p.wall} core thickness = ${fmtMm(p.value, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, value: (w.layers?.core?.value ?? 200) + 20 })),
});
export const moveOpening = defineCommand<C['floorplan.moveOpening']>({
  type: 'floorplan.moveOpening', schema: z.object({ opening: z.string(), delta: len }),
  apply: bodies.apply('floorplan.moveOpening'),
  describe: (p, l) => L(l, `Przesuń ${p.opening} o ${sign(p.delta, l)}`, `Move ${p.opening} by ${sign(p.delta, l)}`),
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id, delta: -50 })),
});
export const setOpeningParam = defineCommand<C['floorplan.setOpeningParam']>({
  type: 'floorplan.setOpeningParam', schema: z.object({ opening: z.string(), param: z.enum(['along', 'width', 'sill', 'head', 'depth']), value: len, expression: z.string().optional() }),
  apply: bodies.apply('floorplan.setOpeningParam'),
  describe: (p, l) => `${p.opening}.${p.param} = ${fmtMm(p.value, l)}`,
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id, param: 'width' as const, value: o.width.value + 100 })),
});

// ───────────── walls ─────────────
export const addWall = defineCommand<C['floorplan.addWall']>({
  type: 'floorplan.addWall',
  schema: z.object({ id: z.string().min(1).optional(), group: z.string().optional(), kind: Kind, type: z.string().min(1), a: Pt, b: Pt, reference: Ref.optional(), snapA: Face.optional(), snapB: Face.optional(),
    // additive (B4): walls drawn earlier in the same chain take the side decided by this wall (exterior face out)
    chainFix: z.array(z.object({ wall: z.string(), reference: Ref.optional(), type: z.string().min(1).optional() })).optional(), typeDef: TypeDef.optional() }),
  apply: bodies.apply('floorplan.addWall'),
  describe: (p, l) => L(l, `Nowa ściana ${p.id ?? ''} (${p.type})`.replace('  ', ' '), `New wall ${p.id ?? ''} (${p.type})`.replace('  ', ' ')),
  examples: () => [{ kind: 'partition' as const, type: 'DZ-12', a: [1000, 2000] as [number, number], b: [3000, 2000] as [number, number] }],
});

export const deleteElements = defineCommand<C['floorplan.deleteElements']>({
  type: 'floorplan.deleteElements', schema: z.object({ ids: z.array(z.string()).min(1) }),
  apply: bodies.apply('floorplan.deleteElements'),
  describe: (p, l) => L(l, `Usuń ${p.ids.join(', ')}`, `Delete ${p.ids.join(', ')}`),
  examples: parts => firstOpening(parts).map(o => ({ ids: [o.id] })),
});

export const splitWall = defineCommand<C['floorplan.splitWall']>({
  type: 'floorplan.splitWall', schema: z.object({ wall: z.string(), at: pos }),
  apply: bodies.apply('floorplan.splitWall'),
  describe: (p, l) => L(l, `Podziel ${p.wall} w ${fmtMm(p.at, l)}`, `Split ${p.wall} at ${fmtMm(p.at, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, at: 1000 })),
});

export const setWallType = defineCommand<C['floorplan.setWallType']>({
  type: 'floorplan.setWallType', schema: z.object({ wall: z.string(), type: z.string().min(1), typeDef: TypeDef.optional() }),
  apply: bodies.apply('floorplan.setWallType'),
  describe: (p, l) => L(l, `Typ ${p.wall} = ${p.type}`, `${p.wall} type = ${p.type}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, type: w.kind === 'partition' ? 'DZ-12' : 'WN-SIL18' })),
});
export const setLayer = defineCommand<C['floorplan.setLayer']>({
  type: 'floorplan.setLayer', schema: z.object({ wall: z.string(), key: z.string().regex(/^(core|(finish|insulation|membrane|air):(-1|1))$/), value: z.number().finite().nonnegative(), expression: z.string().optional() }),
  apply: bodies.apply('floorplan.setLayer'),
  describe: (p, l) => L(l, `Warstwa ${p.key} ${p.wall} = ${fmtMm(p.value, l)}`, `${p.wall} layer ${p.key} = ${fmtMm(p.value, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, key: 'finish:-1', value: 12, expression: '1,2cm' })),
});
export const setWallHeights = defineCommand<C['floorplan.setWallHeights']>({
  type: 'floorplan.setWallHeights', schema: z.object({ wall: z.string(), base: len.optional(), top: len.optional() }),
  apply: bodies.apply('floorplan.setWallHeights'),
  describe: (p, l) => L(l, `Wysokości ${p.wall}: ${p.base ?? '–'} / ${p.top ?? '–'} mm`, `${p.wall} heights: ${p.base ?? '–'} / ${p.top ?? '–'} mm`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, top: w.top.value - 100 })),
});
export const setWallEnd = defineCommand<C['floorplan.setWallEnd']>({
  type: 'floorplan.setWallEnd',
  schema: z.object({ wall: z.string(), end: z.enum(['start', 'end']), at: Pt.optional(), length: pos.optional(), expression: z.string().optional(), snap: Face.optional() })
    .refine(p => p.at !== undefined || p.length !== undefined || p.snap !== undefined, 'at, length or snap'),
  apply: bodies.apply('floorplan.setWallEnd'),
  describe: (p, l) => p.length !== undefined
    ? L(l, `Długość ${p.wall} = ${fmtMm(p.length, l)}`, `${p.wall} length = ${fmtMm(p.length, l)}`)
    : L(l, `Przesuń koniec ${p.wall}${p.snap ? ` do ${p.snap.wall}` : ''}`, `Move ${p.wall} end${p.snap ? ` to ${p.snap.wall}` : ''}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, end: 'end' as const, length: 1500 })),
});
export const upsertWallType = defineCommand<C['floorplan.upsertWallType']>({
  type: 'floorplan.upsertWallType',
  schema: z.object({ type: z.object({ id: z.string().min(1), name: z.string(), priority: z.number().finite(), layers: z.array(z.object({ name: z.string(), material: z.string(), thickness: z.number().finite().nonnegative(), fn: Fn })).min(1) }) }),
  apply: bodies.apply('floorplan.upsertWallType'),
  describe: (p, l) => L(l, `Typ ściany ${p.type.id}: ${p.type.name}`, `Wall type ${p.type.id}: ${p.type.name}`),
  examples: () => [{ type: { id: 'DZ-8', name: 'Ściana działowa 8 cm', priority: 10, layers: [{ name: 'tynk', material: 'tynk gipsowy', thickness: 10, fn: 'finish' as const }, { name: 'mur', material: 'gazobeton', thickness: 80, fn: 'core' as const }, { name: 'tynk', material: 'tynk gipsowy', thickness: 10, fn: 'finish' as const }] } }],
});

// ───────────── openings ─────────────
export const addOpening = defineCommand<C['floorplan.addOpening']>({
  type: 'floorplan.addOpening',
  schema: z.object({ id: z.string().min(1).optional(), host: z.string(), kind: OKind, along: len, width: pos, sill: len, head: len, swing: z.enum(['L', 'R', 'none']).optional(), side: Side.optional(), label: z.string().optional() }),
  apply: bodies.apply('floorplan.addOpening'),
  describe: (p, l) => L(l, `Nowy otwór w ${p.host} (${p.kind}, ${fmtMm(p.width, l)})`, `New ${p.kind} in ${p.host} (${fmtMm(p.width, l)})`),
  examples: parts => firstWall(parts).map(w => ({ host: w.id, kind: 'window' as const, along: 300, width: 600, sill: 900, head: 1500 })),
});
export const setOpeningFromCorner = defineCommand<C['floorplan.setOpeningFromCorner']>({
  type: 'floorplan.setOpeningFromCorner', schema: z.object({ opening: z.string(), corner: z.string().regex(/^[^.]+\.N\d+$/), offset: z.number().finite().nonnegative(), expression: z.string().optional() }),
  apply: bodies.apply('floorplan.setOpeningFromCorner'),
  describe: (p, l) => L(l, `${p.opening}: ${fmtMm(p.offset, l)} od ${p.corner}`, `${p.opening}: ${fmtMm(p.offset, l)} from ${p.corner}`),
  examples: parts => { const o = firstOpening(parts), r = firstRoom(parts); return o.length && r.length ? [{ opening: o[0].id, corner: `${r[0].id}.N1`, offset: 750, expression: '75cm' }] : []; },
});
export const flipOpening = defineCommand<C['floorplan.flipOpening']>({
  type: 'floorplan.flipOpening', schema: z.object({ opening: z.string(), swing: z.enum(['L', 'R', 'none']).optional(), side: Side.optional() }),
  apply: bodies.apply('floorplan.flipOpening'),
  describe: (p, l) => L(l, `Odwróć ${p.opening}`, `Flip ${p.opening}`),
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id })),
});
export const setStage = defineCommand<C['floorplan.setStage']>({
  type: 'floorplan.setStage', schema: z.object({ ids: z.array(z.string().min(1)).min(1).max(500), layer: z.string().regex(/^(finish|insulation|membrane|air):(-1|1)$/).optional(), stage: BuildStageSchema.nullable() }),
  apply: bodies.apply('floorplan.setStage'),
  describe: (p, l) => { const who = p.ids.length > 1 ? `${p.ids.length}` : p.ids[0], what = p.layer ? `${who} ${p.layer}` : who;
    return p.stage ? L(l, `Etap budowy ${what}: ${p.stage}`, `Construction stage of ${what}: ${p.stage}`) : L(l, `Etap budowy ${what}: domyślny`, `Construction stage of ${what}: default`); },
  examples: parts => firstWall(parts).map(w => ({ ids: [w.id], stage: 'developer' as const })),
});

// ───────────── rooms ─────────────
export const addRoom = defineCommand<C['floorplan.addRoom']>({
  type: 'floorplan.addRoom', schema: z.object({ id: z.string().min(1).optional(), number: z.number().int(), name: z.string(), seed: Pt }),
  apply: bodies.apply('floorplan.addRoom'),
  describe: (p, l) => L(l, `Nowe pomieszczenie ${p.number} ${p.name}`, `New room ${p.number} ${p.name}`),
  examples: () => [{ number: 99, name: 'Schowek', seed: [100, 100] as [number, number] }],
});
export const setRoom = defineCommand<C['floorplan.setRoom']>({
  type: 'floorplan.setRoom', schema: z.object({ room: z.string(), name: z.string().optional(), number: z.number().int().optional(), seed: Pt.optional(), clearHeight: pos.optional(), s1: Face.optional(),
    use: z.string().regex(USE_CODE).optional(), ventilation: z.enum(['gravity', 'mechanical', 'none', 'auto']).optional() }),
  apply: bodies.apply('floorplan.setRoom'),
  describe: (p, l) => L(l, `Pomieszczenie ${p.room}${p.name ? ` „${p.name}”` : ''}${p.use !== undefined ? ` – funkcja: ${p.use || 'z nazwy'}` : ''}${p.ventilation ? ` – wentylacja: ${VENT_PL[p.ventilation]}` : ''}`,
    `Room ${p.room}${p.name ? ` "${p.name}"` : ''}${p.use !== undefined ? ` – use: ${p.use || 'from name'}` : ''}${p.ventilation ? ` – ventilation: ${p.ventilation}` : ''}`),
  examples: parts => firstRoom(parts).flatMap(r => [{ room: r.id, name: `${r.name} (zmiana)`, clearHeight: 2550 }, { room: r.id, use: 'bathroom', ventilation: 'gravity' as const }, { room: r.id, use: '', ventilation: 'auto' as const }]),
});
/** R2 heights: clear height of one or many rooms in ONE command (multi-select), or `reset` back to the level default. */
export const setRoomHeights = defineCommand<{ rooms: string[]; clearHeight?: number; reset?: boolean; expression?: string }>({
  type: 'floorplan.setRoomHeights',
  schema: z.object({ rooms: z.array(z.string().min(1)).min(1), clearHeight: pos.optional(), reset: z.boolean().optional(), expression: z.string().optional() })
    .refine(p => p.reset || p.clearHeight !== undefined, 'clearHeight or reset'),
  apply: bodies.apply('floorplan.setRoomHeights'),
  describe: (p, l) => p.reset
    ? L(l, `Wysokość w świetle ${p.rooms.join(', ')}: domyślna kondygnacji`, `Clear height ${p.rooms.join(', ')}: level default`)
    : L(l, `Wysokość w świetle ${p.rooms.join(', ')} = ${p.clearHeight} mm`, `Clear height ${p.rooms.join(', ')} = ${p.clearHeight} mm`),
  examples: parts => firstRoom(parts).map(r => ({ rooms: [r.id], clearHeight: 2880 })),
  fuzz: (parts, rng) => { const rs = planParts(parts).rooms.rooms.map(r => r.id); return rs.length ? [{ rooms: [rng.pick(rs)], ...(rng.bool(0.25) ? { reset: true } : { clearHeight: 2200 + rng.int(0, 12) * 50 }) }] : []; },
});
export const addSeparator = defineCommand<C['floorplan.addSeparator']>({
  type: 'floorplan.addSeparator', schema: z.object({ a: Pt, b: Pt }),
  apply: bodies.apply('floorplan.addSeparator'),
  describe: (p, l) => L(l, 'Nowa linia podziału pomieszczeń', 'New room separator') + ` (${p.a.join(', ')} → ${p.b.join(', ')})`,
  examples: () => [{ a: [0, 3000] as [number, number], b: [2000, 3000] as [number, number] }],
});

// ───────────── driving dimensions ─────────────
export const addDimension = defineCommand<C['floorplan.addDimension']>({
  type: 'floorplan.addDimension', schema: z.object({ id: z.string().min(1).optional(), a: Face, b: Face, axis: z.enum(['x', 'y']), target: z.number().finite().nonnegative(), expression: z.string().optional(), drives: z.string().optional() }),
  apply: bodies.apply('floorplan.addDimension'),
  describe: (p, l) => L(l, `Wymiar ${p.a.wall}–${p.b.wall} = ${fmtMm(p.target, l)}`, `Dimension ${p.a.wall}–${p.b.wall} = ${fmtMm(p.target, l)}`),
  examples: parts => {
    const ws = parts0(parts).walls.walls.filter(w => w.axis === 'y');
    return ws.length >= 2 ? [{ a: { wall: ws[0].id, side: 1 as const, face: 'finish' as const }, b: { wall: ws[ws.length - 1].id, side: -1 as const, face: 'finish' as const }, axis: 'x' as const, target: 4000, expression: '400cm' }] : [];
  },
});
export const setDimension = defineCommand<C['floorplan.setDimension']>({
  type: 'floorplan.setDimension', schema: z.object({ dimension: z.string(), target: z.number().finite().nonnegative().optional(), expression: z.string().optional(), drives: z.string().optional() }),
  apply: bodies.apply('floorplan.setDimension'),
  describe: (p, l) => L(l, `Wymiar ${p.dimension}${p.target !== undefined ? ` = ${fmtMm(p.target, l)}` : ''}`, `Dimension ${p.dimension}${p.target !== undefined ? ` = ${fmtMm(p.target, l)}` : ''}`),
  examples: parts => first(parts0(parts).walls.dimensions).map(d => ({ dimension: d.id, target: d.target.value + 10 })),
});
export const transform = defineCommand<C['floorplan.transform']>({
  type: 'floorplan.transform',
  schema: z.object({ ids: z.array(z.string()).min(1), op: z.enum(['move', 'copy', 'rotate', 'mirror', 'array', 'scale']), dx: len.optional(), dy: len.optional(), angleDeg: len.optional(), about: Pt.optional(), axis: z.object({ a: Pt, b: Pt }).optional(), count: z.number().int().positive().max(100).optional(), factor: z.number().min(0.2).max(5).optional() }),
  apply: bodies.apply('floorplan.transform'),
  describe: (p, l) => {
    const what = p.ids.join(', ');
    const op = { move: ['Przesuń', 'Move'], copy: ['Kopiuj', 'Copy'], rotate: ['Obróć', 'Rotate'], mirror: ['Odbij', 'Mirror'], array: ['Powiel', 'Array'], scale: ['Skaluj', 'Scale'] }[p.op];
    return `${L(l, op[0], op[1])} ${what}` + (p.dx || p.dy ? ` (${p.dx ?? 0}, ${p.dy ?? 0}) mm` : '') + (p.angleDeg ? ` ${p.angleDeg}°` : '') + (p.count ? ` ×${p.count}` : '') + (p.factor ? ` ×${p.factor}` : '');
  },
  examples: parts => firstWall(parts).map(w => ({ ids: [w.id], op: 'copy' as const, dx: 0, dy: 500 })),
});
// ───────────── annotations, level (slabs, roofs, stairs: building model) ─────────────
export type AnnotationFace = { wall: string; side: -1 | 1; face?: 'core' | 'finish' | 'axis' };
export const addAnnotation = defineCommand<C['floorplan.addAnnotation'] & { a?: AnnotationFace; b?: AnnotationFace }>({   // a/b: R1 C-03, additive (requested for commands.api.ts)
  type: 'floorplan.addAnnotation', schema: z.object({ id: z.string().min(1).optional(), kind: z.enum(['text', 'dimension', 'leader']), at: Pt, to: Pt.optional(), text: z.string().optional(), a: z.object({ wall: z.string().min(1), side: z.union([z.literal(-1), z.literal(1)]), face: z.enum(['core', 'finish', 'axis']).optional() }).optional(), b: z.object({ wall: z.string().min(1), side: z.union([z.literal(-1), z.literal(1)]), face: z.enum(['core', 'finish', 'axis']).optional() }).optional() }),
  apply: bodies.apply('floorplan.addAnnotation'),
  describe: (p, l) => L(l, `Opis: ${p.text ?? p.kind}`, `Annotation: ${p.text ?? p.kind}`),
  examples: () => [{ kind: 'text' as const, at: [1000, 1000] as [number, number], text: 'Sprawdzić nadproże' }],
});
/** Wall top implied by the level: clear height + ceiling slab thickness (relative to the FFL). */
export const derivedWallTop = (lv: { ceiling_mm: number; slab_thickness_mm: number }) => lv.ceiling_mm + lv.slab_thickness_mm;
export const setLevel = defineCommand<C['floorplan.setLevel']>({
  type: 'floorplan.setLevel', schema: z.object({ name: z.string().trim().min(1).max(60).optional(), elevation: len.optional(), ceiling: pos.optional(), wallTop: pos.optional(), slab: z.number().finite().nonnegative().optional() }),
  apply: bodies.apply('floorplan.setLevel'),
  describe: (p, l) => p.name !== undefined && Object.keys(p).length === 1 ? L(l, `Kondygnacja: ${p.name}`, `Storey name: ${p.name}`) : L(l, 'Parametry kondygnacji', 'Level parameters') + ` (${Object.entries(p).map(([k, v]) => `${k} ${v}`).join(', ')})`,
  examples: () => [{ ceiling: 2650 }],
});

export const commands = [
  moveWall, setWallLine, setThickness, moveOpening, setOpeningParam,
  addWall, deleteElements, splitWall, setWallType, setLayer, setWallHeights, setWallEnd, upsertWallType,
  addOpening, setOpeningFromCorner, flipOpening, setStage, addRoom, setRoom, addSeparator, addDimension, setDimension,
  transform, addAnnotation, setLevel, setRoomHeights,
];

/** Command for dragging an element by `delta` mm (walls perpendicular, openings along the host). */
export function moveCommandFor(parts: Readonly<Parts>, id: string, delta: number): { type: string; payload: { wall: string; delta: number } | { opening: string; delta: number } } | null {
  const pp = planParts(parts);
  if (pp.walls.walls.some(w => w.id === id)) return { type: moveWall.type, payload: { wall: id, delta } };
  if (pp.openings.openings.some(o => o.id === id)) return { type: moveOpening.type, payload: { opening: id, delta } };
  return null;
}
export type { ApplyContext };