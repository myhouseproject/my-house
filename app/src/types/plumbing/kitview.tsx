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
