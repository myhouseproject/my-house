// Hub pages: Home (recent, favourites, needs attention), Create hub (types by category), Browse (recent,
// favourites, catalog with detail pane). ux.md §4.1–4.3.
import { useMemo, useRef, useState } from 'react';
import type { Freshness, LoadedComponent } from '../../core/model';
import {
  Button, Card, CATEGORIES, EmptyState, IconButton, FRESHNESS, FRESHNESS_ORDER, I, Icon, MaturityBadge, Menu, PortGlyph, SearchBox, Select, StatusPill, Table, Tabs,
  categoryToken, dataTypeOf, useToast, type Column,
} from '../../ds';
import { useShell } from '../context';
import { InputDots, PortLabel, TypeIcon, WsChip, useVerbs } from '../common';
import { fmtRelative, type RecentEntry } from '../format';
import { R, type BrowseTab } from '../router';
import { lineageSets, buildGraph } from '../canvas/graph';
import { recommend } from '../recommend';
import { TEMPLATES, planTemplate, type TemplateId } from '../templates';
import { flowForTemplate } from '../../flows/library';
import { planApplyFlow } from '../../flows/plan';
import { UpdateAllDialog } from '../updateAll';

/** Import a whole project from a .myhouse.json bundle (house data never lives in the code repository). */
function ImportProjectCard() {
  const { t, runtime, navigate } = useShell();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="sh-wscard sh-wscard--new" disabled={busy} onClick={() => ref.current?.click()}>
      <Icon d={I.upload} /> {busy ? t('home.importing') : t('home.import')}
      <input ref={ref} type="file" accept=".json,application/json" hidden onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        setBusy(true);
        try { const r = await runtime.importBundle(f); toast({ text: t('wsp.imported', { list: r.workspaces.join(', ') }), tone: 'success' }); if (r.workspaces[0]) navigate(R.ws(r.workspaces[0])); }
        catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
        setBusy(false);
      }} />
    </button>);
}

export function HomePage() {
  const { t, snap, prefsState, overlays, navigate, locale, activeWs } = useShell();
  const [tab, setTab] = useState<'recent' | 'favourites'>('recent');
  const ws = snap.current?.workspace;
  const st = Object.values(snap.statuses);
  const count = (fs: Freshness[]) => st.filter(s => fs.includes(s.freshness)).length;
  // E01-F03-S02: at most 3 cards ordered by urgency, each with ONE action
  const [updateAll, setUpdateAll] = useState(false);
  const approvals = count(['to_verify']);
  const attention = ws ? [
    count(['blocked', 'error']) && { glyph: '✕', tone: 'danger', title: t('att.broken', { n: count(['blocked', 'error']) }), body: t('att.brokenBody'), action: t('att.show'), go: () => navigate(R.connections(ws.id)) },
    count(['stale', 'pinned-behind']) && { glyph: '⚠', tone: 'warning', title: t('att.update', { n: count(['stale', 'pinned-behind']) }), body: t('att.updateBody'), action: t('att.reviewImpact'), go: () => setUpdateAll(true) },
    approvals && { glyph: '✓', tone: 'accent', title: t('att.approvals', { n: approvals }), body: t('att.approvalsBody'), action: t('att.openBoard'), go: () => navigate({ page: 'approvals' }) },
    snap.problems.filter(p => p.severity !== 'info').length && { glyph: '!', tone: 'accent', title: t('att.problems', { n: snap.problems.filter(p => p.severity !== 'info').length }), body: t('att.problemsBody'), action: t('att.show'), go: () => overlays.setProblems(true) },
  ].filter(Boolean).slice(0, 3) as { glyph: string; tone: string; title: string; body: string; action: string; go(): void }[] : [];

  return (
    <div className="sh-page">
      <header className="sh-pagehead">
        <div className="ds-grow"><h1 className="ds-h1">{t('home.greeting')}</h1><p className="sh-lead">{t('home.lead')}</p></div>
        {snap.workspaces.length > 0 && <div className="ds-row">
          <Button icon={I.upload} onClick={() => overlays.openNew({ ws: activeWs, type: 'myhouse.documents' })}>{t('home.upload')}</Button>
          <Button variant="primary" icon={I.create} onClick={() => overlays.openNew({ ws: activeWs })}>{t('home.newComponent')}</Button>
        </div>}
      </header>

      <section aria-labelledby="h-att">
        <h2 id="h-att" className="ds-caps">{t('home.attention')}{ws ? ` · ${ws.name}` : ''}</h2>
        {attention.length ? (
          <div className="sh-attgrid">
            {attention.map((a, i) => (
              <Card key={i} className={`sh-att sh-att--${a.tone}`}>
                <div className="sh-att__title"><span className="sh-att__glyph" aria-hidden="true">{a.glyph}</span>{a.title}</div>
                <p>{a.body}</p>
                <Button size="sm" onClick={a.go}>{a.action}</Button>
              </Card>
            ))}
          </div>
        ) : <p className="ds-hint">{t('home.nothing')}</p>}
        <UpdateAllDialog open={updateAll} onClose={() => setUpdateAll(false)} />
      </section>

      <StartFrom />

      <section aria-labelledby="h-ws">
        <h2 id="h-ws" className="ds-caps">{t('home.workspaces')}</h2>
        <div className="sh-wsgrid">
          {snap.workspaces.map((w, i) => (
            <a key={w.id} href={`#/w/${encodeURIComponent(w.id)}`} className="ds-card is-clickable sh-wscard">
              <WsChip name={w.name} index={i} size={40} />
              <span className="ds-grow">
                <span className="sh-wscard__name">{w.name}</span>
                <span className="sh-wscard__meta">{t(`ws.kind.${w.kind}` as 'ws.kind.house')} · {t('ws.components', { n: w.components })}</span>
                {w.attention > 0 && <span className="sh-wscard__warn">⚠ {t('ws.attention', { n: w.attention })}</span>}
              </span>
            </a>
          ))}
          <button type="button" className="sh-wscard sh-wscard--new" onClick={() => overlays.setNewWorkspace(true)}><Icon d={I.create} /> {t('ws.new')}</button>
          <ImportProjectCard />
        </div>
        {!snap.workspaces.length && <p className="ds-hint">{t('home.importHint')}</p>}
      </section>

      <section aria-labelledby="h-recent" className="ds-card sh-tablecard">
        <div className="sh-tablecard__head">
          <h2 id="h-recent" className="ds-sr">{t('home.recent')}</h2>
          <Tabs label={t('home.recent')} value={tab} onChange={v => setTab(v as 'recent')} items={[{ id: 'recent', label: t('home.recent') }, { id: 'favourites', label: t('home.favourites'), count: prefsState.favourites.length }]} />
        </div>
        <RecentTable entries={tab === 'recent' ? prefsState.recent : favouriteEntries(prefsState.favourites, prefsState.recent, snap.current?.components ?? {})} empty={tab === 'recent' ? t('home.noRecent') : t('home.noFav')} locale={locale} />
      </section>
    </div>
  );
}

function favouriteEntries(favs: { ws: string; id: string }[], recent: RecentEntry[], comps: Record<string, LoadedComponent>): RecentEntry[] {
  return favs.map(f => recent.find(r => r.ws === f.ws && r.id === f.id) ?? { ws: f.ws, id: f.id, name: comps[f.id]?.component.name ?? f.id, type: comps[f.id]?.component.type.id ?? '', at: '' });
}

function RecentTable({ entries, empty, locale }: { entries: RecentEntry[]; empty: string; locale: 'pl' | 'en' }) {
  const { t, snap, navigate, typeName } = useShell();
  const verbs = useVerbs();
  const cur = snap.current;
  const cols: Column<RecentEntry>[] = [
    { key: 'icon', header: '', width: 44, render: r => <TypeIcon typeId={r.type} /> },
    { key: 'name', header: t('c.name'), render: r => <span className="sh-strong">{cur?.workspace.id === r.ws ? cur.components[r.id]?.component.name ?? r.name : r.name}</span> },
    { key: 'type', header: t('c.type'), render: r => <span className="sh-dim">{typeName(r.type)}</span> },
    { key: 'ws', header: t('c.workspace'), render: r => <span className="sh-dim">{snap.workspaces.find(w => w.id === r.ws)?.name ?? r.ws}</span> },
    { key: 'status', header: t('c.status'), render: r => <StatusPill locale={locale} freshness={cur?.workspace.id === r.ws ? snap.statuses[r.id]?.freshness : undefined} /> },
    { key: 'at', header: t('home.opened'), render: r => <span className="ds-num sh-dim">{fmtRelative(r.at, locale)}</span> },
    { key: 'more', header: <span className="ds-sr">{t('c.more')}</span>, width: 48, render: r => { const lc = cur?.workspace.id === r.ws ? cur.components[r.id] : undefined; return lc ? <Menu size="sm" label={t('c.more')} items={verbs.items(lc)} /> : null; } },
  ];
  return <Table label={t('home.recent')} columns={cols} rows={entries.slice(0, 10)} rowKey={r => `${r.ws}/${r.id}`} onRowClick={r => navigate(R.component(r.ws, r.id))} rowLabel={r => r.name}
    empty={<EmptyState compact text={empty} />} />;
}

// ---------- Create hub ----------
export function CreatePage() {
  const { t, registry, L, locale, overlays, route, snap, runtime, navigate, activeWs, prefsState, prefs } = useShell();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const wsId = (route.page === 'create' && route.ws) || activeWs;
  const types = registry.list().filter(p => {
    const qq = q.trim().toLowerCase();
    return (cat === 'all' || p.manifest.category === cat) && (!qq || L(p.manifest.name).toLowerCase().includes(qq) || L(p.manifest.description).toLowerCase().includes(qq));
  });
  // E01-F04-S02: up to 3 recommendations from the graph, dismissible, recomputed on every graph change
  const dismissedSet = new Set(prefsState.dismissed.filter(d => d.startsWith(`${wsId}/`)).map(d => d.slice(`${wsId}/`.length)));
  const recs = useMemo(() => recommend(Object.values(snap.current?.components ?? {}), snap.outputs, registry, l => L(l), (k, v) => t(`create.${k}` as 'create.recUnused', v), dismissedSet),
    [snap.current, snap.outputs, locale, prefsState.dismissed]); // eslint-disable-line react-hooks/exhaustive-deps

  const card = (id: string, why?: string) => {
    const p = registry.get(id)!; const m = p.manifest; const c = categoryToken(m.category);
    return (
      <button key={id + (why ?? '')} type="button" data-testid={`type-${id}`} className="ds-card is-clickable sh-typecard" style={{ borderLeft: `4px solid ${c.color}` }} onClick={() => overlays.openNew({ ws: wsId, type: id })}>
        <span className="sh-typecard__head"><TypeIcon typeId={id} tinted /><span className="sh-typecard__name">{L(m.name)}</span>{m.maturity !== 'ready' && <MaturityBadge maturity={m.maturity} locale={locale} />}</span>
        <span className="sh-typecard__desc">{why ?? L(m.description)}</span>
        <span className="sh-typecard__ports">
          {m.ports.inputs.length > 0 && <span className="sh-typecard__pg"><span className="ds-muted">{t('create.in')}</span>{m.ports.inputs.map(pp => { const d = dataTypeOf(pp.contract); return <PortGlyph key={pp.name} glyph={d.glyph} color={d.color} fill="hollow" title={L(pp.label)} />; })}</span>}
          {m.ports.outputs.length > 0 && <span className="sh-typecard__pg"><span className="ds-muted">{t('create.out')}</span>{m.ports.outputs.map(pp => { const d = dataTypeOf(pp.contract); return <PortGlyph key={pp.name} glyph={d.glyph} color={d.color} title={L(pp.label)} />; })}</span>}
        </span>
      </button>
    );
  };
  return (
    <div className="sh-page">
      <header className="sh-pagehead">
        <div className="ds-grow"><h1 className="ds-h1">{t('create.title')}</h1><p className="sh-lead">{t('create.lead')}</p></div>
        <div className="ds-row">
          <Select label={t('c.workspace')} value={wsId ?? ''} onChange={v => { void runtime.openWorkspace(v); navigate(R.create(v), { replace: true }); }} options={snap.workspaces.map(w => ({ value: w.id, label: w.name }))} />
          <div style={{ alignSelf: 'flex-end', width: 240 }}><SearchBox label={t('create.searchTypes')} placeholder={t('create.searchTypes')} value={q} onChange={setQ} /></div>
        </div>
      </header>
      <div className="sh-chips" role="radiogroup" aria-label={t('c.category')}>
        {[{ id: 'all', label: t('c.all') }, ...CATEGORIES.filter(c => registry.list().some(p => p.manifest.category === c.id)).map(c => ({ id: c.id, label: c.label[locale] }))].map(c => (
          <button key={c.id} type="button" role="radio" aria-checked={cat === c.id} className={'sh-chip' + (cat === c.id ? ' is-on' : '')} onClick={() => setCat(c.id)}>{c.label}</button>
        ))}
      </div>
      {recs.length > 0 && cat === 'all' && !q && (
        <section><h2 className="ds-caps">{t('create.recommended')}</h2><div className="sh-typegrid">{recs.map(r => (
          <div key={r.id} className="sh-rec">{card(r.type, r.reason)}<IconButton size="sm" icon={I.close} label={t('create.dismiss')} onClick={() => prefs.dismiss(`${wsId}/${r.id}`)} /></div>
        ))}</div></section>
      )}
      {CATEGORIES.map(c => {
        const list = types.filter(p => p.manifest.category === c.id);
        if (!list.length) return null;
        return <section key={c.id} aria-label={c.label[locale]}><h2 className="ds-caps"><span className="sh-catdot" style={{ background: c.color }} aria-hidden="true" />{c.label[locale]}</h2><div className="sh-typegrid">{list.map(p => card(p.manifest.id))}</div></section>;
      })}
      {!types.length && <EmptyState text={t('create.noTypes')} />}
    </div>
  );
}

// ---------- Browse ----------
export function BrowsePage() {
  const { t, route, navigate, prefsState, snap, locale, typeName, registry, L } = useShell();
  const tab: BrowseTab = (route.page === 'browse' && route.tab) || 'recent';
  const [q, setQ] = useState(route.page === 'browse' ? route.q ?? '' : '');
  const [cat, setCat] = useState(''), [type, setType] = useState(''), [status, setStatus] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const cur = snap.current;
  const live = Object.values(cur?.components ?? {}).filter(c => !c.component.lifecycle.deleted);
  const rows = live.filter(lc => {
    const m = registry.get(lc.component.type.id)?.manifest;
    return (!q || lc.component.name.toLowerCase().includes(q.toLowerCase())) && (!cat || m?.category === cat) && (!type || lc.component.type.id === type) && (!status || snap.statuses[lc.component.id]?.freshness === status);
  });
  const graph = useMemo(() => buildGraph(cur, snap.statuses, registry), [cur, snap.statuses, registry]);
  const selected = sel ? cur?.components[sel] : undefined;
  const cols: Column<LoadedComponent>[] = [
    { key: 'icon', header: '', width: 44, render: r => <TypeIcon typeId={r.component.type.id} /> },
    { key: 'name', header: t('c.name'), render: r => <span className="sh-strong">{r.component.name}</span> },
    { key: 'type', header: t('c.type'), render: r => <span className="sh-dim">{typeName(r.component.type.id)}</span> },
    { key: 'cat', header: t('c.category'), render: r => { const c = categoryToken(registry.get(r.component.type.id)?.manifest.category ?? 'library'); return <span className="sh-dim"><span className="sh-catdot" style={{ background: c.color }} aria-hidden="true" />{c.label[locale]}</span>; } },
    { key: 'ws', header: t('c.workspace'), render: () => <span className="sh-dim">{cur?.workspace.name}</span> },
    { key: 'status', header: t('c.status'), render: r => <StatusPill locale={locale} freshness={snap.statuses[r.component.id]?.freshness} /> },
    { key: 'mod', header: t('c.modified'), render: r => <span className="ds-num sh-dim">{fmtRelative(r.component.lifecycle.modified.at, locale)}</span> },
  ];
  return (
    <div className="sh-page sh-page--wide">
      <header className="sh-pagehead"><div className="ds-grow"><h1 className="ds-h1">{t('browse.title')}</h1></div></header>
      <Tabs label={t('browse.title')} value={tab} onChange={v => navigate(R.browse(v as BrowseTab), { replace: true })}
        items={[{ id: 'recent', label: t('home.recent') }, { id: 'favourites', label: t('home.favourites'), count: prefsState.favourites.length }, { id: 'catalog', label: t('browse.catalog') }]} />
      {tab !== 'catalog' && (
        <div className="ds-card sh-tablecard">
          <RecentTable entries={tab === 'recent' ? prefsState.recent : favouriteEntries(prefsState.favourites, prefsState.recent, cur?.components ?? {})} empty={tab === 'recent' ? t('home.noRecent') : t('home.noFav')} locale={locale} />
        </div>
      )}
      {tab === 'catalog' && <>
        <p className="ds-hint" style={{ margin: 0 }}>{t('browse.catalogNote')}</p>
        <div className="sh-filters">
          <div style={{ width: 260 }}><SearchBox label={t('c.filter')} placeholder={t('c.filter')} value={q} onChange={setQ} /></div>
          <Select label={t('c.category')} hideLabel value={cat} onChange={setCat} placeholder={t('c.allCategories')} options={CATEGORIES.map(c => ({ value: c.id, label: c.label[locale] }))} />
          <Select label={t('c.type')} hideLabel value={type} onChange={setType} placeholder={t('c.allTypes')} options={registry.list().map(p => ({ value: p.manifest.id, label: L(p.manifest.name) }))} />
          <Select label={t('c.status')} hideLabel value={status} onChange={setStatus} placeholder={t('c.allStatuses')} options={FRESHNESS_ORDER.map(f => ({ value: f, label: `${FRESHNESS[f].glyph} ${FRESHNESS[f].label[locale]}` }))} />
        </div>
        <div className="sh-split">
          <div className="ds-card sh-tablecard ds-grow">
            <Table label={t('browse.catalog')} columns={cols} rows={rows} rowKey={r => r.component.id} selected={sel} onRowClick={r => setSel(r.component.id)} rowLabel={r => r.component.name}
              empty={<EmptyState compact text={t('wsp.noMatch')} />} />
          </div>
          <aside className="ds-card sh-detail" aria-label={selected?.component.name ?? t('browse.select')}>
            {!selected ? <p className="ds-hint">{t('browse.select')}</p> : (() => {
              const c = selected.component; const m = registry.get(c.type.id)?.manifest;
              const lin = lineageSets(graph.edges, c.id);
              const name = (id: string) => cur?.components[id]?.component.name ?? id;
              return <>
                <div className="ds-row"><TypeIcon typeId={c.type.id} tinted size={22} /><h2 className="ds-h3 ds-grow">{c.name}</h2></div>
                <StatusPill locale={locale} freshness={snap.statuses[c.id]?.freshness} />
                {m && <p className="ds-hint" style={{ margin: 0 }}>{L(m.description)}</p>}
                <InputDots lc={selected} />
                <div className="sh-detail__ports">
                  {m?.ports.inputs.map(p => <PortLabel key={'i' + p.name} contract={p.contract} label={`${t('c.input')}: ${L(p.label)}`} fill="hollow" />)}
                  {m?.ports.outputs.map(p => <PortLabel key={'o' + p.name} contract={p.contract} label={`${t('c.output')}: ${L(p.label)}`} />)}
                </div>
                <div><p className="ds-caps">{t('browse.upstream')}</p><p className="sh-detail__list">{[...lin.up].map(name).join(', ') || '—'}</p></div>
                <div><p className="ds-caps">{t('browse.downstream')}</p><p className="sh-detail__list">{[...lin.down].map(name).join(', ') || '—'}</p></div>
                <div className="ds-row">
                  <Button variant="primary" onClick={() => navigate(R.component(c.workspace, c.id))}>{t('c.open')}</Button>
                  <Button icon={I.connections} onClick={() => navigate(R.connections(c.workspace, c.id, 'lineage'))}>{t('browse.openLineage')}</Button>
                </div>
              </>;
            })()}
          </aside>
        </div>
        {snap.workspaces.filter(w => w.id !== cur?.workspace.id).length > 0 && (
          <div className="sh-wsgrid">{snap.workspaces.filter(w => w.id !== cur?.workspace.id).map(w => (
            <a key={w.id} href={`#/w/${encodeURIComponent(w.id)}`} className="ds-card is-clickable sh-wscard"><WsChip name={w.name} index={snap.workspaces.indexOf(w)} /><span className="ds-grow"><span className="sh-wscard__name">{w.name}</span><span className="sh-wscard__meta">{t('ws.components', { n: w.components })}</span></span></a>
          ))}</div>
        )}
      </>}
    </div>
  );
}

// ---------- E01-F03-S03: Start from (workspace templates) ----------
function StartFrom() {
  const { t, snap, runtime, registry, locale, navigate, activeWs } = useShell();
  const toast = useToast();
  const [busy, setBusy] = useState<TemplateId | null>(null);
  const start = async (id: TemplateId) => {
    setBusy(id);
    try {
      let ws = snap.current?.workspace.id ?? activeWs;
      // "Nowy dom" starts its own workspace unless the open one is still empty
      if (id === 'new-house' && ws && snap.current?.workspace.id === ws && Object.keys(snap.current.components).length > 0) ws = undefined;
      if (!ws) ws = await runtime.createWorkspace({ name: id === 'new-house' ? (locale === 'pl' ? 'Nowy dom' : 'New house') : (locale === 'pl' ? 'Mój dom' : 'My house') });
      else if (snap.current?.workspace.id !== ws) await runtime.openWorkspace(ws);
      const state = runtime.getSnapshot().current!;
      // H-02: the start cards apply the matching predefined workflow with its starter components (one changeset);
      // the R1 template plan stays as fallback for a template without a flow
      const def = flowForTemplate(id);
      if (def) {
        const fp = planApplyFlow(state, registry, def, { starters: true, locale });
        runtime.transact(fp.label, fp.commands as never);
        // open the editor of the template's focus component (the floor plan, the site …), not the connections canvas
        const tpl = TEMPLATES.find(x => x.id === id);
        const at = Math.max(0, def.starters?.findIndex(s => s.key === tpl?.focus) ?? 0);
        navigate(R.component(ws, fp.created[at] ?? fp.created[0]));
        toast({ text: `${t('start.created', { n: fp.created.length, k: fp.wired.length })} ${TEMPLATES.find(x => x.id === id)?.next[locale] ?? ''}`, action: { label: t('c.undo'), onClick: () => runtime.undo() } });
      } else {
        const plan = planTemplate(id, state, registry, locale);
        runtime.transact(plan.label, plan.commands as never);       // one changeset = one undo step
        navigate(R.component(ws, plan.focus));
        toast({ text: `${t('start.created', { n: Object.keys(plan.created).length, k: plan.wired.length })} ${plan.next}`, action: { label: t('c.undo'), onClick: () => runtime.undo() } });
      }
    } catch (e) { toast({ text: `${t('err.action')} ${(e as Error).message}`, tone: 'danger' }); }
    finally { setBusy(null); }
  };
  return (
    <section aria-labelledby="h-start">
      <h2 id="h-start" className="ds-caps">{t('start.title')}</h2>
      <div className="sh-startgrid">
        {TEMPLATES.map(tp => (
          <button key={tp.id} type="button" className={'ds-card is-clickable sh-startcard' + (tp.primary ? ' sh-startcard--primary' : '')} data-template={tp.id} disabled={!!busy} onClick={() => void start(tp.id)} aria-busy={busy === tp.id}>
            <span className="sh-startcard__title">{tp.title[locale]}</span>
            <span className="sh-startcard__lead">{tp.lead[locale]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
