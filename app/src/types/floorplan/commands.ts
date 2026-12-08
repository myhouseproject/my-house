// Floor plan commands – `apply` for every command of the frozen catalogue (commands.api.ts). Every geometric
// write appends a claim to the parameter's claim stack (status/intent/expression from the command envelope,
// default assumed); a measured or ordered value resists a weaker claim unless the intent is deliberate
// (sdk/claims.ts) – the editor asks the owner first (resistance.ts resistanceOf). Commands write only the parts they touch.
import { z } from 'zod';
import type { ApplyContext, Parts } from '../../sdk';
import { defineCommand, fmtMm, r1 } from '../../sdk';
import { wallFrames } from '../../kernel';
import type { FloorplanCommands as C } from './commands.api';
import { Edit, newP, prov, setP } from './edit';
import { buildModel, planParts, solveParts } from './plan-model';
import type { Opening2, Wall2 } from './model';
import { defaultClassification, ROOM_KIND } from '../../contracts/classification';
import { ROOM_USE_SYSTEM, ROOM_USES } from '../../kernel/rules/classify';

/** 'myhouse.use' code: comma-separated room uses (kernel/rules/classify.ts ROOM_USES), '' = read the use from the name. */
const USE_ONE = ROOM_USES.join('|'), USE_CODE = new RegExp(`^((${USE_ONE})(,(${USE_ONE}))*)?$`);
const VENT_PL = { gravity: 'grawitacyjna', mechanical: 'mechaniczna', none: 'brak', auto: 'nieokreślona' } as const;
import { mergeRooms, splitRooms } from './rooms-fix';
import { KIND_RANK, followMoved, framesOf, hostAt, kernelNormal, setEndPoint, type Fr } from './joins';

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

function frames(e: Edit) { return wallFrames(buildModel(e.parts, e.ctx.component.settings).model); }
const normal = (d: [number, number], axis?: 'x' | 'y'): [number, number] => (axis === 'x' ? [0, 1] : axis === 'y' ? [1, 0] : [-d[1], d[0]]);

/** Walls of the same group on the same axis line – moved together (a wall with doors on both sides). */
export function runOf(e: Edit, id: string): Wall2[] {
  const w = e.wall(id);
  if (!w.axis || !w.line) return [w];
  return e.pp.walls.walls.filter(x => x.group === w.group && x.axis === w.axis && x.line && Math.abs(x.line.value - w.line!.value) < 0.5);
}

function moveWallBy(e: Edit, id: string, delta: number, target?: number, expression?: string) {
  const w = e.wall(id);
  if (w.axis && w.line) {
    const base = w.line.value;
    const run = runOf(e, id);
    for (const x of run) x.line = setP(x.line, target !== undefined ? target : x.line!.value + delta, e.ctx, expression);
    const d = (target !== undefined ? target - base : delta);
    const hosts = new Set(run.map(x => x.id));
    for (const o of e.pp.openings.openings) if (hosts.has(o.host) && o.cross_mm) { o.cross_mm = [r1(o.cross_mm[0] + d), r1(o.cross_mm[1] + d)]; e.touch('openings'); }
    e.touch('walls');
    return;
  }
  if (target !== undefined) throw new Error(`${id}: setWallLine needs an axis wall`);
  const f = frames(e).get(id);
  if (!f) throw new Error(`No wall ${id}`);
  const n = normal(f.d);
  const moved = new Set<string>();
  for (const end of [w.start, w.end]) {
    if ('pt' in end) { end.pt = [setP(end.pt[0], end.pt[0].value + n[0] * delta, e.ctx), setP(end.pt[1], end.pt[1].value + n[1] * delta, e.ctx)]; }
    else if ('node' in end && !moved.has(end.node)) {
      const node = e.pp.walls.nodes.find(x => x.id === end.node);
      if (node) { node.at = [setP(node.at[0], node.at[0].value + n[0] * delta, e.ctx), setP(node.at[1], node.at[1].value + n[1] * delta, e.ctx)]; moved.add(end.node); }
    }
  }
  e.touch('walls');
}

/** moveWallBy + the joined walls follow (L corners extend/trim along their own lines, T stems follow) – one command. */
function moveKeepingJoins(e: Edit, id: string, delta: number, target?: number, expression?: string) {
  const before = framesOf(e.parts, e.ctx.component.settings);
  const run = runOf(e, id).map(w => w.id);
  moveWallBy(e, id, delta, target, expression);
  followMoved(e, before, new Set(run.length ? run : [id]));
}

/** Translate wall `x` (and its run) so its line passes through P, keep its end at `old` on P, and let its own joins
 *  follow. Returns false when `x` is stronger than `by` (a wall never drags a stronger wall). */
function dragNeighbour(e: Edit, before: Map<string, Fr>, x: Wall2, by: Wall2, old: [number, number], P: [number, number], endAt?: 'start' | 'end'): boolean {
  if (KIND_RANK[x.kind] > KIND_RANK[by.kind]) return false;
  const g = before.get(x.id);
  if (!g?.ok) return false;
  const n = kernelNormal(x, g.d), delta = (P[0] - old[0]) * n[0] + (P[1] - old[1]) * n[1];
  const run = runOf(e, x.id).map(w => w.id);
  if (Math.abs(delta) > 0.05) moveWallBy(e, x.id, r1(delta));
  if (endAt) setEndPoint(e, x, endAt, P, e.ctx);
  followMoved(e, before, new Set(run), new Set([by.id]));
  return true;
}

const PREFIX: Record<string, string> = { exterior: 'Z', structural: 'N', partition: 'P', column: 'K', window: 'O', door: 'D', passage: 'PR', niche: 'NI' };

// ───────────── existing (R0) ─────────────
export const moveWall = defineCommand<C['floorplan.moveWall']>({
  type: 'floorplan.moveWall', schema: z.object({ wall: z.string(), delta: len }),
  update: (ctx, parts, p) => { const e = new Edit(ctx, parts); moveKeepingJoins(e, p.wall, p.delta); return e.done(); },
  describe: (p, l) => L(l, `Przesuń ${p.wall} o ${sign(p.delta, l)}`, `Move ${p.wall} by ${sign(p.delta, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, delta: 52.6 })),
});
export const setWallLine = defineCommand<C['floorplan.setWallLine']>({
  type: 'floorplan.setWallLine', schema: z.object({ wall: z.string(), value: len, expression: z.string().optional() }),
  update: (ctx, parts, p) => { const e = new Edit(ctx, parts); moveKeepingJoins(e, p.wall, 0, p.value, p.expression); return e.done(); },
  describe: (p, l) => L(l, `Oś ${p.wall} = ${fmtMm(p.value, l)}`, `${p.wall} axis = ${fmtMm(p.value, l)}`),
  examples: parts => firstAxisWall(parts).map(w => ({ wall: w.id, value: w.line!.value + 100 })),
});
export const setThickness = defineCommand<C['floorplan.setThickness']>({
  type: 'floorplan.setThickness', schema: z.object({ wall: z.string(), value: pos, expression: z.string().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall);
    w.layers = { ...(w.layers ?? {}), core: setP(w.layers?.core, p.value, ctx, p.expression) };
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Grubość muru ${p.wall} = ${fmtMm(p.value, l)}`, `${p.wall} core thickness = ${fmtMm(p.value, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, value: (w.layers?.core?.value ?? 200) + 20 })),
});
export const moveOpening = defineCommand<C['floorplan.moveOpening']>({
  type: 'floorplan.moveOpening', schema: z.object({ opening: z.string(), delta: len }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    if (o.corner) o.corner = { ...o.corner, offset: setP(o.corner.offset, o.corner.offset.value + p.delta, ctx) };
    else o.along = setP(o.along, (o.along?.value ?? 0) + p.delta, ctx);
    return e.touch('openings').done();
  },
  describe: (p, l) => L(l, `Przesuń ${p.opening} o ${sign(p.delta, l)}`, `Move ${p.opening} by ${sign(p.delta, l)}`),
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id, delta: -50 })),
});
export const setOpeningParam = defineCommand<C['floorplan.setOpeningParam']>({
  type: 'floorplan.setOpeningParam', schema: z.object({ opening: z.string(), param: z.enum(['along', 'width', 'sill', 'head', 'depth']), value: len, expression: z.string().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    if (p.param === 'along') {
      if (o.corner) { delete o.corner; o.along = newP(p.value, ctx, p.expression); }      // explicit position replaces the corner rule
      else o.along = setP(o.along, p.value, ctx, p.expression);
    } else if (p.param === 'depth') o.depth = setP(o.depth, p.value, ctx, p.expression);
    else o[p.param] = setP(o[p.param], p.value, ctx, p.expression);
    return e.touch('openings').done();
  },
  describe: (p, l) => `${p.opening}.${p.param} = ${fmtMm(p.value, l)}`,
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id, param: 'width' as const, value: o.width.value + 100 })),
});

// ───────────── walls ─────────────
export const addWall = defineCommand<C['floorplan.addWall']>({
  type: 'floorplan.addWall',
  schema: z.object({ id: z.string().min(1).optional(), group: z.string().optional(), kind: Kind, type: z.string().min(1), a: Pt, b: Pt, reference: Ref.optional(), snapA: Face.optional(), snapB: Face.optional(),
    // additive (B4): walls drawn earlier in the same chain take the side decided by this wall (exterior face out)
    chainFix: z.array(z.object({ wall: z.string(), reference: Ref.optional(), type: z.string().min(1).optional() })).optional(), typeDef: TypeDef.optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    const id = e.fresh(p.id, PREFIX[p.kind]);
    e.ensureType(p.type, p.typeDef);
    for (const s of [p.snapA, p.snapB]) if (s) e.wall(s.wall);
    const a: [number, number] = [r1(p.a[0]), r1(p.a[1])], b: [number, number] = [r1(p.b[0]), r1(p.b[1])];
    if (a[0] === b[0] && a[1] === b[1]) throw new Error('Wall of zero length');
    const axis = a[1] === b[1] ? 'x' : a[0] === b[0] ? 'y' : undefined;
    const lv = e.level();
    let w: Wall2;
    const base = { id, group: p.group ?? id, kind: p.kind, level: lv.id, type: p.type, reference: p.reference ?? 'axis', base: newP(0, ctx), top: newP(lv.wall_top_mm, ctx), provenance: prov(ctx) } as const;
    if (axis) {
      const k = axis === 'x' ? 0 : 1;
      const end = (pt: [number, number], snap?: C['floorplan.addWall']['snapA']): Wall2['start'] => (snap ? { attach: snap } : { at: newP(pt[k], ctx) });
      w = { ...base, axis, line: newP(axis === 'x' ? a[1] : a[0], ctx), start: end(a, p.snapA), end: end(b, p.snapB) };
    } else {
      // The kernel resolves an attached end of a slanted wall as the foot of the perpendicular from the other end, so
      // `attach` keeps the drawn geometry only when the wall meets the host square-on (house test: a slanted wall
      // drawn onto a face turned perpendicular). Otherwise the end goes on the host's reference line as a point: the
      // drawn direction stays and the kernel's free-end T join trims it back to the face.
      const fr = frames(e), d = [b[0] - a[0], b[1] - a[1]], dl = Math.hypot(d[0], d[1]);
      const square = (s: C['floorplan.addWall']['snapA']) => { const f = s && fr.get(s.wall); return !!f && Math.abs(d[0] * f.d[0] + d[1] * f.d[1]) / dl < 1e-3; };
      const onHost = (q: [number, number], s: C['floorplan.addWall']['snapA']): [number, number] => {
        const f = s && fr.get(s.wall); if (!f) return q;
        const den = d[0] * f.d[1] - d[1] * f.d[0]; if (Math.abs(den) < 1e-9) return q;
        const t = ((f.a[0] - a[0]) * f.d[1] - (f.a[1] - a[1]) * f.d[0]) / den;
        const X: [number, number] = [r1(a[0] + d[0] * t), r1(a[1] + d[1] * t)];
        // the kernel's free-end T join needs the point on the host's segment, clear of its ends (near an L corner the
        // crossing can fall beyond it): otherwise keep the drawn face point
        const u = (X[0] - f.a[0]) * f.d[0] + (X[1] - f.a[1]) * f.d[1];
        return u > 2 && u < f.len - 2 ? X : q;
      };
      const pt = (q: [number, number]): Wall2['start'] => ({ pt: [newP(q[0], ctx), newP(q[1], ctx)] });
      const attachB = !!p.snapB && square(p.snapB), attachA = !!p.snapA && !attachB && square(p.snapA);
      w = { ...base, start: attachA ? { attach: p.snapA! } : pt(p.snapA ? onHost(a, p.snapA) : a), end: attachB ? { attach: p.snapB! } : pt(p.snapB ? onHost(b, p.snapB) : b) };
    }
    e.pp.walls.walls.push(w);
    for (const f of p.chainFix ?? []) {
      const x = e.wall(f.wall);
      if (f.reference) x.reference = f.reference;
      if (f.type) { e.ensureType(f.type, p.typeDef); x.type = f.type; }
    }
    e.touch('walls');
    splitRooms(e, parts);                  // a wall across a room: room stays on the larger part, new room for the rest
    return e.done();
  },
  describe: (p, l) => L(l, `Nowa ściana ${p.id ?? ''} (${p.type})`.replace('  ', ' '), `New wall ${p.id ?? ''} (${p.type})`.replace('  ', ' ')),
  examples: () => [{ kind: 'partition' as const, type: 'DZ-12', a: [1000, 2000] as [number, number], b: [3000, 2000] as [number, number] }],
});

export const deleteElements = defineCommand<C['floorplan.deleteElements']>({
  type: 'floorplan.deleteElements', schema: z.object({ ids: z.array(z.string()).min(1) }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), ids = new Set(p.ids), pp = e.pp;
    const walls = new Set(pp.walls.walls.filter(w => ids.has(w.id)).map(w => w.id));
    if (![...ids].some(id => e.ids().has(id) || pp.walls.types.some(t => t.id === id))) throw new Error(`Nothing to delete: ${p.ids.join(', ')}`);
    if (walls.size) {
      // ends attached to deleted walls become explicit coordinates of the current solution
      const sol = solveParts(parts, ctx.component.settings).solution;
      for (const w of pp.walls.walls) {
        if (walls.has(w.id)) continue;
        const sw = sol.walls.find(x => x.id === w.id);
        (['start', 'end'] as const).forEach((k, i) => {
          const end = w[k];
          if (!('attach' in end) || !walls.has(end.attach.wall) || !sw) return;
          const fr = frames(e).get(w.id);
          const P = fr ? (i ? fr.b : fr.a) : (i ? sw.b : sw.a);
          w[k] = w.axis ? { at: newP(w.axis === 'x' ? P[0] : P[1], ctx) } : { pt: [newP(P[0], ctx), newP(P[1], ctx)] };
        });
      }
    }
    const drop = <T extends { id: string }>(xs: T[], also: (x: T) => boolean = () => false) => xs.filter(x => !ids.has(x.id) && !also(x));
    pp.walls.walls = drop(pp.walls.walls);
    pp.walls.frozen_walls = drop(pp.walls.frozen_walls);
    pp.walls.dimensions = drop(pp.walls.dimensions, d => walls.has(d.a.wall) || walls.has(d.b.wall));
    pp.walls.nodes = drop(pp.walls.nodes);
    pp.walls.types = pp.walls.types.filter(t => !ids.has(t.id) || pp.walls.walls.some(w => w.type === t.id));
    pp.openings.openings = drop(pp.openings.openings, o => walls.has(o.host));
    pp.rooms.rooms = drop(pp.rooms.rooms).map(r => (r.s1 && walls.has(r.s1.wall) ? (({ s1: _s1, ...rest }) => rest)(r) : r));
    pp.rooms.separators = drop(pp.rooms.separators);
    pp.annotations.annotations = drop(pp.annotations.annotations);
    e.touch('walls', 'openings', 'rooms', 'annotations');
    if (walls.size || parts0Seps(parts).some(x => ids.has(x.id))) mergeRooms(e, parts);  // rooms now in one region: the lower number stays
    return e.done();
  },
  describe: (p, l) => L(l, `Usuń ${p.ids.join(', ')}`, `Delete ${p.ids.join(', ')}`),
  examples: parts => firstOpening(parts).map(o => ({ ids: [o.id] })),
});

export const splitWall = defineCommand<C['floorplan.splitWall']>({
  type: 'floorplan.splitWall', schema: z.object({ wall: z.string(), at: pos }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall), f = frames(e).get(p.wall);
    if (!f || p.at >= f.len) throw new Error(`${p.wall}: split point outside the wall`);
    const P: [number, number] = [r1(f.a[0] + f.d[0] * p.at), r1(f.a[1] + f.d[1] * p.at)];
    let n = 2; while (e.ids().has(`${w.group}.${n}`)) n++;
    const id2 = `${w.group}.${n}`;
    const cut: Wall2['start'] = w.axis ? { at: newP(w.axis === 'x' ? P[0] : P[1], ctx) } : { pt: [newP(P[0], ctx), newP(P[1], ctx)] };
    const second: Wall2 = JSON.parse(JSON.stringify({ ...w, id: id2, start: cut }));
    w.end = JSON.parse(JSON.stringify(cut));
    e.pp.walls.walls.splice(e.pp.walls.walls.indexOf(w) + 1, 0, second);
    // openings beyond the cut move to the second segment
    for (const o of e.pp.openings.openings) {
      if (o.host !== w.id || o.corner || !o.along) continue;
      const k = Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? 0 : 1, s = Math.sign(f.d[k]) || 1;
      const rel = o.along.datum === 'world' ? (s > 0 ? o.along.value - f.a[k] : f.a[k] - o.along.value - o.width.value) : o.along.value;
      if (rel >= p.at - 0.05) { o.host = id2; if (o.along.datum !== 'world') o.along = setP(o.along, rel - p.at, ctx); e.touch('openings'); }
    }
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Podziel ${p.wall} w ${fmtMm(p.at, l)}`, `Split ${p.wall} at ${fmtMm(p.at, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, at: 1000 })),
});

export const setWallType = defineCommand<C['floorplan.setWallType']>({
  type: 'floorplan.setWallType', schema: z.object({ wall: z.string(), type: z.string().min(1), typeDef: TypeDef.optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall);
    e.ensureType(p.type, p.typeDef);
    w.type = p.type;
    // per-wall layer changes follow the layer to the side where the new type has it (e.g. a mirrored type); a change
    // to a layer the new type has on neither side is dropped instead of adding a phantom layer
    if (w.layers) {
      const zones = e.typeZones(p.type), has = (fn: string, side: -1 | 1) => zones.some(z => z.fn === fn && z.zone === side);
      const next: typeof w.layers = {};
      for (const [k, v] of Object.entries(w.layers)) {
        const m = /^(finish|insulation|membrane|air):(-1|1)$/.exec(k);
        if (!m) { next[k] = v; continue; }
        const fn = m[1], side = Number(m[2]) as -1 | 1;
        if (has(fn, side)) next[k] = next[k] ?? v;
        else if (has(fn, -side as -1 | 1) && !w.layers[`${fn}:${-side}`]) next[`${fn}:${-side}`] = v;
        else if (fn === 'finish') next[k] = v;          // a measured plaster stays (the kernel adds the finish layer)
      }
      w.layers = next;
    }
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Typ ${p.wall} = ${p.type}`, `${p.wall} type = ${p.type}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, type: w.kind === 'partition' ? 'DZ-12' : 'WN-SIL18' })),
});
export const setLayer = defineCommand<C['floorplan.setLayer']>({
  type: 'floorplan.setLayer', schema: z.object({ wall: z.string(), key: z.string().regex(/^(core|(finish|insulation|membrane|air):(-1|1))$/), value: z.number().finite().nonnegative(), expression: z.string().optional() }),
  update: (ctx, parts, p) => { const e = new Edit(ctx, parts), w = e.wall(p.wall); w.layers = { ...(w.layers ?? {}), [p.key]: setP(w.layers?.[p.key], p.value, ctx, p.expression) }; return e.touch('walls').done(); },
  describe: (p, l) => L(l, `Warstwa ${p.key} ${p.wall} = ${fmtMm(p.value, l)}`, `${p.wall} layer ${p.key} = ${fmtMm(p.value, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, key: 'finish:-1', value: 12, expression: '1,2cm' })),
});
export const setWallHeights = defineCommand<C['floorplan.setWallHeights']>({
  type: 'floorplan.setWallHeights', schema: z.object({ wall: z.string(), base: len.optional(), top: len.optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall);
    if (p.base !== undefined) w.base = setP(w.base, p.base, ctx);
    if (p.top !== undefined) w.top = setP(w.top, p.top, ctx);
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Wysokości ${p.wall}: ${p.base ?? '–'} / ${p.top ?? '–'} mm`, `${p.wall} heights: ${p.base ?? '–'} / ${p.top ?? '–'} mm`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, top: w.top.value - 100 })),
});
type V2p = [number, number];
const near = (a: V2p, b: V2p, tol = 1) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
export const setWallEnd = defineCommand<C['floorplan.setWallEnd']>({
  type: 'floorplan.setWallEnd',
  schema: z.object({ wall: z.string(), end: z.enum(['start', 'end']), at: Pt.optional(), length: pos.optional(), expression: z.string().optional(), snap: Face.optional() })
    .refine(p => p.at !== undefined || p.length !== undefined || p.snap !== undefined, 'at, length or snap'),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall), fr = frames(e), f = fr.get(p.wall);
    if (!f) throw new Error(`No wall ${p.wall}`);
    if (p.snap) { e.wall(p.snap.wall); if (p.snap.wall === p.wall) throw new Error('A wall cannot attach to itself'); }
    const k = p.end, other = k === 'end' ? 'start' : 'end';
    const fixed: V2p = k === 'end' ? f.a : f.b, old: V2p = k === 'end' ? f.b : f.a;
    const u: V2p = k === 'end' ? f.d : [-f.d[0], -f.d[1]];
    let P: V2p;
    if (p.length !== undefined) {
      const sw = solveParts(parts, ctx.component.settings).solution.walls.find(x => x.id === p.wall);
      const t = f.len + (p.length - (sw ? sw.length.v : f.len));         // keeps the joins' trim/extension
      if (t < 10) throw new Error('Wall too short');
      P = [r1(fixed[0] + u[0] * t), r1(fixed[1] + u[1] * t)];
    } else P = p.at ? [r1(p.at[0]), r1(p.at[1])] : old;
    if (!p.snap && near(P, fixed, 10)) throw new Error('Wall too short');
    const ptEnd = (q: V2p, cur?: Wall2['start']): Wall2['start'] => (cur && 'pt' in cur ? { pt: [setP(cur.pt[0], q[0], ctx, p.expression), setP(cur.pt[1], q[1], ctx, p.expression)] } : { pt: [newP(q[0], ctx, p.expression), newP(q[1], ctx, p.expression)] });
    const cur = w[k];
    // the end slides along the wall's own line (typed length, end handle along the wall): joined walls stay joined
    const u0: V2p = [P[0] - old[0], P[1] - old[1]];
    const slides = !p.snap && !('node' in cur) && !near(P, old, 0.05) && Math.abs(u0[0] * u[1] - u0[1] * u[0]) < 0.5;
    if (slides) {
      const keepAttach = 'attach' in cur && dragNeighbour(e, fr, e.wall(cur.attach.wall), w, old, P);
      if (!keepAttach) {
        const host = 'attach' in cur ? undefined : hostAt(e, fr, old, w.id);
        if (w.axis && w.line) w[k] = { at: 'at' in cur ? setP(cur.at, w.axis === 'x' ? P[0] : P[1], ctx, p.expression) : newP(w.axis === 'x' ? P[0] : P[1], ctx, p.expression) };
        else w[k] = ptEnd(P, cur);
        if (host) dragNeighbour(e, fr, host, w, old, P);
      }
      e.touch('walls');
      for (const x of [...e.pp.walls.walls]) {
        if (x.id === w.id) continue;
        const g = fr.get(x.id);
        if (!g?.ok) continue;
        (['start', 'end'] as const).forEach(xk => {
          if ('attach' in x[xk] || !near(xk === 'start' ? g.a : g.b, old)) return;
          if (Math.abs(g.d[0] * f.d[1] - g.d[1] * f.d[0]) < 1e-6) setEndPoint(e, x, xk, P, ctx);   // collinear continuation
          else if (!dragNeighbour(e, fr, x, w, old, P, xk)) { /* stronger wall: this end detaches */ }
        });
      }
      return e.done();
    }
    if ('node' in cur && !p.snap) {
      // a shared node: every wall on it follows (the join stays)
      const n = e.pp.walls.nodes.find(x => x.id === cur.node);
      if (n) n.at = [setP(n.at[0], P[0], ctx, p.expression), setP(n.at[1], P[1], ctx, p.expression)];
    } else {
      const onLine = !!(w.axis && w.line && Math.abs((w.axis === 'x' ? P[1] : P[0]) - w.line.value) < 0.5);
      if (w.axis && (onLine || (p.snap && !p.at))) {
        w[k] = p.snap ? { attach: p.snap } : { at: 'at' in cur ? setP(cur.at, w.axis === 'x' ? P[0] : P[1], ctx, p.expression) : newP(w.axis === 'x' ? P[0] : P[1], ctx, p.expression) };
      } else {
        // a general wall (an axis wall becomes one when its end leaves the axis); at most one attached end
        if (w.axis) { delete w.axis; delete w.line; }
        const o = w[other];
        if (!('pt' in o) && !('node' in o) && (p.snap || !('attach' in o))) w[other] = ptEnd(fixed);
        else if ('attach' in o && p.snap) w[other] = ptEnd(fixed);
        w[k] = p.snap ? { attach: p.snap } : ptEnd(P, cur);
      }
      // ends of other walls joined at the old point follow when they can keep their own line
      if (!near(P, old, 0.05)) for (const x of e.pp.walls.walls) {
        if (x.id === w.id) continue;
        const g = fr.get(x.id);
        if (!g) continue;
        (['start', 'end'] as const).forEach(xk => {
          const xe = x[xk], at = xk === 'start' ? g.a : g.b;
          if (!near(at, old)) return;
          if ('pt' in xe) x[xk] = { pt: [setP(xe.pt[0], P[0], ctx), setP(xe.pt[1], P[1], ctx)] };
          else if ('at' in xe && x.axis && x.line && Math.abs((x.axis === 'x' ? P[1] : P[0]) - x.line.value) < 0.5) x[xk] = { at: setP(xe.at, x.axis === 'x' ? P[0] : P[1], ctx) };
        });
      }
    }
    return e.touch('walls').done();
  },
  describe: (p, l) => p.length !== undefined
    ? L(l, `Długość ${p.wall} = ${fmtMm(p.length, l)}`, `${p.wall} length = ${fmtMm(p.length, l)}`)
    : L(l, `Przesuń koniec ${p.wall}${p.snap ? ` do ${p.snap.wall}` : ''}`, `Move ${p.wall} end${p.snap ? ` to ${p.snap.wall}` : ''}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, end: 'end' as const, length: 1500 })),
});
export const upsertWallType = defineCommand<C['floorplan.upsertWallType']>({
  type: 'floorplan.upsertWallType',
  schema: z.object({ type: z.object({ id: z.string().min(1), name: z.string(), priority: z.number().finite(), layers: z.array(z.object({ name: z.string(), material: z.string(), thickness: z.number().finite().nonnegative(), fn: Fn })).min(1) }) }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), list = e.pp.walls.types, old = list.find(t => t.id === p.type.id);
    if (!p.type.layers.some(l => l.fn === 'core')) throw new Error(`${p.type.id}: a wall type needs a core layer`);
    const t = { id: p.type.id, name: p.type.name, priority: p.type.priority, source: 'user', layers: p.type.layers.map((l, i) => ({ name: l.name, material: l.material, fn: l.fn, thickness: setP(old?.layers[i]?.thickness, l.thickness, ctx) })) };
    if (old) list[list.indexOf(old)] = t; else list.push(t);
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Typ ściany ${p.type.id}: ${p.type.name}`, `Wall type ${p.type.id}: ${p.type.name}`),
  examples: () => [{ type: { id: 'DZ-8', name: 'Ściana działowa 8 cm', priority: 10, layers: [{ name: 'tynk', material: 'tynk gipsowy', thickness: 10, fn: 'finish' as const }, { name: 'mur', material: 'gazobeton', thickness: 80, fn: 'core' as const }, { name: 'tynk', material: 'tynk gipsowy', thickness: 10, fn: 'finish' as const }] } }],
});

// ───────────── openings ─────────────
export const addOpening = defineCommand<C['floorplan.addOpening']>({
  type: 'floorplan.addOpening',
  schema: z.object({ id: z.string().min(1).optional(), host: z.string(), kind: OKind, along: len, width: pos, sill: len, head: len, swing: z.enum(['L', 'R', 'none']).optional(), side: Side.optional(), label: z.string().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    e.wall(p.host);
    if (p.head <= p.sill) throw new Error('Head must be above sill');
    const o: Opening2 = {
      id: e.fresh(p.id, PREFIX[p.kind]), kind: p.kind, level: e.levelId(), host: p.host, along: newP(p.along, ctx), width: newP(p.width, ctx), sill: newP(p.sill, ctx), head: newP(p.head, ctx),
      ...(p.kind === 'niche' ? { depth: newP(250, ctx) } : {}), ...(p.swing ? { swing: p.swing } : {}), ...(p.side ? { side: p.side } : {}), ...(p.label ? { label: p.label } : {}), provenance: prov(ctx),
    };
    e.pp.openings.openings.push(o);
    return e.touch('openings').done();
  },
  describe: (p, l) => L(l, `Nowy otwór w ${p.host} (${p.kind}, ${fmtMm(p.width, l)})`, `New ${p.kind} in ${p.host} (${fmtMm(p.width, l)})`),
  examples: parts => firstWall(parts).map(w => ({ host: w.id, kind: 'window' as const, along: 300, width: 600, sill: 900, head: 1500 })),
});
export const setOpeningFromCorner = defineCommand<C['floorplan.setOpeningFromCorner']>({
  type: 'floorplan.setOpeningFromCorner', schema: z.object({ opening: z.string(), corner: z.string().regex(/^[^.]+\.N\d+$/), offset: z.number().finite().nonnegative(), expression: z.string().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    e.room(p.corner.split('.')[0]);
    o.corner = { corner: p.corner, offset: setP(o.corner?.corner === p.corner ? o.corner.offset : undefined, p.offset, ctx, p.expression) };
    return e.touch('openings').done();
  },
  describe: (p, l) => L(l, `${p.opening}: ${fmtMm(p.offset, l)} od ${p.corner}`, `${p.opening}: ${fmtMm(p.offset, l)} from ${p.corner}`),
  examples: parts => { const o = firstOpening(parts), r = firstRoom(parts); return o.length && r.length ? [{ opening: o[0].id, corner: `${r[0].id}.N1`, offset: 750, expression: '75cm' }] : []; },
});
export const flipOpening = defineCommand<C['floorplan.flipOpening']>({
  type: 'floorplan.flipOpening', schema: z.object({ opening: z.string(), swing: z.enum(['L', 'R', 'none']).optional(), side: Side.optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    if (p.swing === undefined && p.side === undefined) o.side = o.side === -1 ? 1 : -1;
    if (p.swing !== undefined) o.swing = p.swing;
    if (p.side !== undefined) o.side = p.side;
    return e.touch('openings').done();
  },
  describe: (p, l) => L(l, `Odwróć ${p.opening}`, `Flip ${p.opening}`),
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id })),
});

// ───────────── rooms ─────────────
export const addRoom = defineCommand<C['floorplan.addRoom']>({
  type: 'floorplan.addRoom', schema: z.object({ id: z.string().min(1).optional(), number: z.number().int(), name: z.string(), seed: Pt }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    const id = e.fresh(p.id ?? (e.ids().has(`R${String(p.number).padStart(2, '0')}`) ? undefined : `R${String(p.number).padStart(2, '0')}`), 'R');
    e.pp.rooms.rooms.push({ id, number: p.number, name: p.name, level: e.levelId(), seed: [r1(p.seed[0]), r1(p.seed[1])], provenance: prov(ctx) });
    return e.touch('rooms').done();
  },
  describe: (p, l) => L(l, `Nowe pomieszczenie ${p.number} ${p.name}`, `New room ${p.number} ${p.name}`),
  examples: () => [{ number: 99, name: 'Schowek', seed: [100, 100] as [number, number] }],
});
export const setRoom = defineCommand<C['floorplan.setRoom']>({
  type: 'floorplan.setRoom', schema: z.object({ room: z.string(), name: z.string().optional(), number: z.number().int().optional(), seed: Pt.optional(), clearHeight: pos.optional(), s1: Face.optional(),
    use: z.string().regex(USE_CODE).optional(), ventilation: z.enum(['gravity', 'mechanical', 'none', 'auto']).optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), r = e.room(p.room);
    if (p.name !== undefined) r.name = p.name;
    if (p.ventilation !== undefined) { if (p.ventilation === 'auto') delete r.ventilation; else r.ventilation = p.ventilation; }
    if (p.use !== undefined) {
      // the use lives in the room's classification ('myhouse.use'); the IFC/Uniclass defaults stay next to it
      const had = r.classification, base = had ?? defaultClassification(ROOM_KIND) ?? [];
      const old = base.find(c => c.system === ROOM_USE_SYSTEM)?.code.split(/[,+\s]+/) ?? [];
      const rest = base.filter(c => c.system !== ROOM_USE_SYSTEM);
      const code = [...p.use.split(/[,+\s]+/).filter(Boolean), ...(old.includes('vent') ? ['vent'] : [])].join(',');
      if (code) r.classification = [...rest, { system: ROOM_USE_SYSTEM, code }];
      else if (!had || JSON.stringify(rest) === JSON.stringify(defaultClassification(ROOM_KIND) ?? [])) delete r.classification;
      else r.classification = rest;
    }
    if (p.number !== undefined) r.number = p.number;
    if (p.seed) r.seed = [r1(p.seed[0]), r1(p.seed[1])];
    if (p.clearHeight !== undefined) r.clear_height = setP(r.clear_height, p.clearHeight, ctx);
    if (p.s1) { e.wall(p.s1.wall); r.s1 = p.s1; }
    return e.touch('rooms').done();
  },
  describe: (p, l) => L(l, `Pomieszczenie ${p.room}${p.name ? ` „${p.name}”` : ''}${p.use !== undefined ? ` – funkcja: ${p.use || 'z nazwy'}` : ''}${p.ventilation ? ` – wentylacja: ${VENT_PL[p.ventilation]}` : ''}`,
    `Room ${p.room}${p.name ? ` "${p.name}"` : ''}${p.use !== undefined ? ` – use: ${p.use || 'from name'}` : ''}${p.ventilation ? ` – ventilation: ${p.ventilation}` : ''}`),
  examples: parts => firstRoom(parts).flatMap(r => [{ room: r.id, name: `${r.name} (zmiana)`, clearHeight: 2550 }, { room: r.id, use: 'bathroom', ventilation: 'gravity' as const }, { room: r.id, use: '', ventilation: 'auto' as const }]),
});
/** R2 heights: clear height of one or many rooms in ONE command (multi-select), or `reset` back to the level default. */
export const setRoomHeights = defineCommand<{ rooms: string[]; clearHeight?: number; reset?: boolean; expression?: string }>({
  type: 'floorplan.setRoomHeights',
  schema: z.object({ rooms: z.array(z.string().min(1)).min(1), clearHeight: pos.optional(), reset: z.boolean().optional(), expression: z.string().optional() })
    .refine(p => p.reset || p.clearHeight !== undefined, 'clearHeight or reset'),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    for (const id of [...new Set(p.rooms)]) {
      const r = e.room(id);
      if (p.reset) delete r.clear_height;
      else r.clear_height = setP(r.clear_height, p.clearHeight!, ctx, p.expression);
    }
    return e.touch('rooms').done();
  },
  describe: (p, l) => p.reset
    ? L(l, `Wysokość w świetle ${p.rooms.join(', ')}: domyślna kondygnacji`, `Clear height ${p.rooms.join(', ')}: level default`)
    : L(l, `Wysokość w świetle ${p.rooms.join(', ')} = ${p.clearHeight} mm`, `Clear height ${p.rooms.join(', ')} = ${p.clearHeight} mm`),
  examples: parts => firstRoom(parts).map(r => ({ rooms: [r.id], clearHeight: 2880 })),
  fuzz: (parts, rng) => { const rs = planParts(parts).rooms.rooms.map(r => r.id); return rs.length ? [{ rooms: [rng.pick(rs)], ...(rng.bool(0.25) ? { reset: true } : { clearHeight: 2200 + rng.int(0, 12) * 50 }) }] : []; },
});
const parts0Seps = (parts: Readonly<Parts>) => planParts(parts).rooms.separators;
export const addSeparator = defineCommand<C['floorplan.addSeparator']>({
  type: 'floorplan.addSeparator', schema: z.object({ a: Pt, b: Pt }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    if (p.a[0] === p.b[0] && p.a[1] === p.b[1]) throw new Error('Separator of zero length');
    e.pp.rooms.separators.push({ id: e.nextId('X'), a: [r1(p.a[0]), r1(p.a[1])], b: [r1(p.b[0]), r1(p.b[1])] });
    e.touch('rooms');
    splitRooms(e, parts);                  // like a wall: the room stays on the larger part, a new room for the rest
    return e.done();
  },
  describe: (p, l) => L(l, 'Nowa linia podziału pomieszczeń', 'New room separator') + ` (${p.a.join(', ')} → ${p.b.join(', ')})`,
  examples: () => [{ a: [0, 3000] as [number, number], b: [2000, 3000] as [number, number] }],
});

// ───────────── driving dimensions ─────────────
export const addDimension = defineCommand<C['floorplan.addDimension']>({
  type: 'floorplan.addDimension', schema: z.object({ id: z.string().min(1).optional(), a: Face, b: Face, axis: z.enum(['x', 'y']), target: z.number().finite().nonnegative(), expression: z.string().optional(), drives: z.string().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    e.wall(p.a.wall); e.wall(p.b.wall);
    e.pp.walls.dimensions.push({ id: e.fresh(p.id, 'WYM'), a: p.a, b: p.b, axis: p.axis, target: newP(p.target, ctx, p.expression), ...(p.drives ? { drives: p.drives } : {}) });
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Wymiar ${p.a.wall}–${p.b.wall} = ${fmtMm(p.target, l)}`, `Dimension ${p.a.wall}–${p.b.wall} = ${fmtMm(p.target, l)}`),
  examples: parts => {
    const ws = parts0(parts).walls.walls.filter(w => w.axis === 'y');
    return ws.length >= 2 ? [{ a: { wall: ws[0].id, side: 1 as const, face: 'finish' as const }, b: { wall: ws[ws.length - 1].id, side: -1 as const, face: 'finish' as const }, axis: 'x' as const, target: 4000, expression: '400cm' }] : [];
  },
});
export const setDimension = defineCommand<C['floorplan.setDimension']>({
  type: 'floorplan.setDimension', schema: z.object({ dimension: z.string(), target: z.number().finite().nonnegative().optional(), expression: z.string().optional(), drives: z.string().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), d = e.pp.walls.dimensions.find(x => x.id === p.dimension);
    if (!d) throw new Error(`No dimension ${p.dimension}`);
    if (p.target !== undefined) d.target = setP(d.target, p.target, ctx, p.expression);
    if (p.drives !== undefined) { if (p.drives) d.drives = p.drives; else delete d.drives; }
    return e.touch('walls').done();
  },
  describe: (p, l) => L(l, `Wymiar ${p.dimension}${p.target !== undefined ? ` = ${fmtMm(p.target, l)}` : ''}`, `Dimension ${p.dimension}${p.target !== undefined ? ` = ${fmtMm(p.target, l)}` : ''}`),
  examples: parts => first(parts0(parts).walls.dimensions).map(d => ({ dimension: d.id, target: d.target.value + 10 })),
});

// ───────────── transforms ─────────────
type V2 = [number, number];
export const transform = defineCommand<C['floorplan.transform']>({
  type: 'floorplan.transform',
  schema: z.object({ ids: z.array(z.string()).min(1), op: z.enum(['move', 'copy', 'rotate', 'mirror', 'array']), dx: len.optional(), dy: len.optional(), angleDeg: len.optional(), about: Pt.optional(), axis: z.object({ a: Pt, b: Pt }).optional(), count: z.number().int().positive().max(100).optional() }),
  update: (ctx, parts, p) => applyTransform(new Edit(ctx, parts), p),
  describe: (p, l) => {
    const what = p.ids.join(', ');
    const op = { move: ['Przesuń', 'Move'], copy: ['Kopiuj', 'Copy'], rotate: ['Obróć', 'Rotate'], mirror: ['Odbij', 'Mirror'], array: ['Powiel', 'Array'] }[p.op];
    return `${L(l, op[0], op[1])} ${what}` + (p.dx || p.dy ? ` (${p.dx ?? 0}, ${p.dy ?? 0}) mm` : '') + (p.angleDeg ? ` ${p.angleDeg}°` : '') + (p.count ? ` ×${p.count}` : '');
  },
  examples: parts => firstWall(parts).map(w => ({ ids: [w.id], op: 'copy' as const, dx: 0, dy: 500 })),
});

function applyTransform(e: Edit, p: C['floorplan.transform']): Parts {
  const ctx = e.ctx, ids = new Set(p.ids), fr = frames(e);
  const dx = p.dx ?? 0, dy = p.dy ?? 0;
  const walls = e.pp.walls.walls.filter(w => ids.has(w.id));
  const rooms = e.pp.rooms.rooms.filter(r => ids.has(r.id));
  const seps = e.pp.rooms.separators.filter(s => ids.has(s.id));
  const opens = e.pp.openings.openings.filter(o => ids.has(o.id));
  if (!walls.length && !rooms.length && !seps.length && !opens.length) throw new Error(`Nothing to transform: ${p.ids.join(', ')}`);
  let T: (q: V2, k?: number) => V2;
  let mirror = false;
  if (p.op === 'move' || p.op === 'copy' || p.op === 'array') T = (q, k = 1) => [r1(q[0] + dx * k), r1(q[1] + dy * k)];
  else if (p.op === 'rotate') {
    const a = ((p.angleDeg ?? 90) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), o = p.about ?? [0, 0];
    const snap = (v: number) => (Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v);
    const cc = snap(c), ss = snap(s);
    T = q => [r1(o[0] + (q[0] - o[0]) * cc - (q[1] - o[1]) * ss), r1(o[1] + (q[0] - o[0]) * ss + (q[1] - o[1]) * cc)];
  } else {
    if (!p.axis) throw new Error('Mirror needs an axis');
    const { a, b } = p.axis, d: V2 = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1];
    if (!l2) throw new Error('Mirror axis of zero length');
    mirror = true;
    T = q => { const t = ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2, f: V2 = [a[0] + d[0] * t, a[1] + d[1] * t]; return [r1(2 * f[0] - q[0]), r1(2 * f[1] - q[1])]; };
  }
  void mirror;
  const explicit = (w: Wall2, A: V2, B: V2) => {
    const axis = A[1] === B[1] ? 'x' : A[0] === B[0] ? 'y' : undefined;
    if (axis) {
      const k = axis === 'x' ? 0 : 1;
      w.axis = axis; w.line = w.line && w.axis === axis ? setP(w.line, axis === 'x' ? A[1] : A[0], ctx) : newP(axis === 'x' ? A[1] : A[0], ctx);
      w.start = { at: newP(A[k], ctx) }; w.end = { at: newP(B[k], ctx) };
    } else {
      delete w.axis; delete w.line;
      w.start = { pt: [newP(A[0], ctx), newP(A[1], ctx)] }; w.end = { pt: [newP(B[0], ctx), newP(B[1], ctx)] };
    }
  };
  const relAlong = (o: Opening2) => {
    const f = fr.get(o.host);
    if (!o.along || o.along.datum !== 'world' || !f) return;
    const k = Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? 0 : 1, s = Math.sign(f.d[k]) || 1;
    o.along = newP(s > 0 ? o.along.value - f.a[k] : f.a[k] - o.along.value - o.width.value, ctx);
  };
  // an opening placed from a named room corner keeps its place as a plain position along the host: corner names
  // follow the room's orientation, which a mirror reverses and a copy does not have yet
  let solved: ReturnType<typeof solveParts>['solution'] | null = null;
  const cornerToAlong = (o: Opening2) => {
    if (!o.corner) return;
    solved ??= solveParts(e.parts, ctx.component.settings).solution;
    const so = solved.openings.find(x => x.id === o.id);
    delete o.corner;
    o.along = newP(so ? so.along.v : (o.along?.value ?? 0), ctx);
  };
  // attached ends between walls that are transformed together stay attached (their copies attach to each other)
  type FaceRef = Extract<Wall2['start'], { attach: unknown }>['attach'];
  const attachedEnds = (w: Wall2, rename: (id: string) => string | undefined): { k: 'start' | 'end'; ref: FaceRef }[] =>
    (['start', 'end'] as const).flatMap(k => { const en = w[k]; const to = 'attach' in en ? rename(en.attach.wall) : undefined; return 'attach' in en && to ? [{ k, ref: { ...en.attach, wall: to } }] : []; });
  // put kept attached ends back after explicit(): always on an axis wall; on a slanted wall only a single end that
  // meets its host square-on (the kernel solves a slanted attached end as the perpendicular foot, and refuses two)
  const restore = (w: Wall2, keep: { k: 'start' | 'end'; ref: FaceRef }[], hostOf: (id: string) => string) => {
    const f = fr.get(w.id);
    const ok = w.axis ? keep : keep.length === 1 && f && ((h) => !!h && Math.abs(f.d[0] * h.d[0] + f.d[1] * h.d[1]) < 1e-3)(fr.get(hostOf(keep[0].ref.wall))) ? keep : [];
    for (const x of ok) w[x.k] = { attach: x.ref };
  };
  if (p.op === 'move') {
    for (const w of walls) {
      const f = fr.get(w.id);
      if (w.axis && w.line && f) {
        const perp = w.axis === 'x' ? dy : dx, along = w.axis === 'x' ? dx : dy;
        if (perp) w.line = setP(w.line, w.line.value + perp, ctx);
        for (const end of [w.start, w.end]) if ('at' in end && along) end.at = setP(end.at, end.at.value + along, ctx);
      } else if (f) { const keep = attachedEnds(w, id => (ids.has(id) ? id : undefined)); explicit(w, T(f.a), T(f.b)); restore(w, keep, id => id); }
    }
    for (const o of opens) if (!walls.some(w => w.id === o.host)) {
      const f = fr.get(o.host);
      if (f) { const t = dx * f.d[0] + dy * f.d[1]; if (o.corner) o.corner.offset = setP(o.corner.offset, o.corner.offset.value + t, ctx); else o.along = setP(o.along, (o.along?.value ?? 0) + t, ctx); }
    }
    for (const r of rooms) r.seed = T(r.seed);
    for (const s of seps) { s.a = T(s.a); s.b = T(s.b); }
  } else if (p.op === 'copy' || p.op === 'array') {
    const n = p.op === 'copy' ? (p.count ?? 1) : (p.count ?? 2);
    const maxNo = () => Math.max(0, ...e.pp.rooms.rooms.map(r => r.number));
    for (let k = 1; k <= n; k++) {
      const rename = new Map<string, string>(), copies: [Wall2, Wall2][] = [];
      for (const w of walls) {
        const f = fr.get(w.id); if (!f) continue;
        const c: Wall2 = JSON.parse(JSON.stringify(w));
        c.id = e.nextId(PREFIX[w.kind]); c.group = c.id; c.provenance = prov(ctx);
        explicit(c, T(f.a, k), T(f.b, k));
        rename.set(w.id, c.id); copies.push([w, c]);
        e.pp.walls.walls.push(c);
      }
      const original = new Map([...rename].map(([o, c]) => [c, o]));
      for (const [w, c] of copies) { const keep = attachedEnds(w, id => rename.get(id)); if (c.axis) for (const x of keep) c[x.k] = { attach: x.ref }; else if (keep.length === 1) { const f = fr.get(w.id), h = fr.get(original.get(keep[0].ref.wall)!); if (f && h && Math.abs(f.d[0] * h.d[0] + f.d[1] * h.d[1]) < 1e-3) c[keep[0].k] = { attach: keep[0].ref }; } }
      for (const o of e.pp.openings.openings.filter(o => rename.has(o.host) || ids.has(o.id))) {
        if (!rename.has(o.host)) continue;
        const c: Opening2 = JSON.parse(JSON.stringify(o));
        cornerToAlong(c);
        c.id = e.nextId(PREFIX[o.kind]); c.host = rename.get(o.host)!; delete c.cross_mm; relAlong(c); c.provenance = prov(ctx);
        e.pp.openings.openings.push(c);
      }
      for (const r of rooms) e.pp.rooms.rooms.push({ ...JSON.parse(JSON.stringify(r)), id: e.nextId('R'), number: maxNo() + 1, seed: T(r.seed, k), provenance: prov(ctx) });
      for (const s of seps) e.pp.rooms.separators.push({ id: e.nextId('X'), a: T(s.a, k), b: T(s.b, k) });
    }
    e.touch('openings');
  } else {
    // House test: Mirror broke rooms. The kernel numbers wall sides by coordinate (axis walls) or by direction, so a
    // mirror (and some rotations) swaps a wall's −1/+1 sides: the reference face, the layer order of asymmetric
    // types, attached ends, door leaf sides and dimensions must swap with it, or the wall jumps by its thickness and
    // the insulation ends up inside. `swing` is the hinge at the gap start/end along the host, which a mirror keeps.
    const lin = (v: V2): V2 => { const o = T([0, 0]), q = T([v[0] * 1e6, v[1] * 1e6]); return [q[0] - o[0], q[1] - o[1]]; };
    const flipped = new Set<string>(), placed = new Map<string, { A: V2; n: V2 }>();
    const inSet = (id: string) => (walls.some(w => w.id === id) ? id : undefined);
    for (const w of walls) {
      const f = fr.get(w.id); if (!f) continue;
      const before = normal(f.d, w.axis), keep = attachedEnds(w, inSet);
      const A = T(f.a), B = T(f.b);
      explicit(w, A, B);
      restore(w, keep, id => id);
      const nb = lin(before), after = normal([B[0] - A[0], B[1] - A[1]], w.axis);
      placed.set(w.id, { A, n: after });
      if (nb[0] * after[0] + nb[1] * after[1] < 0) flipped.add(w.id);
    }
    const flipSide = <R extends { wall: string; side: -1 | 1 }>(r: R): R => (flipped.has(r.wall) ? { ...r, side: -r.side as -1 | 1 } : r);
    const flipKey = (k: string) => k.replace(/:(-?1)$/, (_m, n) => `:${-Number(n)}`);
    for (const w of walls) {
      if (!flipped.has(w.id)) continue;
      if (w.reference !== 'axis') w.reference = flipKey(w.reference) as Wall2['reference'];
      if (w.layers) w.layers = Object.fromEntries(Object.entries(w.layers).map(([k, v]) => [flipKey(k), v]));
      const t = e.pp.walls.types.find(x => x.id === w.type);
      const sym = !!t && t.layers.every((l, i) => { const m = t.layers[t.layers.length - 1 - i]; return m.fn === l.fn && m.material === l.material && Math.abs(m.thickness.value - l.thickness.value) < 0.05; });
      if (!sym) { const id = w.type.endsWith('~') ? w.type.slice(0, -1) : `${w.type}~`; e.ensureType(id); w.type = id; }
    }
    // attached ends: a wall that moved with its host keeps the same material face (side swapped with the numbering);
    // a wall left in place keeps meeting the face that now looks at it (side from the geometry)
    for (const w of e.pp.walls.walls) for (const k of ['start', 'end'] as const) {
      const en = w[k]; if (!('attach' in en) || !flipped.has(en.attach.wall)) continue;
      if (inSet(w.id)) { w[k] = { attach: flipSide(en.attach) }; continue; }
      const f = fr.get(w.id), h = placed.get(en.attach.wall); if (!f || !h) continue;
      const far = k === 'start' ? f.b : f.a, sd = (far[0] - h.A[0]) * h.n[0] + (far[1] - h.A[1]) * h.n[1];
      if (sd) w[k] = { attach: { ...en.attach, side: sd > 0 ? 1 : -1 } };
    }
    // dimensions and face-bound annotations swap only when everything they measure moved together
    for (const d of e.pp.walls.dimensions) if (inSet(d.a.wall) && inSet(d.b.wall)) {
      d.a = flipSide(d.a); d.b = flipSide(d.b);
      const v = lin(d.axis === 'x' ? [1, 0] : [0, 1]); d.axis = Math.abs(v[0]) >= Math.abs(v[1]) ? 'x' : 'y';
    }
    for (const a of e.pp.annotations.annotations) if ((!a.a || inSet(a.a.wall)) && (!a.b || inSet(a.b.wall))) { if (a.a) a.a = flipSide(a.a); if (a.b) a.b = flipSide(a.b); }
    for (const o of e.pp.openings.openings) if (inSet(o.host)) {
      cornerToAlong(o);
      relAlong(o);
      if (o.side && flipped.has(o.host)) o.side = -o.side as -1 | 1;
    }
    for (const r of rooms) { r.seed = T(r.seed); delete r.s1; }
    for (const s of seps) { s.a = T(s.a); s.b = T(s.b); }
    e.touch('openings', 'annotations');
  }
  return e.touch('walls', 'rooms').done();
}

type AnnotationFace = { wall: string; side: -1 | 1; face?: 'core' | 'finish' | 'axis' };
// ───────────── annotations, level (slabs, roofs, stairs: building model) ─────────────
export const addAnnotation = defineCommand<C['floorplan.addAnnotation'] & { a?: AnnotationFace; b?: AnnotationFace }>({   // a/b: R1 C-03, additive (requested for commands.api.ts)
  type: 'floorplan.addAnnotation', schema: z.object({ id: z.string().min(1).optional(), kind: z.enum(['text', 'dimension', 'leader']), at: Pt, to: Pt.optional(), text: z.string().optional(), a: z.object({ wall: z.string().min(1), side: z.union([z.literal(-1), z.literal(1)]), face: z.enum(['core', 'finish', 'axis']).optional() }).optional(), b: z.object({ wall: z.string().min(1), side: z.union([z.literal(-1), z.literal(1)]), face: z.enum(['core', 'finish', 'axis']).optional() }).optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    e.pp.annotations.annotations.push({ id: e.fresh(p.id, 'A'), kind: p.kind, at: p.at, ...(p.to ? { to: p.to } : {}), ...(p.text !== undefined ? { text: p.text } : {}), ...(p.kind === 'dimension' && p.a ? { a: p.a } : {}), ...(p.kind === 'dimension' && p.b ? { b: p.b } : {}) });
    return e.touch('annotations').done();
  },
  describe: (p, l) => L(l, `Opis: ${p.text ?? p.kind}`, `Annotation: ${p.text ?? p.kind}`),
  examples: () => [{ kind: 'text' as const, at: [1000, 1000] as [number, number], text: 'Sprawdzić nadproże' }],
});
/** Wall top implied by the level: clear height + ceiling slab thickness (relative to the FFL). */
export const derivedWallTop = (lv: { ceiling_mm: number; slab_thickness_mm: number }) => lv.ceiling_mm + lv.slab_thickness_mm;
export const setLevel = defineCommand<C['floorplan.setLevel']>({
  type: 'floorplan.setLevel', schema: z.object({ elevation: len.optional(), ceiling: pos.optional(), wallTop: pos.optional(), slab: z.number().finite().nonnegative().optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), lv = e.level();
    const oldTop = lv.wall_top_mm;
    // the wall top follows clear height + slab while it is the derived value (never set to anything else)
    const follows = p.wallTop === undefined && Math.abs(lv.wall_top_mm - derivedWallTop(lv)) < 0.5;
    if (p.elevation !== undefined) lv.elevation_mm = r1(p.elevation);
    if (p.ceiling !== undefined) lv.ceiling_mm = r1(p.ceiling);
    if (p.wallTop !== undefined) lv.wall_top_mm = r1(p.wallTop);
    if (p.slab !== undefined) lv.slab_thickness_mm = r1(p.slab);
    if (follows) lv.wall_top_mm = r1(derivedWallTop(lv));
    // walls of the level that took the level's wall top (not measured, not set apart) move with it
    if (Math.abs(lv.wall_top_mm - oldTop) >= 0.5) {
      let moved = false;
      for (const w of e.pp.walls.walls) {
        if (w.level !== lv.id || w.top.status === 'measured' || Math.abs(w.top.value - oldTop) >= 0.5) continue;
        w.top = setP(w.top, lv.wall_top_mm, ctx); moved = true;
      }
      if (moved) e.touch('walls');
    }
    return e.touch('levels').done();
  },
  describe: (p, l) => L(l, 'Parametry kondygnacji', 'Level parameters') + ` (${Object.entries(p).map(([k, v]) => `${k} ${v}`).join(', ')})`,
  examples: () => [{ ceiling: 2650 }],
});

export const commands = [
  moveWall, setWallLine, setThickness, moveOpening, setOpeningParam,
  addWall, deleteElements, splitWall, setWallType, setLayer, setWallHeights, setWallEnd, upsertWallType,
  addOpening, setOpeningFromCorner, flipOpening, addRoom, setRoom, addSeparator, addDimension, setDimension,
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
