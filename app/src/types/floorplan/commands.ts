// Floor plan commands – `apply` for every command of the frozen catalogue (commands.api.ts). Every geometric
// write appends a claim to the parameter's claim stack (status/intent/expression from the command envelope,
// default assumed); a measured or ordered value resists a weaker claim unless the intent is deliberate
// (sdk/claims.ts) – the editor asks the owner first (resistance.ts resistanceOf). Commands write only the parts they touch.
import { z } from 'zod';
import type { ApplyContext, Parts } from '../../sdk';
import { defineCommand, fmtMm, r1 } from '../../sdk';
import { wallFrames } from '../../kernel';
import { distToSegment, pointInPolygon } from '../../kernel/geom';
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
import { KIND_RANK, bodyAt, followMoved, framesOf, hostAt, kernelNormal, setEndPoint, type Fr } from './joins';

const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const Side = z.union([z.literal(-1), z.literal(1)]);
const Face = z.object({ wall: z.string(), side: Side, face: z.enum(['core', 'finish', 'axis']) });
const Kind = z.enum(['exterior', 'structural', 'partition', 'column']);
const Ref = z.enum(['axis', 'core:-1', 'core:1', 'finish:-1', 'finish:1']);
const Fn = z.enum(['core', 'finish', 'insulation', 'membrane', 'air']);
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
  const f = frames(e).get(id);
  if (!f) throw new Error(`No wall ${id}`);
  const n = normal(f.d);
  if (target !== undefined) {
    // B4: a general wall that runs along x or y has an axis position too (x of a vertical wall, y of a horizontal one)
    const k = Math.abs(f.d[0]) < 1e-9 ? 0 : Math.abs(f.d[1]) < 1e-9 ? 1 : -1;
    if (k < 0) throw new Error(`${id}: an oblique wall has no axis position`);
    delta = (target - f.a[k as 0 | 1]) * n[k as 0 | 1];
  }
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
      // an explicit position (from the host start) replaces the corner rule and a migrated plan coordinate
      if (o.corner || o.along?.datum === 'world') { delete o.corner; o.along = newP(p.value, ctx, p.expression); }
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
    chainFix: z.array(z.object({ wall: z.string(), reference: Ref.optional(), type: z.string().min(1).optional() })).optional() }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    const id = e.fresh(p.id, PREFIX[p.kind]);
    e.ensureType(p.type);
    for (const s of [p.snapA, p.snapB]) if (s) e.wall(s.wall);
    const a: [number, number] = [r1(p.a[0]), r1(p.a[1])], b: [number, number] = [r1(p.b[0]), r1(p.b[1])];
    if (a[0] === b[0] && a[1] === b[1]) throw new Error('Wall of zero length');
    // within 0.5 mm of x / y (snapped ends land on faces with fractions): an axis wall, so both ends can attach (B5)
    const axis = Math.abs(a[1] - b[1]) < 0.5 ? 'x' : Math.abs(a[0] - b[0]) < 0.5 ? 'y' : undefined;
    const lv = e.level();
    let w: Wall2;
    const base = { id, group: p.group ?? id, kind: p.kind, level: lv.id, type: p.type, reference: p.reference ?? 'axis', base: newP(0, ctx), top: newP(lv.wall_top_mm, ctx), provenance: prov(ctx) } as const;
    if (axis) {
      const k = axis === 'x' ? 0 : 1;
      const end = (pt: [number, number], snap?: C['floorplan.addWall']['snapA']): Wall2['start'] => (snap ? { attach: snap } : { at: newP(pt[k], ctx) });
      w = { ...base, axis, line: newP(axis === 'x' ? a[1] : a[0], ctx), start: end(a, p.snapA), end: end(b, p.snapB) };
    } else {
      const pt = (q: [number, number]): Wall2['start'] => ({ pt: [newP(q[0], ctx), newP(q[1], ctx)] });
      w = { ...base, start: p.snapA && !p.snapB ? { attach: p.snapA } : pt(a), end: p.snapB ? { attach: p.snapB } : pt(b) };
    }
    e.pp.walls.walls.push(w);
    for (const f of p.chainFix ?? []) {
      const x = e.wall(f.wall);
      if (f.reference) x.reference = f.reference;
      if (f.type) { e.ensureType(f.type); x.type = f.type; }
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
    if (walls.size || parts0(parts).rooms.separators.some(x => ids.has(x.id))) mergeRooms(e, parts);  // rooms now in one region: the lower number stays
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
  type: 'floorplan.setWallType', schema: z.object({ wall: z.string(), type: z.string().min(1) }),
  update: (ctx, parts, p) => { const e = new Edit(ctx, parts); e.ensureType(p.type); e.wall(p.wall).type = p.type; return e.touch('walls').done(); },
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
      // B6: the edited wall extends / shortens; a wall it was attached to (or ended on) stays where it is. The end
      // attaches to the wall whose body it now lies in, else it becomes a free end.
      // an L corner at the old end keeps its join (the neighbour follows below), so that end never re-attaches
      const corner = e.pp.walls.walls.some(x => { const g = fr.get(x.id); return x.id !== w.id && !!g?.ok && (near(g.a, old) || near(g.b, old)); });
      const att = corner ? undefined : bodyAt(e, solveParts(parts, ctx.component.settings).solution, fr, P, w, fixed, other);
      const T = !('attach' in cur) && hostAt(e, fr, old, w.id);
      if (att) w[k] = { attach: att };
      else if (w.axis && w.line) w[k] = { at: 'at' in cur ? setP(cur.at, w.axis === 'x' ? P[0] : P[1], ctx, p.expression) : newP(w.axis === 'x' ? P[0] : P[1], ctx, p.expression) };
      else w[k] = ptEnd(P, cur);
      e.touch('walls');
      if ('attach' in cur || T) return e.done();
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
export const addSeparator = defineCommand<C['floorplan.addSeparator']>({
  type: 'floorplan.addSeparator', schema: z.object({ a: Pt, b: Pt }),
  update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    if (p.a[0] === p.b[0] && p.a[1] === p.b[1]) throw new Error('Separator of zero length');
    e.pp.rooms.separators.push({ id: e.nextId('X'), a: [r1(p.a[0]), r1(p.a[1])], b: [r1(p.b[0]), r1(p.b[1])] });
    e.touch('rooms');
    splitRooms(e, parts);                  // L1: the cut-off part becomes a room at once, as with a wall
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
/** 0.1 mm, but onto the whole millimetre within 0.15 mm (rotations by other angles than 90° and back). */
const near1 = (v: number) => (Math.abs(v - Math.round(v)) < 0.15 ? Math.round(v) : r1(v));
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
  if (p.op === 'move' || p.op === 'copy' || p.op === 'array') T = (q, k = 1) => [r1(q[0] + dx * k), r1(q[1] + dy * k)];
  else if (p.op === 'rotate') {
    const a = ((p.angleDeg ?? 90) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), o = p.about ?? [0, 0];
    const snap = (v: number) => (Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v);
    const cc = snap(c), ss = snap(s), R = cc * ss === 0 ? r1 : near1;
    T = q => [R(o[0] + (q[0] - o[0]) * cc - (q[1] - o[1]) * ss), R(o[1] + (q[0] - o[0]) * ss + (q[1] - o[1]) * cc)];
  } else {
    if (!p.axis) throw new Error('Mirror needs an axis');
    const { a, b } = p.axis, d: V2 = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1];
    if (!l2) throw new Error('Mirror axis of zero length');
    const R = d[0] * d[1] === 0 ? r1 : near1;
    T = q => { const t = ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2, f: V2 = [a[0] + d[0] * t, a[1] + d[1] * t]; return [R(2 * f[0] - q[0]), R(2 * f[1] - q[1])]; };
  }
  const explicit = (w: Wall2, A: V2, B: V2) => {
    // within 0.5 mm of x / y (as addWall): an axis wall again after a rotation there and back (review 2)
    const axis = Math.abs(A[1] - B[1]) < 0.5 ? 'x' : Math.abs(A[0] - B[0]) < 0.5 ? 'y' : undefined;
    if (axis) {
      const k = axis === 'x' ? 0 : 1, line = axis === 'x' ? r1((A[1] + B[1]) / 2) : r1((A[0] + B[0]) / 2);
      w.line = w.line && w.axis === axis ? setP(w.line, line, ctx) : newP(line, ctx); w.axis = axis;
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
  if (p.op === 'move') {
    for (const w of walls) {
      const f = fr.get(w.id);
      if (w.axis && w.line && f) {
        const perp = w.axis === 'x' ? dy : dx, along = w.axis === 'x' ? dx : dy;
        if (perp) w.line = setP(w.line, w.line.value + perp, ctx);
        for (const end of [w.start, w.end]) if ('at' in end && along) end.at = setP(end.at, end.at.value + along, ctx);
      } else if (f) explicit(w, T(f.a), T(f.b));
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
      const rename = new Map<string, string>();
      for (const w of walls) {
        const f = fr.get(w.id); if (!f) continue;
        const c: Wall2 = JSON.parse(JSON.stringify(w));
        c.id = e.nextId(PREFIX[w.kind]); c.group = c.id; c.provenance = prov(ctx);
        explicit(c, T(f.a, k), T(f.b, k));
        rename.set(w.id, c.id);
        e.pp.walls.walls.push(c);
      }
      for (const o of e.pp.openings.openings.filter(o => rename.has(o.host) || ids.has(o.id))) {
        if (!rename.has(o.host)) continue;
        const c: Opening2 = JSON.parse(JSON.stringify(o));
        c.id = e.nextId(PREFIX[o.kind]); c.host = rename.get(o.host)!; delete c.corner; delete c.cross_mm; relAlong(c); c.provenance = prov(ctx);
        e.pp.openings.openings.push(c);
      }
      for (const r of rooms) e.pp.rooms.rooms.push({ ...JSON.parse(JSON.stringify(r)), id: e.nextId('R'), number: maxNo() + 1, seed: T(r.seed, k), provenance: prov(ctx) });
      for (const s of seps) e.pp.rooms.separators.push({ id: e.nextId('X'), a: T(s.a, k), b: T(s.b, k) });
    }
    e.touch('openings');
  } else {
    // B8: rotate / mirror is exact – walls whose kernel side +1 turns to the other side swap their side-bound data
    // (location line, layer overrides, asymmetric type, faces attached to them, door leaf side); ends attached to a
    // wall that turns with them stay attached; corner-positioned openings keep their place; rooms and separators
    // lying on the turned walls go with them.
    const sol = solveParts(e.parts, ctx.component.settings).solution, sel = new Set(walls.map(w => w.id));
    const flipped = new Set<string>(), u = (v: V2): V2 => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
    const lin = (q: V2, v: V2): V2 => { const a = T(q), b = T([q[0] + v[0] * 1e4, q[1] + v[1] * 1e4]); return [b[0] - a[0], b[1] - a[1]]; };
    // an end lying on a core face of another selected wall (e.g. lost by an oblique step of a rotation and back)
    const axis0 = new Map(walls.map(w => [w.id, { axis: w.axis }]));          // before the loop changes them
    const faceAt = (P: V2, self: string): { attach: { wall: string; side: -1 | 1; face: 'core' } } | null => {
      for (const h of walls) {
        const g = fr.get(h.id), sh = sol.walls.find(x => x.id === h.id);
        if (h.id === self || !g?.ok || !sh) continue;
        const n = kernelNormal(axis0.get(h.id)!, g.d), t = (P[0] - g.a[0]) * g.d[0] + (P[1] - g.a[1]) * g.d[1], o = (P[0] - g.a[0]) * n[0] + (P[1] - g.a[1]) * n[1];
        if (t < -0.5 || t > g.len + 0.5) continue;
        for (const side of [-1, 1] as const) if (Math.abs(o - (sh.faces[`core:${side}`]?.v ?? Infinity)) < 0.5) return { attach: { wall: h.id, side, face: 'core' } };
      }
      return null;
    };
    for (const o of e.pp.openings.openings) if (sel.has(o.host) && o.corner) {
      const so = sol.openings.find(x => x.id === o.id);
      if (so) { delete o.corner; o.along = newP(so.along.v, ctx); }
    }
    for (const w of walls) {
      const f = fr.get(w.id); if (!f) continue;
      const n0 = lin(f.a, kernelNormal(w, f.d)), keep = (['start', 'end'] as const).map(k => { const x = w[k]; return 'attach' in x && sel.has(x.attach.wall) ? x : null; });
      explicit(w, T(f.a), T(f.b));
      if (w.axis) keep.forEach((x, i) => { const k = i ? 'end' : 'start'; const r = x ?? faceAt(i ? f.b : f.a, w.id); if (r) w[k] = r; });
      else { const i = keep.findIndex(Boolean); if (i >= 0) w[i ? 'end' : 'start'] = keep[i]!; }
      const n1 = kernelNormal(w, u([T(f.b)[0] - T(f.a)[0], T(f.b)[1] - T(f.a)[1]]));
      if (n0[0] * n1[0] + n0[1] * n1[1] < 0) { flipped.add(w.id); flipSides(e, w); }
    }
    // only references held by what moves with the selection turn over (review 1): ends of the selected walls,
    // dimensions / annotations between two selected walls. A wall left in place stays on the face it touches.
    const flipRef = <F extends { wall: string; side: -1 | 1 }>(r: F): F => (flipped.has(r.wall) ? { ...r, side: -r.side as -1 | 1 } : r);
    for (const w of walls) for (const k of ['start', 'end'] as const) { const x = w[k]; if ('attach' in x) w[k] = { attach: flipRef(x.attach) }; }
    for (const d of e.pp.walls.dimensions) if (sel.has(d.a.wall) && sel.has(d.b.wall)) { d.a = flipRef(d.a); d.b = flipRef(d.b); }
    for (const a of e.pp.annotations.annotations) if (a.a && a.b && sel.has(a.a.wall) && sel.has(a.b.wall)) { a.a = flipRef(a.a); a.b = flipRef(a.b); }
    for (const o of e.pp.openings.openings) if (sel.has(o.host)) {
      relAlong(o); delete o.cross_mm;
      if (flipped.has(o.host) && o.side) o.side = -o.side as -1 | 1;
    }
    const on = (q: V2) => sol.walls.some(w => sel.has(w.id) && (pointInPolygon(q, w.outline) || w.outline.some((a, i, pl) => distToSegment(q, a, pl[(i + 1) % pl.length]) <= 5)));
    const rs = new Set(rooms);
    for (const r of e.pp.rooms.rooms) { const sr = sol.rooms.find(x => x.id === r.id); if (sr?.polygon.length && sr.polygon.every(on)) rs.add(r); }
    for (const r of rs) { r.seed = T(r.seed); delete r.s1; }
    for (const s of e.pp.rooms.separators) if (seps.includes(s) || (on(s.a) && on(s.b))) { s.a = T(s.a); s.b = T(s.b); }
    e.touch('openings', 'annotations');
  }
  return e.touch('walls', 'rooms').done();
}

/** Swap everything bound to a wall's side −1 / +1 (its kernel normal turned over). */
function flipSides(e: Edit, w: Wall2) {
  const fl = (k: string) => k.replace(/:(-?1)$/, (_, s) => `:${-Number(s)}`);
  w.reference = fl(w.reference) as Wall2['reference'];
  if (w.layers) w.layers = Object.fromEntries(Object.entries(w.layers).map(([k, v]) => [fl(k), v]));
  const base = w.type.replace(/~$/, ''), t = e.pp.walls.types.find(x => x.id === base);
  const sym = t?.layers.every((l, i, a) => { const m = a[a.length - 1 - i]; return m.fn === l.fn && Math.abs(m.thickness.value - l.thickness.value) < 0.05; });
  if (!sym) { const id = w.type.endsWith('~') ? base : `${base}~`; e.ensureType(id); w.type = id; }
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
