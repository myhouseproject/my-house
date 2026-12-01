// Flow strip (E02-F02-S04): a read-only mini canvas above the components list, backed by the real connectors.
// 120 px by default, resizable (drag the bottom edge or ↑/↓ on it), collapsible; clicking a node filters the list
// to it and its neighbours (?flow=id); Expand opens the Connections tab.
import { useMemo, useState } from 'react';
import { FRESHNESS, I, IconButton, categoryToken } from '../../ds';
import { useShell } from '../context';
import { autoLayout, buildGraph } from '../canvas/graph';
import { R } from '../router';

export function FlowStrip({ selected, onSelect }: { selected?: string; onSelect(id: string | undefined): void }) {
  const { t, snap, registry, navigate, prefsState, prefs, locale } = useShell();
  const ws = snap.current!.workspace.id;
  const graph = useMemo(() => buildGraph(snap.current, snap.statuses, registry), [snap.current, snap.statuses, registry]);
  const layout = useMemo(() => autoLayout(graph), [graph]);
  const strip = prefsState.panes['__flow'] ?? { width: 120, open: true };
  const [h, setH] = useState(strip.width);
  if (!graph.nodes.length) return null;
  if (!strip.open) return <div className="sh-flow is-collapsed"><button type="button" className="sh-link" onClick={() => prefs.setPane('__flow', { open: true })}>{t('wsp.flowShow')}</button></div>;
  const neighbours = selected ? new Set([selected, ...graph.edges.filter(e => e.source.component === selected).map(e => e.target.component), ...graph.edges.filter(e => e.target.component === selected).map(e => e.source.component)]) : null;
  const pad = 8, k = Math.min(1, (h - 2 * pad) / Math.max(layout.height, 1));
  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = h;
    const move = (ev: PointerEvent) => setH(Math.max(80, Math.min(360, h0 + ev.clientY - y0)));
    const up = (ev: PointerEvent) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); prefs.setPane('__flow', { width: Math.max(80, Math.min(360, h0 + ev.clientY - y0)) }); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  return (
    <section className="sh-flow" aria-label={t('wsp.flow')} style={{ height: h }}>
      <div className="sh-flow__tools">
        <IconButton size="sm" icon={I.open} label={t('wsp.flowExpand')} onClick={() => navigate(R.connections(ws, selected))} />
        <IconButton size="sm" icon={I.chevronDown} label={t('wsp.flowCollapse')} onClick={() => prefs.setPane('__flow', { open: false })} />
      </div>
      <div className="sh-flow__scroll">
        <svg width={layout.width * k + 2 * pad} height={h - 4} role="group" aria-label={t('wsp.flow')}>
          <g transform={`translate(${pad},${pad}) scale(${k})`}>
            {graph.edges.map(e => {
              const a = layout.boxes[e.source.component], b = layout.boxes[e.target.component];
              if (!a || !b) return null;
              const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, mx = (x1 + x2) / 2;
              const dim = neighbours && !(neighbours.has(e.source.component) && neighbours.has(e.target.component));
              return <path key={e.id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke={e.state === 'broken' ? 'var(--danger-line)' : e.state === 'stale' ? 'var(--warning-line)' : 'var(--line-strong)'} strokeWidth={3 / k} strokeDasharray={e.state === 'stale' ? `${8 / k} ${6 / k}` : undefined} opacity={dim ? 0.25 : 1} />;
            })}
            {graph.nodes.map(n => {
              const b = layout.boxes[n.id];
              if (!b) return null;
              const cat = categoryToken(n.category);
              const on = selected === n.id, dim = neighbours && !neighbours.has(n.id);
              const f = n.freshness ? FRESHNESS[n.freshness] : undefined;
              return (
                <g key={n.id} transform={`translate(${b.x},${b.y})`} opacity={dim ? 0.3 : 1} className="sh-flow__node" role="button" tabIndex={0}
                  aria-pressed={on} aria-label={`${n.name}${f ? ` – ${f.label[locale]}` : ''}`}
                  onClick={() => onSelect(on ? undefined : n.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(on ? undefined : n.id); } }}>
                  <rect width={b.w} height={b.h} rx={10} fill="var(--surface)" stroke={on ? 'var(--accent)' : 'var(--line-strong)'} strokeWidth={(on ? 4 : 2) / k} />
                  <rect width={8} height={b.h} rx={4} fill={cat.color} />
                  <text x={20} y={b.h / 2 + 8} fontSize={22} fill="var(--ink)" fontWeight={600}>{n.name.length > 18 ? n.name.slice(0, 17) + '…' : n.name}</text>
                  {f && <text x={b.w - 14} y={b.h / 2 + 8} fontSize={22} textAnchor="end" fill={f.tone === 'danger' ? 'var(--danger-fg)' : f.tone === 'warning' ? 'var(--warning-fg)' : 'var(--ink-3)'}>{f.glyph}</text>}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <div className="sh-flow__resize" role="separator" aria-orientation="horizontal" aria-label={t('ed.resize')} aria-valuenow={h} aria-valuemin={80} aria-valuemax={360} tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const v = Math.max(80, Math.min(360, h + (e.key === 'ArrowDown' ? 20 : -20))); setH(v); prefs.setPane('__flow', { width: v }); } }} />
    </section>
  );
}
