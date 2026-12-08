// Compare view (E08-F02-S03): two options or versions of one component side by side. Each side draws the type's
// Drawing2D output (if any) with diff marks – green added, red removed, amber changed outline; every mark also has a
// pattern (hatch / dash) so it never relies on colour alone. Beside the views: measure deltas (areas, tiles, cost …
// from the type's MeasureDefs) and the change list per output. Sides: options (computed now) or saved versions.
import { useEffect, useMemo, useState } from 'react';
import type { LoadedComponent, PortName } from '../../core/model';
import type { ComponentTypePlugin, ResolvedInputs } from '../../sdk/plugin';
import { contracts } from '../../contracts/index';
import { readOptions } from '../../sdk/options';
import { Button, I, Skeleton } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { ext } from '../rt';
import { compareOutputs, formatCompare, markOf, optionOutputs, parseCompare, type CompareResult, type Side } from './compare';

interface DItem { id: string; kind: string; points: [number, number][]; text?: string; pick?: string; style?: { stroke?: string; fill?: string; width_mm?: number } }

export function CompareView({ plugin, lc, inputs, draftOutputs, param, onChange, onClose }: {
  plugin: ComponentTypePlugin; lc: LoadedComponent; inputs: ResolvedInputs; draftOutputs: Record<PortName, unknown>;
  param: string; onChange(param: string): void; onClose(): void;
}) {
  const { runtime, locale } = useShell();
  const rx = ext(runtime);
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const sides = parseCompare(param) ?? ['draft', 'draft'];
  const [versions, setVersions] = useState<{ id: string; message: string; at: string }[]>([]);
  const [loaded, setLoaded] = useState<Record<string, Record<PortName, unknown> | 'loading' | { error: string }>>({});
  useEffect(() => { void rx.historyOf?.({ component: lc.component.id, limit: 30 }).then(h => setVersions(h.map(x => ({ id: x.id, message: x.message, at: x.at })))).catch(() => {}); }, [lc.component.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const outputsOf = (side: Side): Record<PortName, unknown> | 'loading' | { error: string } => {
    if (side === 'draft') return draftOutputs;
    if (side.startsWith('opt:')) return optionOutputs(plugin, lc, inputs, side.slice(4));
    return loaded[side] ?? 'loading';
  };
  useEffect(() => {
    for (const side of sides) if (side.startsWith('v:') && !loaded[side] && rx.loadAt) {
      setLoaded(l => ({ ...l, [side]: 'loading' }));
      rx.loadAt(side.slice(2)).then(p => setLoaded(l => ({ ...l, [side]: p.result.outputs[lc.component.id] ?? {} })), e => setLoaded(l => ({ ...l, [side]: { error: (e as Error).message } })));
    }
  }, [param]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = outputsOf(sides[0]), b = outputsOf(sides[1]);
  const ready = a !== 'loading' && b !== 'loading' && !('error' in (a as object)) && !('error' in (b as object));
  const result = useMemo(() => (ready ? compareOutputs(plugin, contracts, a as Record<PortName, unknown>, b as Record<PortName, unknown>) : null), [ready, a, b, plugin]);
  const opts = readOptions(lc.parts).list;
  const choices = [
    { value: 'draft', label: t('Bieżący stan', 'Current state') },
    ...(opts.length > 1 ? opts.map(o => ({ value: `opt:${o.id}`, label: `${t('Wariant', 'Option')} ${o.id}${o.name !== o.id ? ` · ${o.name}` : ''}` })) : []),
    ...versions.map(v => ({ value: `v:${v.id}`, label: `${t('Wersja', 'Version')} ${v.message || v.id.slice(0, 7)} · ${v.at.slice(0, 10)}` })),
  ];
  const drawingPort = plugin.manifest.ports.outputs.find(o => o.contract.startsWith('Drawing2D@'))?.name;
  const fmt = (n: number | undefined, d = 2) => (n === undefined ? '—' : n.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: d }));

  const pickSide = (i: 0 | 1, v: string) => onChange(formatCompare(i === 0 ? v : sides[0], i === 1 ? v : sides[1]));
  return (
    <div className="sh-compare" role="region" aria-label={t('Porównanie', 'Compare')}>
      <div className="sh-compare__bar">
        {[0, 1].map(i => (
          <label key={i} className="sh-compare__side"><span className="ds-label">{i === 0 ? t('Przed (A)', 'Before (A)') : t('Po (B)', 'After (B)')}</span>
            <select value={sides[i]} onChange={e => pickSide(i as 0 | 1, e.target.value)}>
              {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              {!choices.some(c => c.value === sides[i]) && <option value={sides[i]}>{sides[i]}</option>}
            </select></label>
        ))}
        <Button size="sm" variant="ghost" icon={I.close} onClick={onClose}>{t('Zamknij porównanie', 'Close compare')}</Button>
      </div>
      <div className="sh-compare__body">
        <div className="sh-compare__views">
          {[a, b].map((o, i) => (
            <figure key={i} className="sh-compare__view" aria-label={i === 0 ? 'A' : 'B'}>
              <figcaption className="ds-caps">{choices.find(c => c.value === sides[i])?.label ?? sides[i]}</figcaption>
              {o === 'loading' ? <Skeleton rows={4} /> : 'error' in (o as object) ? <p className="sh-inline-err">{(o as { error: string }).error}</p>
                : drawingPort && (o as Record<string, unknown>)[drawingPort] ? <DrawingDiff drawing={(o as Record<string, unknown>)[drawingPort] as { items: DItem[] }} marks={result?.marks} side={i === 0 ? 'a' : 'b'} />
                  : <p className="ds-hint">{t('Ten typ nie ma rysunku – zobacz listę zmian.', 'This type has no drawing – see the change list.')}</p>}
            </figure>
          ))}
        </div>
        <aside className="sh-compare__side-panel" aria-label={t('Zmiany', 'Changes')}>
          <Legend locale={locale} />
          {result && result.measures.length > 0 && <>
            <h3 className="ds-caps">{t('Miary', 'Measures')}</h3>
            <table className="ds-table ds-table--dense"><thead><tr><th scope="col">{t('Miara', 'Measure')}</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Δ</th></tr></thead>
              <tbody>{result.measures.map(m => <tr key={m.id}><td>{m.label[locale]}{m.unit ? ` [${m.unit}]` : ''}</td><td className="ds-num">{fmt(m.a)}</td><td className="ds-num">{fmt(m.b)}</td>
                <td className="ds-num">{m.delta === undefined ? '—' : `${m.delta > 0 ? '+' : ''}${fmt(m.delta)}`}</td></tr>)}</tbody></table>
          </>}
          <h3 className="ds-caps">{t('Lista zmian', 'Change list')}</h3>
          {!result ? <Skeleton rows={3} /> : !result.ports.length ? <p className="ds-hint">{t('Bez różnic.', 'No differences.')}</p> : <ChangeList result={result} locale={locale} />}
        </aside>
      </div>
    </div>
  );
}

function ChangeList({ result, locale }: { result: CompareResult; locale: 'pl' | 'en' }) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const short = (k: string) => (k.includes('#') ? k.slice(k.lastIndexOf('#') + 1) : k);
  return (
    <ul className="sh-compare__list">
      {result.ports.map(p => (
        <li key={p.port}><strong>{p.port}</strong> <span className="ds-muted">({p.diff.summary})</span>
          <ul>
            {p.diff.added.slice(0, 50).map(k => <li key={'a' + k} className="is-added"><span aria-hidden="true">＋ </span>{t('dodano', 'added')} {short(k)}</li>)}
            {p.diff.removed.slice(0, 50).map(k => <li key={'r' + k} className="is-removed"><span aria-hidden="true">− </span>{t('usunięto', 'removed')} {short(k)}</li>)}
            {p.diff.changed.slice(0, 50).map(k => <li key={'c' + k} className="is-changed"><span aria-hidden="true">△ </span>{t('zmieniono', 'changed')} {short(k)}</li>)}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function Legend({ locale }: { locale: 'pl' | 'en' }) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  return (
    <div className="sh-compare__legend">
      <span><svg width="22" height="12" aria-hidden="true"><rect x="1" y="1" width="20" height="10" fill="url(#cmp-add)" stroke="#15803D" strokeWidth="2" /></svg> {t('dodane', 'added')}</span>
      <span><svg width="22" height="12" aria-hidden="true"><rect x="1" y="1" width="20" height="10" fill="url(#cmp-rem)" stroke="#B91C1C" strokeWidth="2" strokeDasharray="2 2" /></svg> {t('usunięte', 'removed')}</span>
      <span><svg width="22" height="12" aria-hidden="true"><rect x="1" y="1" width="20" height="10" fill="none" stroke="#B45309" strokeWidth="2" strokeDasharray="6 3" /></svg> {t('zmienione', 'changed')}</span>
    </div>
  );
}

const MARK = {
  added: { stroke: '#15803D', fill: 'url(#cmp-add)', dash: undefined },
  removed: { stroke: '#B91C1C', fill: 'url(#cmp-rem)', dash: '2 2' },
  changed: { stroke: '#B45309', fill: 'none', dash: '6 3' },
} as const;

function DrawingDiff({ drawing, marks, side }: { drawing: { items: DItem[] }; marks?: CompareResult['marks']; side: 'a' | 'b' }) {
  const items = drawing.items ?? [];
  const pts = items.flatMap(i => i.points);
  if (!pts.length) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), pad = Math.max(w, h) * 0.04;
  const sw = Math.max(w, h) / 400;
  return (
    <svg className="sh-compare__svg" viewBox={`${x0 - pad} ${-(y1 + pad)} ${w + 2 * pad} ${h + 2 * pad}`} role="img">
      <defs>
        <pattern id="cmp-add" patternUnits="userSpaceOnUse" width={sw * 8} height={sw * 8} patternTransform="rotate(45)"><rect width={sw * 3} height={sw * 8} fill="#15803D" opacity="0.35" /></pattern>
        <pattern id="cmp-rem" patternUnits="userSpaceOnUse" width={sw * 8} height={sw * 8} patternTransform="rotate(-45)"><rect width={sw * 3} height={sw * 8} fill="#B91C1C" opacity="0.35" /></pattern>
      </defs>
      <g transform="scale(1,-1)">
        {items.map(it => {
          const m = marks ? markOf(marks, it, side) : undefined;
          const st = m ? MARK[m] : undefined;
          const d = it.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ') + (it.kind === 'polygon' || it.kind === 'hatch' ? ' Z' : '');
          if (it.kind === 'text') return null;
          if (it.kind === 'circle' && it.points.length >= 2) {
            const r = Math.hypot(it.points[1][0] - it.points[0][0], it.points[1][1] - it.points[0][1]);
            return <circle key={it.id} cx={it.points[0][0]} cy={it.points[0][1]} r={r} fill={st?.fill ?? 'none'} stroke={st?.stroke ?? it.style?.stroke ?? '#334155'} strokeWidth={st ? 3 : 1} strokeDasharray={st?.dash} vectorEffect="non-scaling-stroke"><title>{it.pick ?? it.id}</title></circle>;
          }
          return <path key={it.id} d={d} fill={st?.fill ?? (it.kind === 'polygon' || it.kind === 'hatch' ? it.style?.fill ?? 'none' : 'none')} stroke={st?.stroke ?? it.style?.stroke ?? '#334155'}
            strokeWidth={st ? 3 : 1} strokeDasharray={st?.dash} vectorEffect="non-scaling-stroke"><title>{(it.pick ?? it.id) + (m ? ` · ${m}` : '')}</title></path>;
        })}
      </g>
    </svg>
  );
}
