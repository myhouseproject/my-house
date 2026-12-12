// Room bookkeeping inside wall commands (UX test "drawing a house from scratch"): a new wall that splits a room's
// region keeps the room on the larger part (its seed moves off the wall into that part) and adds a room for every
// other part; deleting walls so that rooms end up in one region keeps the room with the lower number. Runs inside
// the command's `update`, so the change is part of the same command (one undo reverts both). Pure and
// deterministic; solves are memoised per parts object (plan-model.ts).
import type { Parts } from '../../sdk';
import { r1, withPart } from '../../sdk';
import type { PlanSolution, SolvedRoom } from '../../kernel';
import { newP, prov, type Edit } from './edit';
import { solveParts } from './plan-model';
import { ROOMS, type Room2, type RoomsPart2 } from './model';

type P = [number, number];
const NEW_ROOM_NAME = 'Room';   // English-first UI (usability round 6: testers got the Polish default in English screens)

function inside(p: readonly number[], poly: readonly (readonly number[])[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const valid = (r: SolvedRoom | undefined): r is SolvedRoom => !!r && r.polygon.length >= 3 && r.area_m2.v > 0;
const settingsOf = (e: Edit) => (e.ctx.component.settings ?? {}) as Record<string, unknown>;

/** Interior points of closed areas without a room (kernel problem `face-no-seed`, params `at/x,y`). */
export function unseededPoints(s: PlanSolution): P[] {
  const out: P[] = [];
  for (const p of s.problems) {
    if (p.code !== 'face-no-seed') continue;
    const m = /^at\/(-?[\d.]+),(-?[\d.]+)$/.exec(p.params?.[0] ?? '');
    if (m) out.push([Number(m[1]), Number(m[2])]);
  }
  return out;
}

function newRoom(e: Edit, number: number, seed: P): Room2 {
  const pad = `R${String(number).padStart(2, '0')}`;
  const id = e.ids().has(pad) ? e.nextId('R') : pad;
  return { id, number, name: NEW_ROOM_NAME, level: e.levelId(), seed: [r1(seed[0]), r1(seed[1])], provenance: prov(e.ctx) };
}

/** After walls were added (`e.pp` already holds them): split rooms whose region was cut. `before` = parts before. */
export function splitRooms(e: Edit, before: Readonly<Parts>): void {
  if (!e.pp.rooms.rooms.length) return;
  const settings = settingsOf(e);
  const s0 = solveParts(before, settings).solution;
  const was = new Map(s0.rooms.filter(valid).map(r => [r.id, r]));
  if (!was.size) return;
  const mid = e.done();
  const s1 = solveParts(mid, settings, undefined, { preview: true }).solution;
  const free = unseededPoints(s1);
  if (!free.length) return;
  const now = new Map(s1.rooms.filter(valid).map(r => [r.id, r]));
  const used = new Set<number>();
  const cands: { room: string; pts: P[]; self: boolean }[] = [];
  for (const r of e.pp.rooms.rooms) {
    const r0 = was.get(r.id);
    if (!r0) continue;
    const pts: P[] = [];
    free.forEach((p, i) => { if (!used.has(i) && inside(p, r0.polygon)) { used.add(i); pts.push(p); } });
    if (pts.length) cands.push({ room: r.id, pts, self: now.has(r.id) });
  }
  if (!cands.length) return;
  // areas of the parts: solve once with a temporary room in every part
  const tmp = JSON.parse(JSON.stringify(e.pp.rooms)) as RoomsPart2;
  const big = 1e9;
  let k = 0;
  const tmpId = new Map<P, string>();
  for (const c of cands) for (const p of c.pts) {
    const id = `__part${k++}`;
    tmpId.set(p, id);
    tmp.rooms.push({ id, number: big + k, name: id, level: e.levelId(), seed: p, provenance: prov(e.ctx) });
  }
  const s2 = solveParts(withPart(mid, ROOMS, tmp), settings, undefined, { preview: true }).solution;
  const areaOf = (id: string) => s2.rooms.find(r => r.id === id)?.area_m2.v ?? 0;
  const lv = Number(/^L(\d+)$/.exec(e.levelId())?.[1] ?? 0);
  let next = Math.max(lv >= 1 ? lv * 100 : 0, ...e.pp.rooms.rooms.map(r => r.number)) + 1;   // per storey (101 … on L1)
  for (const c of cands) {
    const room = e.room(c.room), oldSeed: P = [room.seed[0], room.seed[1]];
    const parts = c.pts.map(p => ({ p, area: areaOf(tmpId.get(p)!), self: false }));
    if (c.self) parts.push({ p: oldSeed, area: now.get(c.room)!.area_m2.v, self: true });
    const ranked = parts.filter(x => x.area > 0).sort((a, b) => b.area - a.area || Number(b.self) - Number(a.self));
    if (!ranked.length) continue;
    const [keep, ...rest] = ranked;
    if (!keep.self) room.seed = [r1(keep.p[0]), r1(keep.p[1])];
    for (const x of rest) {
      e.pp.rooms.rooms.push(newRoom(e, next++, x.p));
    }
  }
  e.touch('rooms');
}

/** After walls were deleted: rooms that now share one region – keep the lowest number, remove the others. */
export function mergeRooms(e: Edit, before: Readonly<Parts>): void {
  if (e.pp.rooms.rooms.length < 2) return;
  const settings = settingsOf(e);
  const s0 = solveParts(before, settings).solution;
  const was = new Set(s0.rooms.filter(valid).map(r => r.id));
  const s1 = solveParts(e.done(), settings, undefined, { preview: true }).solution;
  const drop = new Set<string>();
  for (const p of s1.problems) {
    if (p.code !== 'room-two-seeds') continue;
    const [keep, other] = p.elements;
    if (keep && other && was.has(keep) && was.has(other)) drop.add(other);
  }
  if (!drop.size) return;
  e.pp.rooms.rooms = e.pp.rooms.rooms.filter(r => !drop.has(r.id));
  // openings positioned from a corner of a removed room keep their place as an explicit position
  for (const o of e.pp.openings.openings) {
    if (!o.corner || !drop.has(o.corner.corner.split('.')[0])) continue;
    const so = s1.openings.find(x => x.id === o.id);
    delete o.corner;
    o.along = newP(so ? so.along.v : (o.along?.value ?? 0), e.ctx);
    e.touch('openings');
  }
  e.touch('rooms');
}
