// Component details page (E03-F03-S04): understand a component without opening its editor.
//   Overview – description, owner, status, ports (with connected sources/consumers), tags, type, maturity.
//   Dependencies – upstream / downstream as a list or a small layered graph with the component highlighted;
//                  cross-workspace consumers are listed (never drawn), library sources shown as ghost entries.
//   Activity – versions that changed this component (runtime.historyOf) + unsaved changes in this session.
//   Permissions – workspace role bindings (read-only until sign-in exists) and the lock state.
// Route: #/w/{ws}/c/{id}?details=overview|deps|activity|perms (Canvas: I; editor header: ⓘ).
import { useEffect, useMemo, useState } from 'react';
import type { ComponentId, LoadedComponent } from '../../core/model';
import { Button, EmptyState, FRESHNESS, I, Pill, Segmented, StatusPill, Tabs } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R } from '../router';
import { ext } from '../rt';
import { fmtDateTime } from '../format';
import { TypeIcon } from '../common';
import { buildGraph, lineageSets, type Graph } from '../canvas/graph';
import { ExternalConsumers } from '../impactView';

const TABS = ['overview', 'deps', 'activity', 'perms'] as const;
type Tab = typeof TABS[number];

export function DetailsPage({ lc, tab, onTab, onOpenEditor }: { lc: LoadedComponent; tab: string; onTab(t: Tab): void; onOpenEditor(): void }) {
  const { snap, registry, locale, L, typeName, navigate, runtime, prefsState } = useShell();
  const pro = prefsState.mode === 'pro';   // contract ids are data-platform words: Pro only (AGENTS.md rule 6)
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const c = lc.component, ws = c.workspace;
  const plugin = registry.get(c.type.id);
  const status = snap.statuses[c.id];
  const graph = useMemo(() => buildGraph(snap.current, snap.statuses, registry), [snap.current, snap.statuses, registry]);
  const cur: Tab = (TABS as readonly string[]).includes(tab) ? tab as Tab : 'overview';
  const open = (id: ComponentId) => navigate(R.component(ws, id, { details: cur }));
  return (
    <div className="sh-details">
      <header className="sh-details__head">
        <TypeIcon typeId={c.type.id} tinted size={28} />
        <div className="ds-grow"><h2 className="ds-h2">{c.name}</h2><span className="ds-muted">{typeName(c.type.id)} · {c.id}</span></div>
        <StatusPill freshness={status?.freshness} locale={locale} />
        <Button variant="primary" icon={I.edit} onClick={onOpenEditor}>{t('Otwórz edytor', 'Open editor')}</Button>
      </header>
      <Tabs label={t('Szczegóły składnika', 'Component details')} value={cur} onChange={v => onTab(v as Tab)}
        items={[{ id: 'overview', label: t('Przegląd', 'Overview') }, { id: 'deps', label: t('Zależności', 'Dependencies') }, { id: 'activity', label: t('Aktywność', 'Activity') }, { id: 'perms', label: t('Uprawnienia', 'Permissions') }]} />
      <div className="sh-details__body" role="tabpanel">
        {cur === 'overview' && (
          <div className="sh-details__grid">
            <section className="ds-card sh-section">
              <h3 className="ds-h3">{t('Opis', 'Description')}</h3>
              <p>{c.description || <span className="ds-muted">{plugin ? L(plugin.manifest.description) : t('Brak opisu', 'No description')}</span>}</p>
              <dl className="sh-dl">
                <dt>{t('Właściciel', 'Owner')}</dt><dd>{snap.current?.workspace.roles.find(r => r.role === 'owner')?.user ?? c.lifecycle.created.by}</dd>
                <dt>{t('Utworzono', 'Created')}</dt><dd>{fmtDateTime(c.lifecycle.created.at, locale)} · {c.lifecycle.created.by}</dd>
                <dt>{t('Zmieniono', 'Modified')}</dt><dd>{fmtDateTime(c.lifecycle.modified.at, locale)} · {c.lifecycle.modified.by}</dd>
                <dt>{t('Stan', 'Status')}</dt><dd>{status ? FRESHNESS[status.freshness].label[locale] : '—'}{status?.problems ? ` · ${status.problems} ${t('problemów', 'problems')}` : ''}</dd>
                <dt>{t('Typ', 'Type')}</dt><dd>{typeName(c.type.id)} v{c.type.version}{plugin ? ` · ${plugin.manifest.maturity}` : ''}</dd>
                {c.folder && <><dt>{t('Folder', 'Folder')}</dt><dd>{snap.current?.workspace.folders.find(f => f.id === c.folder)?.name ?? c.folder}</dd></>}
              </dl>
              <div className="ds-row" style={{ flexWrap: 'wrap', gap: 6 }}>{(c.tags ?? []).map(tag => <Pill key={tag}>{tag}</Pill>)}{!c.tags?.length && <span className="ds-muted">{t('Bez etykiet', 'No tags')}</span>}</div>
            </section>
            <section className="ds-card sh-section">
              {/* #753: what the item reads (inputs, with the linked items) and what it provides (outputs, with the items using them) */}
              <h3 className="ds-h3">{t('Wejścia – co czyta', 'Inputs – what it reads')}</h3>
              <ul className="sh-plainlist" data-testid="details-inputs">{(plugin?.manifest.ports.inputs ?? []).map(p => {
                const ks = c.connectors.filter(k => k.target.port === p.name);
                return <li key={p.name}><strong>{L(p.label)}</strong>{pro && <> <span className="ds-muted">{p.contract}</span></>} – {ks.length ? ks.map(k => <button key={k.id} type="button" className="sh-link" onClick={() => open(String(k.source.component))}>{snap.current?.components[String(k.source.component)]?.component.name ?? String(k.source.component)}</button>) : <span className="ds-muted">{p.required ? t('wymagane, niepodłączone', 'required, not connected') : t('niepodłączone', 'not connected')}</span>}</li>;
              })}{!plugin?.manifest.ports.inputs.length && <li className="ds-muted">{t('Brak wejść', 'Nothing')}</li>}</ul>
              <h3 className="ds-h3">{t('Wyjścia – co daje innym', 'Outputs – what it provides')}</h3>
              <ul className="sh-plainlist" data-testid="details-outputs">{(plugin?.manifest.ports.outputs ?? []).map(p => {
                const ps = status?.ports.find(x => x.port === p.name);
                const consumers = graph.edges.filter(e => e.source.component === c.id && e.source.port === p.name).map(e => e.target.component);
                return <li key={p.name}><strong>{L(p.label)}</strong> <span className="ds-muted">{pro ? p.contract : ''}{ps ? `${pro ? ' · ' : ''}${FRESHNESS[ps.freshness].label[locale]}` : ''}</span> – {consumers.length > 0 ? <>{t('używa', 'used by')} {consumers.map(id => <button key={id} type="button" className="sh-link" onClick={() => open(id)}>{snap.current?.components[id]?.component.name ?? id}</button>)}</> : <span className="ds-muted">{t('nikt jeszcze nie używa', 'not used yet')}</span>}</li>;
              })}{!plugin?.manifest.ports.outputs.length && <li className="ds-muted">{t('Nic', 'Nothing')}</li>}</ul>
            </section>
          </div>
        )}
        {cur === 'deps' && <><Dependencies graph={graph} id={c.id} onOpen={open} /><ExternalConsumers component={c.id} /></>}
        {cur === 'activity' && <Activity id={c.id} runtime={runtime} />}
        {cur === 'perms' && (
          <section className="ds-card sh-section">
            <h3 className="ds-h3">{t('Role w obszarze roboczym', 'Workspace roles')}</h3>
            <table className="ds-table ds-table--dense"><thead><tr><th scope="col">{t('Osoba', 'Person')}</th><th scope="col">{t('Rola', 'Role')}</th><th scope="col">{t('Może', 'Can')}</th></tr></thead>
              <tbody>{(snap.current?.workspace.roles ?? []).map(r => <tr key={r.user}><td>{r.user}</td><td>{r.role}</td><td>{({ owner: t('wszystko, także usuwać na stałe', 'everything incl. purge'), editor: t('edytować i łączyć', 'edit and connect'), viewer: t('oglądać', 'view'), contractor: t('oglądać i komentować', 'view and comment'), assistant: t('proponować zmiany', 'propose changes') } as Record<string, string>)[r.role]}</td></tr>)}</tbody></table>
            <p className="ds-hint">{c.lifecycle.locked ? t(`Zablokowany przez ${c.lifecycle.locked.by}: ${c.lifecycle.locked.reason}`, `Locked by ${c.lifecycle.locked.by}: ${c.lifecycle.locked.reason}`) : t('Składnik nie jest zablokowany. Uprawnienia dziedziczy z obszaru roboczego; role osobne dla składnika pojawią się z logowaniem.', 'Not locked. Permissions are inherited from the workspace; per-component roles come with sign-in.')}</p>
          </section>
        )}
      </div>
    </div>
  );
}

function Dependencies({ graph, id, onOpen }: { graph: Graph; id: ComponentId; onOpen(id: string): void }) {
  const { locale } = useShell();
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const [view, setView] = useState<'list' | 'graph'>('list');
  const { up, down } = lineageSets(graph.edges, id);
  const node = (x: string) => graph.nodes.find(n => n.id === x);
  // layers: negative = upstream distance, positive = downstream distance
  const layer = new Map<string, number>([[id, 0]]);
  const walk = (dir: 1 | -1) => {
    let frontier = [id];
    for (let d = 1; frontier.length && d < 20; d++) {
      const next: string[] = [];
      for (const f of frontier) for (const e of graph.edges) {
        const m = dir === 1 ? (e.source.component === f ? e.target.component : undefined) : (e.target.component === f ? e.source.component : undefined);
        if (m && !layer.has(m)) { layer.set(m, d * dir); next.push(m); }
      }
      frontier = next;
    }
  };
  walk(-1); walk(1);
  const cols = [...new Set(layer.values())].sort((a, b) => a - b);
  const Item = ({ x }: { x: string }) => { const n = node(x); return <li><button type="button" className="sh-link" onClick={() => onOpen(x)} disabled={n?.external}>{n?.name ?? x}</button>{n?.external && <span className="ds-muted"> ↗ {n.workspace} ({t('tylko do odczytu', 'read-only')})</span>} <StatusPill compact freshness={n?.freshness} locale={locale} /></li>; };
  return (
    <section className="ds-card sh-section">
      <Segmented label={t('Widok', 'View')} value={view} onChange={v => setView(v as 'list' | 'graph')} options={[{ value: 'list', label: t('Lista', 'List') }, { value: 'graph', label: t('Graf', 'Graph') }]} />
      {view === 'list' ? (
        <div className="sh-details__grid">
          <div><h3 className="ds-h3">{t(`Źródła (${up.size})`, `Upstream (${up.size})`)}</h3>{up.size ? <ul className="sh-plainlist">{[...up].map(x => <Item key={x} x={x} />)}</ul> : <p className="ds-hint">{t('Brak – to jest źródło.', 'None – this is a source.')}</p>}</div>
          <div><h3 className="ds-h3">{t(`Odbiorcy (${down.size})`, `Used by (${down.size})`)}</h3>{down.size ? <ul className="sh-plainlist">{[...down].map(x => <Item key={x} x={x} />)}</ul> : <p className="ds-hint">{t('Nikt jeszcze nie korzysta z wyjść.', 'No part uses this yet.')}</p>}</div>
        </div>
      ) : (
        <div className="sh-depgraph" role="list" aria-label={t('Graf zależności', 'Dependency graph')}>
          {cols.map(cl => (
            <div key={cl} className="sh-depgraph__col" role="listitem" aria-label={cl < 0 ? t(`${-cl} poziom w górę`, `${-cl} level(s) upstream`) : cl > 0 ? t(`${cl} poziom w dół`, `${cl} level(s) downstream`) : t('ten składnik', 'this part')}>
              {[...layer].filter(([, l]) => l === cl).map(([x]) => <button key={x} type="button" className={'sh-depgraph__node' + (x === id ? ' is-self' : '') + (node(x)?.external ? ' is-ghost' : '')} onClick={() => x !== id && onOpen(x)} aria-current={x === id ? 'true' : undefined}>{node(x)?.name ?? x}</button>)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Activity({ id, runtime }: { id: ComponentId; runtime: ReturnType<typeof useShell>['runtime'] }) {
  const { snap, locale } = useShell();
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const rx = ext(runtime);
  const [hist, setHist] = useState<{ id: string; at: string; message: string }[] | null>(null);
  useEffect(() => { let live = true; (rx.historyOf?.({ component: id, limit: 50 }) ?? runtime.history(50)).then(h => { if (live) setHist(h); }, () => { if (live) setHist([]); }); return () => { live = false; }; }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = snap.undo.filter(cs => cs.commands.some(cmd => cmd.target.endsWith(`/${id}`)));
  return (
    <section className="ds-card sh-section">
      {pending.length > 0 && <><h3 className="ds-h3">{t('Niezapisane zmiany', 'Unsaved changes')}</h3>
        <ul className="sh-plainlist">{[...pending].reverse().map(cs => <li key={cs.id}>{cs.label} <span className="ds-muted">· {fmtDateTime(cs.at, locale)} · {cs.author}</span></li>)}</ul></>}
      <h3 className="ds-h3">{t('Wersje', 'Versions')}</h3>
      {!hist ? <p className="ds-hint">…</p> : hist.length ? <ul className="sh-plainlist">{hist.map(h => <li key={h.id}>{h.message || h.id.slice(0, 7)} <span className="ds-muted">· {fmtDateTime(h.at, locale)}</span></li>)}</ul>
        : <EmptyState compact icon={I.history} text={t('Brak zapisanych wersji tego składnika.', 'No saved versions of this part.')} />}
    </section>
  );
}
