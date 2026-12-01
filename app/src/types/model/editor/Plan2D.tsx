// 2D side of the split view (E16-F01-S05): a lightweight plan drawing of the active level from its Geometry.Level
// input. Selection is shared with 3D (props.selection); while the stair tool is active a click places the start.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Pt } from '../scene/routing';
import { levelExtent, type LevelInfo } from '../scene/levels';
import type { ClipBox } from '../scene/caps';

/** Room label that fits its room: name (or name + number) when there is room, the number alone below a size
 *  threshold, nothing in slivers. Sizes in plan mm; `px` ≈ one screen pixel in mm. */
export function roomLabel(r: { polygon: [number, number][]; name: string; id: string; number: number }, px: number): { x: number; y: number; size: number; text: string } | null {
  const xs = r.polygon.map(p => p[0]), ys = r.polygon.map(p => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const size = px * 13, charW = size * 0.6;
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const num = r.number ? String(r.number) : r.id;
  if (h < size * 1.4) return null;
  const name = r.name || r.id;
  if (name.length * charW <= w * 0.9) return { x, y, size, text: name };
  if (num.length * charW <= w * 0.9) return { x, y, size, text: num };
  return null;
}

export function Plan2D({ level, selection, highlight, locale, onSelect, pickPoint, onPoint, overlay, section }: {
  level: LevelInfo | null; selection: string[]; highlight?: string[]; locale: 'pl' | 'en';
  onSelect(urn: string | null): void;
  pickPoint?: boolean; onPoint?(p: Pt): void;
  overlay?: { path?: Pt[]; width?: number; rect?: [number, number, number, number] | null };
  section?: ClipBox | null;
}) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number]>([600, 600]);
  useEffect(() => {
    const el = host.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize([Math.max(1, el.clientWidth), Math.max(1, el.clientHeight)]));
    ro.observe(el); return () => ro.disconnect();
  }, [!!level]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!level) return <div className="me-plan me-plan--empty"><p className="hint">{t('Brak kondygnacji na wejściu.', 'No level on the input.')}</p></div>;
  const ext = levelExtent(level) ?? [0, 0, 10000, 8000];
  const pad = Math.max(ext[2] - ext[0], ext[3] - ext[1]) * 0.08 + 300;
  const vb = [ext[0] - pad, ext[1] - pad, ext[2] - ext[0] + 2 * pad, ext[3] - ext[1] + 2 * pad];
  const px = Math.max(vb[2] / size[0], vb[3] / size[1]);       // one screen pixel in mm (viewBox 'meet' scaling)
  const sel = new Set(selection), hl = new Set(highlight ?? []);
  const cls = (urn: string) => (sel.has(urn) ? ' is-sel' : hl.has(urn) ? ' is-hl' : '');
  const click = (urn: string) => (e: React.MouseEvent) => { if (pickPoint) return; e.stopPropagation(); onSelect(urn); };
  const key = (urn: string) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(urn); } };
  const toPlan = (e: React.MouseEvent<SVGSVGElement>): Pt => {
    const svg = e.currentTarget, m = svg.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [Math.round(p.x / 10) * 10, Math.round(p.y / 10) * 10];
  };
  return (
    <div className="me-plan" ref={host}>
      <svg viewBox={vb.join(' ')} preserveAspectRatio="xMidYMid meet" className={pickPoint ? 'is-picking' : undefined}
        aria-label={t(`Rzut: ${level.name}`, `Plan: ${level.name}`)} role="group"
        onClick={e => { if (pickPoint && onPoint) onPoint(toPlan(e)); else onSelect(null); }}>
        {level.rooms.map(r => (
          <g key={r.urn}>
            <polygon points={r.polygon.map(p => p.join(',')).join(' ')} className={`me-plan__room${cls(r.urn)}`}
              onClick={click(r.urn)} tabIndex={0} role="button" aria-label={`${r.id} ${r.name}`} onKeyDown={key(r.urn)} />
            {(() => { const l = roomLabel(r, px); return l && (
              <text x={l.x} y={l.y} fontSize={l.size} textAnchor="middle" dominantBaseline="central" className="me-plan__label">{l.text}</text>); })()}
          </g>))}
        {level.frozen.map(f => <polygon key={f.urn} points={f.footprint.map(p => p.join(',')).join(' ')} className="me-plan__frozen" />)}
        {level.walls.map(w => (
          <rect key={w.urn} x={w.rect[0]} y={w.rect[1]} width={w.rect[2] - w.rect[0]} height={w.rect[3] - w.rect[1]}
            className={`me-plan__wall k-${w.kind}${cls(w.urn)}`} onClick={click(w.urn)}
            tabIndex={0} role="button" aria-label={t(`Ściana ${w.id}`, `Wall ${w.id}`)} onKeyDown={key(w.urn)} />))}
        {level.openings.map(o => (
          <rect key={o.urn} x={o.rect[0]} y={o.rect[1]} width={o.rect[2] - o.rect[0]} height={o.rect[3] - o.rect[1]}
            className={`me-plan__opening t-${o.type}${cls(o.urn)}`} onClick={click(o.urn)}
            tabIndex={0} role="button" aria-label={t(`Otwór ${o.id}`, `Opening ${o.id}`)} onKeyDown={key(o.urn)} />))}
        {section && [section.min[0], section.min[1], section.max[0], section.max[1]].every(Number.isFinite) && (
          <rect x={section.min[0] * 1000} y={section.min[1] * 1000} width={(section.max[0] - section.min[0]) * 1000} height={(section.max[1] - section.min[1]) * 1000}
            className="me-plan__section" strokeWidth={px * 1.5} />)}
        {overlay?.rect && <rect x={overlay.rect[0]} y={overlay.rect[1]} width={overlay.rect[2] - overlay.rect[0]} height={overlay.rect[3] - overlay.rect[1]} className="me-plan__ghost" strokeWidth={px * 2} />}
        {overlay?.path && overlay.path.length > 1 && (
          <g className="me-plan__stair">
            <polyline points={overlay.path.map(p => p.join(',')).join(' ')} strokeWidth={overlay.width ?? px * 2} className="me-plan__stair-band" />
            <polyline points={overlay.path.map(p => p.join(',')).join(' ')} strokeWidth={px * 2} className="me-plan__stair-line" />
            <circle cx={overlay.path[0][0]} cy={overlay.path[0][1]} r={px * 5} />
          </g>)}
      </svg>
      <div className="me-plan__cap caps">{level.name}</div>
    </div>);
}
