// "Plan + wall": one wall of a room seen from inside, beside the plan – the fast second view of the space-block
// workflow. Drawn from the same parts as the plan symbol and the 3D scene (shapes.ts), in the chosen look: blocks,
// generic shapes, or the real products inside their (dashed) spaces. Corners as in the room sheet: the start corner
// on the left, so "Axis from corner" reads the same here.
import type { Analysis, Resolved } from './compute';
import { builtinSections, partsOf } from './compute';
import { type Pt, type RoomGeo, type WallGeo, dot, rot, sub } from './kit';
import type { Look } from './model';
import { productBox, shapeParts } from './shapes';

export interface ElevRect { id: string; item: string; u0: number; u1: number; z0: number; z1: number; kind: 'block' | 'body' | 'front' | 'soft' | 'leg' | 'product' | 'space'; bad?: boolean; label?: string }

const r1 = (v: number) => Math.round(v * 10) / 10;
const NEAR = 400;   // mm: items whose back is this close to the wall stand "on" it

/** What one wall shows: openings and the rectangles of the items standing against it, back to front. Pure. */
export function wallElevation(a: Analysis, room: RoomGeo, wall: WallGeo, look: Look): { openings: { id: string; label: string; kind: string; u0: number; u1: number; sill: number; head: number }[]; rects: ElevRect[] } {
  const openings = room.openings.filter(o => o.wall === wall.id).map(o => ({ id: o.id, label: o.label, kind: o.kind, u0: o.u0, u1: o.u1, sill: o.sill, head: o.head }));
  const rects: ElevRect[] = [];
  const items = a.resolved.filter(r => r.placed && r.room?.id === room.id).map(r => ({ r, n: Math.min(...r.footprint.map(p => dot(sub(p, wall.a), wall.n))) }))
    .filter(x => x.n < NEAR && x.n > -50).sort((x, y) => y.n - x.n);   // farther from the wall first: nearer the viewer later
  for (const { r } of items) {
    const us = r.footprint.map(p => dot(sub(p, wall.a), wall.dir));
    const u0 = Math.min(...us), u1 = Math.max(...us);
    if (u1 < 0 || u0 > wall.length) continue;
    const ax = rot([1, 0], r.rot), facing = dot(r.front, wall.n) > 0.7;
    const s = Math.sign(dot(ax, wall.dir)) || 1, uc = dot(sub(r.center, wall.a), wall.dir), w = r.cat.size.w;
    const map = (x: number): number => r1(uc + s * (x - w / 2));
    const label = r.item.label ?? (look === 'product' && r.fill ? r.fill.name.en : r.cat.name.en);
    const push = (id: string, x0: number, x1: number, z0: number, z1: number, kind: ElevRect['kind'], extra: Partial<ElevRect> = {}) => {
      const a0 = map(x0), a1 = map(x1);
      rects.push({ id: `${r.item.id}~${id}`, item: r.item.id, u0: Math.min(a0, a1), u1: Math.max(a0, a1), z0: r1(r.z0 + z0), z1: r1(r.z0 + z1), kind, ...extra });
    };
    if (look === 'block' || !facing) { rects.push({ id: `${r.item.id}~block`, item: r.item.id, u0: r1(u0), u1: r1(u1), z0: r.z0, z1: r.z1, kind: 'block', label }); continue; }
    if (look === 'product' && r.fill) {
      const b = productBox(r.cat.size, r.fill.size);
      push('space', 0, w, 0, r.cat.size.h, 'space');
      for (const p of shapeParts(r.fill, r.item.shape).sort((x, y) => x.y1 - y.y1)) push(`p-${p.id}`, b.x0 + p.x0, b.x0 + p.x1, p.z0, p.z1, 'product', { bad: !b.fits });
      rects[rects.length - 1].label = label;
      continue;
    }
    if (r.cat.builtin) {
      const plinth = Math.min(r.cat.builtin.plinth ?? 0, r.cat.size.h / 2);
      if (plinth > 0) push('plinth', 0, w, 0, plinth, 'leg');
      for (const sec of builtinSections(r)) push(`s${sec.index}`, sec.x0 + 1.5, sec.x0 + sec.w - 1.5, plinth, r.cat.size.h, sec.kind === 'shelves' || sec.kind === 'niche' ? 'body' : 'front');
      rects[rects.length - 1].label = label;
      continue;
    }
    for (const p of [...partsOf(r)].sort((x, y) => x.y1 - y.y1)) push(p.id, p.x0, p.x1, p.z0, p.z1, p.kind);
    rects[rects.length - 1].label = label;
  }
  return { openings, rects };
}

const FILL: Record<ElevRect['kind'], string> = { block: 'rgba(15,118,110,.10)', body: '#E5E7EB', front: '#D1D5DB', soft: '#CBD5E1', leg: '#9CA3AF', product: '#DBEAFE', space: 'none' };

export function WallElevation({ a, room, wall, look, selected, onPrev, onNext }: { a: Analysis; room: RoomGeo; wall: WallGeo; look: Look; selected?: string; onPrev(): void; onNext(): void }) {
  const H = room.clearHeight, L = wall.length, e = wallElevation(a, room, wall, look);
  const fs = Math.max(L, H) / 32, pad = fs * 3;
  const Y = (z: number) => H - z;
  const items = new Set(e.rects.map(x => x.item));
  return <section className="fu-elev" data-testid="fu-elevation" aria-label={`Wall ${wall.id} of ${room.name}, seen from the room`}>
    <div className="fu-elev__bar">
      <button type="button" className="fu-elev__nav" onClick={onPrev} aria-label="Previous wall">‹</button>
      <strong>Wall {wall.id}</strong><span>{wall.corners[0]} → {wall.corners[1]} · {Math.round(L)} mm · {items.size} item{items.size === 1 ? '' : 's'}</span>
      <button type="button" className="fu-elev__nav" onClick={onNext} aria-label="Next wall">›</button>
    </div>
    <svg viewBox={`${-pad} ${-pad} ${L + 2 * pad} ${H + 2.4 * pad}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Elevation of wall ${wall.id}: ${[...items].join(', ') || 'nothing on it'}`}>
      <rect x={0} y={0} width={L} height={H} fill="#fff" stroke="#111827" strokeWidth={fs / 8} />
      {e.openings.map(o => <g key={o.id}><rect x={o.u0} y={Y(o.head)} width={o.u1 - o.u0} height={o.head - o.sill} fill={o.kind === 'window' ? '#E0F2FE' : '#F3F4F6'} stroke="#6B7280" strokeWidth={fs / 12} />
        <text x={(o.u0 + o.u1) / 2} y={Y(o.head) + fs * 1.2} fontSize={fs * 0.8} textAnchor="middle" fill="#6B7280">{o.label}</text></g>)}
      {e.rects.map(x => <g key={x.id} className={x.item === selected ? 'sel' : undefined}>
        <rect x={x.u0} y={Y(x.z1)} width={Math.max(1, x.u1 - x.u0)} height={Math.max(1, x.z1 - x.z0)} fill={FILL[x.kind]}
          stroke={x.bad ? '#B42318' : x.item === selected ? '#1E4E8C' : x.kind === 'space' ? '#0F766E' : '#4B5563'} strokeWidth={fs / (x.item === selected ? 6 : 12)} strokeDasharray={x.kind === 'space' || x.kind === 'block' ? `${fs / 2} ${fs / 3}` : undefined} />
        {x.label && <text x={(x.u0 + x.u1) / 2} y={Y(x.z1) - fs * 0.4} fontSize={fs * 0.85} textAnchor="middle" fill="#111827">{x.label}</text>}
      </g>)}
      <text x={0} y={H + fs * 1.6} fontSize={fs} fill="#0F766E" fontWeight={600}>{wall.corners[0]}</text>
      <text x={L} y={H + fs * 1.6} fontSize={fs} fill="#0F766E" fontWeight={600} textAnchor="end">{wall.corners[1]}</text>
      <line x1={0} x2={L} y1={H + fs * 2.4} y2={H + fs * 2.4} stroke="#6B7280" strokeWidth={fs / 14} />
      <text x={L / 2} y={H + fs * 2.2} fontSize={fs * 0.9} textAnchor="middle" fill="#374151">{Math.round(L)}</text>
      <text x={-fs * 0.5} y={Y(H) + fs} fontSize={fs * 0.8} textAnchor="end" fill="#6B7280">{Math.round(H)}</text>
    </svg>
  </section>;
}

/** The wall to show: the selected item's wall, else the wall nearest the item, else the room's first wall. */
export function wallFor(r: Resolved | undefined, room: RoomGeo | undefined): WallGeo | undefined {
  if (r?.wall) return r.wall;
  const rm = r?.room ?? room;
  if (!rm?.walls.length) return undefined;
  if (!r) return rm.walls[0];
  const d = (w: WallGeo) => Math.abs(dot(sub(r.center as Pt, w.a), w.n));
  return [...rm.walls].sort((x, y) => d(x) - d(y))[0];
}
