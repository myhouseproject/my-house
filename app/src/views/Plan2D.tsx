// Rzut 2D: precyzyjny widok wektorowy dokumentu (mm). Przesuwanie, zoom (kółko / 2 palce), zaznaczanie.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { HouseDocument, Opening, Point, Room, Wall } from '../model/schema';
import { bounds, polygonArea } from '../model/schema';
import { store, useStore } from '../model/store';

const fmtM = (mm: number) => (mm / 1000).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m';

function centroid(points: Point[]): Point {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length], f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : points[0];
}

export function Plan2D({ doc }: { doc: HouseDocument }) {
  const selected = useStore(s => s.selected), hovered = useStore(s => s.hovered);
  const svg = useRef<SVGSVGElement>(null);
  const all = useMemo(() => bounds(doc.walls.flatMap(w => w.footprint_mm)), [doc]);
  const pad = 1500;
  const [view, setView] = useState({ x: all[0] - pad, y: all[1] - pad, w: all[2] - all[0] + 2 * pad, h: all[3] - all[1] + 2 * pad });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; dist?: number } | null>(null);

  // zoom kółkiem względem kursora
  useEffect(() => {
    const el = svg.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), k = Math.exp(e.deltaY * 0.0015);
      setView(v => {
        const s = Math.max(v.w / r.width, v.h / r.height);
        const px = v.x + (e.clientX - r.left) * s, py = v.y + (e.clientY - r.top) * s;
        return { x: px - (px - v.x) * k, y: py - (py - v.y) * k, w: v.w * k, h: v.h * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const scale = () => { const r = svg.current!.getBoundingClientRect(); return Math.max(view.w / r.width, view.h / r.height); };
  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = { moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId); if (!prev || !gesture.current) return;
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const other = pts.find(p => p !== prev)!;
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 0) { const k = d0 / d1; setView(v => ({ x: v.x + v.w * (1 - k) / 2, y: v.y + v.h * (1 - k) / 2, w: v.w * k, h: v.h * k })); }
    } else {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) gesture.current.moved = true;
      const s = scale();
      setView(v => ({ ...v, x: v.x - dx * s, y: v.y - dy * s }));
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (gesture.current && !gesture.current.moved && pointers.current.size === 0) {
      const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null;
      store.select(id);
    }
    if (pointers.current.size === 0) gesture.current = null;
  };

  const s = svg.current ? scale() : view.w / 800;
  const stroke = (px: number) => px * s;
  const cls = (id: string, base: string) => base + (id === selected ? ' sel' : id === hovered ? ' hov' : '');
  const path = (pts: Point[]) => 'M' + pts.map(p => p.join(',')).join('L') + 'Z';

  const roomEl = (r: Room) => {
    const [cx, cy] = centroid(r.polygon_mm), [a, b, c, d] = bounds(r.polygon_mm);
    // napis mieści się w pomieszczeniu: maks. 13 px na ekranie, ale nie szerszy niż pokój
    const fs = Math.min(stroke(13), (c - a) / Math.max(r.name.length * 0.6, 4), (d - b) / 3.2);
    return (
      <g key={r.id} data-id={r.id} className={cls(r.id, 'room')} onPointerEnter={() => store.hover(r.id)} onPointerLeave={() => store.hover(null)}>
        <path d={path(r.polygon_mm)} />
        <text x={cx} y={cy} fontSize={fs} textAnchor="middle">{r.name}</text>
        <text x={cx} y={cy + fs * 1.3} fontSize={fs * 0.85} textAnchor="middle" className="sub">
          {(polygonArea(r.polygon_mm) / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m²
        </text>
      </g>);
  };
  const wallEl = (w: Wall) => (
    <path key={w.id} data-id={w.id} d={path(w.footprint_mm)} className={cls(w.id, 'wall ' + w.kind)}
      onPointerEnter={() => store.hover(w.id)} onPointerLeave={() => store.hover(null)} />);
  const openingEl = (o: Opening) => {
    const [[x0, y0], [x1, y1]] = o.rect_mm, horizontal = x1 - x0 >= y1 - y0;
    const mid = horizontal ? (y0 + y1) / 2 : (x0 + x1) / 2;
    return (
      <g key={o.id} data-id={o.id} className={cls(o.id, 'opening ' + o.type)} onPointerEnter={() => store.hover(o.id)} onPointerLeave={() => store.hover(null)}>
        <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
        {o.type === 'window' && (horizontal
          ? <line x1={x0} x2={x1} y1={mid} y2={mid} strokeWidth={stroke(1.5)} />
          : <line y1={y0} y2={y1} x1={mid} x2={mid} strokeWidth={stroke(1.5)} />)}
      </g>);
  };

  // wymiary zaznaczonego elementu
  const sel = selected ? [...doc.rooms, ...doc.walls, ...doc.openings].find(e => e.id === selected) : undefined;
  const dims: JSX.Element[] = [];
  if (sel && 'polygon_mm' in sel) {
    const pts = sel.polygon_mm;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 300) return;
      dims.push(<text key={'d' + i} x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2} fontSize={stroke(12)} textAnchor="middle" className="dim">{fmtM(len)}</text>);
    });
  } else if (sel && 'rect_mm' in sel) {
    const [[x0, y0], [x1, y1]] = sel.rect_mm, w = Math.max(x1 - x0, y1 - y0);
    dims.push(<text key="o" x={(x0 + x1) / 2} y={Math.min(y0, y1) - stroke(10)} fontSize={stroke(12)} textAnchor="middle" className="dim">{fmtM(w)}</text>);
  } else if (sel && 'footprint_mm' in sel) {
    const [a, b, c, d] = bounds(sel.footprint_mm);
    dims.push(<text key="w" x={(a + c) / 2} y={b - stroke(10)} fontSize={stroke(12)} textAnchor="middle" className="dim">{fmtM(c - a)} × {fmtM(d - b)}</text>);
  }

  return (
    <svg ref={svg} className="plan2d" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      style={{ ['--px' as any]: s }}>
      <g style={{ strokeWidth: stroke(1) }}>
        {doc.rooms.map(roomEl)}
        {doc.walls.map(wallEl)}
        {doc.openings.map(openingEl)}
        {dims}
      </g>
    </svg>);
}
