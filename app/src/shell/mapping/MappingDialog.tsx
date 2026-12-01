// Mapping dialog Survey → Floor plan (E05-F04-S02, ux.md §4.7c). Mounted by the shell (agent F) over the canvas or an
// editor at `#/w/{ws}/k/{component}/{connector}`; see INTERFACE_REQUESTS.md "R1 – D". Reads the source Measurements
// and the plan's Geometry.Level from the runtime snapshot; Apply = ONE changeset: core.updateConnector (mapping,
// options) + floor plan commands whose claims are bound to the readings (sourceId 'bind:<survey>:measurements/<key>').
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ComponentId } from '../../core/model';
import type { ImpactReport, ProjectRuntime } from '../../core/runtime';
import type { TypeRegistry } from '../../sdk/types';
import { parseSpecs, type Confidence, type Envelope, type MappingRow, type MappingTarget, type PlanIndex, type Rule } from './match';
import type { PlanLevelLike } from './plan';
import { applyLabel, initialState, prepareMapping, type MappingState } from './prepare';
import './mapping.css';

export interface MappingDialogProps {
  runtime: ProjectRuntime;
  /** The consuming component (floor plan) that owns the connector. */
  target: ComponentId;
  connectorId: string;
  locale: 'pl' | 'en';
  onClose(): void;
  /** Optional: finds the Geometry.Level / Measurements ports by contract instead of by payload shape. */
  registry?: TypeRegistry;
  /** Called after a successful Apply with the changeset id. */
  onApplied?(changesetId: string): void;
}

type Filter = 'all' | 'check' | 'unmatched' | 'over';
const fmt = (v: number | undefined, locale: 'pl' | 'en') => (v === undefined ? '—' : v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 1 }));
const signed = (v: number, locale: 'pl' | 'en') => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), locale);
const CONF: Record<Confidence, { pl: string; en: string }> = {
  manual: { pl: 'ręcznie', en: 'manual' }, high: { pl: 'pewne', en: 'high' }, check: { pl: 'sprawdź', en: 'check' }, none: { pl: 'brak', en: 'none' }, 'n/a': { pl: 'kontrola', en: 'check only' },
};
const STATUS: Record<string, { pl: string; en: string }> = {
  measured: { pl: 'pomiar', en: 'measured' }, to_verify: { pl: 'do weryfikacji', en: 'to verify' }, assumed: { pl: 'założenie', en: 'assumed' }, project: { pl: 'projekt', en: 'design' }, ordered: { pl: 'zamówione', en: 'ordered' }, derived: { pl: 'wyliczone', en: 'derived' },
};

export function MappingDialog({ runtime, target, connectorId, locale, onClose, registry, onApplied }: MappingDialogProps) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const snap = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
  const connector0 = snap.current?.components[target]?.component.connectors.find(k => k.id === connectorId);
  const [st, setSt] = useState<MappingState>(() => initialState(connector0));
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [showPlan, setShowPlan] = useState(false);
  const [impact, setImpact] = useState<ImpactReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prep = useMemo(() => prepareMapping(snap, target, connectorId, st, registry), [snap, target, connectorId, st, registry]);
  const { plan, source, connector, sourceId, idx, level, rows, accepted, build } = prep;
  const tolerance = st.tolerance_mm, rule = st.rule, policy = st.policy;
  const patch = (p: Partial<MappingState>) => setSt(x => ({ ...x, ...p }));

  useEffect(() => {
    if (!build?.commands.length) { setImpact(null); return; }
    let live = true;
    const h = setTimeout(() => { runtime.impact(build.commands).then(r => { if (live) setImpact(r); }, () => { if (live) setImpact(null); }); }, 250);
    return () => { live = false; clearTimeout(h); };
  }, [build, runtime]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (picking) setPicking(null); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking, onClose]);

  const setTarget = (key: string, spec: string) => setSt(x => ({ ...x, overrides: { ...x.overrides, [key]: spec }, toggles: { ...x.toggles, [key]: spec !== '-' && spec !== '' } }));
  const apply = () => {
    if (!build) return;
    setError(null);
    try {
      const id = runtime.transact(applyLabel(prep, locale), build.all);
      if (!build.refreshed) { try { runtime.refresh(target, connectorId); } catch { /* review policy: refresh is optional */ } }
      onApplied?.(id);
      onClose();
    } catch (e) { setError((e as Error).message); }
  };

  const title = `${t('Mapowanie', 'Mapping')} · ${source?.component.name ?? sourceId ?? '?'} → ${plan?.component.name ?? target}`;
  if (!plan || !connector) return <Shell title={title} onClose={onClose} locale={locale}><p className="map-empty">{t('Nie znaleziono połączenia.', 'Connection not found.')}</p></Shell>;
  if (!idx || !level) return <Shell title={title} onClose={onClose} locale={locale}><p className="map-empty">{prep.problem === 'no-measurements' ? t('Pomiary źródła nie są jeszcze policzone.', 'The source measurements are not computed yet.') : t('Rzut nie ma jeszcze geometrii.', 'The plan has no geometry yet.')}</p></Shell>;

  const shown = rows.filter(r => filter === 'all' || (filter === 'check' && (r.confidence === 'check' || r.confidence === 'none')) || (filter === 'unmatched' && !r.targets.length && r.confidence !== 'n/a' && !r.ignored) || (filter === 'over' && r.over));
  const counts = { matched: rows.filter(r => r.targets.length).length, unmatched: rows.filter(r => !r.targets.length && r.confidence !== 'n/a' && !r.ignored).length };
  const targets = [...idx.targets.values()];
  const sel = rows.find(r => r.key === (picking ?? selected));

  return (
    <Shell title={title} onClose={onClose} locale={locale}>
      <div className="map-controls">
        <fieldset className="map-seg"><legend>{t('Tryb', 'Mode')}</legend>
          {(['live', 'review'] as const).map(p => <label key={p}><input type="radio" name="policy" checked={policy === p} onChange={() => patch({ policy: p })} />{p === 'live' ? t('Na żywo', 'Live') : t('Do przeglądu', 'Review')}</label>)}
          {connector.policy === 'pinned' && <span className="map-note">{t('Przypięte', 'Pinned')}</span>}
        </fieldset>
        <label className="map-tol">{t('Tolerancja', 'Tolerance')} <input type="number" inputMode="decimal" min={0} step={1} value={tolerance} onChange={e => patch({ tolerance_mm: Math.max(0, Number(e.target.value) || 0) })} aria-label={t('Tolerancja w mm', 'Tolerance in mm')} /> mm</label>
        <button className="map-btn" onClick={() => patch({ ignoreSaved: true, overrides: {}, toggles: {} })}>{t('Dopasuj automatycznie', 'Auto-match')}</button>
        <button className="map-btn" aria-pressed={showPlan} onClick={() => setShowPlan(!showPlan)}>{showPlan ? t('Ukryj rzut', 'Hide plan') : t('Pokaż rzut', 'Show plan')}</button>
      </div>
      <p className="map-summary" role="status">{t(`Dopasowano ${counts.matched} z ${rows.length}, ${counts.unmatched} bez celu`, `${counts.matched} of ${rows.length} matched, ${counts.unmatched} unmatched`)}</p>
      <div className="map-filters" role="group" aria-label={t('Filtr', 'Filter')}>
        {(['all', 'check', 'over', 'unmatched'] as Filter[]).map(f => <button key={f} className={'map-chip' + (filter === f ? ' on' : '')} aria-pressed={filter === f} onClick={() => setFilter(f)}>
          {{ all: t('Wszystkie', 'All'), check: t('Do sprawdzenia', 'To check'), over: t('Poza tolerancją', 'Beyond tolerance'), unmatched: t('Bez celu', 'Unmatched') }[f]}</button>)}
      </div>
      {(showPlan || picking) && level && (
        <MiniPlan level={level} idx={idx} highlight={sel?.targets ?? []} picking={!!picking} locale={locale}
          onPick={spec => { if (picking) { setTarget(picking, spec); setSelected(picking); setPicking(null); } }} />)}
      {picking && <p className="map-pickhint" role="status">{t('Stuknij ścianę, otwór albo bok pomieszczenia na rzucie. Esc – anuluj.', 'Tap a wall, an opening or a room side in the plan. Esc – cancel.')} <button className="map-link" onClick={() => setPicking(null)}>{t('Anuluj', 'Cancel')}</button></p>}
      <div className="map-table" role="table" aria-label={t('Odczyty i cele w rzucie', 'Readings and plan targets')}>
        <div className="map-tr map-th" role="row">
          <span role="columnheader">{t('Zastosuj', 'Apply')}</span><span role="columnheader">{t('Źródło', 'Source')}</span><span role="columnheader">{t('Wartość', 'Value')}</span>
          <span role="columnheader">{t('Cel w rzucie', 'Target')}</span><span role="columnheader">{t('Obecnie', 'Current')}</span><span role="columnheader">Δ</span>
        </div>
        {shown.map(r => {
          const on = accepted.has(r.key);
          const spec = r.ignored ? '-' : r.targets.map(x => x.spec).join(',');
          return (
            <div key={r.key} role="row" className={'map-tr' + (r.over ? ' over' : '') + (selected === r.key ? ' sel' : '')} onClick={() => setSelected(r.key)}>
              <span role="cell"><input type="checkbox" checked={on} disabled={!r.targets.length || r.ignored} onChange={e => setSt(x => ({ ...x, toggles: { ...x.toggles, [r.key]: e.target.checked } }))} aria-label={t(`Zastosuj ${r.reading.label}`, `Apply ${r.reading.label}`)} /></span>
              <span role="cell" className="map-src"><b>{r.reading.label}</b><small>{r.key}{r.reading.expression ? ` · „${r.reading.expression}”` : ''}</small></span>
              <span role="cell" className="num">{fmt(r.reading.value_mm, locale)} mm<small className={'map-st ' + r.reading.status}>● {STATUS[r.reading.status]?.[locale] ?? r.reading.status}</small></span>
              <span role="cell" className="map-target">
                <select value={spec} onChange={e => setTarget(r.key, e.target.value)} aria-label={t(`Cel dla ${r.reading.label}`, `Target for ${r.reading.label}`)}>
                  <option value="">{r.confidence === 'n/a' ? t('— kontrola, bez celu —', '— check only —') : t('— wybierz cel —', '— pick a target —')}</option>
                  <option value="-">{t('Pomiń (nie mapuj)', 'Ignore (do not map)')}</option>
                  {spec && spec !== '-' && !idx.targets.has(spec) && <option value={spec}>{r.targets.map(x => x.label[locale]).join(' + ') || spec}</option>}
                  {groupTargets(targets, r, locale)}
                </select>
                <span className="map-row-acts">
                  <span className={'map-conf ' + r.confidence} title={r.why?.[locale]}>{CONF[r.confidence][locale]}</span>
                  <button className="map-link" onClick={e => { e.stopPropagation(); setPicking(r.key); setShowPlan(true); }}>{t('Wskaż na rzucie', 'Pick in plan')}</button>
                </span>
              </span>
              <span role="cell" className="num">{r.current !== undefined ? `${fmt(r.current, locale)} mm` : '—'}</span>
              <span role="cell" className={'num map-delta' + (r.over ? ' over' : '')}>{r.delta !== undefined ? signed(r.delta, locale) : ''}</span>
            </div>);
        })}
      </div>
      <fieldset className="map-rule"><legend>{t('Gdy pomiar i rzut się różnią', 'When source and plan disagree')}</legend>
        {(['source', 'ask', 'keep'] as Rule[]).map(x => <label key={x}><input type="radio" name="rule" checked={rule === x} onChange={() => patch({ rule: x, toggles: {} })} />
          {{ source: t('Pomiar wygrywa', 'Source wins'), ask: t('Pytaj przy każdym (zaznacz ręcznie)', 'Ask each time (tick by hand)'), keep: t('Zostaw rzut, oznacz konflikt', 'Keep plan, flag conflict') }[x]}</label>)}
      </fieldset>
      {build && build.gaps.length > 0 && (
        <div className="map-gaps" role="note">
          ⚠ {t(`Ściany ${build.gaps.map(g => `${g.wall} (${g.side > 0 ? '+' : '−'})`).join(', ')} nie mają warstwy wykończenia – wymiar „na gotowo” trafiłby na rdzeń.`,
            `Walls ${build.gaps.map(g => `${g.wall} (${g.side > 0 ? '+' : '−'})`).join(', ')} have no finish layer – a finished reading would land on the core.`)}
          <label><input type="checkbox" checked={!!st.plaster_mm} onChange={e => patch({ plaster_mm: e.target.checked ? 15 : 0 })} />
            {t('Przyjmij tynk', 'Assume plaster')} <input type="number" min={1} max={60} value={st.plaster_mm || 15} disabled={!st.plaster_mm} onChange={e => patch({ plaster_mm: Math.max(1, Number(e.target.value) || 15) })} aria-label={t('Grubość tynku w mm', 'Plaster thickness in mm')} /> mm ({t('założenie', 'assumed')})</label>
        </div>)}
      <Preview build={build} impact={impact} locale={locale} />
      {build?.skipped.length ? <ul className="map-skipped">{build.skipped.map(s => <li key={s.key}>{s.key}: {s.reason[locale]}</li>)}</ul> : null}
      {error && <p className="map-error" role="alert">{error}</p>}
      <footer className="map-foot">
        <button className="map-btn" onClick={onClose}>{t('Anuluj', 'Cancel')}</button>
        <button className="map-btn primary" onClick={apply} disabled={!build}>{t(`Zastosuj mapowanie (${build?.commands.length ?? 0})`, `Apply mapping (${build?.commands.length ?? 0})`)}</button>
      </footer>
    </Shell>);
}

function groupTargets(targets: MappingTarget[], row: MappingRow, locale: 'pl' | 'en') {
  const room = row.reading.room ?? row.targets[0]?.room;
  const order = (x: MappingTarget) => (room && x.room === room ? 0 : x.room ? 1 : 2);
  const groups: [string, MappingTarget[]][] = [];
  const name = (k: MappingTarget['kind']) => ({ side: locale === 'pl' ? 'Boki pomieszczeń' : 'Room sides', height: locale === 'pl' ? 'Wysokości' : 'Heights', thickness: locale === 'pl' ? 'Grubości ścian' : 'Wall thickness', width: locale === 'pl' ? 'Otwory' : 'Openings', sill: locale === 'pl' ? 'Otwory' : 'Openings', head: locale === 'pl' ? 'Otwory' : 'Openings', offset: locale === 'pl' ? 'Otwory od narożnika' : 'Openings from corner' }[k]);
  for (const x of [...targets].sort((a, b) => order(a) - order(b))) {
    const g = name(x.kind), e = groups.find(([n]) => n === g);
    if (e) e[1].push(x); else groups.push([g, [x]]);
  }
  return groups.map(([g, xs]) => <optgroup key={g} label={g}>{xs.map(x => <option key={x.spec} value={x.spec}>{x.label[locale]}{x.current !== undefined ? ` (${fmt(x.current, locale)})` : ''}</option>)}</optgroup>);
}

function Preview({ build, impact, locale }: { build: { commands: Envelope[]; changes: { walls: Set<string>; openings: Set<string>; rooms: Set<string>; dimensions: number }; conflicts: string[] } | null; impact: ImpactReport | null; locale: 'pl' | 'en' }) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  if (!build) return null;
  const c = build.changes;
  const parts = [
    c.walls.size && t(`${c.walls.size} ścian`, `${c.walls.size} walls`), c.openings.size && t(`${c.openings.size} otworów`, `${c.openings.size} openings`),
    c.rooms.size && t(`${c.rooms.size} pomieszczeń`, `${c.rooms.size} rooms`), c.dimensions && t(`${c.dimensions} wymiarów wiodących`, `${c.dimensions} driving dimensions`),
  ].filter(Boolean);
  const affected = impact?.items.filter(i => i.change !== 'unchanged') ?? [];
  return (
    <div className="map-preview" role="status">
      <b>{t('Podgląd', 'Preview')}:</b> {build.commands.length ? `${t('zmieni się', 'changes')} ${parts.join(', ')}` : t('brak zmian w rzucie', 'no plan changes')}
      {affected.length > 0 && <>; {t('wpływ na', 'affects')} {affected.length} {t('składników', 'components')}: {affected.slice(0, 4).map(i => `${i.component}${i.summary ? ` (${i.summary})` : ''}`).join(', ')}{affected.length > 4 ? '…' : ''}</>}
      {build.conflicts.length > 0 && <div className="map-conflicts">{t(`Konflikty oznaczone bez zmiany rzutu: ${build.conflicts.join(', ')}`, `Conflicts flagged without changing the plan: ${build.conflicts.join(', ')}`)}</div>}
    </div>);
}

/** Plan thumbnail: rooms, walls, openings; tap to pick a target (room side → length, wall → thickness, opening → width). */
function MiniPlan({ level, idx, highlight, picking, locale, onPick }: { level: PlanLevelLike; idx: PlanIndex; highlight: MappingTarget[]; picking: boolean; locale: 'pl' | 'en'; onPick(spec: string): void }) {
  const pts = [...level.walls.flatMap(w => (w.rect ? [[w.rect[0], w.rect[1]], [w.rect[2], w.rect[3]]] : w.footprint ?? [])), ...level.rooms.flatMap(r => r.polygon)] as [number, number][];
  if (!pts.length) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minx = Math.min(...xs), miny = Math.min(...ys), w = Math.max(...xs) - minx || 1, h = Math.max(...ys) - miny || 1, pad = Math.max(w, h) * 0.04;
  const hl = new Set(highlight.map(x => x.element));
  const fs = Math.max(w, h) / 36;
  const keyAct = (spec: string) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(spec); } };
  const props = (spec: string, label: string) => (picking ? { role: 'button', tabIndex: 0, 'aria-label': label, onClick: () => onPick(spec), onKeyDown: keyAct(spec) } : {});
  const idOf = (x: { id?: string; urn: string }) => x.id ?? x.urn.slice(x.urn.indexOf('#') + 1);
  return (
    <svg className={'map-plan' + (picking ? ' picking' : '')} viewBox={`${minx - pad} ${miny - pad} ${w + 2 * pad} ${h + 2 * pad}`} role="group" aria-label={locale === 'pl' ? 'Rzut – wybór celu' : 'Plan – pick a target'}>
      {level.rooms.map(r => <polygon key={r.urn} points={r.polygon.map(p => p.join(',')).join(' ')} className={'mp-room' + (hl.has(idOf(r)) ? ' hl' : '')} />)}
      {level.walls.map(wl => { const q = wl.rect; if (!q) return null; const id = idOf(wl); return <rect key={wl.urn} x={q[0]} y={q[1]} width={q[2] - q[0]} height={q[3] - q[1]} className={'mp-wall' + (hl.has(id) || (wl.group && hl.has(wl.group)) ? ' hl' : '')} {...props(`thickness:${id}`, `${id}`)} />; })}
      {level.openings.map(o => { const q = o.rect; if (!q) return null; const id = idOf(o); return <rect key={o.urn} x={q[0]} y={q[1]} width={q[2] - q[0]} height={q[3] - q[1]} className={'mp-open' + (hl.has(id) ? ' hl' : '')} {...props(`width:${id}`, `${id}`)} />; })}
      {idx.rooms.flatMap(r => r.sides.map(s => (
        <g key={s.element} className={'mp-side' + (hl.has(s.element) ? ' hl' : '')} {...props(`side:${s.element}`, `${s.element}`)}>
          <line x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} className="hit" />
          <line x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} className="vis" />
          <text x={(s.a[0] + s.b[0]) / 2} y={(s.a[1] + s.b[1]) / 2} className="mp-lbl" style={{ fontSize: fs }}>{s.name}</text>
        </g>)))}
      {idx.rooms.map(r => { const c = r.polygon.reduce((a, p) => [a[0] + p[0] / r.polygon.length, a[1] + p[1] / r.polygon.length], [0, 0]); return <text key={r.id} x={c[0]} y={c[1]} className="mp-room-lbl" style={{ fontSize: fs * 1.3 }}>{r.id}</text>; })}
    </svg>);
}

function Shell({ title, onClose, locale, children }: { title: string; onClose(): void; locale: 'pl' | 'en'; children: React.ReactNode }) {
  return (
    <div className="map-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="map-sheet" role="dialog" aria-modal="true" aria-labelledby="map-title">
        <header className="map-head"><h2 id="map-title">{title}</h2><button className="map-x" onClick={onClose} aria-label={locale === 'pl' ? 'Zamknij' : 'Close'}>✕</button></header>
        <div className="map-body">{children}</div>
      </section>
    </div>);
}

export { parseSpecs };
export default MappingDialog;
