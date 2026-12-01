// Openings (E11-F02-S04): hosted by a wall, positioned along the host from its start or from a named room
// corner ("DR12 750 mm from R07.N1": the near edge of the opening lies `offset` from the corner, measured
// along the room side on the host). The 2D gap cuts the host's full outline; rooms on both sides are found
// by point location just outside the two outer faces.
import type { KOpening, Loop, SolvedOpening, Status } from './api';
import { cell, src, weakestStatus } from './cells';
import { add, dist, dot, mul, sub, unit, type V } from './geom';
import { fmt, fmtPl, type Problems } from './problems';
import type { RoomGeom } from './rooms';
import { qmm } from './tolerance';
import type { WCtx } from './walls';

/** Gap polygon of an opening positioned along its host (before rooms are known). Openings that sit in a gap
 *  between wall segments (document/2 modelled doors that way) close the room boundary with this polygon. */
export function alongGap(o: KOpening, walls: Map<string, WCtx>, resolved?: number): V[] | null {
  const h = walls.get(o.host);
  // position: resolved along (2nd pass) › authored along › seed of a corner-positioned opening
  const a0 = resolved ?? ('along' in o.from ? o.from.along.value : o.from.seedAlong);
  if (!h || !h.ok || a0 === undefined || !(o.width.value > 0)) return null;
  const a = a0, w = o.width.value, lo = h.type.faces['finish:-1'], hi = h.type.faces['finish:1'];
  if (a >= -0.05 && a + w <= h.len + 0.05) return null;                 // inside the host: the host outline closes it
  const u0 = add(h.a0, mul(h.d, a)), u1 = add(h.a0, mul(h.d, a + w));
  return [add(u0, mul(h.n, lo)), add(u1, mul(h.n, lo)), add(u1, mul(h.n, hi)), add(u0, mul(h.n, hi))].map(p => [qmm(p[0]), qmm(p[1])] as V);
}

export interface OCtx { o: KOpening; host: WCtx | null; along: number; alongSt: Status; alongPath: string; u0: V; u1: V; rooms: string[]; solved: SolvedOpening }

export function resolveOpenings(openings: KOpening[], walls: Map<string, WCtx>, wallStatus: Map<string, Status>, rooms: Map<string, RoomGeom>, locate: (p: V) => string | null, probs: Problems): OCtx[] {
  const out: OCtx[] = [];
  const seen = new Set<string>();
  for (const o of [...openings].sort((a, b) => a.id.localeCompare(b.id))) {
    if (seen.has(o.id)) { probs.error('duplicate-id', [o.id], `Duplicate opening id ${o.id}`, `Powtórzony identyfikator otworu ${o.id}`); continue; }
    seen.add(o.id);
    const h = walls.get(o.host);
    const width = Math.max(0, o.width.value);
    let along = 0, alongSt: Status = 'derived', alongPath = `openings/${o.id}/along`;
    const extra: Status[] = [];
    if (!h || !h.ok) probs.error('opening-no-host', [o.id], `${o.id}: unknown or unsolved host wall ${o.host}`, `${o.id}: nieznana lub nierozwiązana ściana ${o.host}`);
    if ('along' in o.from) { along = o.from.along.value; alongSt = o.from.along.status; alongPath = o.from.along.ref ?? alongPath; }
    else if (h) {
      const { corner, offset } = o.from;
      alongSt = offset.status; alongPath = offset.ref ?? `openings/${o.id}/offset`;
      const [rid, cname] = corner.split('.');
      const r = rooms.get(rid);
      const k = r ? r.corners.findIndex(c => c.name === cname) : -1;
      if (!r || k < 0 || !r.face) {
        probs.error('unresolved-corner', [o.id], `${o.id}: corner ${corner} not found`, `${o.id}: nie znaleziono narożnika ${corner}`);
      } else {
        const P = r.corners[k].at;
        const c = dot(sub(P, h.a0), h.d);
        // the room sides meeting at the corner: side k starts there, side k−1 ends there
        const outer = r.sides.filter(s => !s.hole);
        const n = outer.length;
        const cand: V[] = [];
        if (k < n) {
          if (outer[k].walls.includes(o.host)) cand.push(unit(sub(outer[k].b, outer[k].a)));
          const pr = outer[(k - 1 + n) % n];
          if (pr.walls.includes(o.host)) cand.push(unit(sub(pr.a, pr.b)));
        }
        const away = cand[0];
        if (!away) probs.warn('corner-not-on-host', [o.id], `${o.id}: corner ${corner} is not at the host wall ${o.host}`, `${o.id}: narożnik ${corner} nie leży przy ścianie ${o.host}`);
        const s = away ? Math.sign(dot(away, h.d)) || 1 : 1;
        along = s > 0 ? c + offset.value : c - offset.value - width;
        extra.push(r.tag.clearHeight?.status ?? 'derived');
      }
    }
    along = qmm(along);
    const host = h && h.ok ? h : null;
    const a0 = host ? host.a0 : [0, 0] as V, d = host ? host.d : [1, 0] as V, n = host ? host.n : [0, 1] as V;
    const u0 = add(a0, mul(d, along)), u1 = add(a0, mul(d, along + width));
    const lo = host ? host.type.faces['finish:-1'] : 0, hi = host ? host.type.faces['finish:1'] : 0;
    const q = (p: V): [number, number] => [qmm(p[0]), qmm(p[1])];
    const gap: Loop = host ? [q(add(u0, mul(n, lo))), q(add(u1, mul(n, lo))), q(add(u1, mul(n, hi))), q(add(u0, mul(n, hi)))] : [];
    const roomsOf: string[] = [];
    if (host && width > 0) {
      const mid = add(a0, mul(d, along + width / 2));
      for (const [off, sgn] of [[lo, -1], [hi, 1]] as const) {
        const r = locate(add(mid, mul(n, off + sgn * 5)));
        if (r && !roomsOf.includes(r)) roomsOf.push(r);
      }
      const touches = along <= host.len + 1 && along + width >= -1;
      if ((along < -0.05 || along + width > host.len + 0.05) && touches) probs.info('opening-in-gap', [o.id, o.host], `${o.id}: sits in the gap at the end of ${o.host} (from ${fmt(along)} to ${fmt(along + width)} mm of ${fmt(host.len)} mm)`, `${o.id}: leży w przerwie na końcu ściany ${o.host} (od ${fmtPl(along)} do ${fmtPl(along + width)} mm z ${fmtPl(host.len)} mm)`);
      else if (along < -0.05 || along + width > host.len + 0.05) probs.warn('opening-outside-host', [o.id, o.host], `${o.id}: lies partly outside ${o.host} (from ${fmt(along)} to ${fmt(along + width)} mm of ${fmt(host.len)} mm)`, `${o.id}: wychodzi poza ścianę ${o.host} (od ${fmtPl(along)} do ${fmtPl(along + width)} mm z ${fmtPl(host.len)} mm)`);
    }
    if (width <= 0) probs.error('opening-bad-size', [o.id], `${o.id}: width must be > 0`, `${o.id}: szerokość musi być > 0`);
    if (o.head.value <= o.sill.value) probs.error('opening-bad-size', [o.id], `${o.id}: head must be above sill`, `${o.id}: nadproże musi być wyżej niż parapet`);
    const hostSt = wallStatus.get(o.host) ?? 'derived';
    const status = weakestStatus([alongSt, o.width.status, o.sill.status, o.head.status, ...extra]);
    void hostSt;
    out.push({
      o, host, along, alongSt, alongPath, u0, u1, rooms: roomsOf,
      solved: {
        id: o.id, host: o.host, kind: o.kind,
        along: cell(along, { status: alongSt, from: [alongPath] }), width: cell(width, src(o.width, `openings/${o.id}/width`)),
        sill: cell(o.sill.value, src(o.sill, `openings/${o.id}/sill`)), head: cell(o.head.value, src(o.head, `openings/${o.id}/head`)),
        gap, rooms: roomsOf, status,
        ...(o.swing ? { swing: o.swing } : {}), ...(o.side ? { side: o.side } : {}), ...(o.label ? { label: o.label } : {}),
      },
    });
  }
  // overlaps on one host
  const byHost = new Map<string, OCtx[]>();
  for (const x of out) if (x.host) { const l = byHost.get(x.o.host) ?? []; l.push(x); byHost.set(x.o.host, l); }
  for (const list of byHost.values()) {
    list.sort((a, b) => a.along - b.along || a.o.id.localeCompare(b.o.id));
    for (let i = 0; i + 1 < list.length; i++) {
      const A = list[i], B = list[i + 1], ov = A.along + A.o.width.value - B.along;
      if (ov > 0.05) probs.error('opening-overlap', [A.o.id, B.o.id], `${A.o.id} and ${B.o.id} overlap by ${fmt(ov)} mm`, `${A.o.id} i ${B.o.id} nachodzą na siebie o ${fmtPl(ov)} mm`);
    }
  }
  void dist;
  return out;
}
