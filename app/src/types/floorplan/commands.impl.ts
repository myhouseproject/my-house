// Floor plan command bodies – the `update`/`apply` of every command in commands.ts (the catalogue: schema, describe,
// examples). A lazy chunk (boot budget): the editor imports it statically, the runtime loads it right after a
// workspace opens (plugin.loadCommands). Every geometric write appends a claim to the parameter's claim stack
// (status/intent/expression from the command envelope, default assumed); a measured or ordered value resists a weaker
// claim unless the intent is deliberate (sdk/claims.ts) – the editor asks the owner first (resistance.ts resistanceOf).
// Commands write only the parts they touch.
import type { Parts } from '../../sdk';
import { body, r1 } from '../../sdk';
import { wallFrames } from '../../kernel';
import type { FloorplanCommands as C } from './commands.api';
import { Edit, newP, prov, setP } from './edit';
import { buildModel, planParts, solveParts } from './plan-model';
import type { Opening2, Wall2 } from './model';
import { defaultClassification, ROOM_KIND } from '../../contracts/classification';
import { ROOM_USE_SYSTEM } from '../../kernel/rules/classify';
import { mergeRooms, splitRooms } from './rooms-fix';
import { KIND_RANK, followMoved, framesOf, hostAt, kernelNormal, setEndPoint, type Fr } from './joins';
import { bodies, derivedWallTop, type AnnotationFace } from './commands';

const parts0Seps = (parts: Readonly<Parts>) => planParts(parts).rooms.separators;
function frames(e: Edit) { return wallFrames(buildModel(e.parts, e.ctx.component.settings).model); }
/** #885: an existing wall on the same level whose reference line runs within OVERLAP_MM of the new one's and covers
 *  more than half of it, or undefined. */
const OVERLAP_MM = 50;
function overlapping(e: Edit, w: Wall2): string | undefined {
  const fr = framesOf(e.touch('walls').done(), e.ctx.component.settings), f = fr.get(w.id);
  if (!f?.ok) return undefined;
  for (const x of e.pp.walls.walls) {
    if (x.id === w.id || x.level !== w.level) continue;
    const g = fr.get(x.id);
    if (!g?.ok || Math.abs(f.d[0] * g.d[1] - f.d[1] * g.d[0]) > 1e-3) continue;
    const off = Math.abs((g.a[0] - f.a[0]) * -f.d[1] + (g.a[1] - f.a[1]) * f.d[0]);
    if (off > OVERLAP_MM) continue;
    const t = (q: [number, number]) => (q[0] - f.a[0]) * f.d[0] + (q[1] - f.a[1]) * f.d[1];
    const lo = Math.max(0, Math.min(t(g.a), t(g.b))), hi = Math.min(f.len, Math.max(t(g.a), t(g.b)));
    if (hi - lo > f.len / 2) return x.id;
  }
  return undefined;
}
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
type V2p = [number, number];
const near = (a: V2p, b: V2p, tol = 1) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

// ───────────── transforms ─────────────
type V2 = [number, number];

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
  else if (p.op === 'scale') {
    // a corrected underlay scale: everything traced on it grows or shrinks about the page's fixed point
    const k = p.factor ?? 1, o = p.about ?? [0, 0];
    T = q => [r1(o[0] + (q[0] - o[0]) * k), r1(o[1] + (q[1] - o[1]) * k)];
  } else if (p.op === 'rotate') {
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
    const before = walls.length ? framesOf(e.parts, ctx.component.settings) : undefined;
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
      if (f) { const t = o.along?.datum === 'world' && !o.corner ? (Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? dx : dy) : dx * f.d[0] + dy * f.d[1]; if (o.corner) o.corner.offset = setP(o.corner.offset, o.corner.offset.value + t, ctx); else o.along = setP(o.along, (o.along?.value ?? 0) + t, ctx); }
    }
    // an opening placed in plan coordinates ('world') on a moved wall goes with it, like one measured along the wall
    for (const o of e.pp.openings.openings) if (o.along?.datum === 'world' && walls.some(w => w.id === o.host)) {
      const f = fr.get(o.host); if (f) o.along = setP(o.along, o.along.value + (Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? dx : dy), ctx);
    }
    e.touch('openings');
    for (const r of rooms) r.seed = T(r.seed);
    for (const s of seps) { s.a = T(s.a); s.b = T(s.b); }
    // #906: the walls joined to moved walls stretch to them (and separators ending on them follow), so a room
    // stays closed; walls and separators moved together are left as moved
    if (before) followMoved(e, before, new Set(walls.map(w => w.id)), new Set(), new Set(seps.map(x => x.id)));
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
      if (w.layerStages) w.layerStages = Object.fromEntries(Object.entries(w.layerStages).map(([k, v]) => [flipKey(k), v]));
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
      // scale: the opening's centre keeps its place on the drawing – exact for a position in plan coordinates
      if (p.op === 'scale' && o.along) {
        const k = p.factor ?? 1, f = fr.get(o.host), ax = f && Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? 0 : 1, c = (p.about ?? [0, 0])[ax], h = o.width.value / 2;
        o.along = setP(o.along, o.along.datum === 'world' ? c + (o.along.value + h - c) * k - h : (o.along.value + h) * k - h, ctx);
      } else relAlong(o);
      if (o.side && flipped.has(o.host)) o.side = -o.side as -1 | 1;
    }
    for (const r of rooms) { r.seed = T(r.seed); delete r.s1; }
    for (const s of seps) { s.a = T(s.a); s.b = T(s.b); }
    e.touch('openings', 'annotations');
  }
  return e.touch('walls', 'rooms').done();
}


export const impl = {
  'floorplan.moveWall': body<C['floorplan.moveWall']>({ update: (ctx, parts, p) => { const e = new Edit(ctx, parts); moveKeepingJoins(e, p.wall, p.delta); return e.done(); } }),
  'floorplan.setWallLine': body<C['floorplan.setWallLine']>({ update: (ctx, parts, p) => { const e = new Edit(ctx, parts); moveKeepingJoins(e, p.wall, 0, p.value, p.expression); return e.done(); } }),
  'floorplan.setThickness': body<C['floorplan.setThickness']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall);
    w.layers = { ...(w.layers ?? {}), core: setP(w.layers?.core, p.value, ctx, p.expression) };
    return e.touch('walls').done();
  } }),
  'floorplan.moveOpening': body<C['floorplan.moveOpening']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    if (o.corner) o.corner = { ...o.corner, offset: setP(o.corner.offset, o.corner.offset.value + p.delta, ctx) };
    else o.along = setP(o.along, (o.along?.value ?? 0) + p.delta, ctx);
    return e.touch('openings').done();
  } }),
  'floorplan.setOpeningParam': body<C['floorplan.setOpeningParam']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    if (p.param === 'along') {
      if (o.corner) { delete o.corner; o.along = newP(p.value, ctx, p.expression); }      // explicit position replaces the corner rule
      else o.along = setP(o.along, p.value, ctx, p.expression);
    } else if (p.param === 'depth') o.depth = setP(o.depth, p.value, ctx, p.expression);
    else o[p.param] = setP(o[p.param], p.value, ctx, p.expression);
    return e.touch('openings').done();
  } }),
  'floorplan.addWall': body<C['floorplan.addWall']>({ update: (ctx, parts, p) => {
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
    // #885: a wall drawn over an existing one (same line, mostly the same span) would count twice in every schedule
    const twin = overlapping(e, w);
    if (twin) throw new Error(`There is already a wall here (${twin}). Select it to change it.`);
    for (const f of p.chainFix ?? []) {
      const x = e.wall(f.wall);
      if (f.reference) x.reference = f.reference;
      if (f.type) { e.ensureType(f.type, p.typeDef); x.type = f.type; }
    }
    e.touch('walls');
    splitRooms(e, parts);                  // a wall across a room: room stays on the larger part, new room for the rest
    return e.done();
  } }),
  'floorplan.deleteElements': body<C['floorplan.deleteElements']>({ update: (ctx, parts, p) => {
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
  } }),
  'floorplan.splitWall': body<C['floorplan.splitWall']>({ update: (ctx, parts, p) => {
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
  } }),
  'floorplan.setWallType': body<C['floorplan.setWallType']>({ update: (ctx, parts, p) => {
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
    // layer stage tags follow their layer the same way; a tag of a layer the new type lacks is dropped
    if (w.layerStages) {
      const zones = e.typeZones(p.type), has = (fn: string, side: -1 | 1) => zones.some(z => z.fn === fn && z.zone === side);
      const next: Record<string, NonNullable<typeof w.stage>> = {};
      for (const [k, v] of Object.entries(w.layerStages)) {
        const m = /^(finish|insulation|membrane|air):(-1|1)$/.exec(k);
        if (!m) continue;
        const fn = m[1], side = Number(m[2]) as -1 | 1;
        if (has(fn, side)) next[k] = next[k] ?? v;
        else if (has(fn, -side as -1 | 1) && !w.layerStages[`${fn}:${-side}`]) next[`${fn}:${-side}`] = v;
      }
      if (Object.keys(next).length) w.layerStages = next; else delete w.layerStages;
    }
    return e.touch('walls').done();
  } }),
  'floorplan.setLayer': body<C['floorplan.setLayer']>({ update: (ctx, parts, p) => { const e = new Edit(ctx, parts), w = e.wall(p.wall); w.layers = { ...(w.layers ?? {}), [p.key]: setP(w.layers?.[p.key], p.value, ctx, p.expression) }; return e.touch('walls').done(); } }),
  'floorplan.setWallHeights': body<C['floorplan.setWallHeights']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), w = e.wall(p.wall);
    if (p.base !== undefined) w.base = setP(w.base, p.base, ctx);
    if (p.top !== undefined) w.top = setP(w.top, p.top, ctx);
    return e.touch('walls').done();
  } }),
  'floorplan.setWallEnd': body<C['floorplan.setWallEnd']>({ update: (ctx, parts, p) => {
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
  } }),
  'floorplan.upsertWallType': body<C['floorplan.upsertWallType']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), list = e.pp.walls.types, old = list.find(t => t.id === p.type.id);
    if (!p.type.layers.some(l => l.fn === 'core')) throw new Error(`${p.type.id}: a wall type needs a core layer`);
    const t = { id: p.type.id, name: p.type.name, priority: p.type.priority, source: 'user', layers: p.type.layers.map((l, i) => ({ name: l.name, material: l.material, fn: l.fn, thickness: setP(old?.layers[i]?.thickness, l.thickness, ctx) })) };
    if (old) list[list.indexOf(old)] = t; else list.push(t);
    return e.touch('walls').done();
  } }),
  'floorplan.addOpening': body<C['floorplan.addOpening']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    e.wall(p.host);
    if (p.head <= p.sill) throw new Error('Head must be above sill');
    const o: Opening2 = {
      id: e.fresh(p.id, PREFIX[p.kind]), kind: p.kind, level: e.levelId(), host: p.host, along: newP(p.along, ctx), width: newP(p.width, ctx), sill: newP(p.sill, ctx), head: newP(p.head, ctx),
      ...(p.kind === 'niche' ? { depth: newP(250, ctx) } : {}), ...(p.swing ? { swing: p.swing } : {}), ...(p.side ? { side: p.side } : {}), ...(p.label ? { label: p.label } : {}), provenance: prov(ctx),
    };
    // usability round 4: a room numbers its walls from the entrance door, so its first door renumbered every wall
    // (S1 moved and fixtures, tiles and earlier messages pointed at the wrong wall). Rooms on this wall that have no
    // door yet keep the numbering they have now.
    let touched = false;
    if (p.kind === 'door' || p.kind === 'passage') {
      const sol = solveParts(e.parts, ctx.component.settings).solution;
      const doorIds = new Set(e.pp.openings.openings.filter(x => x.kind === 'door' || x.kind === 'passage').map(x => x.id));
      for (const r of e.pp.rooms.rooms) {
        if (r.s1) continue;
        const sr = sol.rooms.find(x => x.id === r.id);
        if (!sr || sr.openings.some(id => doorIds.has(id.split('#').pop()!.split('.').pop()!) || doorIds.has(id))) continue;
        const faces = sol.surfaces.filter(x => x.room === r.id && x.kind === 'wall' && x.face);
        if (!faces.some(x => x.face!.wall === p.host)) continue;
        const first = faces.find(x => x.urn === `${r.id}.S1`)?.face;
        if (first) { r.s1 = { ...first }; touched = true; }
      }
    }
    e.pp.openings.openings.push(o);
    if (touched) e.touch('rooms');
    return e.touch('openings').done();
  } }),
  'floorplan.setOpeningFromCorner': body<C['floorplan.setOpeningFromCorner']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    e.room(p.corner.split('.')[0]);
    o.corner = { corner: p.corner, offset: setP(o.corner?.corner === p.corner ? o.corner.offset : undefined, p.offset, ctx, p.expression) };
    return e.touch('openings').done();
  } }),
  'floorplan.flipOpening': body<C['floorplan.flipOpening']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), o = e.opening(p.opening);
    if (p.swing === undefined && p.side === undefined) o.side = o.side === -1 ? 1 : -1;
    if (p.swing !== undefined) o.swing = p.swing;
    if (p.side !== undefined) o.side = p.side;
    return e.touch('openings').done();
  } }),
  'floorplan.setStage': body<C['floorplan.setStage']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), walls = new Set(e.pp.walls.walls.map(w => w.id));
    for (const id of new Set(p.ids)) {
      const x: { stage?: string; layerStages?: Record<string, string> } = walls.has(id) ? e.wall(id) : e.opening(id);
      if (p.layer) {
        if (!walls.has(id)) continue;   // layers belong to walls; an opening in a mixed selection keeps its stage
        const ls = { ...(x.layerStages ?? {}) };
        if (p.stage) ls[p.layer] = p.stage; else delete ls[p.layer];
        if (Object.keys(ls).length) x.layerStages = ls; else delete x.layerStages;
      } else if (p.stage) x.stage = p.stage; else delete x.stage;
      e.touch(walls.has(id) ? 'walls' : 'openings');
    }
    return e.done();
  } }),
  'floorplan.addRoom': body<C['floorplan.addRoom']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    const id = e.fresh(p.id ?? (e.ids().has(`R${String(p.number).padStart(2, '0')}`) ? undefined : `R${String(p.number).padStart(2, '0')}`), 'R');
    e.pp.rooms.rooms.push({ id, number: p.number, name: p.name, level: e.levelId(), seed: [r1(p.seed[0]), r1(p.seed[1])], provenance: prov(ctx) });
    return e.touch('rooms').done();
  } }),
  'floorplan.setRoom': body<C['floorplan.setRoom']>({ update: (ctx, parts, p) => {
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
  } }),
  'floorplan.setRoomHeights': body<{ rooms: string[]; clearHeight?: number; reset?: boolean; expression?: string }>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    for (const id of [...new Set(p.rooms)]) {
      const r = e.room(id);
      if (p.reset) delete r.clear_height;
      else r.clear_height = setP(r.clear_height, p.clearHeight!, ctx, p.expression);
    }
    return e.touch('rooms').done();
  } }),
  'floorplan.addSeparator': body<C['floorplan.addSeparator']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    if (p.a[0] === p.b[0] && p.a[1] === p.b[1]) throw new Error('Separator of zero length');
    e.pp.rooms.separators.push({ id: e.nextId('X'), a: [r1(p.a[0]), r1(p.a[1])], b: [r1(p.b[0]), r1(p.b[1])] });
    e.touch('rooms');
    splitRooms(e, parts);                  // like a wall: the room stays on the larger part, a new room for the rest
    return e.done();
  } }),
  'floorplan.addDimension': body<C['floorplan.addDimension']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    e.wall(p.a.wall); e.wall(p.b.wall);
    e.pp.walls.dimensions.push({ id: e.fresh(p.id, 'WYM'), a: p.a, b: p.b, axis: p.axis, target: newP(p.target, ctx, p.expression), ...(p.drives ? { drives: p.drives } : {}) });
    return e.touch('walls').done();
  } }),
  'floorplan.setDimension': body<C['floorplan.setDimension']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), d = e.pp.walls.dimensions.find(x => x.id === p.dimension);
    if (!d) throw new Error(`No dimension ${p.dimension}`);
    if (p.target !== undefined) d.target = setP(d.target, p.target, ctx, p.expression);
    if (p.drives !== undefined) { if (p.drives) d.drives = p.drives; else delete d.drives; }
    return e.touch('walls').done();
  } }),
  'floorplan.transform': body<C['floorplan.transform']>({ update: (ctx, parts, p) => applyTransform(new Edit(ctx, parts), p) }),
  'floorplan.addAnnotation': body<C['floorplan.addAnnotation'] & { a?: AnnotationFace; b?: AnnotationFace }>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts);
    e.pp.annotations.annotations.push({ id: e.fresh(p.id, 'A'), kind: p.kind, at: p.at, ...(p.to ? { to: p.to } : {}), ...(p.text !== undefined ? { text: p.text } : {}), ...(p.kind === 'dimension' && p.a ? { a: p.a } : {}), ...(p.kind === 'dimension' && p.b ? { b: p.b } : {}) });
    return e.touch('annotations').done();
  } }),
  'floorplan.setLevel': body<C['floorplan.setLevel']>({ update: (ctx, parts, p) => {
    const e = new Edit(ctx, parts), lv = e.level();
    const oldTop = lv.wall_top_mm;
    // the wall top follows clear height + slab while it is the derived value (never set to anything else)
    const follows = p.wallTop === undefined && Math.abs(lv.wall_top_mm - derivedWallTop(lv)) < 0.5;
    if (p.name !== undefined && p.name.trim()) lv.name = p.name.trim();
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
  } }),
};

bodies.install(impl);
