// Rzut 2D z edycją: zaznacz → przeciągnij ścianę (prostopadle do osi) lub otwór (wzdłuż ściany).
// Przyciąganie do lic innych ścian (10 px), siatka 10 mm (Shift: 1 mm). Puszczenie = jedna komenda.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Doc } from '../doc/schema';
import { derive, face, polygonArea, wallById, wallRun, type Pt } from '../doc/derive';
import { apply, type Command } from '../doc/commands';
import { store, useStore } from '../doc/store';
import { fmtMm } from '../doc/expr';

interface Drag { kind: 'wall' | 'opening'; id: string; axis: 'x' | 'y'; startX: number; startY: number; delta: number; moved: boolean; shift: boolean }

function centroid(p: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length], f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f; }
  return a ? [cx / (3 * a), cy / (3 * a)] : p[0];
}

export function moveCommandFor(doc: Doc, id: string, delta: number): Command | null {
  if (wallById(doc, id)) return { type: 'moveWall', wall: id, delta, claim: { status: 'assumed' } };
  if (doc.openings.some(o => o.id === id)) return { type: 'moveOpening', opening: id, delta, claim: { status: 'assumed' } };
  return null;
}

export function Plan({ doc }: { doc: Doc }) {
  const selected = useStore(s => s.selected), hovered = useStore(s => s.hovered), base = useStore(s => s.base);
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const shown = useMemo(() => {
    if (!drag || !drag.moved || !drag.delta) return doc;
    const cmd = moveCommandFor(doc, drag.id, drag.delta);
    if (!cmd) return doc;
    try { return apply(doc, { ...cmd, claim: { status: 'assumed', intent: 'change' } } as Command).doc; } catch { return doc; }
  }, [doc, drag]);
  const d = useMemo(() => derive(shown), [shown]);
  const baseRooms = useMemo(() => (base ? derive(base).rooms : null), [base]);

  const all = useMemo(() => {
    const xs: number[] = [], ys: number[] = [];
    for (const r of derive(doc).walls.values()) { xs.push(r[0], r[2]); ys.push(r[1], r[3]); }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }, [doc.walls.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState(() => ({ x: all[0] - 1500, y: all[1] - 1500, w: all[2] - all[0] + 3000, h: all[3] - all[1] + 3000 }));
  const pan = useRef<{ x: number; y: number; moved: boolean } | null>(null);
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

  const scale = () => { const r = svg.current?.getBoundingClientRect(); return r && r.width ? Math.max(view.w / r.width, view.h / r.height) : view.w / 800; };
  const s = scale(), px = (n: number) => n * s;

  // kandydaci przyciągania: lica ścian równoległych do przesuwanej (bez jej własnego biegu)
  const snapDelta = (id: string, raw: number, shift: boolean): number => {
    const w = wallById(doc, id);
    if (!w) return Math.round(raw / (shift ? 1 : 10)) * (shift ? 1 : 10);
    const run = new Set(wallRun(doc, id).map(x => x.id)), radius = px(10);
    let best: number | null = null;
    for (const t of doc.walls) {
      if (run.has(t.id) || t.axis !== w.axis) continue;
      for (const tf of [face(t, -1), face(t, 1)]) for (const wf of [face(w, -1), face(w, 1)]) {
        const cand = tf - wf;
        if (Math.abs(cand - raw) < radius && (best === null || Math.abs(cand - raw) < Math.abs(best - raw))) best = cand;
      }
    }
    if (best !== null) return Math.round(best * 10) / 10;
    return Math.round(raw / (shift ? 1 : 10)) * (shift ? 1 : 10);
  };

  const onDown = (e: React.PointerEvent) => {
    svg.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null;
    if (id && id === selected && pointers.current.size === 1) {
      const w = wallById(doc, id), o = doc.openings.find(x => x.id === id);
      if (w) { setDrag({ kind: 'wall', id, axis: w.axis === 'x' ? 'y' : 'x', startX: e.clientX, startY: e.clientY, delta: 0, moved: false, shift: e.shiftKey }); return; }
      if (o) { const host = wallById(doc, o.host)!; setDrag({ kind: 'opening', id, axis: o.axis ?? host.axis, startX: e.clientX, startY: e.clientY, delta: 0, moved: false, shift: e.shiftKey }); return; }
    }
    pan.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (drag) {
      const dx = (e.clientX - drag.startX) * s, dy = (e.clientY - drag.startY) * s, raw = drag.axis === 'x' ? dx : dy;
      const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4;
      setDrag({ ...drag, moved, shift: e.shiftKey, delta: moved ? (drag.kind === 'wall' ? snapDelta(drag.id, raw, e.shiftKey) : Math.round(raw / (e.shiftKey ? 1 : 10)) * (e.shiftKey ? 1 : 10)) : 0 });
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
      setView(v => ({ ...v, x: v.x - dx * s, y: v.y - dy * s }));
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (drag) {
      if (drag.moved && drag.delta) { const cmd = moveCommandFor(doc, drag.id, drag.delta); if (cmd) store.request(cmd); }
      setDrag(null);
      return;
    }
    if (pan.current && !pan.current.moved && pointers.current.size === 0) {
      store.select((e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null);
    }
    if (pointers.current.size === 0) pan.current = null;
  };

  const sel = selected, run = useMemo(() => new Set(sel ? wallRun(doc, sel).map(w => w.id) : []), [doc, sel]);
  const cls = (id: string, base: string) => base + (id === sel ? ' sel' : run.has(id) ? ' run' : id === hovered ? ' hov' : '');
  const path = (pts: Pt[]) => 'M' + pts.map(p => p.join(',')).join('L') + 'Z';
  const hover = (id: string | null) => () => store.hover(id);

  const labels: JSX.Element[] = [];
  for (const room of shown.rooms) {
    const r = d.rooms.get(room.id)!, [cx, cy] = centroid(r.polygon);
    const xs = r.polygon.map(p => p[0]), ys = r.polygon.map(p => p[1]);
    const fs = Math.min(px(13), (Math.max(...xs) - Math.min(...xs)) / Math.max(room.name.length * 0.6, 4), (Math.max(...ys) - Math.min(...ys)) / 3.2);
    const before = baseRooms?.get(room.id)?.area_m2, diff = before !== undefined ? r.area_m2 - before : 0;
    labels.push(
      <g key={'l' + room.id} className="label">
        <text x={cx} y={cy} fontSize={fs} textAnchor="middle">{room.name}</text>
        <text x={cx} y={cy + fs * 1.3} fontSize={fs * 0.85} textAnchor="middle" className={Math.abs(diff) > 0.0005 ? 'sub changed' : 'sub'}>
          {r.area_m2.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m²{Math.abs(diff) > 0.0005 ? ` (${diff > 0 ? '+' : ''}${diff.toLocaleString('pl-PL', { maximumFractionDigits: 2 })})` : ''}
        </text>
      </g>);
  }

  // wymiary zaznaczonego elementu (na żywo podczas przeciągania)
  const dims: JSX.Element[] = [];
  const room = shown.rooms.find(r => r.id === sel);
  if (room) {
    const p = d.rooms.get(room.id)!.polygon;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > 300) dims.push(<text key={'d' + i} x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2} fontSize={px(12)} textAnchor="middle" className="dim">{fmtMm(len)}</text>);
    });
  }
  const wsel = sel ? d.walls.get(sel) : undefined;
  if (wsel) {
    const w = wallById(shown, sel!)!;
    dims.push(<text key="w" x={(wsel[0] + wsel[2]) / 2} y={wsel[1] - px(10)} fontSize={px(12)} textAnchor="middle" className="dim">
      oś {fmtMm(w.line.value)} · {fmtMm(w.thickness.value)}{drag?.delta ? ` · Δ ${drag.delta > 0 ? '+' : ''}${fmtMm(drag.delta)}` : ''}</text>);
  }
  const osel = sel ? d.openings.get(sel) : undefined;
  if (osel) dims.push(<text key="o" x={(osel[0] + osel[2]) / 2} y={osel[1] - px(10)} fontSize={px(12)} textAnchor="middle" className="dim">
    {fmtMm(Math.max(osel[2] - osel[0], osel[3] - osel[1]))}{drag?.delta ? ` · Δ ${drag.delta > 0 ? '+' : ''}${fmtMm(drag.delta)}` : ''}</text>);

  return (
    <svg ref={svg} className={'plan2d' + (drag?.moved ? ' dragging' : '')} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ ['--px' as string]: s }}>
      <g style={{ strokeWidth: px(1) }}>
        {shown.rooms.map(r => <path key={r.id} data-id={r.id} d={path(d.rooms.get(r.id)!.polygon)} className={cls(r.id, 'room')} onPointerEnter={hover(r.id)} onPointerLeave={hover(null)} />)}
        {shown.walls.map(w => { const r = d.walls.get(w.id)!; return <rect key={w.id} data-id={w.id} x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} className={cls(w.id, 'wall ' + w.kind + (w.line.status === 'measured' ? ' measured' : ''))} onPointerEnter={hover(w.id)} onPointerLeave={hover(null)} />; })}
        {shown.frozen_walls.map(w => <path key={w.id} data-id={w.id} d={path(w.footprint_mm as Pt[])} className={cls(w.id, 'wall frozen')} />)}
        {shown.openings.map(o => {
          const r = d.openings.get(o.id)!, horizontal = r[2] - r[0] >= r[3] - r[1], mid = horizontal ? (r[1] + r[3]) / 2 : (r[0] + r[2]) / 2;
          return (
            <g key={o.id} data-id={o.id} className={cls(o.id, 'opening ' + o.type)} onPointerEnter={hover(o.id)} onPointerLeave={hover(null)}>
              <rect x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} />
              {o.type === 'window' && (horizontal ? <line x1={r[0]} x2={r[2]} y1={mid} y2={mid} strokeWidth={px(1.5)} /> : <line y1={r[1]} y2={r[3]} x1={mid} x2={mid} strokeWidth={px(1.5)} />)}
            </g>);
        })}
        {labels}
        {dims}
      </g>
      <title>{`Powierzchnia całkowita pomieszczeń: ${(shown.rooms.reduce((a, r) => a + polygonArea(d.rooms.get(r.id)!.polygon), 0) / 1e6).toFixed(2)} m²`}</title>
    </svg>);
}
