// Surfaces (E11-F03-S02): stable URNs R07.S1…Sn (drawn clockwise from S1), R07.F, R07.C and reveals
// R07.<opening>.reveal.{left,right,head,sill,back}. Every surface has a local frame: origin at its start
// corner, u along the wall, v up (walls), or plan axes (floor/ceiling) – "socket 300 mm from N2, 1100 mm high"
// is (u, v) = (300, 1100) on the surface that starts at N2. Gross/net/opening areas and perimeters are cells
// carrying the weakest status of the walls, openings and heights they come from.
import type { Cell, Loop, SolvedSurface, Status } from './api';
import { cell } from './cells';
import { dist, dot, sub, unit, type V } from './geom';
import type { OCtx } from './openings';
import type { RoomGeom } from './rooms';
import { m2, qmm } from './tolerance';
import type { WCtx } from './walls';

const r = (v: number) => qmm(v);
const rect = (x0: number, y0: number, x1: number, y1: number): Loop => [[r(x0), r(y0)], [r(x1), r(y0)], [r(x1), r(y1)], [r(x0), r(y1)]];
const v3 = (x: number, y: number, z: number): [number, number, number] => [x === 0 ? 0 : x, y === 0 ? 0 : y, z === 0 ? 0 : z];

export function roomSurfaces(room: RoomGeom, height: Cell, walls: Map<string, WCtx>, wallStatus: Map<string, Status>, openings: OCtx[], roomStatus: Status): SolvedSurface[] {
  const out: SolvedSurface[] = [];
  const id = room.tag.id, H = height.v;
  const mine = openings.filter(o => o.rooms.includes(id) && o.host);
  let k = 0;
  room.sides.forEach((s, i) => {
    if (s.sep) return;
    k++;
    const L = dist(s.a, s.b), u = unit(sub(s.b, s.a)), left: V = [-u[1], u[0]];
    const st = (s.walls.map(w => ({ status: wallStatus.get(w) ?? 'derived' as Status })));
    const ops: SolvedSurface['openings'] = [];
    const reveals: SolvedSurface[] = [];
    let opArea = 0;
    const opCells: Cell[] = [];
    for (const o of mine) {
      if (!s.walls.includes(o.o.host)) continue;
      const t0 = dot(sub(o.u0, s.a), u), t1 = dot(sub(o.u1, s.a), u);
      const a0 = Math.max(0, Math.min(t0, t1)), a1 = Math.min(L, Math.max(t0, t1));
      if (a1 - a0 <= 0.05) continue;
      const sill = Math.max(0, o.o.sill.value), head = Math.min(H, o.o.head.value);
      if (head - sill <= 0.05) continue;
      ops.push({ id: o.o.id, outline: rect(a0, sill, a1, head) });
      opArea += (a1 - a0) * (head - sill);
      opCells.push(o.solved.width, o.solved.sill, o.solved.head, o.solved.along);
      reveals.push(...revealsOf(id, o, walls.get(o.o.host)!, s.a, u, left, a0, a1, sill, head, H, roomStatus));
    }
    const corners: [string, string] = s.cn ?? [`N${i + 1}`, `N${i + 2}`];
    const gross = L * H;
    const all = [...st, height, ...opCells];
    out.push({
      urn: `${id}.S${k}`, room: id, kind: 'wall', ...(s.face ? { face: s.face } : {}), corners,
      frame: { origin: v3(r(s.a[0]), r(s.a[1]), 0), u: v3(u[0], u[1], 0), v: [0, 0, 1] },
      outline: rect(0, 0, L, H), openings: ops,
      width: cell(r(L), ...st), height,
      grossArea_m2: cell(m2(gross), ...st, height), netArea_m2: cell(m2(gross - opArea), ...all), openingsArea_m2: cell(m2(opArea), ...opCells),
      perimeter_m: cell(Math.round(2 * (L + H)) / 1000, ...st, height),
      status: cellStatus(all, roomStatus),
    });
    out.push(...reveals);
  });
  // floor and ceiling in plan axes, origin at N1
  const o = room.corners[0]?.at ?? [0, 0];
  const loc = (p: V): [number, number] => [r(p[0] - o[0]), r(p[1] - o[1])];
  const holes = room.holes.map((h, i) => ({ id: `${id}.H${i + 1}`, outline: h.map(loc) }));
  const holeArea = room.holes.reduce((s, h) => s + Math.abs(shoelace(h)), 0);
  const gross = Math.abs(shoelace(room.polygon));
  const geo = room.walls.map(w => ({ status: wallStatus.get(w) ?? 'derived' as Status }));
  const per = Math.round(room.perimeter_mm) / 1000;
  for (const [suffix, kind, z] of [['F', 'floor', 0], ['C', 'ceiling', H]] as const) {
    out.push({
      urn: `${id}.${suffix}`, room: id, kind,
      frame: { origin: v3(r(o[0]), r(o[1]), r(z)), u: [1, 0, 0], v: [0, 1, 0] },
      outline: room.polygon.map(loc), openings: holes,
      width: cell(r(bboxW(room.polygon)), ...geo), height: cell(r(bboxH(room.polygon)), ...geo),
      grossArea_m2: cell(m2(gross), ...geo), netArea_m2: cell(m2(gross - holeArea), ...geo), openingsArea_m2: cell(m2(holeArea), ...geo),
      perimeter_m: cell(per, ...geo), status: cellStatus(geo, roomStatus, kind === 'ceiling' ? height.status : undefined),
    });
  }
  return out;
}

function revealsOf(room: string, o: OCtx, h: WCtx, sa: V, u: V, left: V, a0: number, a1: number, sill: number, head: number, H: number, roomStatus: Status): SolvedSurface[] {
  // depth: niches use their depth; other openings reveal from the room face to the core centre line
  const side = dot(h.n, left) > 0 ? 1 : -1;
  const face = h.type.faces[`finish:${side}`] ?? 0, mid = ((h.type.faces['core:-1'] ?? 0) + (h.type.faces['core:1'] ?? 0)) / 2;
  const depth = o.o.kind === 'niche' ? Math.max(0, o.o.depth?.value ?? Math.abs(face - mid)) : Math.abs(face - mid);
  if (depth <= 0.05) return [];
  const into: [number, number, number] = v3(-left[0], -left[1], 0);
  const P = (t: number): [number, number] => [sa[0] + u[0] * t, sa[1] + u[1] * t];
  const ins = [o.solved.width, o.solved.sill, o.solved.head, o.solved.along, ...(o.o.depth ? [{ status: o.o.depth.status }] : [])];
  const st = cellStatus(ins, roomStatus);
  const hgt = Math.min(head, H) - sill, w = a1 - a0;
  const mk = (part: string, origin: [number, number, number], uu: [number, number, number], vv: [number, number, number], W: number, Hh: number): SolvedSurface => ({
    urn: `${room}.${o.o.id}.reveal.${part}`, room, kind: 'reveal',
    frame: { origin: v3(r(origin[0]), r(origin[1]), r(origin[2])), u: uu, v: vv },
    outline: rect(0, 0, W, Hh), openings: [],
    width: cell(r(W), ...ins), height: cell(r(Hh), ...ins),
    grossArea_m2: cell(m2(W * Hh), ...ins), netArea_m2: cell(m2(W * Hh), ...ins), openingsArea_m2: cell(0, ...ins),
    perimeter_m: cell(Math.round(2 * (W + Hh)) / 1000, ...ins), status: st,
  });
  const out: SolvedSurface[] = [];
  const pL = P(a0), pR = P(a1), uu: [number, number, number] = v3(u[0], u[1], 0);
  out.push(mk('left', [pL[0], pL[1], sill], into, [0, 0, 1], depth, hgt));
  out.push(mk('right', [pR[0], pR[1], sill], into, [0, 0, 1], depth, hgt));
  if (head < H) out.push(mk('head', [pL[0], pL[1], head], uu, into, w, depth));
  if (sill > 0) out.push(mk('sill', [pL[0], pL[1], sill], uu, into, w, depth));
  if (o.o.kind === 'niche') out.push(mk('back', [pL[0] + into[0] * depth, pL[1] + into[1] * depth, sill], uu, [0, 0, 1], w, hgt));
  return out;
}

const cellStatus = (ins: { status: Status }[], ...more: (Status | undefined)[]): Status => cell(0, ...ins, ...more.filter((s): s is Status => !!s).map(s => ({ status: s }))).status;
function shoelace(p: V[]): number { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }
const bboxW = (p: V[]) => (p.length ? Math.max(...p.map(x => x[0])) - Math.min(...p.map(x => x[0])) : 0);
const bboxH = (p: V[]) => (p.length ? Math.max(...p.map(x => x[1])) - Math.min(...p.map(x => x[1])) : 0);
