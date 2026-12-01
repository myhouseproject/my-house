// Component editor host: #/w/{ws}/c/{id} lazily loads registry.get(type).ui.editor() inside the common template
// (ux.md §4.9): header (icon, editable name, type, status, version/time, ⋯), editor body (the editor renders its
// own Ribbon from ds/), right pane tabs Properties | Inputs & outputs | Changes. Planned/unknown types get a fallback.
import '../../sdk/ui/editors.css';
import { Component as ReactComponent, Fragment, Suspense, lazy, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import type { ComponentId, Json, Urn } from '../../core/model';
import type { EditorProps, ResolvedInputs } from '../../sdk/plugin';
import { Banner, Button, EmptyState, I, IconButton, Menu, Pane, Pill, Skeleton, StatusPill, Tabs, cx } from '../../ds';
import { useShell } from '../context';
import { TypeIcon, folderPath, useVerbs } from '../common';
import { fmtDateTime, fmtRelative } from '../format';
import { R, type EditorParams, type EditorPane } from '../router';
import { IOPanel } from './IOPanel';
import { checkRoute, routeTargetId } from '../../commands/route';

const lazyCache = new Map<string, ComponentType<EditorProps>>();
function editorFor(typeId: string, load: () => Promise<{ default: ComponentType<EditorProps> }>) {
  let c = lazyCache.get(typeId);
  if (!c) { c = lazy(load); lazyCache.set(typeId, c); }
  return c;
}

class EditorBoundary extends ReactComponent<{ fallback: ReactNode; children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(prev: { resetKey: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() { return this.state.error ? this.props.fallback : this.props.children; }
}

export function EditorHost({ ws, id, params }: { ws: string; id: ComponentId; params: EditorParams }) {
  const s = useShell();
  const { t, snap, registry, runtime, navigate, locale, isPhone, prefs, typeName } = s;
  const verbs = useVerbs();
  const lc = snap.current?.workspace.id === ws ? snap.current.components[id] : undefined;
  const [editingName, setEditingName] = useState(false);
  const [paneOpen, setPaneOpen] = useState(!isPhone);
  const pane: EditorPane = params.pane ?? 'props';

  useEffect(() => { if (lc) prefs.touchRecent({ ws, id, name: lc.component.name, type: lc.component.type.id }); }, [ws, id, !!lc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.pane && isPhone) setPaneOpen(true); }, [params.pane, isPhone]);

  const setParams = (p: Partial<EditorParams>) => navigate(R.component(ws, id, { ...params, ...p }), { replace: true });
  const inputs = useMemo<ResolvedInputs>(() => {
    const out: ResolvedInputs = {};
    for (const k of lc?.component.connectors ?? []) {
      const src = String(k.source.component);
      const payload = snap.outputs[src]?.[k.source.port];
      (out[k.target.port] ??= []).push({ connectorId: k.id, payload });
    }
    return out;
  }, [lc, snap.outputs]);

  if (snap.loading || (!lc && snap.current?.workspace.id !== ws && !snap.error)) return <div className="sh-page"><Skeleton rows={6} /></div>;
  if (!lc || lc.component.lifecycle.deleted) {
    return <div className="sh-page"><EmptyState icon={I.problems} text={t('ed.notFound')}
      primary={<Button variant="primary" onClick={() => navigate(R.ws(ws))}>{t('wsp.components')}</Button>}
      secondary={lc?.component.lifecycle.deleted ? <Button onClick={() => navigate(R.wsTab(ws, 'recycle'))}>{t('wsp.recycle')}</Button> : undefined} /></div>;
  }
  const c = lc.component;
  const plugin = registry.get(c.type.id);
  const status = snap.statuses[c.id];
  const planned = !plugin || plugin.manifest.maturity === 'planned' || !!c.lifecycle.planned;

  const props: EditorProps = {
    component: lc, status, inputs, outputs: snap.outputs[c.id] ?? {}, locale,
    dispatch: (type: string, payload: Json, opts) => { runtime.dispatch({ type, target: `${ws}/${c.id}`, payload, label: opts?.label, claim: opts?.claim }); },
    selection: (params.sel ?? []) as Urn[],
    select: (urns: Urn[]) => setParams({ sel: urns.length ? urns : undefined }),
    project: snap.current!,
    blobUrl: path => runtime.blobUrl(path),
    // E07-F01-S03: routed edit to the owning (upstream) component – same bus, same undo stack
    dispatchTo: (component: string, type: string, payload: Json, opts) => {
      const st = runtime.getSnapshot().current;
      if (!st) throw new Error('dispatchTo: no workspace is open');
      const r = checkRoute(st, c.id, component);
      if (!r.ok) throw new Error(r.reason);
      runtime.dispatch({ type, target: `${ws}/${r.target}`, payload, label: opts?.label, claim: opts?.claim });
    },
    openComponent: (component: string, select?: Urn[]) => {
      const { workspace, id: target } = routeTargetId(component, ws);
      navigate(R.component(workspace, target, select?.length ? { sel: select } : {}));
    },
  };
  const Editor = !planned && plugin ? editorFor(c.type.id, plugin.ui.editor) : null;

  return (
    <div className="sh-editor">
      <header className="sh-edhead">
        <TypeIcon typeId={c.type.id} tinted size={20} />
        <div className="sh-edhead__title">
          {editingName ? (
            <input className="sh-edhead__input" defaultValue={c.name} autoFocus aria-label={t('c.name')}
              onBlur={e => { const v = e.target.value.trim(); if (v && v !== c.name) runtime.renameComponent(c.id, v); setEditingName(false); }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditingName(false); }} />
          ) : <h1 className="sh-edhead__name" onDoubleClick={() => setEditingName(true)} title={t('c.rename')}>{c.name}</h1>}
          {!isPhone && <span className="sh-edhead__type">{typeName(c.type.id)}</span>}
        </div>
        <StatusPill freshness={status?.freshness} locale={locale} />
        {!isPhone && <button type="button" className="sh-edhead__ver ds-num" onClick={() => { setParams({ pane: 'changes' }); setPaneOpen(true); }}>v{c.type.version} · {t('ed.editingAt', { t: fmtRelative(c.lifecycle.modified.at, locale) })}</button>}
        <span className="ds-grow" />
        {!isPhone && <IconButton icon={I.edit} label={t('c.rename')} onClick={() => setEditingName(true)} />}
        <IconButton icon={I.connections} label={t('ed.openCanvas')} onClick={() => navigate(R.connections(ws, c.id))} />
        <IconButton icon={paneOpen ? I.chevronRight : I.chevronLeft} label={t('ed.pane')} active={paneOpen} onClick={() => setPaneOpen(o => !o)} aria-keyshortcuts="Control+." />
        <Menu label={t('c.more')} items={verbs.items(lc, { exclude: ['open'] })} />
      </header>
      <div className="sh-edbody">
        <main className="sh-edmain" aria-label={c.name}>
          {Editor ? (
            <EditorBoundary resetKey={c.type.id} fallback={<FallbackEditor kind="error" />}>
              <Suspense fallback={<div className="sh-page"><Skeleton rows={3} height={88} /><p className="ds-hint">{t('ed.loading')}</p></div>}>
                <div className="mh-editor"><Editor {...props} /></div>
              </Suspense>
            </EditorBoundary>
          ) : <FallbackEditor kind={plugin ? 'planned' : 'unknown'} onIO={() => { setParams({ pane: 'io' }); setPaneOpen(true); }} />}
        </main>
        {paneOpen && (
          <div className={cx('sh-edpane', isPhone && 'is-sheet')}>
            {isPhone && <div className="ds-sheet__grab" aria-hidden="true" />}
            <Pane title={t('ed.pane')} width={isPhone ? undefined : 340} actions={isPhone ? <IconButton size="sm" icon={I.close} label={t('c.close')} onClick={() => setPaneOpen(false)} /> : undefined}>
              <div className="sh-edpane__tabs">
                <Tabs size="sm" label={t('ed.pane')} value={pane} onChange={p => setParams({ pane: p as EditorPane })}
                  items={[{ id: 'props', label: t('ed.props') }, { id: 'io', label: t('ed.io'), count: c.connectors.filter(k => !snap.current!.components[String(k.source.component)] && !String(k.source.component).includes('/')).length }, { id: 'changes', label: t('ed.changes') }]} />
              </div>
              {pane === 'props' && <PropsPanel id={c.id} />}
              {pane === 'io' && <IOPanel id={c.id} />}
              {pane === 'changes' && <ChangesPanel id={c.id} />}
            </Pane>
          </div>
        )}
      </div>
    </div>
  );
}

function FallbackEditor({ kind, onIO }: { kind: 'planned' | 'unknown' | 'error'; onIO?(): void }) {
  const { t } = useShell();
  return (
    <div className="sh-page">
      <EmptyState icon={kind === 'planned' ? I.layout : I.problems}
        title={kind === 'planned' ? t('c.planned') : kind === 'error' ? t('ed.loadError') : t('c.unknownType')}
        text={kind === 'planned' ? t('ed.fallbackPlanned') : kind === 'error' ? t('ed.loadError') : t('ed.fallbackUnknown')}
        primary={onIO && <Button variant="primary" icon={I.link} onClick={onIO}>{t('ed.io')}</Button>} />
    </div>
  );
}

function PropsPanel({ id }: { id: ComponentId }) {
  const { t, snap, locale, typeName, registry, L } = useShell();
  const c = snap.current!.components[id].component;
  const m = registry.get(c.type.id)?.manifest;
  const rows: [string, ReactNode][] = [
    [t('c.name'), c.name],
    [t('c.type'), typeName(c.type.id)],
    [t('c.id'), <code key="id">{c.id}</code>],
    [t('c.version'), c.type.version],
    [t('c.folder'), c.folder ? folderPath(snap.current!.workspace.folders, c.folder) : t('c.noFolder')],
    [t('c.created'), fmtDateTime(c.lifecycle.created.at, locale)],
    [t('c.modified'), fmtDateTime(c.lifecycle.modified.at, locale)],
  ];
  return (
    <div className="sh-props">
      {m && <p className="ds-hint" style={{ margin: 0 }}>{L(m.description)}</p>}
      <dl className="sh-kv">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
      {c.description && <p style={{ margin: 0 }}>{c.description}</p>}
      <h3 className="ds-caps">{t('ed.parts')}</h3>
      <ul className="sh-plainlist">{c.parts.map(p => <li key={p.path}><code>{p.path}</code></li>)}{!c.parts.length && <li className="ds-muted">—</li>}</ul>
      {c.lifecycle.locked && <Banner tone="warning" glyph="🔒">{c.lifecycle.locked.reason}</Banner>}
    </div>
  );
}

function ChangesPanel({ id }: { id: ComponentId }) {
  const { t, snap, locale, runtime } = useShell();
  const ws = snap.current!.workspace.id;
  const mine = snap.undo.filter(cs => cs.commands.some(c => c.target === `${ws}/${id}`)).reverse();
  const [hist, setHist] = useState<{ id: string; message: string; at: string }[]>([]);
  useEffect(() => { void runtime.history(10).then(setHist); }, [snap.dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="sh-props">
      <h3 className="ds-caps">{t('chg.unsaved')}</h3>
      {!mine.length ? <p className="ds-hint">{t('ed.noChanges')}</p> : <ol className="sh-changes">{mine.map(cs => <li key={cs.id}><span className="sh-strong">{cs.label}</span><span className="ds-muted ds-num">{fmtDateTime(cs.at, locale)}</span></li>)}</ol>}
      <h3 className="ds-caps">{t('chg.history')}</h3>
      {!hist.length ? <p className="ds-hint">{t('chg.noHistory')}</p> : <ol className="sh-changes">{hist.map(v => <li key={v.id}><span className="sh-strong">{v.id} · {v.message}</span><span className="ds-muted ds-num">{fmtDateTime(v.at, locale)}</span></li>)}</ol>}
      {snap.dirty && <Pill tone="warning" glyph="●">{t('save.unsaved', { n: snap.undo.length })}</Pill>}
    </div>
  );
}
