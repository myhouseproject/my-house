// Underlay canvas (ux-v2 S6c): raster tiles from the render worker on a canvas (pan, wheel/pinch zoom, keyboard), an
// SVG overlay for calibration marks, and an 8× loupe that snaps to PDF vector endpoints. Zoom controls are drawn by
// the host (view bar) through the imperative `UnderlayViewApi`.
// Keyboard (focus on the drawing): arrows pan; while a point is being picked, arrows move a crosshair (Shift ×10,
// Alt fine) and Enter places the point (snapped to a PDF line end when one is near) – the non-pointer path of every
// pick (calibration A/B, check pair, crop corners, rotation line). +/−/0 zoom, Esc cancels the pick.
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { tileClient, type SourceRef, type TileClient } from './render/client';
import { levelFor, nearest, scaleOf, tilesFor, TILE } from './render/tiles';
import type { Pt } from './model';

export interface Mark { id: string; at: Pt; label: string; tone?: 'a' | 'check' | 'align' | 'crop' | 'anchor' }
export interface Seg { a: Pt; b: Pt; tone?: Mark['tone']; label?: string }
export interface ViewState { cx: number; cy: number; zoom: number }     // centre in page px, screen px per page px

export interface UnderlayViewApi { zoomIn(): void; zoomOut(): void; fit(): void }

interface Props {
  source: SourceRef | null;
  size: [number, number];
  /** A point is being picked: the loupe shows, clicks and Enter place points. */
  picking: boolean;
  /** Where the keyboard crosshair starts when picking begins (e.g. point A when B is next). */
  crossFrom?: Pt;
  marks: Mark[]; segs: Seg[];
  crop?: [number, number, number, number];
  /** Accessible name of the drawing (the canvas summary). */
  label: string;
  onPoint?(p: Pt, snapped: boolean): void;
  /** Keyboard crosshair moved (page px) – the editor announces it in the status bar. */
  onCross?(p: Pt | null): void;
  onCancel?(): void;
  onZoom?(percent: number): void;
  client?: TileClient;
  onError?(message: string): void;
}

const LOUPE = 8, LOUPE_R = 80, TOUCH_OFFSET = 48, SNAP_PX = 10, KEY_STEP_PX = 10;
const counter = () => (globalThis as { __mhCount?: Record<string, number> }).__mhCount;

export const UnderlayView = memo(forwardRef<UnderlayViewApi, Props>(function UnderlayView({ source, size, picking, crossFrom, marks, segs, crop, label, onPoint, onCross, onCancel, onZoom, client, onError }, ref) {
  const c0 = counter(); if (c0) c0.ulCanvas = (c0.ulCanvas ?? 0) + 1;
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), loupe = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 640, h: 420 });
  const [view, setView] = useState<ViewState>({ cx: size[0] / 2, cy: size[1] / 2, zoom: 0.5 });
  const [hover, setHover] = useState<{ sx: number; sy: number; p: Pt; snap: Pt | null; key?: boolean } | null>(null);
  const [tick, setTick] = useState(0);
  const endpoints = useRef<Float32Array | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; moved: boolean; pinch?: { d: number; zoom: number; mx?: number; my?: number } } | null>(null);
  const cl = useRef<TileClient | null>(null);
  const getClient = () => (cl.current ??= client ?? tileClient());
  const fitView = useCallback((): ViewState => ({ cx: size[0] / 2, cy: size[1] / 2, zoom: Math.min(box.w / Math.max(1, size[0]), box.h / Math.max(1, size[1])) * 0.95 }), [size, box]);

  useLayoutEffect(() => {
    const el = wrap.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth || 640, h: el.clientHeight || 420 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setView(fitView()); }, [source?.key, source?.page, size[0], size[1], box.w > 0 && box.h > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onZoom?.(Math.round(view.zoom * 100)); }, [view.zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    endpoints.current = null;
    if (!source || source.kind !== 'pdf') return;
    let live = true;
    getClient().vectors(source).then(v => { if (live) endpoints.current = v.endpoints; }, () => undefined);
    return () => { live = false; };
  }, [source?.key, source?.page]); // eslint-disable-line react-hooks/exhaustive-deps
  // leaving the pick clears the keyboard crosshair
  useEffect(() => { if (!picking) { setHover(h => (h?.key ? null : h)); onCross?.(null); } }, [picking]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = useCallback((sx: number, sy: number, f: number) => setView(v => {
    const zoom = Math.min(64, Math.max(0.02, v.zoom * f)), p = [v.cx + (sx - box.w / 2) / v.zoom, v.cy + (sy - box.h / 2) / v.zoom];
    return { zoom, cx: p[0] - (sx - box.w / 2) / zoom, cy: p[1] - (sy - box.h / 2) / zoom };
  }), [box]);
  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomAt(box.w / 2, box.h / 2, 1.25), zoomOut: () => zoomAt(box.w / 2, box.h / 2, 0.8), fit: () => setView(fitView()),
  }), [zoomAt, box, fitView]);

  const toPage = (sx: number, sy: number): Pt => [view.cx + (sx - box.w / 2) / view.zoom, view.cy + (sy - box.h / 2) / view.zoom];
  const toScreen = (p: Pt): [number, number] => [(p[0] - view.cx) * view.zoom + box.w / 2, (p[1] - view.cy) * view.zoom + box.h / 2];

  // draw tiles (with lower-level fallbacks while loading)
  useEffect(() => {
    const c = canvas.current; if (!c || !source) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr);
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#e5e7eb'; ctx.fillRect(0, 0, box.w, box.h);
    const [x0, y0] = toPage(0, 0), [x1, y1] = toPage(box.w, box.h);
    const z = levelFor(view.zoom, dpr), s = scaleOf(z);
    const [px, py] = toScreen([0, 0]);
    ctx.fillStyle = '#fff'; ctx.fillRect(px, py, size[0] * view.zoom, size[1] * view.zoom);
    let live = true;
    const draw = (bmp: ImageBitmap, zz: number, tx: number, ty: number) => {
      const ss = scaleOf(zz), [sx, sy] = toScreen([(tx * TILE) / ss, (ty * TILE) / ss]);
      ctx.drawImage(bmp, sx, sy, (bmp.width / ss) * view.zoom, (bmp.height / ss) * view.zoom);
    };
    for (const { tx, ty } of tilesFor(size, z, [x0, y0, x1, y1])) {
      const hit = getClient().peek(source, z, tx, ty);
      if (hit) { draw(hit, z, tx, ty); continue; }
      for (let zz = z - 1; zz >= z - 3; zz--) {          // fallback: a coarser tile already in memory
        const f = 2 ** (z - zz), ftx = Math.floor(tx / f), fty = Math.floor(ty / f), fb = getClient().peek(source, zz, ftx, fty);
        if (fb) { ctx.save(); ctx.beginPath(); const [sx, sy] = toScreen([(tx * TILE) / s, (ty * TILE) / s]); ctx.rect(sx, sy, (TILE / s) * view.zoom, (TILE / s) * view.zoom); ctx.clip(); draw(fb, zz, ftx, fty); ctx.restore(); break; }
      }
      getClient().tile(source, z, tx, ty).then(() => { if (live) setTick(n => n + 1); }, e => onError?.((e as Error).message));
    }
    return () => { live = false; };
  }, [source?.key, source?.page, view, box, tick, size[0], size[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  // loupe: 8× around the cursor (or the keyboard crosshair), from higher-level tiles when available
  useEffect(() => {
    const L = loupe.current, c = canvas.current; if (!L || !c || !hover || !picking || !source) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, D = LOUPE_R * 2;
    L.width = D * dpr; L.height = D * dpr;
    const ctx = L.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, D, D);
    const zoomL = view.zoom * LOUPE, z = levelFor(zoomL, dpr), s = scaleOf(z), p = hover.p;
    const half = LOUPE_R / zoomL, rect: [number, number, number, number] = [p[0] - half, p[1] - half, p[0] + half, p[1] + half];
    ctx.save(); ctx.beginPath(); ctx.arc(LOUPE_R, LOUPE_R, LOUPE_R, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(c, (hover.sx - LOUPE_R / LOUPE) * dpr, (hover.sy - LOUPE_R / LOUPE) * dpr, (D / LOUPE) * dpr, (D / LOUPE) * dpr, 0, 0, D, D);
    for (const { tx, ty } of tilesFor(size, z, rect)) {
      const b = getClient().peek(source, z, tx, ty);
      if (!b) { void getClient().tile(source, z, tx, ty).then(() => setTick(n => n + 1), () => undefined); continue; }
      ctx.drawImage(b, ((tx * TILE) / s - rect[0]) * zoomL, ((ty * TILE) / s - rect[1]) * zoomL, (b.width / s) * zoomL, (b.height / s) * zoomL);
    }
    ctx.restore();
    ctx.strokeStyle = '#1E4E8C'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(LOUPE_R, 0); ctx.lineTo(LOUPE_R, D); ctx.moveTo(0, LOUPE_R); ctx.lineTo(D, LOUPE_R); ctx.stroke();
    if (hover.snap) { const sx = LOUPE_R + (hover.snap[0] - p[0]) * zoomL, sy = LOUPE_R + (hover.snap[1] - p[1]) * zoomL; ctx.strokeStyle = '#0E7490'; ctx.lineWidth = 2; ctx.strokeRect(sx - 6, sy - 6, 12, 12); }
  }, [hover, picking, view, tick, source?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const snapAt = (p: Pt): Pt | null => nearest(endpoints.current ?? undefined, p, SNAP_PX / view.zoom);
  const local = (e: React.PointerEvent | React.WheelEvent) => { const r = wrap.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const hoverAt = (x: number, y: number, touch: boolean) => {
    const sy = touch ? y - TOUCH_OFFSET : y, p = toPage(x, sy);
    setHover({ sx: x, sy, p, snap: snapAt(p) });
  };
  const round = (p: Pt): Pt => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const q = local(e);
    pointers.current.set(e.pointerId, q);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      drag.current = { x: q.x, y: q.y, moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom } };
    } else drag.current = { x: q.x, y: q.y, moved: false };
    if (picking) hoverAt(q.x, q.y, e.pointerType === 'touch');
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const q = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, q);
    const d = drag.current;
    if (d?.pinch && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()], dd = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const pmx = d.pinch.mx ?? mx, pmy = d.pinch.my ?? my;
      d.pinch.mx = mx; d.pinch.my = my;
      setView(v => { const zoom = Math.min(64, Math.max(0.02, d.pinch!.zoom * (dd / d.pinch!.d))); return { zoom, cx: v.cx - (mx - pmx) / zoom, cy: v.cy - (my - pmy) / zoom }; });
      return;
    }
    if (d && pointers.current.size === 1 && !(picking && e.pointerType !== 'mouse')) {
      const dx = q.x - d.x, dy = q.y - d.y;
      if (d.moved || Math.hypot(dx, dy) > 4) { d.moved = true; setView(v => ({ ...v, cx: v.cx - dx / v.zoom, cy: v.cy - dy / v.zoom })); d.x = q.x; d.y = q.y; }
    }
    if (picking) hoverAt(q.x, q.y, e.pointerType === 'touch');
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current, q = local(e);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) drag.current = null;
    if (picking && d && !d.moved && !d.pinch) {
      const sy = e.pointerType === 'touch' ? q.y - TOUCH_OFFSET : q.y, p = toPage(q.x, sy), s = snapAt(p);
      onPoint?.(s ?? round(p), !!s);
    }
    if (e.pointerType === 'touch') setHover(null);
  };
  /** Keyboard crosshair: arrows move it by 10 screen px (Shift ×10, Alt ×0.1); the view follows it. */
  const moveCross = (dx: number, dy: number, mult: number) => {
    const step = (KEY_STEP_PX * mult) / view.zoom;
    const from = hover?.key ? hover.p : crossFrom ?? [view.cx, view.cy] as Pt;
    const p: Pt = [Math.min(size[0], Math.max(0, from[0] + dx * step)), Math.min(size[1], Math.max(0, from[1] + dy * step))];
    let v = view;
    const [sx, sy] = [(p[0] - v.cx) * v.zoom + box.w / 2, (p[1] - v.cy) * v.zoom + box.h / 2];
    if (sx < 40 || sx > box.w - 40 || sy < 40 || sy > box.h - 40) { v = { ...v, cx: p[0], cy: p[1] }; setView(v); }
    const [hx, hy] = [(p[0] - v.cx) * v.zoom + box.w / 2, (p[1] - v.cy) * v.zoom + box.h / 2];
    setHover({ sx: hx, sy: hy, p, snap: snapAt(p), key: true });
    onCross?.(round(p));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return;                        // Ctrl Z / Ctrl K … belong to the host
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const a = arrows[e.key];
    if (a) {
      e.preventDefault();
      if (picking) moveCross(a[0], a[1], e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
      else { const step = 60 / view.zoom; setView(v => ({ ...v, cx: v.cx + a[0] * step, cy: v.cy + a[1] * step })); }
      return;
    }
    if (e.key === 'Enter' && picking) {
      e.preventDefault();
      const p = hover?.key ? hover.p : crossFrom ?? [view.cx, view.cy] as Pt, s = snapAt(p);
      onPoint?.(s ?? round(p), !!s);
      setHover(null);
      return;
    }
    if (e.key === 'Escape' && picking) { e.preventDefault(); setHover(null); onCancel?.(); return; }
    const z: Record<string, () => void> = { '+': () => zoomAt(box.w / 2, box.h / 2, 1.25), '=': () => zoomAt(box.w / 2, box.h / 2, 1.25), '-': () => zoomAt(box.w / 2, box.h / 2, 0.8), '0': () => setView(fitView()) };
    if (z[e.key]) { e.preventDefault(); z[e.key](); }
  };

  const tone = (x?: Mark['tone']) => `uv-${x ?? 'a'}`;
  return (
    <div className={'uv' + (picking ? ' picking' : '')} ref={wrap} tabIndex={0} onKeyDown={onKey} role="application" aria-roledescription="drawing"
      aria-label={label} data-canvas-focus="" data-testid="ul-canvas"
      onWheel={e => { e.preventDefault(); const q = local(e); zoomAt(q.x, q.y, e.deltaY < 0 ? 1.15 : 1 / 1.15); }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onPointerLeave={e => { if (e.pointerType === 'mouse' && !hover?.key) setHover(null); }}>
      <canvas ref={canvas} className="uv-canvas" style={{ width: box.w, height: box.h }} />
      <svg className="uv-overlay" width={box.w} height={box.h} aria-hidden="true">
        {crop && (() => { const [a, b] = [toScreen([crop[0], crop[1]]), toScreen([crop[0] + crop[2], crop[1] + crop[3]])]; return <rect x={a[0]} y={a[1]} width={b[0] - a[0]} height={b[1] - a[1]} className="uv-crop" />; })()}
        {segs.map((s, i) => { const a = toScreen(s.a), b = toScreen(s.b); return <g key={i} className={tone(s.tone)}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{s.label && <text x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 - 8}>{s.label}</text>}</g>; })}
        {marks.map(m => { const [x, y] = toScreen(m.at); return <g key={m.id} className={tone(m.tone)}><circle cx={x} cy={y} r={6} /><text x={x + 9} y={y - 9}>{m.label}</text></g>; })}
        {picking && hover && <g className={'uv-cursor' + (hover.key ? ' is-key' : '')}><line x1={hover.sx - 14} y1={hover.sy} x2={hover.sx + 14} y2={hover.sy} /><line x1={hover.sx} y1={hover.sy - 14} x2={hover.sx} y2={hover.sy + 14} /></g>}
      </svg>
      {picking && hover && <canvas ref={loupe} className="uv-loupe" aria-hidden="true"
        style={{ width: LOUPE_R * 2, height: LOUPE_R * 2, left: Math.min(Math.max(0, hover.sx + 24), box.w - LOUPE_R * 2), top: Math.max(0, hover.sy - LOUPE_R * 2 - 24) }} />}
    </div>);
}));
