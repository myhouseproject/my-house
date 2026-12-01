// 2D viewport in mm with pan (drag), wheel zoom around the cursor, pinch zoom, click-to-select on [data-id]
// elements, and a hook for tools that take over a drag (e.g. move wall). Extracted from today's Plan.tsx.
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface ViewBox { x: number; y: number; w: number; h: number }
export type Bounds = [number, number, number, number];   // minx, miny, maxx, maxy

export function fitView(b: Bounds, pad = 0.1): ViewBox {
  const w = Math.max(b[2] - b[0], 1), h = Math.max(b[3] - b[1], 1), p = Math.max(w, h) * pad;
  return { x: b[0] - p, y: b[1] - p, w: w + 2 * p, h: h + 2 * p };
}

export interface ViewportApi {
  /** mm per screen pixel. */
  scale: number;
  /** mm for n screen pixels. */
  px(n: number): number;
}

export interface ToolHandlers {
  /** Pointer down on an element with data-id; return true to start a tool drag (pan is suppressed). */
  onElementDown?(id: string, e: React.PointerEvent): boolean;
  /** Tool drag move: screen delta converted to mm. */
  onToolMove?(delta: { dx: number; dy: number; shift: boolean; moved: boolean; scale: number }): void;
  onToolUp?(): void;
}

export function Viewport({ initial, className, label, onSelect, tools, children }: {
  initial: ViewBox; className?: string; label?: string;
  onSelect?(id: string | null): void;
  tools?: ToolHandlers;
  children(api: ViewportApi): ReactNode;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState(initial);
  const pan = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const tool = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    const el = svg.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), k = Math.exp(e.deltaY * 0.0015);
      setView(v => {
        const s = Math.max(v.w / r.width, v.h / r.height), px = v.x + (e.clientX - r.left) * s, py = v.y + (e.clientY - r.top) * s;
        return { x: px - (px - v.x) * k, y: py - (py - v.y) * k, w: v.w * k, h: v.h * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const rect = svg.current?.getBoundingClientRect();
  const scale = rect && rect.width ? Math.max(view.w / rect.width, view.h / rect.height) : view.w / 800;
  const api: ViewportApi = { scale, px: n => n * scale };

  const onDown = (e: React.PointerEvent) => {
    svg.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const id = (e.target as Element).closest?.('[data-id]')?.getAttribute('data-id') ?? null;
    if (id && pointers.current.size === 1 && tools?.onElementDown?.(id, e)) { tool.current = { x: e.clientX, y: e.clientY, moved: false }; return; }
    pan.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (tool.current) {
      tool.current.moved = tool.current.moved || Math.hypot(e.clientX - tool.current.x, e.clientY - tool.current.y) > 4;
      tools?.onToolMove?.({ dx: (e.clientX - tool.current.x) * scale, dy: (e.clientY - tool.current.y) * scale, shift: e.shiftKey, moved: tool.current.moved, scale });
      return;
    }
    if (!prev || !pan.current) return;
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const other = pts.find(p => p !== prev)!, d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 0 && d1 > 0) { const k = d0 / d1; setView(v => ({ x: v.x + v.w * (1 - k) / 2, y: v.y + v.h * (1 - k) / 2, w: v.w * k, h: v.h * k })); }
      pan.current.moved = true;
    } else {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (Math.abs(e.clientX - pan.current.x) + Math.abs(e.clientY - pan.current.y) > 4) pan.current.moved = true;
      setView(v => ({ ...v, x: v.x - dx * scale, y: v.y - dy * scale }));
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (tool.current) { tool.current = null; tools?.onToolUp?.(); return; }
    if (pan.current && !pan.current.moved && pointers.current.size === 0)
      onSelect?.((e.target as Element).closest?.('[data-id]')?.getAttribute('data-id') ?? null);
    if (pointers.current.size === 0) pan.current = null;
  };

  return (
    <svg ref={svg} className={className} role="img" aria-label={label} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ ['--px' as string]: scale, touchAction: 'none' }}>
      {children(api)}
    </svg>);
}
