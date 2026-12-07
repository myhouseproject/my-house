// Canvas viewport (E15-F01-S01): two stacked canvases – a static layer redrawn when the display list or view
// changes, and an interaction overlay (hover, selection, snaps, rubber band, previews) – both rendered in
// requestAnimationFrame. Pan: middle button, Space-drag, one finger on touch when the tool allows it; zoom: wheel
// at the cursor, pinch. Long-press (touch) and right click open the context menu. Pointer events are delivered in
// world mm; the editor decides what they mean (tools / selection).
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { DisplayList } from './display';
import { renderCanvas } from './canvas';
import type { Box, Pt } from './geom2d';
import type { View } from './view';
import { fit, panBy, toScreen, toWorld, zoomAt } from './view';

export interface CanvasPointer { world: Pt; screen: Pt; shift: boolean; ctrl: boolean; alt: boolean; button: number; touch: boolean }
export interface CanvasViewApi {
  view(): View;
  size(): { width: number; height: number };
  fitBox(b: Box, pad?: number): void;
  setView(v: View): void;
  toScreen(p: Pt): Pt;
  redraw(): void;
}

export interface CanvasViewProps {
  list: DisplayList;
  overlay: DisplayList;
  initialBox?: Box | null;
  label: string;
  className?: string;
  background?: string;
  /** One-finger touch / left mouse drag on empty space pans instead of reaching the tool. */
  panOnDrag?(p: CanvasPointer): boolean;
  onPointer?(kind: 'down' | 'move' | 'up' | 'cancel' | 'hover', p: CanvasPointer): void;
  onContext?(p: CanvasPointer): void;
  onView?(v: View): void;
  cursor?: string;
  imageUrl?(src: string): string;
  /** Screen insets (px) covered by overlays (phone bottom sheet) – fitting keeps the drawing out of them. */
  insets?(): { top?: number; right?: number; bottom?: number; left?: number };
  /** Fit padding (fraction of the drawing size). */
  fitPad?: number;
  /** 'box': fit again whenever `initialBox` changes (the box is the subject, e.g. the selected surface). Default
   *  'once': fit on first load (while the layout settles) and on fitBox() only – later layout changes and a growing
   *  drawing never move the view, so the next click lands where the person aimed. */
  refit?: 'once' | 'box';
}

/** After the first fit the layout may still settle (inspector, ribbon, fonts) – refit within this window unless
 *  the person already interacted. */
const SETTLE_MS = 700;

export const CanvasView = forwardRef<CanvasViewApi, CanvasViewProps>(function CanvasView(props, ref) {
  const wrap = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: -1000, y: -1000, k: 0.1 });
  const size = useRef({ width: 800, height: 600, dpr: 1 });
  const dirty = useRef({ base: true, over: true, raf: 0 });
  const propsRef = useRef(props); propsRef.current = props;
  const fitted = useRef(false);
  const images = useRef(new Map<string, HTMLImageElement | null>());
  const gesture = useRef<{ kind: 'pan' | 'tool' | 'pinch' | null; start: Pt; last: Pt; moved: boolean; longPress: number; down: CanvasPointer | null }>({ kind: null, start: [0, 0], last: [0, 0], moved: false, longPress: 0, down: null });
  const touches = useRef(new Map<number, Pt>());
  const space = useRef(false);

  const schedule = (which: 'base' | 'over' | 'both') => {
    const d = dirty.current;
    if (which !== 'over') d.base = true;
    if (which !== 'base') d.over = true;
    if (!d.raf && typeof requestAnimationFrame !== 'undefined') d.raf = requestAnimationFrame(draw);
  };
  // S6c: a store path may not resolve yet on a cold open (blobUrl() returns '' while the bytes load) and a load may
  // fail transiently – such images are retried (backoff, at most 20 tries) instead of being cached as missing.
  const retries = useRef(new Map<string, number>());
  const image = (src: string) => {
    const m = images.current;
    if (m.has(src)) { const im = m.get(src); return im && im.complete && im.naturalWidth ? im : null; }
    const url = propsRef.current.imageUrl ? propsRef.current.imageUrl(src) : src;
    const retry = () => {
      const n = (retries.current.get(src) ?? 0) + 1; retries.current.set(src, n);
      if (n <= 20) setTimeout(() => { m.delete(src); schedule('base'); }, Math.min(3000, 150 * n));
    };
    if (!url) { m.set(src, null); retry(); return null; }
    const im = new Image(); m.set(src, im);
    im.onload = () => { retries.current.delete(src); schedule('base'); };
    im.onerror = () => { m.set(src, null); retry(); };
    im.src = url;
    return null;
  };
  function draw() {
    const d = dirty.current; d.raf = 0;
    const { width, height, dpr } = size.current;
    if (d.base && base.current) { const c = base.current.getContext('2d'); if (c) renderCanvas(c, propsRef.current.list, view.current, { width, height, dpr, background: propsRef.current.background, image }); d.base = false; }
    if (d.over && over.current) { const c = over.current.getContext('2d'); if (c) renderCanvas(c, propsRef.current.overlay, view.current, { width, height, dpr, image }); d.over = false; }
  }
  const setView = (v: View) => { view.current = v; schedule('both'); propsRef.current.onView?.(v); };
  /** The user panned / zoomed: stop auto-fitting on layout changes. */
  const touched = useRef(false);
  const userView = (v: View) => { touched.current = true; setView(v); };
  const fitInto = (b: Box, pad?: number): View => {
    const { width, height } = size.current, ins = propsRef.current.insets?.() ?? {};
    const l = ins.left ?? 0, t = ins.top ?? 0, w = Math.max(40, width - l - (ins.right ?? 0)), h = Math.max(40, height - t - (ins.bottom ?? 0));
    const v = fit(b, w, h, pad ?? propsRef.current.fitPad ?? 0.08);
    return { ...v, x: v.x - l / v.k, y: v.y - t / v.k };
  };

  useImperativeHandle(ref, () => ({
    view: () => view.current,
    size: () => ({ width: size.current.width, height: size.current.height }),
    fitBox: (b, pad) => { touched.current = false; setView(fitInto(b, pad)); },
    setView,
    toScreen: p => toScreen(view.current, p),
    redraw: () => schedule('both'),
  }));

  const boxKey = props.initialBox ? props.initialBox.map(x => Math.round(x)).join(',') : '';
  /** Time of the first fit, and whether the person has pointed / zoomed since (ends the settle window). */
  const fittedAt = useRef(0);
  const interacted = useRef(false);
  const settling = () => !interacted.current && !touched.current && (!fittedAt.current || Date.now() - fittedAt.current < SETTLE_MS);
  const markFitted = () => { fitted.current = true; if (!fittedAt.current) fittedAt.current = Date.now(); };
  useEffect(() => {   // the drawing appeared (first load), or the box is the subject and changed → fit it
    if (!boxKey || size.current.width <= 1 || !propsRef.current.initialBox) return;
    if (fitted.current && propsRef.current.refit !== 'box' && !settling()) return;
    markFitted(); setView(fitInto(propsRef.current.initialBox));
  }, [boxKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { schedule('base'); }, [props.list]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { schedule('over'); }, [props.overlay]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    let at = { left: 0, top: 0 };
    const resize = () => {
      const r = el.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
      const before = size.current, was = at;
      at = { left: r.left, top: r.top };
      size.current = { width: Math.max(1, r.width), height: Math.max(1, r.height), dpr };
      for (const c of [base.current, over.current]) if (c) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      const box = propsRef.current.initialBox;
      if (!fitted.current) {
        if (box && r.width > 1) { markFitted(); view.current = fitInto(box); propsRef.current.onView?.(view.current); }
      } else if (r.width > 1) {
        // orientation change (aspect flips) or the layout still settling after the first fit → fit again;
        // otherwise keep the drawing where it is on the page (an options bar or a taller inspector only moves
        // the canvas edge – zoom and the world point under the cursor stay)
        const flipped = (before.width > before.height) !== (r.width > r.height) && before.width > 1;
        const v = (flipped || settling()) && box ? fitInto(box) : panBy(view.current, was.left - r.left, was.top - r.top);
        if (v.x !== view.current.x || v.y !== view.current.y || v.k !== view.current.k) { view.current = v; propsRef.current.onView?.(v); }
      }
      schedule('both');
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), s: Pt = [e.clientX - r.left, e.clientY - r.top];
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(dy) * 0.5 && e.deltaMode === 0 && Math.abs(e.deltaX) > 0) userView(panBy(view.current, -e.deltaX, -dy));   // trackpad two-finger scroll
      else userView(zoomAt(view.current, s, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const kd = (e: KeyboardEvent) => { if (e.key === ' ' && !(e.target as HTMLElement)?.closest?.('input,textarea,select')) space.current = true; };
    const ku = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false; };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { ro?.disconnect(); el.removeEventListener('wheel', onWheel); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); if (dirty.current.raf) cancelAnimationFrame(dirty.current.raf); };
  }, []);

  const info = (e: React.PointerEvent): CanvasPointer => {
    const r = wrap.current!.getBoundingClientRect(), s: Pt = [e.clientX - r.left, e.clientY - r.top];
    return { world: toWorld(view.current, s), screen: s, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, button: e.button, touch: e.pointerType === 'touch' };
  };
  const clearLong = () => { if (gesture.current.longPress) { clearTimeout(gesture.current.longPress); gesture.current.longPress = 0; } };

  const onDown = (e: React.PointerEvent) => {
    interacted.current = true;
    wrap.current?.setPointerCapture?.(e.pointerId);
    const p = info(e), g = gesture.current;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, p.screen);
      if (touches.current.size === 2) {
        clearLong();
        if (g.kind === 'tool') propsRef.current.onPointer?.('cancel', p);
        g.kind = 'pinch'; return;
      }
    }
    if (e.button === 2) return;
    g.start = p.screen; g.last = p.screen; g.moved = false; g.down = p;
    const pan = e.button === 1 || space.current || (e.button === 0 && !!propsRef.current.panOnDrag?.(p));
    g.kind = pan ? 'pan' : 'tool';
    if (e.pointerType === 'touch') g.longPress = window.setTimeout(() => { g.longPress = 0; if (!g.moved && g.down) { if (g.kind === 'tool') propsRef.current.onPointer?.('cancel', g.down); g.kind = null; propsRef.current.onContext?.(g.down); } }, 550);
    if (!pan) propsRef.current.onPointer?.('down', p);
  };
  const onMove = (e: React.PointerEvent) => {
    const p = info(e), g = gesture.current;
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      const prev = touches.current.get(e.pointerId)!;
      touches.current.set(e.pointerId, p.screen);
      if (g.kind === 'pinch' && touches.current.size === 2) {
        const [a, b] = [...touches.current.values()], other = a === p.screen ? b : a;
        const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(p.screen[0] - other[0], p.screen[1] - other[1]);
        const c0: Pt = [(prev[0] + other[0]) / 2, (prev[1] + other[1]) / 2], c1: Pt = [(p.screen[0] + other[0]) / 2, (p.screen[1] + other[1]) / 2];
        let v = panBy(view.current, c1[0] - c0[0], c1[1] - c0[1]);
        if (d0 > 0 && d1 > 0) v = zoomAt(v, c1, d1 / d0);
        userView(v); return;
      }
    }
    if (!g.kind) { propsRef.current.onPointer?.('hover', p); return; }
    if (Math.hypot(p.screen[0] - g.start[0], p.screen[1] - g.start[1]) > (p.touch ? 8 : 3)) { g.moved = true; clearLong(); }
    if (g.kind === 'pan') { userView(panBy(view.current, p.screen[0] - g.last[0], p.screen[1] - g.last[1])); g.last = p.screen; return; }
    if (g.kind === 'tool') propsRef.current.onPointer?.('move', p);
  };
  const onUp = (e: React.PointerEvent) => {
    const p = info(e), g = gesture.current;
    clearLong();
    touches.current.delete(e.pointerId);
    if (g.kind === 'pinch') { if (touches.current.size === 0) g.kind = null; return; }
    if (g.kind === 'tool') propsRef.current.onPointer?.(e.type === 'pointercancel' ? 'cancel' : 'up', p);
    else if (g.kind === 'pan' && !g.moved && e.button !== 1 && !space.current) { propsRef.current.onPointer?.('down', p); propsRef.current.onPointer?.('up', p); }   // tap = click
    g.kind = null; g.down = null;
  };

  return (
    <div ref={wrap} className={'mh-canvas ' + (props.className ?? '')} role="application" aria-label={props.label} tabIndex={-1}
      style={{ touchAction: 'none', cursor: props.cursor ?? 'default', userSelect: 'none' }}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onPointerLeave={e => { if (!gesture.current.kind) propsRef.current.onPointer?.('hover', { ...info(e), world: [NaN, NaN] }); }}
      onContextMenu={e => { e.preventDefault(); const r = wrap.current!.getBoundingClientRect(), s: Pt = [e.clientX - r.left, e.clientY - r.top]; propsRef.current.onContext?.({ world: toWorld(view.current, s), screen: s, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, button: 2, touch: false }); }}>
      <canvas ref={base} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true" />
      <canvas ref={over} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true" />
    </div>);
});
