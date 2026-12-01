// INTERIORS KIT (view) – shared plan background for the interiors editors; COPIED verbatim into lighting, plumbing,
// kitchen and bathroom (kit.test.ts checks the copies). SVG children for sdk/ui <Viewport>.
import type { ReactNode } from 'react';
import { type Pt, type RoomContext, bbox, doorSwing, onWall, wallOf } from './kit';

export const pts = (p: Pt[]) => p.map(q => `${q[0]},${q[1]}`).join(' ');

/** Rooms (fill + outline), wall surface ids, door swings, opening gaps and room labels. */
export function RoomsPlan({ ctx, px, activeRoom, showWalls = true, onRoom }: { ctx: RoomContext; px(n: number): number; activeRoom?: string; showWalls?: boolean; onRoom?(id: string): void }): ReactNode {
  return (
    <g className="ik-plan">
      {ctx.rooms.map(r => (
        <g key={r.id}>
          <polygon points={pts(r.polygon)} className={'ik-room' + (r.id === activeRoom ? ' on' : '')} strokeWidth={px(1.5)} onClick={onRoom ? () => onRoom(r.id) : undefined} />
          {showWalls && r.walls.map(w => {
            const m = onWall(w, w.length / 2, px(14));
            return <text key={w.id} x={m[0]} y={m[1]} fontSize={px(10)} className="ik-wall-id" textAnchor="middle" dominantBaseline="middle">{w.id}</text>;
          })}
          {showWalls && r.corners.map(c => <text key={c.name} x={c.at[0]} y={c.at[1]} dx={px(3)} dy={px(-3)} fontSize={px(9)} className="ik-corner">{c.name}</text>)}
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
        return <text key={'l' + r.id} x={(b[0] + b[2]) / 2} y={b[1] + px(18)} fontSize={px(12)} className="ik-room-label" textAnchor="middle">{r.id} · {r.name}</text>;
      })}
    </g>);
}

export function planBounds(ctx: RoomContext): [number, number, number, number] {
  return bbox(ctx.rooms.flatMap(r => r.polygon));
}

/** Screen → plan mm for a drop or click on the Viewport svg inside `host`. */
export function clientToPlan(host: Element | null, clientX: number, clientY: number): Pt | undefined {
  const svg = host?.querySelector('svg') as SVGSVGElement | null;
  const m = svg?.getScreenCTM?.(); if (!svg || !m) return undefined;
  const p = svg.createSVGPoint(); p.x = clientX; p.y = clientY;
  const q = p.matrixTransform(m.inverse());
  return [Math.round(q.x), Math.round(q.y)];
}

export const KIT_CSS = `
.ik-room { fill: #FFFFFF; stroke: #111827; }
.ik-room.on { fill: #EAF6F4; }
.ik-wall-id { fill: #0F766E; font-weight: 600; }
.ik-corner { fill: #6B7280; }
.ik-gap { stroke: #FFFFFF; }
.ik-gap.ik-window { stroke: #93C5FD; }
.ik-swing { fill: rgba(107,114,128,.06); stroke: #6B7280; stroke-dasharray: 6 4; }
.ik-room-label { fill: #374151; font-weight: 600; }
`;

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
