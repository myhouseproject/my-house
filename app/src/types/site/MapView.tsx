// Map-first canvas for the Site editor. Everything is drawn in the site's grid CRS (metres, north up): live raster
// layers fetched through the external sources port (one WMS image per view, or XYZ tiles warped by three corners),
// imported images, terrain contours, parcels, setback lines, context features, the placed house with live
// distances, shadows. Pan: drag / arrow keys; zoom: wheel, pinch, +/−. Every drag has a typed alternative in the
// side panel (placement fields, nudge buttons).
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import type { RasterPiece } from '../../contracts/external';
import { externalSources } from '../../contracts/external';
import { pointInPolygon, type GridCrs, type XY } from '../../contracts/geo';
import { fmtArea, fmtM, ringArea } from './manual';

export interface View { cx: number; cy: number; mpp: number }
export type Tool = 'pan' | 'move' | 'place' | 'parcel' | 'info' | 'draw' | 'garden';
export interface MapFeature { id: string; kind: string; type: 'polygon' | 'line' | 'point'; coords: XY[]; label?: string; surface?: string }
/** Garden surfaces drawn in Land (decision 2): fill / outline per kind. */
const GARDEN_STYLE: Record<string, [string, string]> = {
  driveway: ['rgba(214,211,204,.9)', '#8a857b'], path: ['rgba(226,222,214,.9)', '#9c968b'], terrace: ['rgba(222,196,150,.9)', '#a07a46'],
  lawn: ['rgba(170,212,130,.55)', '#6b9b45'], planting: ['rgba(120,170,80,.6)', '#4f7a2e'],
};
export interface MapData {
  crs: GridCrs;
  rasters: { key: string; sourceId: string; layer?: string; opacity: number; title?: string }[];
  images: { key: string; url: string; corners: [XY, XY, XY]; opacity: number }[];
  parcels: { id: string; ring: XY[]; own: boolean; label: string }[];
  setbacks: XY[][];
  features: MapFeature[];
  contours: { a: XY; b: XY; major: boolean }[];
  house?: { walls: XY[][]; outline: XY[]; center: XY };
  shadows: XY[][];
  distances: { a: XY; b: XY; text: string; warn: boolean }[];
  draft: XY[];
  /** The draft is a line (a fence), not a closed outline. */
  draftOpen?: boolean;
  marker?: XY;
  /** No background map: draw a metric grid (lines every 1/2/5/10… m, labelled) so hand drawing has a scale. */
  grid?: boolean;
  /** Selected element: 'building' or a parcel id (drawn with a heavier outline). */
  selected?: string | null;
  trueNorthDeg: number;            // map rotation of true north vs grid north (deg, clockwise)
}

export interface LayerIssue { key: string; title: string; state: 'slow' | 'error' }
export const LAYER_SLOW_MS = 8000;

const W2S = (v: View, w: number, h: number) => (p: XY): XY => [(p[0] - v.cx) / v.mpp + w / 2, (v.cy - p[1]) / v.mpp + h / 2];
const S2W = (v: View, w: number, h: number) => (s: XY): XY => [v.cx + (s[0] - w / 2) * v.mpp, v.cy - (s[1] - h / 2) * v.mpp];
const css = (name: string, fallback: string) => (typeof getComputedStyle !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback : fallback);

/** Render counter (tests and the site-plot e2e read it through globalThis.__mhCount.stCanvas). */
const counter = () => (globalThis as { __mhCount?: Record<string, number> }).__mhCount;

/** The map canvas – memoised: the editor hands it stable callbacks, so chrome / pane / status updates never reach it. */
export const MapView = memo(function MapView(props: {
  data: MapData; view: View; onView(v: View): void; tool: Tool; label: string;
  /** Click without a drag in the Pan / Move tools: select what is under the pointer (grid point). */
  onSelectAt?(p: XY): void;
  /** Keyboard in the Move tool: arrows move the building (metres E/N), [ ] rotate it (degrees, clockwise). */
  onNudge?(d: XY, rotDeg: number): void;
  /** Esc on the map (the editor returns to the default gesture / clears the selection); true = handled. */
  onEscape?(): boolean;
  /** Enter in a picking tool (default: onPick at the centre of the map). */
  onPickCentre?(): void;
  /** Size of the drawing in px (for the on-object toolbar anchor and Fit all). */
  onSize?(w: number, h: number): void;
  onPick?(p: XY): void; onMoveHouse?(d: XY): void; onRotateHouse?(deg: number): void; onAttribution?(a: string[]): void; onPointer?(p: XY | null): void;
  /** Layers whose current image is slow (> LAYER_SLOW_MS) or failed – the editor names them instead of a white map. */
  onLayerIssues?(issues: LayerIssue[]): void;
}) {
  const { data, view, tool } = props;
  const cnt = counter(); if (cnt) cnt.stCanvas = (cnt.stCanvas ?? 0) + 1;
  const wrap = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>([800, 600]);
  const [pieces, setPieces] = useState<Record<string, RasterPiece[]>>({});
  // bumped on every image load/error: the draw effect depends on it, so each layer appears as soon as it arrives
  // (one slow source never holds back the others)
  const [tick, force] = useState(0);
  const images = useRef(new Map<string, HTMLImageElement>());
  const failed = useRef(new Set<string>());
  const [slowTick, setSlowTick] = useState(0);
  const drag = useRef<{ mode: 'pan' | 'house' | 'rotate'; start: XY; view: View; last: XY; pointers: Map<number, XY>; pinch?: number } | null>(null);
  const [ghost, setGhost] = useState<{ d: XY; rot: number }>({ d: [0, 0], rot: 0 });
  // pointer position while drawing a plot (rubber band with its live length)
  const [hover, setHover] = useState<XY | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { const w = Math.max(200, el.clientWidth), h = Math.max(200, el.clientHeight); setSize([w, h]); props.onSize?.(w, h); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // fetch live raster pieces for the view (debounced)
  const rasterKey = data.rasters.map(r => `${r.key}:${r.sourceId}:${r.layer ?? ''}`).join('|');
  useEffect(() => {
    const svc = externalSources();
    if (!svc || !data.rasters.length) { setPieces({}); return; }
    const [w, h] = size, t = setTimeout(async () => {
      const bbox: [number, number, number, number] = [view.cx - (w / 2) * view.mpp, view.cy - (h / 2) * view.mpp, view.cx + (w / 2) * view.mpp, view.cy + (h / 2) * view.mpp];
      const next: Record<string, RasterPiece[]> = {};
      await Promise.all(data.rasters.map(async r => {
        try { next[r.key] = await svc.raster(r.sourceId, { crs: data.crs, bbox, width: w, height: h, ...(r.layer ? { layer: r.layer } : {}) }); } catch { next[r.key] = []; }
      }));
      setPieces(next);
      setTimeout(() => setSlowTick(x => x + 1), LAYER_SLOW_MS);
      props.onAttribution?.([...new Set(Object.values(next).flat().map(p => p.attribution).filter(Boolean))]);
    }, 220);
    return () => clearTimeout(t);
  }, [rasterKey, view.cx, view.cy, view.mpp, size[0], size[1], data.crs]);   // eslint-disable-line react-hooks/exhaustive-deps

  const img = (url: string, cors: boolean) => {
    let im = images.current.get(url);
    if (!im && typeof Image !== 'undefined') {
      im = new Image();
      if (cors) im.crossOrigin = 'anonymous';
      im.onload = () => { failed.current.delete(url); force(x => x + 1); };
      im.onerror = () => { failed.current.add(url); force(x => x + 1); };
      im.src = url;
      images.current.set(url, im);
      if (images.current.size > 300) { const k = images.current.keys().next().value as string; images.current.delete(k); }
    }
    return im;
  };

  // draw
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const [w, h] = size, dpr = typeof devicePixelRatio === 'number' ? Math.min(2, devicePixelRatio) : 1;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = css('--canvas', '#f4f2ee'); g.fillRect(0, 0, w, h);
    const ws = W2S(view, w, h);
    const drawImage = (im: HTMLImageElement | undefined, corners: [XY, XY, XY], opacity: number) => {
      if (!im || !im.complete || !im.naturalWidth) return;
      const [tl, tr, bl] = corners.map(ws), iw = im.naturalWidth, ih = im.naturalHeight;
      g.save(); g.globalAlpha = opacity;
      g.setTransform(dpr * (tr[0] - tl[0]) / iw, dpr * (tr[1] - tl[1]) / iw, dpr * (bl[0] - tl[0]) / ih, dpr * (bl[1] - tl[1]) / ih, dpr * tl[0], dpr * tl[1]);
      g.drawImage(im, 0, 0); g.restore();
    };
    for (const r of data.rasters) for (const p of pieces[r.key] ?? []) drawImage(img(p.url, p.cors), p.corners, r.opacity);
    for (const i of data.images) drawImage(img(i.url, false), i.corners, i.opacity);
    if (data.grid) {
      // metric grid in the site's grid CRS: minor every `step` m (≥ 24 px), major every 5 steps, labelled
      const step = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find(m => m / view.mpp >= 24) ?? 10000;
      const x0 = view.cx - (w / 2) * view.mpp, x1 = view.cx + (w / 2) * view.mpp, y0 = view.cy - (h / 2) * view.mpp, y1 = view.cy + (h / 2) * view.mpp;
      g.font = '10px system-ui'; g.lineWidth = 1;
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
        const major = Math.abs(Math.round(x / step) % 5) === 0, sx = Math.round(ws([x, 0])[0]) + 0.5;
        g.strokeStyle = major ? 'rgba(60,60,80,.28)' : 'rgba(60,60,80,.1)'; g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, h); g.stroke();
      }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
        const major = Math.abs(Math.round(y / step) % 5) === 0, sy = Math.round(ws([0, y])[1]) + 0.5;
        g.strokeStyle = major ? 'rgba(60,60,80,.28)' : 'rgba(60,60,80,.1)'; g.beginPath(); g.moveTo(0, sy); g.lineTo(w, sy); g.stroke();
      }
      g.fillStyle = 'rgba(40,40,60,.7)';
      g.fillText(`Grid squares: ${step >= 1000 ? `${step / 1000} km` : `${fmtM(step, step < 1 ? 1 : 0)} m`}`, 10, h - 92);
    }
    const path = (ring: XY[], close = true) => { g.beginPath(); ring.map(ws).forEach((s, k) => (k ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]))); if (close) g.closePath(); };
    // contours
    g.lineWidth = 1;
    for (const s of data.contours) { g.strokeStyle = s.major ? 'rgba(120,80,20,.65)' : 'rgba(120,80,20,.3)'; const a = ws(s.a), b = ws(s.b); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    // shadows
    g.fillStyle = 'rgba(20,20,40,.22)';
    for (const sh of data.shadows) { path(sh); g.fill(); }
    // features
    for (const f of data.features) {
      const gs = f.surface ? GARDEN_STYLE[f.surface] : undefined, sel = data.selected === f.id;
      if (f.type === 'polygon' && gs) { path(f.coords); g.fillStyle = gs[0]; g.fill(); g.strokeStyle = sel ? '#1d4ed8' : gs[1]; g.lineWidth = sel ? 3 : 1; g.stroke(); }
      else if (f.type === 'line' && f.surface === 'fence') { path(f.coords, false); g.strokeStyle = sel ? '#1d4ed8' : '#57534e'; g.lineWidth = sel ? 3 : 2; g.setLineDash([7, 3]); g.stroke(); g.setLineDash([]); }
      else if (f.type === 'polygon') { path(f.coords); g.fillStyle = f.kind === 'building' ? 'rgba(214,211,209,.9)' : f.kind === 'water' ? 'rgba(96,165,250,.5)' : 'rgba(180,180,180,.25)'; g.fill(); g.strokeStyle = '#78716c'; g.lineWidth = 1; g.stroke(); }
      else if (f.type === 'line') { path(f.coords, false); g.strokeStyle = f.kind === 'road' ? '#a8a29e' : f.kind === 'utility' ? '#7c3aed' : f.kind === 'fence' ? '#57534e' : '#0ea5e9'; g.lineWidth = f.kind === 'road' ? Math.max(2, 5 / view.mpp) : 1.5; g.stroke(); }
      else { const s = ws(f.coords[0]); g.beginPath(); g.arc(s[0], s[1], f.kind === 'tree' ? Math.max(3, 2.5 / view.mpp) : 3, 0, Math.PI * 2); g.fillStyle = f.kind === 'tree' ? 'rgba(77,124,58,.75)' : '#1d4ed8'; g.fill(); if (sel) { g.strokeStyle = '#1d4ed8'; g.lineWidth = 3; g.stroke(); } }
      if (f.label && view.mpp < 0.6) { const s = ws(f.type === 'point' ? f.coords[0] : f.coords[0]); g.fillStyle = '#292524'; g.font = '11px system-ui'; g.fillText(f.label, s[0] + 4, s[1] - 4); }
    }
    // parcels
    for (const p of data.parcels) {
      path(p.ring); g.fillStyle = p.own ? 'rgba(245,158,11,.12)' : 'rgba(156,163,175,.08)'; g.fill();
      g.strokeStyle = p.own ? '#d97706' : '#9ca3af'; g.lineWidth = data.selected === p.id ? 4.5 : p.own ? 2.5 : 1.5; g.stroke();
      const cx = p.ring.reduce((s, q) => s + q[0], 0) / p.ring.length, cy = p.ring.reduce((s, q) => s + q[1], 0) / p.ring.length, s = ws([cx, cy]);
      g.fillStyle = p.own ? '#92400e' : '#4b5563'; g.font = '600 12px system-ui'; g.textAlign = 'center'; g.fillText(p.label, s[0], s[1]); g.textAlign = 'start';
    }
    g.setLineDash([6, 4]); g.strokeStyle = '#dc2626'; g.lineWidth = 1.5;
    for (const l of data.setbacks) { path(l); g.stroke(); }
    g.setLineDash([]);
    // house (with drag ghost)
    if (data.house) {
      const { d, rot } = ghost, c0 = data.house.center, th = (rot * Math.PI) / 180;
      const T = (q: XY): XY => { const x = q[0] - c0[0], y = q[1] - c0[1]; return [c0[0] + x * Math.cos(th) + y * Math.sin(th) + d[0], c0[1] - x * Math.sin(th) + y * Math.cos(th) + d[1]]; };
      path(data.house.outline.map(T)); g.fillStyle = 'rgba(37,99,235,.18)'; g.fill(); g.strokeStyle = '#2563eb'; g.lineWidth = data.selected === 'building' ? 4 : 2; g.stroke();
      g.fillStyle = '#1e3a8a';
      for (const wl of data.house.walls) { path(wl.map(T)); g.fill(); }
      if (tool === 'move') {
        const top = data.house.outline.map(T).reduce((a, b) => (b[1] > a[1] ? b : a)), s = ws([T(c0)[0], top[1] + 4 * view.mpp * 6]);
        g.beginPath(); g.arc(s[0], s[1], 9, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#2563eb'; g.stroke();
        g.fillStyle = '#2563eb'; g.font = '13px system-ui'; g.textAlign = 'center'; g.fillText('⟳', s[0], s[1] + 4); g.textAlign = 'start';
      }
    }
    // live distances
    g.font = '600 11px system-ui';
    for (const dd of data.distances) {
      const a = ws(dd.a), b = ws(dd.b);
      g.strokeStyle = dd.warn ? '#dc2626' : '#0f766e'; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]);
      const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], tw = g.measureText(dd.text).width;
      g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(m[0] - tw / 2 - 3, m[1] - 8, tw + 6, 15);
      g.fillStyle = dd.warn ? '#b91c1c' : '#115e59'; g.textAlign = 'center'; g.fillText(dd.text, m[0], m[1] + 3); g.textAlign = 'start';
    }
    if (data.draft.length) {
      path(data.draft, false); g.strokeStyle = '#d97706'; g.lineWidth = 2; g.setLineDash([5, 3]); g.stroke(); g.setLineDash([]);
      for (const q of data.draft) { const s = ws(q); g.fillStyle = '#d97706'; g.fillRect(s[0] - 3, s[1] - 3, 6, 6); }
      // side lengths while drawing, the rubber band to the pointer and the closing side (dotted), area at the centroid
      const label = (a: XY, b: XY, text: string, muted = false) => {
        const sa = ws(a), sb = ws(b), m: XY = [(sa[0] + sb[0]) / 2, (sa[1] + sb[1]) / 2];
        g.font = '600 11px system-ui'; const tw = g.measureText(text).width;
        g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(m[0] - tw / 2 - 3, m[1] - 8, tw + 6, 15);
        g.fillStyle = muted ? '#78716c' : '#92400e'; g.textAlign = 'center'; g.fillText(text, m[0], m[1] + 3); g.textAlign = 'start';
      };
      const len = (a: XY, b: XY) => `${fmtM(Math.hypot(b[0] - a[0], b[1] - a[1]))} m`;
      for (let i = 1; i < data.draft.length; i++) label(data.draft[i - 1], data.draft[i], len(data.draft[i - 1], data.draft[i]));
      const last = data.draft[data.draft.length - 1];
      if (hover && (tool === 'draw' || tool === 'garden')) {
        const a = ws(last), b = ws(hover); g.strokeStyle = 'rgba(217,119,6,.7)'; g.lineWidth = 1.5; g.setLineDash([2, 3]);
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); label(last, hover, len(last, hover));
      }
      if (data.draft.length >= 3 && !data.draftOpen) {
        const a = ws(last), b = ws(data.draft[0]); g.strokeStyle = 'rgba(217,119,6,.45)'; g.lineWidth = 1; g.setLineDash([1, 3]);
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); label(last, data.draft[0], len(last, data.draft[0]), true);
        const cx = data.draft.reduce((t, q) => t + q[0], 0) / data.draft.length, cy = data.draft.reduce((t, q) => t + q[1], 0) / data.draft.length, sc = ws([cx, cy]);
        const txt = fmtArea(ringArea(data.draft)); g.font = '700 12px system-ui'; const tw = g.measureText(txt).width;
        g.fillStyle = 'rgba(255,251,235,.95)'; g.fillRect(sc[0] - tw / 2 - 4, sc[1] - 9, tw + 8, 17); g.fillStyle = '#92400e'; g.textAlign = 'center'; g.fillText(txt, sc[0], sc[1] + 4); g.textAlign = 'start';
      }
    }
    if (data.marker) { const s = ws(data.marker); g.strokeStyle = '#dc2626'; g.lineWidth = 2; g.beginPath(); g.arc(s[0], s[1], 8, 0, Math.PI * 2); g.moveTo(s[0] - 12, s[1]); g.lineTo(s[0] + 12, s[1]); g.moveTo(s[0], s[1] - 12); g.lineTo(s[0], s[1] + 12); g.stroke(); }
    // north arrow (true north) + scale bar
    g.save(); g.translate(w - 34, 40); g.rotate((data.trueNorthDeg * Math.PI) / 180);
    g.beginPath(); g.moveTo(0, -18); g.lineTo(8, 10); g.lineTo(0, 4); g.lineTo(-8, 10); g.closePath(); g.fillStyle = '#111827'; g.fill();
    g.fillStyle = '#111827'; g.font = '700 12px system-ui'; g.textAlign = 'center'; g.fillText('N', 0, -22); g.restore();
    const nice = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(m => m / view.mpp > 70) ?? 5000, px = nice / view.mpp;
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(10, h - 84, px + 50, 20);
    g.fillStyle = '#111827'; g.fillRect(16, h - 72, px, 4); g.font = '11px system-ui'; g.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, 20 + px, h - 68);
  }, [data, view, size, pieces, ghost, tool, tick, hover]);   // eslint-disable-line react-hooks/exhaustive-deps

  // layer health: a layer whose image errored, or is still loading LAYER_SLOW_MS after it was requested
  const issueKey = useRef('');
  useEffect(() => {
    const issues: LayerIssue[] = [];
    for (const r of data.rasters) {
      const ps = pieces[r.key] ?? [];
      if (!ps.length) continue;
      const ims = ps.map(p => images.current.get(p.url));
      const state = ps.some(p => failed.current.has(p.url)) ? 'error' : slowTick && ims.some(im => !im || !im.complete) ? 'slow' : null;
      if (state) issues.push({ key: r.key, title: r.title ?? r.sourceId, state });
    }
    const k = JSON.stringify(issues);
    if (k !== issueKey.current) { issueKey.current = k; props.onLayerIssues?.(issues); }
  }, [tick, slowTick, pieces, data.rasters]);   // eslint-disable-line react-hooks/exhaustive-deps

  const local = (e: { clientX: number; clientY: number }): XY => { const r = cv.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    (e.target as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
    const s = local(e), [w, h] = size, wp = S2W(view, w, h)(s);
    const d = drag.current ?? { mode: 'pan' as const, start: s, view, last: s, pointers: new Map<number, XY>() };
    d.pointers.set(e.pointerId, s);
    if (d.pointers.size === 2) { const [a, b] = [...d.pointers.values()]; d.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); d.view = view; d.mode = 'pan'; drag.current = d; return; }
    let mode: 'pan' | 'house' | 'rotate' = 'pan';
    if (tool === 'move' && data.house) {
      const top = data.house.outline.reduce((a, b) => (b[1] > a[1] ? b : a));
      const hs = W2S(view, w, h)([data.house.center[0], top[1] + 4 * view.mpp * 6]);
      if (Math.hypot(hs[0] - s[0], hs[1] - s[1]) < 14) mode = 'rotate';
      else if (pointInPolygon(wp, data.house.outline)) mode = 'house';
    }
    drag.current = { mode, start: s, view, last: s, pointers: d.pointers };
  };
  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const s = local(e), [w, h] = size;
    props.onPointer?.(S2W(view, w, h)(s));
    if ((tool === 'draw' || tool === 'garden') && data.draft.length) setHover(S2W(view, w, h)(s)); else if (hover) setHover(null);
    const d = drag.current;
    if (!d) return;
    d.pointers.set(e.pointerId, s);
    if (d.pointers.size === 2 && d.pinch) {
      const [a, b] = [...d.pointers.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      props.onView({ ...d.view, mpp: Math.max(0.02, Math.min(500, d.view.mpp * (d.pinch / Math.max(1, dist)))) });
      return;
    }
    const dx = s[0] - d.start[0], dy = s[1] - d.start[1];
    if (d.mode === 'pan') props.onView({ cx: d.view.cx - dx * view.mpp, cy: d.view.cy + dy * view.mpp, mpp: view.mpp });
    else if (d.mode === 'house') setGhost({ d: [dx * view.mpp, -dy * view.mpp], rot: 0 });
    else if (d.mode === 'rotate' && data.house) {
      const c = W2S(view, w, h)(data.house.center), a0 = Math.atan2(d.start[0] - c[0], -(d.start[1] - c[1])), a1 = Math.atan2(s[0] - c[0], -(s[1] - c[1]));
      setGhost({ d: [0, 0], rot: Math.round(((a1 - a0) * 180) / Math.PI * 10) / 10 });
    }
    d.last = s;
  };
  const onUp = (e: RPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current, s = local(e), [w, h] = size;
    if (!d) return;
    d.pointers.delete(e.pointerId);
    if (d.pointers.size) return;
    drag.current = null;
    const moved = Math.hypot(s[0] - d.start[0], s[1] - d.start[1]) > 4;
    if (d.mode === 'house' && moved) props.onMoveHouse?.([Math.round(ghost.d[0] * 100) / 100, Math.round(ghost.d[1] * 100) / 100]);
    else if (d.mode === 'rotate' && ghost.rot) props.onRotateHouse?.(ghost.rot);
    else if (!moved && tool !== 'pan' && tool !== 'move') props.onPick?.(S2W(view, w, h)(s));
    else if (!moved) props.onSelectAt?.(S2W(view, w, h)(s));
    setGhost({ d: [0, 0], rot: 0 });
  };
  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const s = local(e), [w, h] = size, before = S2W(view, w, h)(s), k = Math.exp(e.deltaY * 0.0015), mpp = Math.max(0.02, Math.min(500, view.mpp * k));
    const after = S2W({ ...view, mpp }, w, h)(s);
    props.onView({ cx: view.cx + before[0] - after[0], cy: view.cy + before[1] - after[1], mpp });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) return;                     // Ctrl Z, Ctrl K … belong to the host
    if (e.key === 'Escape') { if (props.onEscape?.()) e.preventDefault(); return; }
    if (tool === 'move' && props.onNudge && data.house) {
      const k = e.shiftKey ? 1 : 0.1;
      const d: Record<string, XY> = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, k], ArrowDown: [0, -k] };
      const r: Record<string, number> = { '[': -1, ']': 1, '{': -0.1, '}': 0.1 };
      if (d[e.key] && !e.altKey) { e.preventDefault(); props.onNudge(d[e.key], 0); return; }
      if (r[e.key] !== undefined) { e.preventDefault(); props.onNudge([0, 0], r[e.key]); return; }
    }
    const step = 80 * view.mpp;
    const m: Record<string, () => View> = {
      ArrowLeft: () => ({ ...view, cx: view.cx - step }), ArrowRight: () => ({ ...view, cx: view.cx + step }),
      ArrowUp: () => ({ ...view, cy: view.cy + step }), ArrowDown: () => ({ ...view, cy: view.cy - step }),
      '+': () => ({ ...view, mpp: view.mpp / 1.5 }), '=': () => ({ ...view, mpp: view.mpp / 1.5 }), '-': () => ({ ...view, mpp: view.mpp * 1.5 }),
    };
    if (m[e.key]) { e.preventDefault(); props.onView(m[e.key]()); }
    else if (e.key === 'Enter' && tool !== 'pan' && tool !== 'move') { e.preventDefault(); if (props.onPickCentre) props.onPickCentre(); else props.onPick?.([view.cx, view.cy]); }
  };
  return (
    <div className="st-map" ref={wrap} tabIndex={0} onKeyDown={onKey} role="application" aria-roledescription="map" aria-label={props.label} data-canvas-focus="">
      <canvas ref={cv} style={{ width: size[0], height: size[1], cursor: tool === 'pan' ? 'grab' : tool === 'move' ? 'move' : 'crosshair', touchAction: 'none' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => { props.onPointer?.(null); setHover(null); }} onWheel={onWheel} />
      {tool !== 'pan' && tool !== 'move' && <div className="st-crosshair" aria-hidden="true" />}
    </div>
  );
});
