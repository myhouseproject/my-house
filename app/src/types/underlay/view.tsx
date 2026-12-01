// Underlay viewer: raster tiles from the render worker on a canvas (pan, wheel/pinch zoom, keyboard), an SVG overlay
// for calibration marks, and an 8× loupe with a 48 px offset cursor on touch that snaps to PDF vector endpoints.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tileClient, type SourceRef, type TileClient } from './render/client';
import { levelFor, nearest, scaleOf, tilesFor, TILE } from './render/tiles';
import type { Pt } from './model';

export interface Mark { id: string; at: Pt; label: string; tone?: 'a' | 'check' | 'align' | 'crop' | 'anchor' }
export interface Seg { a: Pt; b: Pt; tone?: Mark['tone']; label?: string }
export interface ViewState { cx: number; cy: number; zoom: number }     // centre in page px, screen px per page px

interface Props {
  source: SourceRef | null;
  size: [number, number];
  picking: boolean;                        // show loupe, clicks place points
  marks: Mark[]; segs: Seg[];
  crop?: [number, number, number, number];
  locale: 'pl' | 'en';
  onPoint?(p: Pt, snapped: boolean): void;
  client?: TileClient;
  onError?(message: string): void;
}

const LOUPE = 8, LOUPE_R = 80, TOUCH_OFFSET = 48, SNAP_PX = 10;

export function UnderlayView({ source, size, picking, marks, segs, crop, locale, onPoint, client, onError }: Props) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), loupe = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 640, h: 420 });
  const [view, setView] = useState<ViewState>({ cx: size[0] / 2, cy: size[1] / 2, zoom: 0.5 });
  const [hover, setHover] = useState<{ sx: number; sy: number; p: Pt; snap: Pt | null } | null>(null);
  const [tick, setTick] = useState(0);
  const endpoints = useRef<Float32Array | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; moved: boolean; pinch?: { d: number; zoom: number; mx?: number; my?: number } } | null>(null);
  const cl = useRef<TileClient | null>(null);
  const getClient = () => (cl.current ??= client ?? tileClient());

  // size + fit page on source change
  useLayoutEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth || 640, h: el.clientHeight || 420 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setView({ cx: size[0] / 2, cy: size[1] / 2, zoom: Math.min(box.w / size[0], box.h / size[1]) * 0.95 }); }, [source?.key, source?.page, size[0], size[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    endpoints.current = null;
    if (!source || source.kind !== 'pdf') return;
    let live = true;
    getClient().vectors(source).then(v => { if (live) endpoints.current = v.endpoints; }, () => undefined);
    return () => { live = false; };
  }, [source?.key, source?.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const toPage = useCallback((sx: number, sy: number): Pt => [view.cx + (sx - box.w / 2) / view.zoom, view.cy + (sy - box.h / 2) / view.zoom], [view, box]);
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

  // loupe: 8× around the cursor, from higher-level tiles when available, else the main canvas scaled up
  useEffect(() => {
    const L = loupe.current, c = canvas.current; if (!L || !c || !hover || !picking || !source) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, D = LOUPE_R * 2;
    L.width = D * dpr; L.height = D * dpr;
    const ctx = L.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, D, D);
    const zoomL = view.zoom * LOUPE, z = levelFor(zoomL, dpr), s = scaleOf(z), p = hover.p;
    const half = LOUPE_R / zoomL, rect: [number, number, number, number] = [p[0] - half, p[1] - half, p[0] + half, p[1] + half];
    let missing = false;
    ctx.save(); ctx.beginPath(); ctx.arc(LOUPE_R, LOUPE_R, LOUPE_R, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(c, (hover.sx - LOUPE_R / LOUPE) * dpr, (hover.sy - LOUPE_R / LOUPE) * dpr, (D / LOUPE) * dpr, (D / LOUPE) * dpr, 0, 0, D, D);
    for (const { tx, ty } of tilesFor(size, z, rect)) {
      const b = getClient().peek(source, z, tx, ty);
      if (!b) { missing = true; void getClient().tile(source, z, tx, ty).then(() => setTick(n => n + 1), () => undefined); continue; }
      ctx.drawImage(b, ((tx * TILE) / s - rect[0]) * zoomL, ((ty * TILE) / s - rect[1]) * zoomL, (b.width / s) * zoomL, (b.height / s) * zoomL);
    }
    ctx.restore();
    ctx.strokeStyle = '#1E4E8C'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(LOUPE_R, 0); ctx.lineTo(LOUPE_R, D); ctx.moveTo(0, LOUPE_R); ctx.lineTo(D, LOUPE_R); ctx.stroke();
    if (hover.snap) { const sx = LOUPE_R + (hover.snap[0] - p[0]) * zoomL, sy = LOUPE_R + (hover.snap[1] - p[1]) * zoomL; ctx.strokeStyle = '#0E7490'; ctx.lineWidth = 2; ctx.strokeRect(sx - 6, sy - 6, 12, 12); }
    void missing;
  }, [hover, picking, view, tick, source?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const snapAt = (p: Pt): Pt | null => nearest(endpoints.current ?? undefined, p, SNAP_PX / view.zoom);
  const local = (e: React.PointerEvent | React.WheelEvent) => { const r = wrap.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const zoomAt = (sx: number, sy: number, f: number) => setView(v => {
    const zoom = Math.min(64, Math.max(0.02, v.zoom * f)), p = [v.cx + (sx - box.w / 2) / v.zoom, v.cy + (sy - box.h / 2) / v.zoom];
    return { zoom, cx: p[0] - (sx - box.w / 2) / zoom, cy: p[1] - (sy - box.h / 2) / zoom };
  });
  const hoverAt = (x: number, y: number, touch: boolean) => {
    const sy = touch ? y - TOUCH_OFFSET : y, p = toPage(x, sy);
    setHover({ sx: x, sy, p, snap: snapAt(p) });
  };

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
      onPoint?.(s ?? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100], !!s);
    }
    if (e.pointerType === 'touch') setHover(null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = 60 / view.zoom;
    const k: Record<string, () => void> = {
      ArrowLeft: () => setView(v => ({ ...v, cx: v.cx - step })), ArrowRight: () => setView(v => ({ ...v, cx: v.cx + step })),
      ArrowUp: () => setView(v => ({ ...v, cy: v.cy - step })), ArrowDown: () => setView(v => ({ ...v, cy: v.cy + step })),
      '+': () => zoomAt(box.w / 2, box.h / 2, 1.25), '=': () => zoomAt(box.w / 2, box.h / 2, 1.25), '-': () => zoomAt(box.w / 2, box.h / 2, 0.8),
      '0': () => setView({ cx: size[0] / 2, cy: size[1] / 2, zoom: Math.min(box.w / size[0], box.h / size[1]) * 0.95 }),
    };
    if (k[e.key]) { e.preventDefault(); k[e.key](); }
  };

  const tone = (x?: Mark['tone']) => `uv-${x ?? 'a'}`;
  return (
    <div className={'uv' + (picking ? ' picking' : '')} ref={wrap} tabIndex={0} onKeyDown={onKey} role="application"
      aria-label={t('Podgląd podkładu: strzałki przesuwają, +/− powiększa, 0 dopasowuje', 'Underlay view: arrows pan, +/− zoom, 0 fits')}
      onWheel={e => { e.preventDefault(); const q = local(e); zoomAt(q.x, q.y, e.deltaY < 0 ? 1.15 : 1 / 1.15); }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}>
      <canvas ref={canvas} className="uv-canvas" style={{ width: box.w, height: box.h }} />
      <svg className="uv-overlay" width={box.w} height={box.h} aria-hidden="true">
        {crop && (() => { const [a, b] = [toScreen([crop[0], crop[1]]), toScreen([crop[0] + crop[2], crop[1] + crop[3]])]; return <rect x={a[0]} y={a[1]} width={b[0] - a[0]} height={b[1] - a[1]} className="uv-crop" />; })()}
        {segs.map((s, i) => { const a = toScreen(s.a), b = toScreen(s.b); return <g key={i} className={tone(s.tone)}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{s.label && <text x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 - 8}>{s.label}</text>}</g>; })}
        {marks.map(m => { const [x, y] = toScreen(m.at); return <g key={m.id} className={tone(m.tone)}><circle cx={x} cy={y} r={6} /><text x={x + 9} y={y - 9}>{m.label}</text></g>; })}
        {picking && hover && <g className="uv-cursor"><line x1={hover.sx - 12} y1={hover.sy} x2={hover.sx + 12} y2={hover.sy} /><line x1={hover.sx} y1={hover.sy - 12} x2={hover.sx} y2={hover.sy + 12} /></g>}
      </svg>
      {picking && hover && <canvas ref={loupe} className="uv-loupe" aria-hidden="true"
        style={{ width: LOUPE_R * 2, height: LOUPE_R * 2, left: Math.min(Math.max(0, hover.sx + 24), box.w - LOUPE_R * 2), top: Math.max(0, hover.sy - LOUPE_R * 2 - 24) }} />}
      <div className="uv-zoom" onPointerDown={e => e.stopPropagation()}>
        <button onClick={() => zoomAt(box.w / 2, box.h / 2, 1.25)} aria-label={t('Powiększ', 'Zoom in')}>+</button>
        <button onClick={() => zoomAt(box.w / 2, box.h / 2, 0.8)} aria-label={t('Pomniejsz', 'Zoom out')}>−</button>
        <button onClick={() => setView({ cx: size[0] / 2, cy: size[1] / 2, zoom: Math.min(box.w / size[0], box.h / size[1]) * 0.95 })} aria-label={t('Dopasuj', 'Fit')}>⤢</button>
      </div>
      {!source && <p className="uv-empty">{t('Brak strony do pokazania.', 'No page to show.')}</p>}
    </div>);
}
