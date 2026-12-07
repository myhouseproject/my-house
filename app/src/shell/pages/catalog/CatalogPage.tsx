// Catalog page (#/catalog, rail "Catalog"; ux-v2 spec §3.3, plan S6e). One place to browse what the open project can
// use: products (tiles, finishes, fittings, furniture, doors, windows) and wall, slab and opening types – search,
// category chips, Size / Supplier / Price filters, a details panel with the properties and where the entry is used,
// "Add product" (your own product, kept in the project's catalog part) and "Use this catalog" for the parts that take
// products (the existing connection between parts). Reads the catalog part's published products and types (ProductRef
// 1.1, TypeLibrary 1.1); every change is a command on the catalog part (undo, history). Loaded lazily (misc.tsx).
import { bindUndo } from '../../undoBind';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { ComponentId } from '../../../core/model';
import { Button, Dialog, I, Icon, Input, SearchBox, Select, Skeleton, StateView, cx, detailsText } from '../../../sdk/ui/kit';
import { useShell } from '../../context';
import { notify } from '../../notify/notify';
import { R } from '../../router';
import { contractsCompatible } from '../../canvas/graph';
import { connectOneStep } from '../../connect';
import { GROUPS, LOCAL_CATEGORIES, consumersOf, createCatalogCommands, entriesOf, facets, filterEntries, newId, thickness, usesOf, type Consumer, type Entry, type Filter, type Group, type PriceFilter, type SourceKind, type Use, type Category } from './model';
import './catalog.css';

export const LIBRARY_TYPE = 'myhouse.library';
const fmtMoney = (v: number) => v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CatalogPage() {
  const { t, snap, runtime, registry, navigate } = useShell();
  const state = snap.current;
  const ws = state?.workspace;
  const libs = useMemo(() => Object.values(state?.components ?? {}).map(lc => lc.component)
    .filter(c => c.type.id === LIBRARY_TYPE && !c.lifecycle.deleted).sort((a, b) => a.name.localeCompare(b.name)), [state]);
  const [libPick, setLibPick] = useState<string>('');
  const lib = libs.find(c => c.id === libPick) ?? libs[0];
  const head = (actions?: JSX.Element) => <header className="pj-head cat-head">
    <div className="ds-grow"><h1 className="pj-h1">{t('cat.title')}</h1><p className="pj-lead">{t('cat.lead')}</p></div>
    {actions && <div className="pj-head__actions">{actions}</div>}
  </header>;

  if (!ws || !state) return <div className="sh-page pj-page cat-page">{head()}
    {snap.loading ? <StateView kind="loading" text={t('cat.loading')} /> : <StateView kind="empty" icon={I.library} title={t('cat.noProject')} text={t('cat.noProjectText')}
      primary={{ label: t('cat.toProjects'), onClick: () => navigate(R.projects()), testId: 'cat-to-projects' }} />}
  </div>;

  /** One changeset: the catalog part (it starts with the basic catalog) and, for "Start empty", its clearing – one
   *  Undo returns to a project without a catalog. */
  const create = (empty: boolean) => {
    try {
      const id = newId(t('cat.title'), Object.keys(state.components));
      runtime.transact(t('cat.created'), createCatalogCommands(ws.id, id, t('cat.title'), LIBRARY_TYPE, empty));
      setLibPick(id);
      notify({ kind: 'result', text: t('cat.created'), undo: bindUndo(runtime, t) });
    } catch (e) { notify({ kind: 'error', text: t('cat.createFailed'), details: detailsText(e) }); }
  };
  if (!lib) return <div className="sh-page pj-page cat-page">{head()}
    <StateView kind="empty" icon={I.library} title={t('cat.none')} text={t('cat.noneText')}
      primary={registry.get(LIBRARY_TYPE) ? { label: t('cat.startBasic'), onClick: () => create(false), testId: 'cat-start-basic' } : undefined}
      secondary={registry.get(LIBRARY_TYPE) ? { label: t('cat.startEmpty'), onClick: () => create(true), testId: 'cat-start-empty' } : undefined} />
  </div>;

  return <CatalogBody key={lib.id} wsId={ws.id} libId={lib.id} libName={lib.name} libs={libs.map(c => ({ value: c.id, label: c.name }))} onLib={setLibPick} head={head} />;
}

function CatalogBody({ wsId, libId, libName, libs, onLib, head }: {
  wsId: string; libId: ComponentId; libName: string; libs: { value: string; label: string }[]; onLib(id: string): void; head(actions?: JSX.Element): JSX.Element;
}) {
  const { t, snap, runtime, registry, navigate, typeName } = useShell();
  const state = snap.current!;
  const outputs = snap.outputs[libId];
  // ids of the basic catalog (what a new catalog part starts with) – products loaded before sources were recorded
  const basic = useMemo(() => {
    const pl = registry.get(LIBRARY_TYPE);
    try {
      const parts = pl?.definition.create({ workspace: wsId, id: libId, at: '', author: '' } as never, {}) as Record<string, { products?: { id: string }[] }> | undefined;
      return { ids: new Set(Object.values(parts ?? {}).flatMap(p => p?.products?.map(x => x.id) ?? [])), provider: t('cat.basic') };
    } catch { return undefined; }
  }, [registry, wsId, libId, t]);
  const entries = useMemo(() => entriesOf(libId, outputs, basic), [libId, outputs, basic]);
  const [filter, setFilter] = useState<Filter>({ price: 'any' });
  const [selKey, setSelKey] = useState<string | undefined>();
  const [dialog, setDialog] = useState<{ edit?: Entry } | null>(null);
  const shown = useMemo(() => filterEntries(entries, filter), [entries, filter]);
  const { sizes, suppliers, sources } = useMemo(() => facets(entries), [entries]);
  const uses = useMemo(() => usesOf(state, libId, entries.map(e => e.id)), [state, libId, entries]);
  const productContract = registry.get(LIBRARY_TYPE)?.manifest.ports.outputs.find(o => o.name === 'products')?.contract ?? 'ProductRef';
  const consumers = useMemo(() => consumersOf(state, libId, type => (registry.get(type)?.manifest.ports.inputs ?? [])
    .filter(p => contractsCompatible(productContract, p.contract)).map(p => p.name)), [state, libId, registry, productContract]);
  const sel = entries.find(e => e.key === selKey);
  const details = useRef<HTMLElement>(null);
  const filtered = !!(filter.q || filter.group || filter.size || filter.supplier || filter.source || (filter.price && filter.price !== 'any'));
  const counts = useMemo(() => { const m = new Map<Group, number>(); for (const e of entries) m.set(e.group, (m.get(e.group) ?? 0) + 1); return m; }, [entries]);
  const groups = GROUPS.filter(g => counts.get(g));
  const openPart = (part: string, pane?: 'catalog') => navigate(R.component(wsId, part, pane ? { pane } : {}));
  const openEditor = (e?: Entry) => navigate(R.component(wsId, libId, e?.kind === 'product' ? { sel: [`${wsId}/${libId}#${e.id}`], pane: 'props' } : {}));
  /** Picking a card moves focus to the details heading (announced by screen readers, Tab continues in the details). */
  const pick = (key: string) => {
    setSelKey(key);
    requestAnimationFrame(() => {
      if (matchMedia('(max-width: 1023px)').matches) details.current?.scrollIntoView({ block: 'start' });
      details.current?.querySelector<HTMLElement>('[data-testid="cat-detail-name"]')?.focus();
    });
  };

  const connect = (c: Consumer) => {
    const req = { target: { component: c.part, port: c.port }, source: { component: libId, port: 'products' } };
    const chk = runtime.canConnect(req);
    if (!chk.ok) { notify({ kind: 'error', text: t('cat.connectFailed', { name: c.name }), details: detailsText(chk) }); return; }
    // connect and pin as ONE changeset, so the Undo below removes the connection (ux-v2 S6e review)
    void connectOneStep(runtime, req, t('cat.connected', { name: c.name })).then(
      () => notify({ kind: 'result', text: t('cat.connected', { name: c.name }), undo: bindUndo(runtime, t) }),
      e => notify({ kind: 'error', text: t('cat.connectFailed', { name: c.name }), details: detailsText(e) }));
  };

  const onChipsKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const els = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault(); els[(i + (e.key === 'ArrowRight' ? 1 : els.length - 1)) % els.length].focus();
  };

  const loading = outputs === undefined;
  return <div className="sh-page pj-page cat-page">
    {head(<>
      {libs.length > 1 && <Select label={t('cat.part')} value={libId} onChange={onLib} options={libs} />}
      <Button icon={I.edit} onClick={() => openEditor()} data-testid="cat-open-editor">{t('cat.openEditor')}</Button>
      <Button variant="primary" icon={I.create} onClick={() => setDialog({})} data-testid="cat-add">{t('cat.add')}</Button>
    </>)}
    <div className="cat-filters" role="search" aria-label={t('cat.search')}>
      <div className="cat-search"><SearchBox label={t('cat.search')} placeholder={t('cat.searchPh')} value={filter.q ?? ''} onChange={q => setFilter({ ...filter, q })} /></div>
      <Select label={t('cat.size')} value={filter.size ?? ''} placeholder={t('cat.allSizes')} onChange={v => setFilter({ ...filter, size: v || undefined })} options={sizes.map(s => ({ value: s, label: s }))} />
      <Select label={t('cat.supplier')} value={filter.supplier ?? ''} placeholder={t('cat.allSuppliers')} onChange={v => setFilter({ ...filter, supplier: v || undefined })} options={suppliers.map(s => ({ value: s, label: s }))} />
      {sources.length > 1 && <Select label={t('cat.source')} value={filter.source ?? ''} placeholder={t('cat.allSources')} onChange={v => setFilter({ ...filter, source: (v || undefined) as SourceKind | undefined })}
        options={sources.map(k => ({ value: k, label: t(`cat.src.${k}`) }))} />}
      <Select label={t('cat.price')} value={filter.price ?? 'any'} onChange={v => setFilter({ ...filter, price: v as PriceFilter })}
        options={(['any', 'with', 'without'] as const).map(v => ({ value: v, label: t(`cat.price.${v}`) }))} />
    </div>
    <div className="cat-chips" role="group" aria-label={t('cat.groups')} onKeyDown={onChipsKey}>
      {[undefined, ...groups].map(g => <button key={g ?? 'all'} type="button" className={cx('ds-chip', filter.group === g && 'is-on')} aria-pressed={filter.group === g}
        data-testid={`cat-chip-${g ?? 'all'}`} onClick={() => setFilter({ ...filter, group: g })}>
        {t(`cat.g.${g ?? 'all'}`)} <span className="cat-count">{g ? counts.get(g) : entries.length}</span></button>)}
      <span className="cat-shown" role="status" data-testid="cat-shown">{t('cat.shown', { n: shown.length, total: entries.length })}</span>
    </div>
    <div className="cat-body">
      <section className="cat-results" aria-label={t('cat.results')}>
        {loading ? <Skeleton rows={4} height={88} />
          : !entries.length ? <StateView kind="empty" text={t('cat.empty')} primary={{ label: t('cat.add'), onClick: () => setDialog({}) }} />
          : !shown.length ? <div className="ds-state ds-state--empty ds-state--compact">
            <p className="ds-state__text">{filter.q ? t('cat.nothing', { q: filter.q }) : t('cat.nothingFilters')}</p>
            {filtered && <Button size="sm" onClick={() => setFilter({ price: 'any' })} data-testid="cat-clear">{t('cat.clear')}</Button>}
          </div>
          : <ul className="cat-grid">{shown.map(e => <li key={e.key}><EntryCard e={e} on={e.key === selKey} used={uses.get(e.id)?.length ?? 0} onPick={() => pick(e.key)} /></li>)}</ul>}
      </section>
      <aside ref={details} className="cat-details" aria-label={t('cat.details')} data-testid="cat-details">
        {sel ? <Details e={sel} uses={uses.get(sel.id) ?? []} consumers={consumers} libName={libName} typeName={typeName}
          onOpenPart={openPart} onConnect={connect} onEdit={() => setDialog({ edit: sel })} onMore={() => openEditor(sel)} />
          : <p className="cat-hint">{t('cat.pick')}</p>}
      </aside>
    </div>
    {dialog && <ProductDialog wsId={wsId} libId={libId} libName={libName} edit={dialog.edit} taken={entries.filter(e => e.kind === 'product').map(e => e.id)}
      onClose={() => setDialog(null)} onSaved={id => { setDialog(null); setFilter({ price: 'any' }); setSelKey(`${libId}:product:${id}`); }} />}
  </div>;
}

function Swatch({ e }: { e: Entry }) {
  const c = e.product?.paint?.hex ?? e.product?.color;
  if (e.layers) return <span className="cat-swatch cat-swatch--layers" aria-hidden="true">{e.layers.map((l, i) => <span key={i} style={{ flexGrow: l.thickness_mm }} />)}</span>;
  if (e.opening) return <span className="cat-swatch" aria-hidden="true"><Icon d={e.opening.kind === 'door' ? 'M5 21V4h9v17M14 21a9 9 0 0 0-9-9' : 'M4 9h16v6H4zM12 9v6'} size={28} /></span>;
  return <span className="cat-swatch" aria-hidden="true" style={c ? { background: c } : undefined} />;
}

function kindText(t: ReturnType<typeof useShell>['t'], e: Entry): string {
  if (e.kind === 'wallType') return t('cat.k.wallType');
  if (e.kind === 'slabType') return t('cat.k.slabType');
  if (e.kind === 'openingType') return t(e.opening?.kind === 'door' ? 'cat.k.door' : 'cat.k.window');
  return t(`cat.c.${e.category ?? 'other'}`);
}

/** "Your own product…", "From Basic catalog", "Tiles Ltd feed, fetched 2026-11-30" (E35 adds external providers). */
function sourceText(t: ReturnType<typeof useShell>['t'], e: Entry): string {
  const s = e.source;
  if (s.kind === 'local') return t('cat.p.source.local');
  if (s.kind === 'library') return s.provider ? t('cat.p.source.library', { provider: s.provider }) : t('cat.p.source.libraryAny');
  return s.fetchedAt ? t('cat.p.source.external', { provider: s.provider ?? '?', date: s.fetchedAt.slice(0, 10) }) : t('cat.p.source.externalNoDate', { provider: s.provider ?? '?' });
}

function EntryCard({ e, on, used, onPick }: { e: Entry; on: boolean; used: number; onPick(): void }) {
  const { t } = useShell();
  return <button type="button" className={cx('cat-card', on && 'is-on')} aria-current={on || undefined} onClick={onPick} data-testid={`cat-card-${e.kind}-${e.id}`}>
    <Swatch e={e} />
    <span className="cat-card__name">{e.name}</span>
    <span className="cat-card__meta">{[kindText(t, e), e.supplier, e.size].filter(Boolean).join(' · ')}</span>
    <span className="cat-card__meta">{e.kind === 'product' ? (e.price ? t('cat.p.priceVal', { amount: fmtMoney(e.price.amount), unit: t(`cat.unit.${e.price.unit}`), date: e.price.date }) : t('cat.noPrice')) : ''}
      {used > 0 && <span className="cat-used"> · {t('cat.usedN', { n: used })}</span>}</span>
    {e.kind === 'product' && e.source.kind === 'local' && <span className="cat-badge">{t('cat.local')}</span>}
  </button>;
}

function Details({ e, uses, consumers, libName, typeName, onOpenPart, onConnect, onEdit, onMore }: {
  e: Entry; uses: Use[]; consumers: Consumer[]; libName: string; typeName(id: string): string;
  onOpenPart(part: string, pane?: 'catalog'): void; onConnect(c: Consumer): void; onEdit(): void; onMore(): void;
}) {
  const { t } = useShell();
  const p = e.product;
  const rows: [string, string][] = [];
  const add = (k: Parameters<typeof t>[0], v: string | number | undefined) => { if (v !== undefined && v !== '') rows.push([t(k), String(v)]); };
  add('cat.p.category', kindText(t, e));
  if (p) {
    add('cat.p.supplier', p.supplier); add('cat.p.manufacturer', p.manufacturer); add('cat.p.collection', p.collection); add('cat.p.code', p.sku);
    add('cat.p.nominal', p.nominal); add('cat.p.actual', p.actual_mm ? `${p.actual_mm.w} × ${p.actual_mm.h} mm` : undefined);
    add('cat.p.thickness', p.thickness_mm !== undefined ? `${p.thickness_mm} mm` : undefined);
    add('cat.p.pack', p.pack ? (p.pack.m2 ? t('cat.p.packValM2', { pcs: p.pack.pcs, m2: p.pack.m2 }) : t('cat.p.packVal', { pcs: p.pack.pcs })) : undefined);
    add('cat.p.finish', p.finish); add('cat.p.colour', p.colour);
    add('cat.p.price', e.price ? t('cat.p.priceVal', { amount: fmtMoney(e.price.amount), unit: t(`cat.unit.${e.price.unit}`), date: e.price.date }) : t('cat.noPrice'));
    add('cat.p.source', e.price?.source);
    add('cat.p.status', p.status ? t(`cat.status.${p.status}`) : undefined);
    add('cat.p.where', sourceText(t, e));
  }
  if (e.opening) add('cat.p.size', `${e.opening.width_mm} × ${e.opening.height_mm} mm`);
  if (e.layers) add('cat.p.total', `${thickness(e.layers)} mm`);
  return <div className="cat-detail">
    <div className="cat-detail__head"><Swatch e={e} /><div><h2 className="cat-h2" tabIndex={-1} data-testid="cat-detail-name">{e.name}</h2><p className="cat-hint">{e.kind === 'product' ? libName : kindText(t, e)}</p></div></div>
    <section aria-labelledby="cat-props-h">
      <h3 id="cat-props-h" className="cat-h3">{t('cat.props')}</h3>
      <dl className="cat-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {e.layers && <><h4 className="cat-h4">{t('cat.p.layers')}</h4><ol className="cat-layers">{e.layers.map((l, i) => <li key={i}>{t('cat.layerRow', { t: l.thickness_mm, m: l.material })}</li>)}</ol></>}
    </section>
    <section aria-labelledby="cat-used-h" data-testid="cat-used">
      <h3 id="cat-used-h" className="cat-h3">{t('cat.used')}</h3>
      {uses.length ? <><ul className="cat-list">{uses.map(u => <li key={u.part}>
        <Button size="sm" variant="ghost" onClick={() => onOpenPart(u.part)} data-testid={`cat-used-${u.part}`}>{u.name}</Button>
        <span className="cat-hint">{typeName(u.type)}{u.direct ? '' : ` · ${t('cat.usedIndirect')}`}</span></li>)}</ul>
        <p className="cat-hint">{t('cat.usedHint')}</p></> : <p className="cat-hint" data-testid="cat-used-none">{t('cat.usedNone')}</p>}
    </section>
    {e.kind === 'product' && <section aria-labelledby="cat-usein-h">
      <h3 id="cat-usein-h" className="cat-h3">{t('cat.useIn')}</h3>
      {consumers.length ? <><p className="cat-hint">{t('cat.useInLead')}</p><ul className="cat-list">{consumers.map(c => <li key={c.part + c.port}>
        <span className="cat-consumer">{c.name}<span className="cat-hint"> · {typeName(c.type)}</span></span>
        {c.connected
          ? <Button size="sm" onClick={() => onOpenPart(c.part, 'catalog')} aria-label={t('cat.inCatalogPaneNamed', { name: c.name })} data-testid={`cat-open-pane-${c.part}`}>{t('cat.inCatalogPane')}</Button>
          : <Button size="sm" variant="primary" onClick={() => onConnect(c)} aria-label={t('cat.connectNamed', { name: c.name })} data-testid={`cat-connect-${c.part}`}>{t('cat.connect')}</Button>}
      </li>)}</ul></> : <p className="cat-hint">{t('cat.useInNone')}</p>}
    </section>}
    <div className="cat-actions">
      {e.kind === 'product' && <Button onClick={onEdit} icon={I.edit} data-testid="cat-edit">{t('cat.edit')}</Button>}
      <Button variant="ghost" onClick={onMore}>{e.kind === 'product' ? t('cat.more') : t('cat.editType')}</Button>
    </div>
  </div>;
}

function ProductDialog({ wsId, libId, libName, edit, taken, onClose, onSaved }: {
  wsId: string; libId: string; libName: string; edit?: Entry; taken: string[]; onClose(): void; onSaved(id: string): void;
}) {
  const { t, runtime } = useShell();
  const p = edit?.product;
  const [f, setF] = useState({
    name: p?.name ?? '', category: p?.category ?? 'tile', supplier: p?.supplier ?? '', nominal: p?.nominal ?? '',
    w: p?.actual_mm ? String(p.actual_mm.w) : '', h: p?.actual_mm ? String(p.actual_mm.h) : '', amount: '', unit: 'm2', source: '',
  });
  const [tried, setTried] = useState(false);
  const nameRef = useRef<HTMLDivElement>(null);
  useEffect(() => { nameRef.current?.querySelector('input')?.focus(); }, []);
  const num = (s: string) => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) && v > 0 ? v : undefined; };
  const amount = num(f.amount);
  const errs = {
    name: !f.name.trim() ? t('cat.f.nameErr') : undefined,
    amount: f.amount.trim() && amount === undefined ? t('cat.f.amountErr') : undefined,
    source: amount !== undefined && !f.source.trim() ? t('cat.f.sourceErr') : undefined,
  };
  const save = () => {
    setTried(true);
    if (errs.name || errs.amount || errs.source) return;
    const w = num(f.w), h = num(f.h);
    const fields = {
      name: f.name.trim(), category: f.category,
      ...(f.supplier.trim() ? { supplier: f.supplier.trim() } : {}), ...(f.nominal.trim() ? { nominal: f.nominal.trim() } : {}),
      ...(w && h ? { actual_mm: { w, h } } : {}),
    };
    const price = amount !== undefined ? { amount, currency: 'PLN', unit: f.unit, date: new Date().toISOString().slice(0, 10), source: f.source.trim() } : undefined;
    const target = `${wsId}/${libId}`;
    try {
      if (edit) {
        const unset = (['supplier', 'nominal', 'actual_mm'] as const).filter(k => !(k in fields));
        const cmds = [{ type: 'library.updateProduct', target, payload: { id: edit.id, patch: fields, ...(unset.length ? { unset } : {}) } },
          ...(price ? [{ type: 'library.addPrice', target, payload: { id: edit.id, price } }] : [])];
        runtime.transact(t('cat.saved', { name: fields.name }), cmds as never);
        notify({ kind: 'result', text: t('cat.saved', { name: fields.name }), undo: bindUndo(runtime, t) });
        onSaved(edit.id);
      } else {
        const id = newId(fields.name, taken);
        runtime.dispatch({ type: 'library.putProduct', target, label: t('cat.added', { name: fields.name }),
          payload: { id, ...fields, prices: price ? [price] : [], assets: [], tags: [], status: 'project' } } as never);
        notify({ kind: 'result', text: t('cat.added', { name: fields.name }), undo: bindUndo(runtime, t) });
        onSaved(id);
      }
    } catch (e) { notify({ kind: 'error', text: t('cat.saveFailed'), details: detailsText(e) }); }
  };
  const err = (k: keyof typeof errs) => (tried ? errs[k] : undefined);
  return <Dialog open onClose={onClose} title={edit ? t('cat.dlg.edit', { name: edit.name }) : t('cat.dlg.add')} subtitle={t('cat.dlg.lead', { lib: libName })} width={720}
    footer={<><Button onClick={onClose}>{t('cat.cancel')}</Button><Button variant="primary" onClick={save} data-testid="cat-dlg-save">{t('cat.save')}</Button></>}>
    <form className="cat-form" onSubmit={e => { e.preventDefault(); save(); }} data-testid="cat-dialog">
      <div ref={nameRef} className="cat-form__wide"><Input label={t('cat.f.name')} required value={f.name} error={err('name')} onChange={e => setF({ ...f, name: e.target.value })} data-testid="cat-f-name" /></div>
      <Select label={t('cat.f.category')} value={f.category} onChange={v => setF({ ...f, category: v as Category })} options={LOCAL_CATEGORIES.map(c => ({ value: c, label: t(`cat.c.${c}`) }))} />
      <Input label={t('cat.f.supplier')} value={f.supplier} onChange={e => setF({ ...f, supplier: e.target.value })} />
      <Input label={t('cat.f.nominal')} hint={t('cat.f.nominalHint')} value={f.nominal} onChange={e => setF({ ...f, nominal: e.target.value })} data-testid="cat-f-nominal" />
      <div className="cat-form__pair">
        <Input label={t('cat.f.width')} suffix="mm" inputMode="decimal" value={f.w} onChange={e => setF({ ...f, w: e.target.value })} data-testid="cat-f-w" />
        <Input label={t('cat.f.height')} suffix="mm" inputMode="decimal" value={f.h} onChange={e => setF({ ...f, h: e.target.value })} data-testid="cat-f-h" />
      </div>
      <Input label={t('cat.f.amount')} inputMode="decimal" value={f.amount} error={err('amount')} onChange={e => setF({ ...f, amount: e.target.value })} data-testid="cat-f-amount" />
      <Select label={t('cat.f.per')} value={f.unit} onChange={v => setF({ ...f, unit: v })} options={(['m2', 'pcs', 'pack', 'm', 'l', 'kg'] as const).map(u => ({ value: u, label: t(`cat.unit.${u}`) }))} />
      <div className="cat-form__wide"><Input label={t('cat.f.source')} hint={t('cat.f.sourceHint')} value={f.source} error={err('source')} onChange={e => setF({ ...f, source: e.target.value })} data-testid="cat-f-source" /></div>
      <button type="submit" hidden />
    </form>
  </Dialog>;
}
