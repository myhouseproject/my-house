// "Join the house" (owner rule 2026-12-12: nothing is duplicated). A room started on its own floor has its own walls
// ("<Room> · walls"). Once the same room is drawn in the house, the room's items move onto the house room and the own
// walls go: one owner of the walls, the items keep only their own data. The own room is laid onto the house room
// (turned by 0/90/180/270° and moved so the outlines match), then, in ONE changeset:
// - every item that read the own walls (directly, or through the room's own 3D model) reads the house floor plan,
//   filtered to the house room; a model of the house floor replaces the own model where there is one;
// - room ids, element URNs (room, wall surfaces), wall labels and wall ids in their data point at the house room;
// - free positions ('at') move and turn with the room; positions along a wall ('u') keep their place on the wall;
// - the own walls and the own 3D model go to the recycle bin.
// Pure: returns commands for runtime.transact.
import type { ComponentId, Json, ProjectState } from '../../core/model';
import type { ResolvedInputs, TypeRegistry } from '../../sdk/plugin';
import { readRooms, type RoomGeo, type WallGeo, bbox, dot, polygonArea, sub, rot as rotPt } from '../../kernel/interiors/kit';
import { ROOM_SETTINGS, placementsOnPlan, roomSettingsOf, type RoomSource } from './plan';

type Cmd = { type: string; target: string; payload: Json };
type Pt = [number, number];
type Outputs = Record<string, Record<string, unknown> | undefined>;
const contractId = (c: string) => c.split('@')[0];

export interface JoinFit { turn: 0 | 90 | 180 | 270; move: Pt; /** largest difference of the outlines' sizes (mm) */ sizeDiff: number }
export interface JoinPlan { commands: Cmd[]; fit: JoinFit; moved: ComponentId[]; binned: ComponentId[];
  /** #881: the room's doors and windows the house room lacked, added onto its walls (labels of the own room) */
  openingsAdded: string[];
  /** #881: the room's doors and windows that do not fit any house wall – lost by the join (ask first) */
  openingsLost: string[]; /** the room's own ceiling height, now on the house room (it was measured or typed for this room) */ height?: { from?: number; to: number } }

const geoOf = (outputs: Outputs, plan: ComponentId): RoomGeo[] => {
  const o = outputs[plan];
  if (!o) return [];
  const inputs: ResolvedInputs = { rooms: [{ connectorId: 'r', payload: o.rooms }], level: [{ connectorId: 'l', payload: o.level }] };
  return readRooms(inputs).rooms;
};

/** The turn and move that lay outline `a` onto outline `b` (bounding boxes aligned; the closest sizes win). */
export function fitRoom(a: Pt[], b: Pt[]): JoinFit { const { score: _s, ...f } = fitCandidates(a, b)[0]; return f; }
/** All four turns, best first. A rectangle fits two ways: the doors and windows decide (planJoinHouse). */
export function fitCandidates(a: Pt[], b: Pt[]): (JoinFit & { score: number })[] {
  const [bx0, by0, bx1, by1] = bbox(b);
  const all: (JoinFit & { score: number })[] = [];
  for (const turn of [0, 90, 180, 270] as const) {
    const r = a.map(p => rotPt(p, turn));
    const [x0, y0, x1, y1] = bbox(r);
    const sizeDiff = Math.max(Math.abs((x1 - x0) - (bx1 - bx0)), Math.abs((y1 - y0) - (by1 - by0)));
    const move: Pt = [bx0 - x0, by0 - y0];
    // outlines of the same room match point for point; among equal sizes prefer no turn
    const moved = r.map(p => [p[0] + move[0], p[1] + move[1]] as Pt);
    const off = moved.reduce((s, p) => s + Math.min(...b.map(q => Math.hypot(p[0] - q[0], p[1] - q[1]))), 0) / (moved.length || 1);
    const score = sizeDiff * 10 + off + turn / 1000;
    all.push({ turn, move, sizeDiff: Math.round(sizeDiff), score });
  }
  return all.sort((x, y) => x.score - y.score);
}
const place = (f: JoinFit, p: Pt): Pt => { const r = rotPt(p, f.turn); return [Math.round((r[0] + f.move[0]) * 10) / 10, Math.round((r[1] + f.move[1]) * 10) / 10]; };

interface WallMap { label: string; host?: string; du: number; len: number; hostLen: number }
/** Each wall surface of the own room → the house room's surface on the same line (same inward side). */
export function mapWalls(own: RoomGeo, house: RoomGeo, f: JoinFit): Map<string, WallMap> {
  const out = new Map<string, WallMap>();
  for (const w of own.walls) {
    const a = place(f, w.a), b = place(f, w.b);
    const n = rotPt(w.n, f.turn);
    let best: WallGeo | undefined, bd = Infinity;
    for (const h of house.walls) {
      if (dot(h.n, n) < 0.9) continue;
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const d = Math.abs(dot(sub(mid, h.a), h.n)) + Math.max(0, -dot(sub(mid, h.a), h.dir)) + Math.max(0, dot(sub(mid, h.b), h.dir));
      if (d < bd) { bd = d; best = h; }
    }
    if (!best || bd > 300) continue;
    out.set(w.id, { label: best.id, host: best.host, du: Math.round(dot(sub(a, best.a), best.dir)), len: w.length, hostLen: best.length });
    if (w.host) out.set(`#host:${w.host}`, { label: best.id, host: best.host, du: 0, len: w.length, hostLen: best.length });
  }
  // openings (their reveals are surfaces too): the house opening on the mapped wall that overlaps the own one most
  for (const o of own.openings ?? []) {
    const m = o.wall ? out.get(o.wall) : undefined;
    if (!m) continue;
    const a0 = o.u0 + m.du, a1 = o.u1 + m.du;
    let best: string | undefined, bo = 0;
    for (const h of house.openings ?? []) {
      if (h.wall !== m.label || h.kind !== o.kind) continue;
      const ov = Math.min(a1, h.u1) - Math.max(a0, h.u0);
      if (ov > bo) { bo = ov; best = h.id; }
    }
    if (best) out.set(`#op:${o.id}`, { label: best, du: 0, len: 0, hostLen: 0 });
  }
  return out;
}

/** Rewrite one item's data for the house room. Unknown shapes pass through untouched. */
export function rewritePart(v: Json, ctx: { ownRoom: string; houseRoom: string; ownPrefix: string; housePrefix: string; walls: Map<string, WallMap>; fit: JoinFit; misses?: Set<string>; ownWalls?: Set<string> }): Json {
  const elem = (e: string) => {
    // 'R01' → 'R07'; 'R01.S2' → 'R07.S5'; 'R01.F' → 'R07.F'
    if (e === ctx.ownRoom) return ctx.houseRoom;
    if (!e.startsWith(`${ctx.ownRoom}.`)) return e;
    const rest = e.slice(ctx.ownRoom.length + 1), m = ctx.walls.get(rest);
    if (m) return `${ctx.houseRoom}.${m.label}`;
    const [head, ...tail] = rest.split('.'), op = ctx.walls.get(`#op:${head}`);
    // a wall or opening the fit could not match would name another element of the house room: refuse instead
    if (!op && head !== 'F' && head !== 'C') ctx.misses?.add(head);
    return `${ctx.houseRoom}.${[op ? op.label : head, ...tail].join('.')}`;
  };
  const str = (s: string) => s.startsWith(ctx.ownPrefix) ? ctx.housePrefix + elem(s.slice(ctx.ownPrefix.length)) : s;
  const walk = (x: Json): Json => {
    if (typeof x === 'string') return str(x);
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== 'object') return x;
    const o = x as Record<string, Json>, out: Record<string, Json> = {};
    for (const [k, val] of Object.entries(o)) out[k] = walk(val);
    if (typeof o.room === 'string' && o.room === ctx.ownRoom) out.room = ctx.houseRoom;
    // a position along a wall surface: new label, its floor plan wall, the same place on the (maybe longer) wall
    if (o.room === ctx.ownRoom) {
      const hw = (o.host as { wall?: unknown } | undefined)?.wall ?? o.wall;
      if (typeof hw === 'string' && !ctx.walls.has(hw)) ctx.misses?.add(hw);
    }
    if (typeof o.wall === 'string' && ctx.walls.has(o.wall)) {
      const m = ctx.walls.get(o.wall)!;
      out.wall = m.label;
      if (typeof o.onWall === 'string') { if (m.host) out.onWall = m.host; else delete out.onWall; }
      if (typeof o.u === 'number') {
        const fromStart = o.from === 'end' ? m.len - o.u : o.u;
        const ns = m.du + fromStart;
        out.u = Math.max(0, Math.round((o.from === 'end' ? m.hostLen - ns : ns) * 10) / 10);
      }
      // a kitchen run: its first unit from the wall surface start
      if (typeof o.start === 'number' && typeof o.room === 'string') out.start = Math.max(0, Math.round((o.start + m.du) * 10) / 10);
    } else if (typeof o.onWall === 'string' && ctx.walls.has(`#host:${o.onWall}`)) {
      const m = ctx.walls.get(`#host:${o.onWall}`)!;
      if (m.host) out.onWall = m.host; else delete out.onWall;
    }
    // a free position in the room (furniture, points – they name their room): moves and turns with it. Other
    // positions (a tile inside a laying pattern) are in their own frame and stay.
    if (typeof o.room === 'string' && Array.isArray(o.at) && o.at.length === 2 && o.at.every(n => typeof n === 'number')) {
      out.at = place(ctx.fit, o.at as Pt) as unknown as Json;
      if (typeof o.rot === 'number' && !o.host) out.rot = Math.round(((o.rot + ctx.fit.turn) % 360) * 10) / 10;
    }
    return out;
  };
  return walk(v);
}

/** Join a room started on its own floor into a room of the house. Throws an i18n key when it cannot. */
export function planJoinHouse(state: ProjectState, outputs: Outputs, registry: TypeRegistry, tool: ComponentId, target: RoomSource): JoinPlan {
  const ws = state.workspace.id;
  const lc = state.components[tool];
  const own = roomSettingsOf(lc?.component.settings)?.plan;
  if (!lc || !own || !state.components[own] || state.components[own].component.lifecycle.deleted) throw new Error('room.join.errNoOwn');
  // the floor plan that owns the room: from the room's URN (<ws>/<plan>#R07), also when it was picked in a 3D model
  const fromUrn = target.urn.split('#')[0].split('/').pop();
  const house = state.components[target.component]?.component.type.id === 'myhouse.floorplan' ? target.component
    : fromUrn && state.components[fromUrn]?.component.type.id === 'myhouse.floorplan' ? fromUrn : undefined;
  if (!house || house === own) throw new Error('room.join.errTarget');
  const ownRooms = geoOf(outputs, own), houseRooms = geoOf(outputs, house);
  if (ownRooms.length !== 1) throw new Error('room.join.errOwnRooms');
  const ownRoom = ownRooms[0], houseRoom = houseRooms.find(r => r.urn === target.urn || r.id === target.id);
  if (!houseRoom) throw new Error('room.join.errTarget');
  // among the turns that fit the outline as well as the best one (a rectangle fits two ways), the one that lays the
  // most doors and windows onto the house's wins
  const cands = fitCandidates(ownRoom.polygon as Pt[], houseRoom.polygon as Pt[]);
  const ok = cands.filter(c => c.score <= cands[0].score + 50);
  const opsMatched = (f: JoinFit) => [...mapWalls(ownRoom, houseRoom, f).keys()].filter(k => k.startsWith('#op:')).length;
  const { score: _s, ...fit } = ok.map(c => ({ c, n: opsMatched(c) })).sort((x, y) => y.n - x.n || x.c.score - y.c.score)[0].c;
  if (fit.sizeDiff > 500 || Math.abs(polygonArea(ownRoom.polygon as Pt[]) - polygonArea(houseRoom.polygon as Pt[])) > 2e6) throw new Error('room.join.errSize');
  const walls = mapWalls(ownRoom, houseRoom, fit);
  // #881: a door or window of the own room that the house room does not have goes onto the house wall it sits on
  // (same place along the wall, same width, sill and head), instead of going to the bin with the own walls
  const openingCmds: Cmd[] = [], openingsAdded: string[] = [], openingsLost: string[] = [];
  {
    const sol = (outputs[house]?.level as { solution?: { walls?: { id: string; a: Pt; b: Pt }[]; openings?: { id: string }[] } } | undefined)?.solution;
    const taken = new Set((sol?.openings ?? []).map(o => o.id));
    const PFX: Record<string, string> = { window: 'O', door: 'D', passage: 'PR', niche: 'NI' };
    const fresh = (kind: string) => { const pf = PFX[kind] ?? 'O'; let n = 1; while (taken.has(`${pf}${n}`)) n++; taken.add(`${pf}${n}`); return `${pf}${n}`; };
    for (const o of ownRoom.openings ?? []) {
      if (walls.has(`#op:${o.id}`)) continue;
      const m = o.wall ? walls.get(o.wall) : undefined, hs = m && houseRoom.walls.find(h => h.id === m.label);
      const hw = m?.host ? sol?.walls?.find(w => w.id === m.host) : undefined;
      if (!m || !hs || !hw) { openingsLost.push(o.label || o.id); continue; }
      const at = (u: number): Pt => [hs.a[0] + hs.dir[0] * (u + m.du), hs.a[1] + hs.dir[1] * (u + m.du)];
      const wl = Math.hypot(hw.b[0] - hw.a[0], hw.b[1] - hw.a[1]), wd: Pt = [(hw.b[0] - hw.a[0]) / wl, (hw.b[1] - hw.a[1]) / wl];
      const along = (q: Pt) => (q[0] - hw.a[0]) * wd[0] + (q[1] - hw.a[1]) * wd[1];
      const s0 = along(at(o.u0)), s1 = along(at(o.u1)), start = Math.min(s0, s1), width = Math.abs(s1 - s0);
      if (start < 0 || start + width > wl || width < 1) { openingsLost.push(o.label || o.id); continue; }
      const id = fresh(o.kind);
      openingCmds.push({ type: 'floorplan.addOpening', target: `${state.workspace.id}/${house}`, payload: { id, host: hw.id, kind: o.kind, along: Math.round(start * 10) / 10, width: Math.round(width * 10) / 10, sill: o.sill, head: o.head } });
      walls.set(`#op:${o.id}`, { label: id, du: 0, len: 0, hostLen: 0 });
      openingsAdded.push(o.label || o.id);
    }
  }
  const misses = new Set<string>();
  const ctx = { ownRoom: ownRoom.id, houseRoom: houseRoom.id, ownPrefix: `${ws}/${own}#`, housePrefix: `${ws}/${house}#`, walls, fit, misses };

  const live = Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
  // the room's own 3D models (fed by the own walls) and the house's model of the same floor, if there is one
  const levelSources = (cid: ComponentId) => state.components[cid].component.connectors.filter(k => state.components[k.source.component]?.component.type.id === 'myhouse.floorplan');
  // the room's OWN model reads only the own walls; a model of several plans (house + this room) only loses the own one
  const ownModels = live.filter(c => c.component.type.id === 'myhouse.model' && levelSources(c.component.id).length > 0 && levelSources(c.component.id).every(k => k.source.component === own)).map(c => c.component.id);
  const sharedModels = live.filter(c => c.component.type.id === 'myhouse.model' && !ownModels.includes(c.component.id) && c.component.connectors.some(k => k.source.component === own)).map(c => c.component.id);
  const houseModel = live.find(c => c.component.type.id === 'myhouse.model' && !ownModels.includes(c.component.id) && c.component.connectors.some(k => k.source.component === house))?.component.id;
  const reads = (cid: ComponentId) => state.components[cid].component.connectors.filter(k => k.source.component === own || ownModels.includes(k.source.component));
  const consumers = live.filter(c => c.component.id !== own && c.component.id !== house && !sharedModels.includes(c.component.id) && reads(c.component.id).length).map(c => c.component.id);

  const commands: Cmd[] = [...openingCmds];
  const binned: ComponentId[] = [own];
  for (const cid of sharedModels) {
    const ks = state.components[cid].component.connectors;
    for (const k of ks.filter(k => k.source.component === own)) {
      commands.push({ type: 'core.disconnect', target: `${ws}/${cid}`, payload: { connectorId: k.id } });
      if (!ks.some(x => x.source.component === house && x.target.port === k.target.port)) commands.push({ type: 'core.connect', target: `${ws}/${cid}`, payload: { connector: { ...k, source: { component: house, port: k.source.port } } as unknown as Json } });
    }
  }
  const moved: ComponentId[] = [];
  for (const cid of consumers) {
    const c = state.components[cid];
    if (ownModels.includes(cid)) {
      if (houseModel) continue;   // binned below; its readers move to the house model
      // no house model yet: the room's model reads the house floor instead (all of it: a model shows a whole storey)
      for (const k of reads(cid)) {
        commands.push({ type: 'core.disconnect', target: `${ws}/${cid}`, payload: { connectorId: k.id } });
        commands.push({ type: 'core.connect', target: `${ws}/${cid}`, payload: { connector: { ...k, source: { component: house, port: k.source.port } } as unknown as Json } });
      }
      continue;
    }
    moved.push(cid);
    const outs = (id: ComponentId) => registry.get(state.components[id]?.component.type.id ?? '')?.manifest.ports.outputs ?? [];
    for (const k of reads(cid)) {
      const fromModel = ownModels.includes(k.source.component);
      const src = fromModel ? (houseModel ?? k.source.component) : house;
      const out = outs(src).find(o => o.name === k.source.port);
      const isRooms = out && contractId(out.contract) === 'RoomSet';
      // a filter on the own room or its surfaces follows the room
      // (surfaces the house room does not have – a reveal head on a window up to the ceiling – drop out)
      const have = src === k.source.component ? undefined : (outputs[src]?.[k.source.port] as { surfaces?: { urn: string }[] } | undefined)?.surfaces?.map(x => x.urn);
      const urns = k.filter?.kind === 'elements' ? k.filter.urns.map(u => rewritePart(u, ctx) as string).filter(u => !have || have.includes(u)) : [];
      const filter = k.filter?.kind === 'elements' ? { kind: 'elements', urns } : isRooms ? { kind: 'elements', urns: [houseRoom.urn] } : undefined;
      commands.push({ type: 'core.disconnect', target: `${ws}/${cid}`, payload: { connectorId: k.id } });
      commands.push({ type: 'core.connect', target: `${ws}/${cid}`, payload: { connector: { ...k, source: { component: src, port: k.source.port }, ...(filter ? { filter } : {}) } as unknown as Json } });
    }
    // the item's data: room ids, URNs, wall labels, positions
    for (const [path, value] of Object.entries(c.parts)) {
      const next = rewritePart(value as Json, ctx);
      if (JSON.stringify(next) !== JSON.stringify(value)) commands.push({ type: 'core.replacePart', target: `${ws}/${cid}`, payload: { path, value: next } });
    }
    // its furniture shows on the house plan (part of the house now)
    if (!state.components[house].component.connectors.some(k => k.source.component === cid && k.target.port === 'placements'))
      commands.push(...placementsOnPlan(state, registry, c.component.type.id, cid, house));
    // the room tool no longer has walls of its own
    const rs = roomSettingsOf(c.component.settings);
    if (rs?.plan === own) commands.push({ type: 'core.updateSettings', target: `${ws}/${cid}`, payload: { settings: { [ROOM_SETTINGS]: { ...(c.component.settings[ROOM_SETTINGS] as Record<string, Json>), plan: '' } } } });
  }
  // the own room's facts that the house room lacks or has otherwise: its clear height moves onto the house room
  // (it was typed or measured for this very room); kept once, on the house plan
  let height: JoinPlan['height'];
  // only a height typed or measured for the room (rooms.yaml clear_height), not the own floor's default ceiling
  const typed = ((state.components[own].parts['rooms.yaml'] as { rooms?: { id?: string; clear_height?: { value?: number } }[] } | undefined)?.rooms ?? []).find(r => r.id === ownRoom.id)?.clear_height?.value;
  const oh = typeof typed === 'number' ? typed : undefined;
  const hh = ((outputs[house]?.rooms as { rooms?: { urn: string; clearHeight_mm?: number }[] } | undefined)?.rooms ?? []).find(r => r.urn === houseRoom.urn)?.clearHeight_mm;
  if (oh && oh !== hh) {
    height = { from: hh, to: oh };
    commands.push({ type: 'floorplan.setRoom', target: `${ws}/${house}`, payload: { room: houseRoom.id, clearHeight: oh } });
  }
  if (houseModel) {
    binned.push(...ownModels);
    // what else the own model showed (fixtures, tiles) now shows in the house model
    const hk = state.components[houseModel].component.connectors;
    for (const m of ownModels) for (const k of state.components[m].component.connectors) {
      if (k.source.component === own || hk.some(x => x.source.component === k.source.component && x.source.port === k.source.port && x.target.port === k.target.port)) continue;
      commands.push({ type: 'core.connect', target: `${ws}/${houseModel}`, payload: { connector: { ...k, id: `${k.id}-${k.source.component}` } as unknown as Json } });
    }
  }
  if (misses.size) throw new Error('room.join.errWalls');
  for (const cid of binned) commands.push({ type: 'core.deleteComponent', target: `${ws}/${cid}`, payload: {} });
  return { commands, fit, moved, binned, openingsAdded, openingsLost, ...(height ? { height } : {}) };
}
