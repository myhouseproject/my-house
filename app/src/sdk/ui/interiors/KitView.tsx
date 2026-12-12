// INTERIORS KIT (view) – the ONE shared plan background of the five interiors editors (furnishing, kitchen,
// bathroom, lighting, plumbing). Until ux-v2 S6a it was copied byte for byte into each type folder as
// `kitview.tsx`; the geometry it draws comes from kernel/interiors/kit.ts (one copy in the boot chunk). This module
// is editor-only (React) and therefore lands in the lazy editor chunks, shared by all five.
import type { ReactNode } from 'react';
import { type Pt, type RoomContext, bbox, doorSwing, onWall, wallOf } from '../../../kernel/interiors/kit';
import './interiors.css';

export const pts = (p: Pt[]) => p.map(q => `${q[0]},${q[1]}`).join(' ');

/** How a person names a room: number and name (the internal id only when it has neither). */
export const roomLabel = (r: { id: string; number?: number | string; name?: string }) => [r.number ? String(r.number) : '', r.name ?? ''].filter(Boolean).join(' ') || r.id;

/** Rooms (fill + outline), wall surface ids, door swings, opening gaps and room labels. */
export function RoomsPlan({ ctx, px, activeRoom, showWalls = true }: { ctx: RoomContext; px(n: number): number; activeRoom?: string; showWalls?: boolean }): ReactNode {
  return (
    <g className="ik-plan" aria-hidden="true">
      {ctx.rooms.map(r => (
        <g key={r.id}>
          <polygon points={pts(r.polygon)} className={'ik-room' + (r.id === activeRoom ? ' on' : '')} strokeWidth={px(1.5)} />
          {showWalls && r.walls.map(w => {
            const m = onWall(w, w.length / 2, px(14));
            return <text key={w.id} x={m[0]} y={m[1]} fontSize={px(10)} className="ik-wall-id" textAnchor="middle" dominantBaseline="middle">{w.id}</text>;
          })}
          {r.openings.map(o => {
            const w = wallOf(r, o.wall); if (!w) return null;
            const a = onWall(w, o.u0), b = onWall(w, o.u1), sw = doorSwing(r, o);
            return (
              <g key={o.id}>
                <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={'ik-gap ik-' + o.kind} strokeWidth={px(4)} />
                {sw && <polyline points={pts([...sw, sw[0]])} className="ik-swing" strokeWidth={px(1)} />}
              </g>);
          })}
        </g>))}
      {ctx.rooms.map(r => {
        const b = bbox(r.polygon);
        // usability round 4: the room name sat on the S1 wall label; the middle of the room is free more often
        return <text key={'l' + r.id} x={(b[0] + b[2]) / 2} y={(b[1] + b[3]) / 2} dominantBaseline="middle" opacity={0.7} fontSize={px(12)} className="ik-room-label" textAnchor="middle">{roomLabel(r)}</text>;
      })}
    </g>);
}

export function planBounds(ctx: RoomContext): [number, number, number, number] {
  return bbox(ctx.rooms.flatMap(r => r.polygon));
}

interface D2Payload { items: { id: string; layer: string; kind: string; points: Pt[]; text?: string; style?: { stroke?: string; fill?: string; width_mm?: number; dash?: number[] } }[]; layers: { id: string; visible?: boolean }[] }
/** Read-only SVG preview of a Drawing2D payload (mm), e.g. the plumber's sheet or a kitchen front elevation. */
export function Drawing2DView({ d, label, textSize = 90, className }: { d: D2Payload | undefined; label: string; textSize?: number; className?: string }) {
  if (!d?.items?.length) return null;
  const vis = new Set(d.layers.filter(l => l.visible !== false).map(l => l.id));
  const items = d.items.filter(i => vis.has(i.layer));
  const b = bbox(items.flatMap(i => i.points));
  const pad = Math.max(b[2] - b[0], b[3] - b[1]) * 0.04 + textSize * 2;
  const sw = (i: D2Payload['items'][number]) => Math.max(4, (i.style?.width_mm ?? 0.25) * 20);
  return (
    <svg className={'ik-d2 ' + (className ?? '')} viewBox={`${b[0] - pad} ${b[1] - pad} ${b[2] - b[0] + 2 * pad} ${b[3] - b[1] + 2 * pad}`} role="img" aria-label={label}>
      {items.map(i => {
        const st = { stroke: i.style?.stroke ?? '#111827', strokeWidth: sw(i), strokeDasharray: i.style?.dash?.map(x => x * 20).join(' '), fill: 'none' };
        switch (i.kind) {
          case 'line': return <line key={i.id} x1={i.points[0][0]} y1={i.points[0][1]} x2={i.points[1]?.[0]} y2={i.points[1]?.[1]} {...st} />;
          case 'polyline': return <polyline key={i.id} points={pts(i.points)} {...st} />;
          case 'polygon': return <polygon key={i.id} points={pts(i.points)} {...st} fill={i.style?.fill ?? 'none'} />;
          case 'hatch': return <polygon key={i.id} points={pts(i.points)} {...st} fill="rgba(155,28,28,.15)" />;
          case 'circle': { const r = Math.hypot(i.points[1][0] - i.points[0][0], i.points[1][1] - i.points[0][1]); return <circle key={i.id} cx={i.points[0][0]} cy={i.points[0][1]} r={r} {...st} fill={i.style?.fill ?? 'none'} />; }
          case 'arc': { const [c, a, e] = i.points; const r = Math.hypot(a[0] - c[0], a[1] - c[1]); return <path key={i.id} d={`M${a[0]},${a[1]} A${r},${r} 0 0 1 ${e[0]},${e[1]}`} {...st} />; }
          case 'text': return <text key={i.id} x={i.points[0][0]} y={i.points[0][1]} fontSize={textSize} fill="#111827">{i.text}</text>;
          case 'dimension': {
            const [a, e] = i.points; const m: Pt = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2];
            const l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, n: Pt = [(-(e[1] - a[1]) / l) * 40, ((e[0] - a[0]) / l) * 40];
            return <g key={i.id}><line x1={a[0]} y1={a[1]} x2={e[0]} y2={e[1]} stroke="#1E4E8C" strokeWidth={4} /><line x1={a[0] - n[0]} y1={a[1] - n[1]} x2={a[0] + n[0]} y2={a[1] + n[1]} stroke="#1E4E8C" strokeWidth={4} /><line x1={e[0] - n[0]} y1={e[1] - n[1]} x2={e[0] + n[0]} y2={e[1] + n[1]} stroke="#1E4E8C" strokeWidth={4} /><text x={m[0] + n[0] * 1.2} y={m[1] + n[1] * 1.2} fontSize={textSize * 0.8} fill="#1E4E8C" textAnchor="middle">{i.text}</text></g>;
          }
          default: return null;
        }
      })}
    </svg>);
}
