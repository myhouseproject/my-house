// Plumbing – pure commands.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, lazyCommandBodies, readPart, withPart } from '../../sdk';
import { DEFAULTS, Host, POINT_KINDS, type Point, PlumbingPart, Status, legacyPointId } from './model';

// Boot budget: the bodies (update) are a lazy chunk, commands.impl.ts; the editor imports it statically.
export const bodies = lazyCommandBodies('Plumbing commands', () => import('./commands.impl'));

export const read = (parts: Readonly<Parts>) => readPart<PlumbingPart>(parts, 'plumbing.yaml');
export const write = (parts: Readonly<Parts>, p: PlumbingPart): Parts => withPart(parts, 'plumbing.yaml', PlumbingPart.parse(p));
export const need = (p: PlumbingPart, id: string) => { const x = p.points.find(i => i.id === id); if (!x) throw new Error(`Unknown point ${id}`); return x; };
export const q = (v: number) => Math.round(v * 10) / 10;
export const Pt = z.tuple([z.number().finite(), z.number().finite()]);
export const first = (parts: Readonly<Parts>) => read(parts).points[0]?.id;

export const AddPoint = z.object({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/).optional(), kind: z.enum(POINT_KINDS), room: z.string().min(1),
  host: Host.optional(), at: Pt.optional(), height: z.number().finite().nonnegative().optional(), dn: z.number().int().positive().optional(),
  medium: z.enum(['cold', 'hot', 'circulation', 'waste']).optional(), label: z.string().max(80).optional(), resolves: z.string().optional(), status: Status.optional(),
}).refine(p => !!p.host || !!p.at, 'host or at is required');
export type AddPoint = z.infer<typeof AddPoint>;

export function addTo(p: PlumbingPart, x: AddPoint): PlumbingPart {
  const id = x.id ?? legacyPointId(p.points, x.kind);   // editors pass newPointId(); no id = an older history
  if (p.points.some(i => i.id === id)) throw new Error(`Point ${id} exists`);
  if (x.resolves && p.points.some(i => i.resolves === x.resolves)) throw new Error(`Request ${x.resolves} is already resolved`);
  const pt: Point = {
    id, kind: x.kind, room: x.room, ...(x.host ? { host: { ...x.host, u: q(x.host.u) } } : { at: [q(x.at![0]), q(x.at![1])] as [number, number] }),
    height: q(x.height ?? DEFAULTS[x.kind].h), dn: x.dn ?? DEFAULTS[x.kind].dn, ...(x.medium ? { medium: x.medium } : {}), ...(x.label ? { label: x.label } : {}),
    ...(x.resolves ? { resolves: x.resolves } : {}), status: x.status ?? 'project',
  };
  return { points: [...p.points, pt] };
}

export const addPoint = defineCommand({
  type: 'plumbing.addPoint', schema: AddPoint,
  describe: (p, l) => (l === 'pl' ? `Dodaj punkt (${p.kind}) w ${p.room}` : `Add ${p.kind} point in ${p.room}`),
  apply: bodies.apply('plumbing.addPoint'),
  examples: () => [
    { kind: 'cold' as const, room: 'R01', host: { wall: 'S2', u: 1220, from: 'end' as const }, height: 550 },
    { kind: 'riser' as const, room: 'R01', at: [300, 300] as [number, number], medium: 'waste' as const },
  ],
  fuzz: (_p, rng) => [{ kind: rng.pick(POINT_KINDS), room: rng.pick(['R01', 'R02']), ...(rng.bool() ? { at: [rng.int(200, 5800), rng.int(200, 2800)] as [number, number] } : { host: { wall: rng.pick(['S1', 'S2', 'S3', 'S4']), u: rng.int(0, 2500), from: rng.pick(['start', 'end'] as const) }, height: rng.int(0, 1200) }) }],
});

export const resolveRequest = defineCommand({
  type: 'plumbing.resolveRequest', schema: AddPoint.innerType().extend({ resolves: z.string().min(1) }),
  describe: (p, l) => (l === 'pl' ? `Rozwiąż zapotrzebowanie ${p.resolves.split('#').pop()}` : `Resolve request ${p.resolves.split('#').pop()}`),
  apply: bodies.apply('plumbing.resolveRequest'),
  examples: () => [{ kind: 'wc' as const, room: 'R01', host: { wall: 'S2', u: 1940, from: 'start' as const }, height: 220, resolves: 'demo/furniture#F1.req.waste' }],
});

export const movePoint = defineCommand({
  type: 'plumbing.movePoint',
  schema: z.object({ id: z.string(), room: z.string().min(1).optional(), host: Host.optional(), at: Pt.optional() }).refine(p => !!p.host || !!p.at, 'host or at is required'),
  describe: (p, l) => (l === 'pl' ? `Przesuń ${p.id}` : `Move ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); need(part, p.id);
    return write(parts, { points: part.points.map(x => { if (x.id !== p.id) return x; const { host: _h, at: _a, ...rest } = x; return { ...rest, ...(p.room ? { room: p.room } : {}), ...(p.host ? { host: { ...p.host, u: q(p.host.u) } } : { at: [q(p.at![0]), q(p.at![1])] as [number, number] }) }; }) });
  },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, host: { wall: 'S2', u: 800, from: 'end' as const } }, { id: first(parts)!, at: [600, 600] as [number, number] }] : []),
  fuzz: (parts, rng) => read(parts).points.slice(0, 3).map(x => ({ id: x.id, at: [rng.int(100, 5900), rng.int(100, 2900)] as [number, number] })),
});

export const setPoint = defineCommand({
  type: 'plumbing.setPoint',
  schema: z.object({ id: z.string(), height: z.number().finite().nonnegative().optional(), dn: z.number().int().positive().optional(), label: z.string().max(80).nullable().optional(), u: z.number().finite().nonnegative().optional(), from: z.enum(['start', 'end']).optional(), status: Status.optional() }),
  describe: (p, l) => (l === 'pl' ? `Właściwości ${p.id}` : `Properties ${p.id}`),
  update(_c, parts, p) {
    const part = read(parts); const x = need(part, p.id);
    const n: Point = { ...x, ...(p.height !== undefined ? { height: q(p.height) } : {}), ...(p.dn ? { dn: p.dn } : {}), ...(p.status ? { status: p.status } : {}) };
    if (p.label === null || p.label === '') delete n.label; else if (p.label) n.label = p.label;
    if ((p.u !== undefined || p.from) && x.host) {
      // switching the reference corner keeps the point where it is when the wall length is known to the editor (it sends u too)
      n.host = { ...x.host, ...(p.u !== undefined ? { u: q(p.u) } : {}), ...(p.from ? { from: p.from } : {}) };
    }
    return write(parts, { points: part.points.map(y => (y.id === p.id ? n : y)) });
  },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)!, height: 600 }, { id: first(parts)!, dn: 20, label: 'Umywalka' }] : []),
  fuzz: (parts, rng) => read(parts).points.slice(0, 2).map(x => ({ id: x.id, height: rng.int(0, 1500) })),
});

export const removePoint = defineCommand({
  type: 'plumbing.removePoint', schema: z.object({ id: z.string() }),
  describe: (p, l) => (l === 'pl' ? `Usuń ${p.id}` : `Remove ${p.id}`),
  update(_c, parts, p) { const part = read(parts); need(part, p.id); return write(parts, { points: part.points.filter(x => x.id !== p.id) }); },
  touches: p => [p.id],
  examples: parts => (first(parts) ? [{ id: first(parts)! }] : []),
});

export const commands = [addPoint, resolveRequest, movePoint, setPoint, removePoint];
