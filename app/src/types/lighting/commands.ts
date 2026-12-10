// Lighting & electrics – pure commands.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { CIRCUIT_DEFAULT, Circuit, FIXTURES, Host, LightingPart, POINT_KINDS, type Point, type PointKind, PREFIX, Status, circuitKindFor, nextId } from './model';

const read = (parts: Readonly<Parts>) => readPart<LightingPart>(parts, 'lighting.yaml');
const write = (parts: Readonly<Parts>, p: LightingPart): Parts => withPart(parts, 'lighting.yaml', LightingPart.parse(p));
const need = (p: LightingPart, id: string) => { const x = p.points.find(i => i.id === id); if (!x) throw new Error(`Unknown point ${id}`); return x; };
const q = (v: number) => Math.round(v * 10) / 10;
const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const first = (parts: Readonly<Parts>, kind?: PointKind) => read(parts).points.find(p => !kind || p.kind === kind)?.id;

/** Assign a circuit of the right kind, creating the default one (L1 / G1) when none exists. */
function withCircuit(p: LightingPart, pt: Point): { part: LightingPart; point: Point } {
  if (pt.circuit) return { part: p, point: pt };
  const kind = circuitKindFor(pt.kind); if (!kind) return { part: p, point: pt };
  const c = p.circuits.find(x => x.kind === kind);
  if (c) return { part: p, point: { ...pt, circuit: c.id } };
  const d = CIRCUIT_DEFAULT[kind];
  let id = d.id; if (p.circuits.some(x => x.id === id)) id = nextId(p.circuits.map(x => x.id), id[0]);
  return { part: { ...p, circuits: [...p.circuits, { id, name: d.name, kind: d.kind, breaker_A: d.breaker_A }] }, point: { ...pt, circuit: id } };
}

export const AddPoint = z.object({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(), kind: z.enum(POINT_KINDS), room: z.string().min(1),
  host: Host.optional(), at: Pt.optional(), height: z.number().finite().nonnegative().optional(),
  label: z.string().max(80).optional(), product: z.string().optional(), watts: z.number().finite().nonnegative().optional(), count: z.number().int().min(1).max(4).optional(),
  circuit: z.string().optional(), resolves: z.string().optional(), status: Status.optional(),
  fixture: z.enum(FIXTURES).optional(), drop: z.number().finite().nonnegative().optional(), length: z.number().finite().positive().optional(),
  dir: z.number().finite().optional(), spots: z.number().int().min(0).max(60).optional(), wPerM: z.number().finite().nonnegative().optional(),
}).refine(p => !!p.host || !!p.at, 'host or at is required').refine(p => !p.fixture || p.kind === 'light', 'fixtures are ceiling lights');
export type AddPoint = z.infer<typeof AddPoint>;

function addPointTo(p: LightingPart, x: AddPoint): LightingPart {
  const id = x.id ?? nextId(p.points.map(i => i.id), PREFIX[x.kind]);
  if (p.points.some(i => i.id === id)) throw new Error(`Point ${id} exists`);
  if (x.resolves && p.points.some(i => i.resolves === x.resolves)) throw new Error(`Request ${x.resolves} is already resolved`);
  const pt: Point = {
    id, kind: x.kind, room: x.room, ...(x.host ? { host: { ...x.host, u: q(x.host.u) } } : { at: [q(x.at![0]), q(x.at![1])] as [number, number] }),
    ...(x.height !== undefined ? { height: q(x.height) } : {}), ...(x.label ? { label: x.label } : {}), ...(x.product ? { product: x.product } : {}),
    ...(x.watts !== undefined ? { watts: x.watts } : {}), ...(x.count ? { count: x.count } : {}), ...(x.circuit ? { circuit: x.circuit } : {}),
    ...(x.resolves ? { resolves: x.resolves } : {}),
    ...(x.fixture ? { fixture: x.fixture } : {}), ...(x.drop !== undefined ? { drop: q(x.drop) } : {}), ...(x.length !== undefined ? { length: q(x.length) } : {}),
    ...(x.dir !== undefined ? { dir: q(x.dir) } : {}), ...(x.spots !== undefined ? { spots: x.spots } : {}), ...(x.wPerM !== undefined ? { wPerM: x.wPerM } : {}),
    status: x.status ?? 'project',
  };
  const r = withCircuit(p, pt);
  return { ...r.part, points: [...r.part.points, r.point] };
}

export const addPoint = defineCommand({
  type: 'lighting.addPoint', schema: AddPoint,
  describe: (p, l) => (l === 'pl' ? `Dodaj punkt (${p.kind}) w ${p.room}` : `Add ${p.kind} point in ${p.room}`),
  update: (_c, parts, p) => write(parts, addPointTo(read(parts), p)),
  examples: () => [
    { kind: 'light' as const, room: 'R01', at: [1300, 1500] as [number, number] },
    { kind: 'switch' as const, room: 'R01', host: { wall: 'S1', u: 1300, from: 'start' as const }, height: 1100 },
    { kind: 'socket' as const, room: 'R02', host: { wall: 'S2', u: 600, from: 'start' as const }, count: 2 },
    { kind: 'light' as const, room: 'R02', at: [2000, 1500] as [number, number], fixture: 'track' as const, length: 3000, spots: 5, dir: 90 },
    { kind: 'light' as const, room: 'R01', at: [1200, 1200] as [number, number], fixture: 'pendant' as const, drop: 800 },
  ],
  fuzz: (_parts, rng) => [rng.bool(0.3)
    ? { kind: 'light' as const, room: rng.pick(['R01', 'R02']), at: [rng.int(200, 5800), rng.int(200, 2800)] as [number, number], fixture: rng.pick(FIXTURES), drop: rng.int(0, 3000), length: rng.int(100, 6000), dir: rng.int(0, 359), spots: rng.int(0, 12), wPerM: rng.int(0, 30) }
    : { kind: rng.pick(POINT_KINDS), room: rng.pick(['R01', 'R02']), ...(rng.bool() ? { at: [rng.int(200, 5800), rng.int(200, 2800)] as [number, number] } : { host: { wall: rng.pick(['S1', 'S2', 'S3', 'S4']), u: rng.int(0, 2500), from: rng.pick(['start', 'end'] as const) }, height: rng.int(0, 2400) }) }],
});

/** Resolve a furniture service request by placing a real point (E20-F01-S05, E22-F01-S04). */
export const resolveRequest = defineCommand({
  type: 'lighting.resolveRequest', schema: AddPoint.innerType().innerType().extend({ resolves: z.string().min(1) }).refine(p => !!p.host || !!p.at, 'host or at is required').refine(p => !p.fixture || p.kind === 'light', 'fixtures are ceiling lights'),
  describe: (p, l) => (l === 'pl' ? `Rozwiąż zapotrzebowanie ${p.resolves.split('#').pop()}` : `Resolve request ${p.resolves.split('#').pop()}`),
  update: (_c, parts, p) => write(parts, addPointTo(read(parts), p)),
  examples: () => [{ kind: 'socket' as const, room: 'R02', host: { wall: 'S2', u: 400, from: 'start' as const }, height: 1100, resolves: 'demo/furniture#F5.req.socket', label: 'Pralka' }],
});

export const movePoint = defineCommand({
  type: 'lighting.movePoint',
  schema: z.object({ id: z.string(), room: z.string().min(1).optional(), host: Host.optional(), at: Pt.optional() }).refine(p => !!p.host || !!p.at, 'host or at is required'),
  describe: (p, l) => (l === 'pl' ? `Przesuń ${p.id}` : `Move ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); need(part, p.id);
    return write(parts, { ...part, points: part.points.map(x => { if (x.id !== p.id) return x; const { host: _h, at: _a, ...rest } = x; return { ...rest, ...(p.room ? { room: p.room } : {}), ...(p.host ? { host: { ...p.host, u: q(p.host.u) } } : { at: [q(p.at![0]), q(p.at![1])] as [number, number] }) }; }) });
  },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, at: [1000, 1000] as [number, number] }, { id: first(parts)!, host: { wall: 'S3', u: 500, from: 'end' as const } }] : []),
  fuzz: (parts, rng) => read(parts).points.slice(0, 3).map(x => ({ id: x.id, at: [rng.int(100, 5900), rng.int(100, 2900)] as [number, number] })),
});

export const setPoint = defineCommand({
  type: 'lighting.setPoint',
  schema: z.object({
    id: z.string(), height: z.number().finite().nonnegative().nullable().optional(), label: z.string().max(80).nullable().optional(), product: z.string().nullable().optional(),
    watts: z.number().finite().nonnegative().nullable().optional(), count: z.number().int().min(1).max(4).nullable().optional(), ip: z.string().regex(/^IP\d{2}$/).nullable().optional(),
    letter: z.string().max(2).nullable().optional(), status: Status.optional(), u: z.number().finite().nonnegative().optional(), from: z.enum(['start', 'end']).optional(),
    drop: z.number().finite().nonnegative().nullable().optional(), length: z.number().finite().positive().nullable().optional(), dir: z.number().finite().nullable().optional(),
    spots: z.number().int().min(0).max(60).nullable().optional(), wPerM: z.number().finite().nonnegative().nullable().optional(),
  }),
  describe: (p, l) => (l === 'pl' ? `Właściwości ${p.id}` : `Properties ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); const x = need(part, p.id);
    const next: Record<string, unknown> = { ...x };
    for (const k of ['height', 'label', 'product', 'watts', 'count', 'ip', 'letter', 'drop', 'length', 'dir', 'spots', 'wPerM'] as const) {
      const v = p[k]; if (v === undefined) continue;
      if (['drop', 'length', 'dir', 'spots', 'wPerM'].includes(k) && (x.kind !== 'light' || !x.fixture)) continue;   // fixture fields only on fixtures
      if (v === null || v === '') delete next[k]; else next[k] = typeof v === 'number' && ['height', 'drop', 'length', 'dir'].includes(k) ? q(v) : v;
    }
    if (p.status) next.status = p.status;
    if ((p.u !== undefined || p.from) && x.host) next.host = { ...x.host, ...(p.u !== undefined ? { u: q(p.u) } : {}), ...(p.from ? { from: p.from } : {}) };
    return write(parts, { ...part, points: part.points.map(y => (y.id === p.id ? next as Point : y)) });
  },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, height: 1200, label: 'Lustro' }, { id: first(parts)!, watts: 12 }] : []),
  fuzz: (parts, rng) => read(parts).points.slice(0, 2).map(x => ({ id: x.id, height: rng.bool(0.2) ? null : rng.int(0, 2600), watts: rng.int(0, 60), ...(rng.bool(0.3) ? { length: rng.int(300, 6000), dir: rng.pick([0, 90, 45]), spots: rng.int(0, 10) } : {}) })),
});

export const removePoint = defineCommand({
  type: 'lighting.removePoint', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń ${p.id}` : `Remove ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); need(part, p.id);
    return write(parts, { ...part, points: part.points.filter(x => x.id !== p.id).map(x => (x.controls?.includes(p.id) ? { ...x, controls: x.controls.filter(c => c !== p.id) } : x)) });
  },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)! }] : []),
});

/** Switching: drag a switch onto a light (toggle). The switch and the light join the switch's lighting circuit;
 *  L1 is created automatically when no lighting circuit exists. */
export const connectSwitch = defineCommand({
  type: 'lighting.connectSwitch', schema: z.object({ switch: z.string(), light: z.string(), on: z.boolean().optional() }),
  describe: (p, l) => (l === 'pl' ? `Łącznik ${p.switch} → ${p.light}` : `Switch ${p.switch} → ${p.light}`),
  update(_c, parts, p) {
    let part = read(parts); const sw = need(part, p.switch), li = need(part, p.light);
    if (sw.kind !== 'switch') throw new Error(`${p.switch} is not a switch`);
    if (li.kind !== 'light' && li.kind !== 'wall_light' && li.kind !== 'socket') throw new Error(`${p.light} cannot be switched`);
    const has = sw.controls?.includes(p.light) ?? false, on = p.on ?? !has;
    let s2: Point = { ...sw, controls: on ? [...new Set([...(sw.controls ?? []), p.light])] : (sw.controls ?? []).filter(x => x !== p.light) };
    if (!s2.controls!.length) { const { controls: _c, ...rest } = s2; s2 = rest; }
    const r = withCircuit(part, s2); part = r.part; s2 = r.point;
    if (s2.letter === undefined && on) {
      const used = new Set(part.points.filter(x => x.kind === 'switch' && x.room === sw.room && x.id !== sw.id).map(x => x.letter));
      s2 = { ...s2, letter: 'abcdefgh'.split('').find(c => !used.has(c)) ?? 'a' };
    }
    const light = on && li.kind !== 'socket' && !li.circuit ? { ...li, circuit: s2.circuit } : li;
    return write(parts, { ...part, points: part.points.map(x => (x.id === sw.id ? s2 : x.id === li.id ? light : x)) });
  },
  examples: parts => { const s = first(parts, 'switch'), l = first(parts, 'light'); return s && l ? [{ switch: s, light: l }] : []; },
  fuzz: (parts, rng) => { const p = read(parts); const ss = p.points.filter(x => x.kind === 'switch'), ls = p.points.filter(x => x.kind === 'light' || x.kind === 'wall_light'); return ss.length && ls.length ? [{ switch: rng.pick(ss).id, light: rng.pick(ls).id }] : []; },
});

export const addCircuit = defineCommand({
  type: 'lighting.addCircuit', schema: Circuit.partial({ id: true }),
  describe: (p, l) => (l === 'pl' ? `Obwód ${p.id ?? ''} ${p.name}` : `Circuit ${p.id ?? ''} ${p.name}`),
  update(_c, parts, p) {
    const part = read(parts);
    const id = p.id ?? nextId(part.circuits.map(c => c.id), p.kind === 'lighting' ? 'L' : p.kind === 'sockets' ? 'G' : 'O');
    if (part.circuits.some(c => c.id === id)) throw new Error(`Circuit ${id} exists`);
    return write(parts, { ...part, circuits: [...part.circuits, { ...p, id }] });
  },
  examples: () => [{ name: 'Gniazda łazienka', kind: 'sockets' as const, breaker_A: 16 }, { id: 'O1', name: 'Pralka', kind: 'dedicated' as const }],
});

export const setCircuit = defineCommand({
  type: 'lighting.setCircuit', schema: z.object({ id: z.string(), name: z.string().max(60).optional(), breaker_A: z.number().positive().nullable().optional() }),
  describe: (p, l) => (l === 'pl' ? `Obwód ${p.id}` : `Circuit ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); if (!part.circuits.some(c => c.id === p.id)) throw new Error(`Unknown circuit ${p.id}`);
    return write(parts, { ...part, circuits: part.circuits.map(c => { if (c.id !== p.id) return c; const n = { ...c, ...(p.name !== undefined ? { name: p.name } : {}) }; if (p.breaker_A === null) delete n.breaker_A; else if (p.breaker_A !== undefined) n.breaker_A = p.breaker_A; return n; }) });
  },
  examples: parts => (read(parts).circuits[0] ? [{ id: read(parts).circuits[0].id, name: 'Oświetlenie łazienki' }] : []),
});

export const removeCircuit = defineCommand({
  type: 'lighting.removeCircuit', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń obwód ${p.id}` : `Remove circuit ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); if (!part.circuits.some(c => c.id === p.id)) throw new Error(`Unknown circuit ${p.id}`);
    return write(parts, { circuits: part.circuits.filter(c => c.id !== p.id), points: part.points.map(x => { if (x.circuit !== p.id) return x; const { circuit: _c, ...rest } = x; return rest; }) });
  },
  examples: parts => (read(parts).circuits[0] ? [{ id: read(parts).circuits[0].id }] : []),
});

export const assignCircuit = defineCommand({
  type: 'lighting.assignCircuit', schema: z.object({ points: z.array(z.string()).min(1), circuit: z.string().nullable() }),
  describe: (p, l) => (l === 'pl' ? `Przypisz do obwodu ${p.circuit ?? '—'}` : `Assign to circuit ${p.circuit ?? '—'}`),
  update(_c, parts, p) {
    const part = read(parts);
    if (p.circuit && !part.circuits.some(c => c.id === p.circuit)) throw new Error(`Unknown circuit ${p.circuit}`);
    for (const id of p.points) need(part, id);
    return write(parts, { ...part, points: part.points.map(x => { if (!p.points.includes(x.id)) return x; const { circuit: _c, ...rest } = x; return p.circuit ? { ...rest, circuit: p.circuit } : rest; }) });
  },
  examples: parts => { const p = read(parts); return p.points[0] && p.circuits[0] ? [{ points: [p.points[0].id], circuit: p.circuits[0].id }] : []; },
});

export const commands = [addPoint, resolveRequest, movePoint, setPoint, removePoint, connectSwitch, addCircuit, setCircuit, removeCircuit, assignCircuit];
