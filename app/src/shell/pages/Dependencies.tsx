// Project › Dependencies (Lineage.dc.html, spec §3.3): "What is made from what" with a Diagram | Table switch.
// Diagram: four columns Sources → Base drawings → Made automatically → Results (pages/projectModel.ts depsColumns over
// canvas/graph.ts); Table: Part / Uses / Affects / State. Selecting a part highlights its chain and shows the last change
// and what it did to each dependent part (runtime lastImpact), with "Review …" and "Undo this change everywhere".
// "Uses" opens the source picker of the Inputs & outputs panel (shell/editor/IOPanel, imported unchanged); free
// wiring stays available as "Edit connections" (the connections canvas, shell/canvas).
import { stepChangeset } from '../undoBind';
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { ComponentId } from '../../core/model';
import { Button, Dialog, EmptyState, I, Skeleton, cx } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { TypeIcon } from '../common';
import { R } from '../router';
import { ext } from '../rt';
import { buildGraph, wirePath } from '../canvas/graph';
import { IOPanel } from '../editor/IOPanel';
import { fmtDateTime } from '../format';
import type { LastImpact } from '../../runtime/runtime';
import { chainOf, changesetKey, depsColumns, depsRows, impactEffects, impactMatches, type DepsRow } from './projectModel';
import { PartStatePill, partStateText, useKindLabel, type ProjectSummary } from './project';
import { RP, type DepsView } from './routes';
import type { StringKey } from '../i18n';

const ConnectionsCanvas = lazy(() => import('../canvas/Canvas').then(m => ({ default: m.ConnectionsCanvas })));

export function DependenciesTab({ summary, view, sel, mode, canvas }: { summary: ProjectSummary; view?: DepsView; sel?: ComponentId; mode?: 'lineage' | 'wire'; canvas?: string }) {
  const { t, snap, registry, navigate, prefsState, prefs } = useShell();
  const ws = summary.state.workspace.id;
  const graph = useMemo(() => {
    const g = buildGraph(snap.current, snap.statuses, registry);
    return { nodes: g.nodes.filter(n => !n.external), edges: g.edges };
  }, [snap.current, snap.statuses, registry]);
  // Pro remembers Table (spec §5): the last choice is kept per user
  const remembered = (prefsState.panes['__deps']?.width ?? 0) === 1 ? 'table' : 'diagram';
  const v: DepsView = view ?? remembered;
  const setView = (nv: DepsView) => {
    if (nv !== 'edit') prefs.setPane('__deps', { width: nv === 'table' ? 1 : 0 });
    navigate(RP.deps(ws, { view: nv === 'diagram' ? undefined : nv, sel }) as never, { replace: true });
  };
  const select = (id: ComponentId | undefined) => navigate(RP.deps(ws, { view, sel: id }) as never, { replace: true });
  const lc = useLastChange();

  if (v === 'edit') {
    return (
      <section className="pj-deps" aria-labelledby="h-deps">
        <div className="pj-deps__head">
          <div className="ds-grow"><h2 id="h-deps" className="pj-h2">{t('deps.edit')}</h2><p className="pj-lead">{t('deps.editLead')}</p></div>
          <Button icon={I.chevronLeft} data-testid="deps-back" onClick={() => setView('diagram')}>{t('deps.backToDiagram')}</Button>
        </div>
        <div className="pj-deps__edit">
          <Suspense fallback={<Skeleton rows={5} height={60} />}><ConnectionsCanvas focus={sel} mode={mode ?? 'wire'} canvas={canvas} /></Suspense>
        </div>
      </section>
    );
  }
  return (
    <section className="pj-deps" aria-labelledby="h-deps">
      <div className="pj-deps__head">
        <div className="ds-grow"><h2 id="h-deps" className="pj-h2">{t('deps.title')}</h2><p className="pj-lead">{t('deps.lead')}</p></div>
        <div className="ds-row pj-deps__tools">
          <div role="group" aria-label={t('deps.show')} className="pj-seg">
            <button type="button" aria-pressed={v === 'diagram'} data-testid="deps-view-diagram" onClick={() => setView('diagram')}>{t('deps.diagram')}</button>
            <button type="button" aria-pressed={v === 'table'} data-testid="deps-view-table" onClick={() => setView('table')}>{t('deps.table')}</button>
          </div>
          <Button size="sm" icon={I.connections} data-testid="deps-edit" onClick={() => setView('edit')}>{t('deps.edit')}</Button>
        </div>
      </div>
      {graph.nodes.length > 0 && (lc.li || lc.undone) && <LastChangeBar lc={lc} />}
      {!graph.nodes.length ? <EmptyState text={t('deps.empty')} primary={<Button variant="primary" icon={I.create} onClick={() => navigate(R.ws(ws))}>{t('proj.back')}</Button>} /> : (
        <div className="pj-deps__body">
          <div className="pj-deps__main">
            {v === 'diagram' ? <Diagram summary={summary} graph={graph} sel={sel} onSelect={select} /> : <DepsTable summary={summary} rows={depsRows(graph)} sel={sel} onSelect={select} />}
          </div>
          <SelectionPanel summary={summary} graph={graph} sel={sel} lc={lc} />
        </div>
      )}
    </section>
  );
}

type G = ReturnType<typeof buildGraph>;

function Diagram({ summary, graph, sel, onSelect }: { summary: ProjectSummary; graph: G; sel?: ComponentId; onSelect(id: ComponentId | undefined): void }) {
  const { t } = useShell();
  const kind = useKindLabel();
  const cols = useMemo(() => depsColumns(graph), [graph]);
  const rows = useMemo(() => new Map(depsRows(graph).map(r => [r.id, r])), [graph]);
  const chain = sel && graph.nodes.some(n => n.id === sel) ? chainOf(graph, sel) : null;
  const box = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<{ id: string; d: string; on: boolean }[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // lines are drawn between the measured cards (the grid reflows with the window; one column on narrow screens)
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => {
      const base = el.getBoundingClientRect();
      const rect = (id: string) => el.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.getBoundingClientRect();
      const out: { id: string; d: string; on: boolean }[] = [];
      const stacked = getComputedStyle(el).getPropertyValue('--pj-stacked').trim() === '1';
      if (!stacked) for (const e of graph.edges) {
        if (e.state === 'broken') continue;
        const a = rect(e.source.component), b = rect(e.target.component);
        if (!a || !b || a.right > b.left) continue;
        out.push({ id: e.id, on: !!chain && chain.has(e.source.component) && chain.has(e.target.component),
          d: wirePath({ x: a.right - base.left, y: a.top + a.height / 2 - base.top }, { x: b.left - base.left - 4, y: b.top + b.height / 2 - base.top }) });
      }
      setLines(out); setSize({ w: el.scrollWidth, h: el.scrollHeight });
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [graph, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  // arrows: up/down inside a column, left/right to the nearest card of the neighbouring column
  const onKey = (e: ReactKeyboardEvent, c: number, i: number) => {
    let target: { c: number; i: number } | null = null;
    if (e.key === 'ArrowDown') target = { c, i: Math.min(cols[c].length - 1, i + 1) };
    else if (e.key === 'ArrowUp') target = { c, i: Math.max(0, i - 1) };
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const step = e.key === 'ArrowRight' ? 1 : -1;
      for (let k = c + step; k >= 0 && k < 4; k += step) if (cols[k].length) { target = { c: k, i: Math.min(i, cols[k].length - 1) }; break; }
    } else if (e.key === 'Escape') { onSelect(undefined); return; }
    if (!target) return;
    e.preventDefault();
    box.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(cols[target.c][target.i].id)}"]`)?.focus();
  };
  const names = (xs: string[]) => xs.join(', ') || t('deps.nothing');
  return (
    <div className="pj-diagram" ref={box} data-testid="deps-diagram">
      <svg className="pj-diagram__lines" width={size.w} height={size.h} aria-hidden="true">
        <defs><marker id="pj-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor" /></marker></defs>
        {lines.map(l => <path key={l.id} d={l.d} className={cx('pj-diagram__line', l.on && 'is-on', chain && !l.on && 'is-dim')} markerEnd="url(#pj-arrow)" />)}
      </svg>
      {cols.map((col, c) => (
        <div key={c} className={cx("pj-diagram__col", !col.length && "is-empty")} role="group" aria-labelledby={`pj-col-${c}`}>
          <h3 id={`pj-col-${c}`} className="pj-diagram__colhead">{t(`deps.col.${c}` as StringKey)}</h3>
          {col.map((n, i) => {
            const r = rows.get(n.id)!;
            const st = summary.partStates[n.id];
            const label = t('deps.cardLabel', { name: n.name, kind: kind(n.typeId), state: st ? partStateText(t, st) : '', uses: names(r.uses), affects: names(r.affects) });
            return (
              <button key={n.id} type="button" data-node={n.id} tabIndex={0} aria-pressed={sel === n.id} aria-label={label}
                className={cx('pj-card', sel === n.id && 'is-selected', chain && !chain.has(n.id) && 'is-dim', chain && chain.has(n.id) && sel !== n.id && 'is-chain')}
                onClick={() => onSelect(sel === n.id ? undefined : n.id)} onKeyDown={e => onKey(e, c, i)}>
                <span className="pj-card__name"><TypeIcon typeId={n.typeId} size={16} /> {n.name}</span>
                <PartStatePill state={st} />
              </button>
            );
          })}
        </div>
      ))}
      <p className="ds-sr" role="status">{chain && sel ? t('deps.selected', { name: summary.state.components[sel]?.component.name ?? sel, list: [...chain].filter(x => x !== sel).map(x => summary.state.components[x]?.component.name ?? x).join(', ') || t('deps.nothing') }) : ''}</p>
    </div>
  );
}

function DepsTable({ summary, rows, sel, onSelect }: { summary: ProjectSummary; rows: DepsRow[]; sel?: ComponentId; onSelect(id: ComponentId): void }) {
  const { t } = useShell();
  const [uses, setUses] = useState<DepsRow | null>(null);
  return (
    <div className="pj-tablewrap">
      <table className="pj-table" data-testid="deps-table">
        <caption className="ds-sr">{t('deps.caption')}</caption>
        <thead><tr><th scope="col">{t('deps.part')}</th><th scope="col">{t('deps.uses')}</th><th scope="col">{t('deps.affects')}</th><th scope="col">{t('deps.state')}</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} className={cx(sel === r.id && 'is-selected')}>
              <th scope="row"><button type="button" className="pj-linkbtn" aria-pressed={sel === r.id} data-row={r.id} onClick={() => onSelect(r.id)}>{r.name}</button></th>
              <td>
                <button type="button" className="pj-usesbtn" aria-label={t('deps.changeUses', { name: r.name })} data-testid={`deps-uses-${r.id}`} onClick={() => setUses(r)}>
                  {r.uses.join(', ') || t('deps.nothing')} <span aria-hidden="true">▾</span>
                </button>
              </td>
              <td>{r.affects.join(', ') || t('deps.nothing')}</td>
              <td><PartStatePill state={summary.partStates[r.id]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog open={!!uses} onClose={() => setUses(null)} title={uses ? t('deps.usesTitle', { name: uses.name }) : ''} closeLabel={t("c.close")} width={720}>
        {uses && <IOPanel id={uses.id} />}
      </Dialog>
    </div>
  );
}

/** The last change of the project (the top of the undo stack) and what it did: one fetch shared by the bar above the
 *  diagram (with "Undo this change everywhere", early in the tab order) and the panel of the selected part. */
interface LastChangeState {
  li: LastImpact | null;
  loading: boolean;
  /** Set right after "Undo this change everywhere" until the next change: the bar reports it, the panel stops
   *  showing effects (they would describe an earlier change). */
  undone: { label: string; key: string; id: string } | null;
  undo(): void;
  redo(): void;
}
function useLastChange(): LastChangeState {
  const { snap, runtime, t } = useShell();
  const rx = ext(runtime);
  const top = snap.undo.at(-1);
  const [impact, setImpact] = useState<LastImpact | null | 'loading'>(null);
  const [undone, setUndone] = useState<{ label: string; key: string; id: string } | null>(null);
  // re-computed for every new changeset AND when commands merge into the top one (key = id + command count)
  const topKey = changesetKey(top);
  useEffect(() => {
    if (!top || !rx.lastImpact) { setImpact(null); return; }
    let live = true; setImpact('loading');
    rx.lastImpact().then(li => { if (live) setImpact(li); }, () => { if (live) setImpact(null); });
    return () => { live = false; };
  }, [topKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // any other change of the undo stack ends the "undone" report
  useEffect(() => { if (undone && undone.key !== topKey) setUndone(null); }, [topKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // shown only while it describes exactly what Undo would revert (the current top of the undo stack)
  const li = impact !== 'loading' && impactMatches(impact, top) ? impact : null;
  return {
    li: undone ? null : li, loading: impact === 'loading', undone,
    undo: () => {
      if (!li) return;
      // per-part undo rules (runtime/partUndo.ts): exactly this change, everywhere it touched
      if (!stepChangeset(runtime, t, 'undo', li.changeset.id)) return;   // refused → status message (issueOf)
      setUndone({ label: li.changeset.label, key: changesetKey(runtime.getSnapshot().undo.at(-1)), id: li.changeset.id });
    },
    // redo exactly the change undone here (same rules; a refusal → status message)
    redo: () => { if (undone && stepChangeset(runtime, t, 'redo', undone.id)) setUndone(null); },
  };
}

/** Above the diagram: the last change with "Undo this change everywhere"; after Undo, the result (polite live
 *  region) with Redo – focus moves to the result, never to the page body. */
function LastChangeBar({ lc }: { lc: LastChangeState }) {
  const { t, locale } = useShell();
  const msg = useRef<HTMLParagraphElement>(null);
  const focusAfter = useRef(false);
  useEffect(() => { if (focusAfter.current && lc.undone) { focusAfter.current = false; msg.current?.focus(); } }, [lc.undone]);
  return (
    <div className="pj-lastchange" data-testid="deps-lastchange">
      <p ref={msg} tabIndex={-1} role="status" className="pj-lastchange__text">
        {lc.undone ? <><strong>{t('deps.undoneBar')}</strong> {lc.undone.label}</>
          : lc.li ? <><strong>{t('deps.lastChange', { when: fmtDateTime(lc.li.changeset.at, locale) })}</strong> {lc.li.changeset.label}</>
          : lc.loading ? t('deps.loading') : ''}
      </p>
      {lc.undone ? <Button size="sm" icon={I.redo} data-testid="deps-redo" onClick={lc.redo}>{t('deps.redo')}</Button>
        : lc.li ? <Button size="sm" icon={I.undo} data-testid="deps-undo-all" onClick={() => { focusAfter.current = true; lc.undo(); }}>{t('deps.undoAll')}</Button> : null}
    </div>
  );
}

function SelectionPanel({ summary, graph, sel, lc }: { summary: ProjectSummary; graph: G; sel?: ComponentId; lc: LastChangeState }) {
  const { t, navigate, overlays } = useShell();
  const ws = summary.state.workspace.id;
  const name = (id: string) => summary.state.components[id]?.component.name ?? id;
  const node = sel ? graph.nodes.find(n => n.id === sel) : undefined;
  if (!node) return <aside className="pj-panel" aria-label={t('deps.pick')}><p className="pj-hint">{t('deps.pick')}</p></aside>;
  const li = lc.li;
  const touched = li ? li.changeset.commands.some(c => c.target === `${ws}/${node.id}`) : false;
  const effects = touched && li ? impactEffects(li.report, graph, node.id) : [];
  const reviewItem = effects.find(i => i.change === 'needs-update' || i.change === 'pinned-behind');
  const ok = (c: string) => c === 'recomputed' || c === 'follows';
  const effectWord = (c: string) => (c === 'recomputed' ? t('deps.effect.done') : c === 'follows' ? t('deps.effect.follows') : c === 'needs-update' ? t('deps.effect.review') : c === 'blocked' ? t('deps.effect.blocked') : t(`deps.effect.${c}` as StringKey));
  const what = (e: { change: string; elements?: number }) => (e.change === 'follows' ? t('deps.what.follows') : e.elements === 1 ? t('deps.what.element') : e.elements ? t('deps.what.elements', { n: e.elements }) : e.change === 'recomputed' ? t('deps.what.updated') : '');
  return (
    <aside className="pj-panel" aria-labelledby="h-impact" data-testid="deps-panel">
      <h3 id="h-impact" className="pj-h3">{node.name}</h3>
      <PartStatePill state={summary.partStates[node.id]} />
      {lc.undone ? <p className="pj-hint">{t('deps.undoneHere')}</p> : lc.loading && !li ? <p className="pj-hint">{t('deps.loading')}</p> : touched && li ? <>
        <p className="pj-panel__change"><strong>{t('deps.effectsOf')}</strong> {li.changeset.label}</p>
        {effects.length ? (
          <ul className="pj-effects">
            {effects.map(i => (
              <li key={i.component} data-testid="deps-effect">
                <span className="pj-effects__row"><strong>{name(i.component)}</strong>
                  <span className={cx('pj-effects__state', ok(i.change) ? 'is-ok' : 'is-review')}><span aria-hidden="true">{ok(i.change) ? '✓ ' : '↻ '}</span>{effectWord(i.change)}</span></span>
                {what(i) && <span className="pj-effects__what">{what(i)}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="pj-hint">{t('deps.noEffect')}</p>}
        {reviewItem && <div className="pj-panel__actions"><Button variant="primary" onClick={() => navigate(R.component(ws, reviewItem.component))}>{t('deps.reviewPart', { part: name(reviewItem.component) })}</Button></div>}
      </> : <p className="pj-hint">{t('deps.noChange')}</p>}
      <div className="pj-panel__actions">
        <a className="ds-btn ds-btn--secondary ds-btn--md" data-testid="deps-open" href={`#/w/${encodeURIComponent(ws)}/c/${encodeURIComponent(node.id)}`}><span className="ds-btn__label">{t('deps.open', { part: node.name })}</span></a>
        {node.outputs.length > 0 && <Button variant="ghost" icon={I.create} onClick={() => overlays.openNew({ ws, source: { component: node.id, port: node.outputs[0].name, contract: node.outputs[0].contract } })}>{t('deps.addUser')}</Button>}
      </div>
    </aside>
  );
}
