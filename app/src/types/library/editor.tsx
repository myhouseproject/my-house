// Library hub (E31-F01-S05): sections Produkty / Materiały / Typy przegród / Otwory / Symbole / Szablony / Wzory,
// filters (category, size, supplier, price, used in workspace), a detail pane with prices (date + source), files,
// textures, the 3D model import (E31-F01-S06) and "Użyte w" (downstream lineage; click opens the component).
// Every edit is a command; import/export of library part files (scripts/import-legacy-library.ts writes them).
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, hostExtras, inputPayloads, readPart } from '../../sdk';
import { L, ProvenanceGlyph } from '../../sdk/ui';
import { CATEGORIES, CATEGORY_LABEL, FINISH_SPEC, LIBRARY, LibraryPart, latestPrice, pricePerM2, slug, uniqueId, type Collection, type Product } from './model';
import { filterProducts, usedIn, type ProductFilter } from './usage';
import { DEMO_LIBRARY } from './fixtures';
import { STARTER_NAME } from './starter';
import { SpecForm } from './specform';
import { AssembliesSection } from './assemblies-editor';
import './library.css';

const SECTIONS: { id: Collection; pl: string; en: string }[] = [
  { id: 'products', pl: 'Produkty', en: 'Products' }, { id: 'materials', pl: 'Materiały', en: 'Materials' },
  { id: 'assemblies', pl: 'Typy przegród', en: 'Assemblies' }, { id: 'openingTypes', pl: 'Typy otworów', en: 'Opening types' },
  { id: 'symbols', pl: 'Symbole', en: 'Symbols' }, { id: 'templates', pl: 'Szablony', en: 'Templates' }, { id: 'patterns', pl: 'Wzory układu', en: 'Patterns' },
];
const money = (v: number, l: 'pl' | 'en') => v.toLocaleString(l === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const num = (s: string): number | undefined => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) ? v : undefined; };

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function LibraryEditor(props: EditorProps) {
  const { component, locale, dispatch, project, openComponent, blobUrl, select, selection } = props;
  const t = L(locale);
  const frame = frameOf(props), host = hostExtras(props);
  const ro = !!frame?.readOnly;
  const lib = LibraryPart.parse(readPart<LibraryPart>(component.parts, LIBRARY));
  const [section, setSection] = useState<Collection>('products');
  const [filter, setFilter] = useState<ProductFilter>({});
  const sel = selection.map(u => u.split('#').pop()!).find(id => lib.products.some(p => p.id === id));
  const [picked, setPicked] = useState<string | undefined>(sel);
  const current = lib.products.find(p => p.id === (sel ?? picked));
  const uses = useMemo(() => usedIn(project, component.component.id, lib), [project, component.component.id, lib]);
  const shown = filterProducts(lib.products, filter, uses, p => latestPrice(p)?.amount);
  const fileInput = useRef<HTMLInputElement>(null);
  const priceFiles = inputPayloads<{ files: { blob: string; name: string }[] }>(props.inputs, 'pricelists').flatMap(x => x.files ?? []);
  const run = (type: string, payload: unknown) => { if (!ro) dispatch(type, payload as Json); };
  /** Several own commands as one undo step (host transact), else one by one. */
  const applyCmds = (label: string, cmds: { type: string; payload: unknown }[]) => {
    if (ro || !cmds.length) return;
    if (cmds.length === 1) { dispatch(cmds[0].type, cmds[0].payload as Json, { label }); return; }
    const target = `${component.component.workspace}/${component.component.id}`;
    if (props.transact) props.transact(label, cmds.map(c => ({ type: c.type, target, payload: c.payload as Json })));
    else for (const c of cmds) dispatch(c.type, c.payload as Json, { label });
  };
  const pick = (id: string) => { setPicked(id); select([`${component.component.workspace}/${component.component.id}#${id}`]); };

  const suppliers = [...new Set(lib.products.flatMap(p => [p.supplier, p.manufacturer]).filter(Boolean) as string[])].sort();
  const sizes = [...new Set(lib.products.map(p => p.nominal).filter(Boolean) as string[])].sort();

  const importFile = async (f: File) => {
    try {
      const text = await f.text();
      let data: unknown;
      if (/\.ya?ml$/i.test(f.name)) data = (await import('js-yaml')).load(text);
      else data = JSON.parse(text);
      const libData = (data as { library?: unknown })?.library ?? data;
      const parsed = LibraryPart.safeParse(libData);
      if (!parsed.success) throw new Error(parsed.error.issues.slice(0, 2).map(i => `${i.path.join('.')}: ${i.message}`).join('; '));
      run('library.import', { library: parsed.data, mode: 'merge' });
      frame?.notify(t(`Zaimportowano ${parsed.data.products.length} produktów`, `Imported ${parsed.data.products.length} products`), 'success');
    } catch (e) { frame?.notify((e as Error).message, 'danger'); host.notify?.((e as Error).message); }
  };

  const newProduct = () => {
    const name = t('Nowy produkt', 'New product');
    const id = uniqueId(slug(name), lib.products.map(p => p.id));
    run('library.putProduct', { id, name, category: filter.category ?? 'tile', prices: [], assets: [], tags: [], status: 'project' });
    pick(id);
  };

  return (
    <div className="lib">
      <nav className="lib-nav" aria-label={t('Sekcje biblioteki', 'Library sections')}>
        {SECTIONS.map(s => (
          <button key={s.id} aria-current={section === s.id} onClick={() => setSection(s.id)}>
            <span>{s[locale]}</span><span className="meta">{lib[s.id].length}</span>
          </button>))}
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button className="lib-btn" disabled={ro} onClick={() => fileInput.current?.click()}>{t('Importuj plik biblioteki', 'Import library file')}</button>
          <input ref={fileInput} type="file" accept=".json,.yaml,.yml" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
          <button className="lib-btn" onClick={() => download(`${slug(component.component.name)}.library.json`, JSON.stringify({ library: lib }, null, 2))}>{t('Eksportuj', 'Export')}</button>
          {lib.products.length > 0 && <button className="lib-btn" disabled={ro} title={t('Usuwa wszystkie produkty i typy (można cofnąć).', 'Removes all products and types (can be undone).')}
            onClick={() => { run('library.clear', {}); frame?.notify(t('Biblioteka wyczyszczona – Cofnij przywraca katalog.', 'Library cleared – Undo restores the catalogue.'), 'neutral'); }}>{t('Wyczyść / zacznij od pustej', 'Clear / start empty')}</button>}
          <span className="meta">{t('Wersja biblioteki', 'Library revision')} {lib.revision}</span>
          {priceFiles.length > 0 && <div><h3 style={{ fontSize: 13, margin: '8px 0 2px' }}>{t('Cenniki', 'Price lists')}</h3>
            <ul style={{ margin: 0, paddingLeft: 16 }}>{priceFiles.map(f => <li key={f.blob}><a href={blobUrl(f.blob)} target="_blank" rel="noreferrer">{f.name}</a></li>)}</ul>
            <p className="meta">{t('Wpisując cenę podaj plik jako źródło.', 'When entering a price, name the file as its source.')}</p></div>}
        </div>
      </nav>

      {section === 'products' ? <>
        <main className="lib-main">
          <div className="lib-bar" role="search">
            <label>{t('Szukaj', 'Search')}<input value={filter.text ?? ''} onChange={e => setFilter({ ...filter, text: e.target.value })} placeholder={t('nazwa, kod, kolekcja…', 'name, code, collection…')} /></label>
            <label>{t('Kategoria', 'Category')}<select value={filter.category ?? ''} onChange={e => setFilter({ ...filter, category: e.target.value || undefined })}>
              <option value="">{t('wszystkie', 'all')}</option>{CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c][locale]}</option>)}</select></label>
            <label>{t('Format', 'Size')}<select value={filter.size ?? ''} onChange={e => setFilter({ ...filter, size: e.target.value || undefined })}>
              <option value="">{t('wszystkie', 'all')}</option>{sizes.map(s => <option key={s}>{s}</option>)}</select></label>
            <label>{t('Dostawca / producent', 'Supplier')}<select value={filter.supplier ?? ''} onChange={e => setFilter({ ...filter, supplier: e.target.value || undefined })}>
              <option value="">{t('wszyscy', 'all')}</option>{suppliers.map(s => <option key={s}>{s}</option>)}</select></label>
            <label>{t('Cena od', 'Price from')}<input inputMode="decimal" size={6} value={filter.priceMin ?? ''} onChange={e => setFilter({ ...filter, priceMin: num(e.target.value) })} /></label>
            <label>{t('do', 'to')}<input inputMode="decimal" size={6} value={filter.priceMax ?? ''} onChange={e => setFilter({ ...filter, priceMax: num(e.target.value) })} /></label>
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={!!filter.usedOnly} onChange={e => setFilter({ ...filter, usedOnly: e.target.checked })} />{t('użyte w obszarze', 'used in workspace')}</label>
            <button className="lib-btn primary" disabled={ro} onClick={newProduct}>{t('+ Produkt', '+ Product')}</button>
          </div>
          {shown.length ? <div className="lib-grid" role="list">
            {shown.map(p => {
              const lp = latestPrice(p), m2 = pricePerM2(p), n = uses.get(p.id)?.length ?? 0;
              const img = p.texture?.blob ?? p.assets.find(a => a.kind === 'image')?.blob;
              return (
                <button key={p.id} role="listitem" className="lib-card" aria-pressed={current?.id === p.id} onClick={() => pick(p.id)}>
                  <div className="lib-swatch" style={img ? { backgroundImage: `url("${blobUrl(img)}")` } : p.color || p.paint?.hex ? { background: p.paint?.hex ?? p.color } : undefined}>{img ? '' : <span>{CATEGORY_LABEL[p.category][locale]}{p.paint ? ` · ${p.paint.code}` : ''}</span>}</div>
                  <b>{p.name}</b>
                  <span className="meta">{[p.manufacturer, p.nominal, p.actual_mm ? `${p.actual_mm.w}×${p.actual_mm.h} mm` : undefined].filter(Boolean).join(' · ')}</span>
                  <span className="meta"><ProvenanceGlyph status={p.status} locale={locale} variant="dot" /> {lp ? `${money(lp.amount, locale)} zł/${lp.unit === 'm2' ? 'm²' : lp.unit}${m2 && lp.unit !== 'm2' ? ` (${money(m2, locale)} zł/m²)` : ''} · ${lp.date}` : t('brak ceny', 'no price')}{n ? ` · ${t('użyty', 'used')} ${n}×` : ''}</span>
                </button>);
            })}
          </div> : <div className="lib-empty">{lib.products.length ? t('Żaden produkt nie spełnia filtrów.', 'No product matches the filters.') : <>
            <p>{t('Biblioteka jest pusta. Dodaj produkt, zaimportuj plik biblioteki albo wczytaj katalog.', 'The library is empty. Add a product, import a library file or load a catalogue.')}</p>
            <button className="lib-btn primary" disabled={ro} onClick={() => run('library.loadStarter', {})}>{t(`Wczytaj „${STARTER_NAME.pl}”`, `Load “${STARTER_NAME.en}”`)}</button>{' '}
            <button className="lib-btn" disabled={ro} onClick={() => run('library.import', { library: DEMO_LIBRARY, mode: 'merge' })}>{t('Wczytaj przykładową bibliotekę', 'Load sample library')}</button>
          </>}</div>}
        </main>
        <aside className="lib-pane" aria-label={t('Szczegóły produktu', 'Product details')}>
          {current ? <ProductPane key={current.id} p={current} {...{ locale, run, ro, uses: uses.get(current.id) ?? [], openComponent, blobUrl, host, notify: frame?.notify }} /> : <p className="meta">{t('Wybierz produkt, aby zobaczyć szczegóły, ceny i gdzie jest użyty.', 'Pick a product to see details, prices and where it is used.')}</p>}
        </aside>
      </> : <main className="lib-main" style={{ gridColumn: 'span 2' }}>{section === 'assemblies'
        ? <AssembliesSection lib={lib} locale={locale} ro={ro} apply={applyCmds} />
        : <Section section={section} lib={lib} locale={locale} run={run} ro={ro} />}</main>}
    </div>);
}

type Run = (type: string, payload: unknown) => void;

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? 'wide' : undefined}>{label}{children}</label>;
}

function ProductPane({ p, locale, run, ro, uses, openComponent, blobUrl, host, notify }: {
  p: Product; locale: 'pl' | 'en'; run: Run; ro: boolean; uses: { component: string; name: string; type: string; direct: boolean }[];
  openComponent?: EditorProps['openComponent']; blobUrl: (p: string) => string; host: ReturnType<typeof hostExtras>; notify?: (m: string, tone?: 'neutral' | 'success' | 'warning' | 'danger') => void;
}) {
  const t = L(locale);
  const [price, setPrice] = useState({ amount: '', unit: p.category === 'tile' || p.category === 'board' ? 'm2' : 'pcs', date: today(), source: '', supplier: p.supplier ?? '' });
  const [busy, setBusy] = useState('');
  const files = useRef<HTMLInputElement>(null), model = useRef<HTMLInputElement>(null);
  const [assetKind, setAssetKind] = useState<'image' | 'texture' | 'datasheet'>('image');
  const set = (patch: Record<string, unknown>, unset: string[] = []) => run('library.updateProduct', { id: p.id, patch, ...(unset.length ? { unset } : {}) });
  const text = (k: keyof Product, v: string) => (v.trim() ? set({ [k]: v.trim() }) : set({}, [k]));
  const blurText = (k: keyof Product) => ({ defaultValue: (p[k] as string | undefined) ?? '', disabled: ro, onBlur: (e: { target: { value: string } }) => { if (e.target.value.trim() !== ((p[k] as string | undefined) ?? '')) text(k, e.target.value); } });
  const dimPair = (k: 'actual_mm', a: 'w' | 'h', v: string) => {
    const n = num(v), cur = p[k] ?? { w: 0, h: 0 };
    const next = { ...cur, [a]: n };
    if (next.w && next.h && next.w > 0 && next.h > 0) set({ [k]: next }); else if (!n && !(a === 'w' ? cur.h : cur.w)) set({}, [k]);
  };

  const upload = async (list: File[]) => {
    if (!host.stageFile || !list.length) return;
    setBusy('upload');
    try {
      for (const f of list) {
        const s = await host.stageFile(f);
        run('library.attachAsset', { id: p.id, asset: { kind: assetKind, blob: s.path, name: f.name } });
      }
    } catch (e) { notify?.((e as Error).message, 'danger'); } finally { setBusy(''); }
  };
  const importGlb = async (f: File) => {
    if (!host.stageFile) return;
    setBusy('model');
    try {
      const { importModel } = await import('./glb');
      const m = await importModel(f);
      const glbFile = new File([m.glb as BlobPart], f.name.replace(/\.(glb|gltf)$/i, '') + '.glb', { type: 'model/gltf-binary' });
      const staged = await host.stageFile(glbFile);
      const lods: { triangles: number; blob?: string }[] = [];
      if (m.lod && m.analysis.lod) { const s = await host.stageFile(new File([m.lod as BlobPart], 'lod1-' + glbFile.name, { type: 'model/gltf-binary' })); lods.push({ triangles: m.analysis.lod.triangles, blob: s.path }); }
      run('library.setGeometry', { id: p.id, geometry: { blob: staged.path, format: 'glb', bbox_m: m.analysis.bbox, ...(m.analysis.footprint.length >= 3 ? { footprint_mm: m.analysis.footprint } : {}), triangles: m.analysis.triangles, ...(lods.length ? { lods } : {}), sourceUnit: m.analysis.unit, sourceUp: m.analysis.up } });
      notify?.(t(`Model: ${m.analysis.triangles} trójkątów, jednostka źródłowa ${m.analysis.unit}`, `Model: ${m.analysis.triangles} triangles, source unit ${m.analysis.unit}`), 'success');
    } catch (e) { notify?.(t('Nie udało się wczytać modelu: ', 'Could not load the model: ') + (e as Error).message, 'danger'); } finally { setBusy(''); }
  };
  const addPrice = () => {
    const amount = num(price.amount);
    if (amount === undefined || !price.source.trim()) return;
    run('library.addPrice', { id: p.id, price: { amount, currency: 'PLN', unit: price.unit, date: price.date, source: price.source.trim(), ...(price.supplier.trim() ? { supplier: price.supplier.trim() } : {}) } });
    setPrice({ ...price, amount: '', source: '' });
  };
  const m2 = pricePerM2(p);

  return <>
    <h2>{p.name}</h2>
    <p className="meta">URN: <code>…#{p.id}</code> · {t('stały przy zmianie nazwy', 'stable across renames')}</p>
    <div className="lib-form">
      <Field label={t('Nazwa', 'Name')} wide><input {...blurText('name')} /></Field>
      <Field label={t('Kategoria', 'Category')}><select value={p.category} disabled={ro} onChange={e => set({ category: e.target.value })}>{CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c][locale]}</option>)}</select></Field>
      <Field label={t('Status', 'Status')}><select value={p.status} disabled={ro} onChange={e => set({ status: e.target.value })}>
        {(['project', 'ordered', 'measured', 'assumed', 'to_verify'] as const).map(s => <option key={s} value={s}>{({ project: t('w projekcie / rozważany', 'shortlisted'), ordered: t('zamówiony', 'ordered'), measured: t('zmierzony', 'measured'), assumed: t('założenie', 'assumed'), to_verify: t('do sprawdzenia', 'to verify') })[s]}</option>)}</select></Field>
      <Field label={t('Producent', 'Manufacturer')}><input {...blurText('manufacturer')} /></Field>
      <Field label={t('Kolekcja / seria', 'Collection')}><input {...blurText('collection')} /></Field>
      <Field label={t('Dostawca', 'Supplier')}><input {...blurText('supplier')} /></Field>
      <Field label={t('Kod (SKU)', 'SKU')}><input {...blurText('sku')} /></Field>
      <Field label={t('Wykończenie', 'Finish')}><input {...blurText('finish')} /></Field>
      <Field label={t('Kolor', 'Colour')}><input {...blurText('colour')} /></Field>
      {(p.category === 'tile' || p.category === 'stone' || p.category === 'board' || p.category === 'panel' || p.actual_mm) && <>
        <Field label={t('Format nominalny', 'Nominal size')}><input {...blurText('nominal')} placeholder="120×60" /></Field>
        <Field label={t('Grubość [mm]', 'Thickness [mm]')}><input inputMode="decimal" defaultValue={p.thickness_mm ?? ''} disabled={ro} onBlur={e => { const n = num(e.target.value); if (n !== p.thickness_mm) { if (n && n > 0) set({ thickness_mm: n }); else set({}, ['thickness_mm']); } }} /></Field>
        <Field label={t('Wymiar rzeczywisty – szer. [mm]', 'Actual width [mm]')}><input inputMode="decimal" defaultValue={p.actual_mm?.w ?? ''} disabled={ro} onBlur={e => dimPair('actual_mm', 'w', e.target.value)} /></Field>
        <Field label={t('Wymiar rzeczywisty – wys. [mm]', 'Actual height [mm]')}><input inputMode="decimal" defaultValue={p.actual_mm?.h ?? ''} disabled={ro} onBlur={e => dimPair('actual_mm', 'h', e.target.value)} /></Field>
        <Field label={t('Opakowanie – szt.', 'Pack – pcs')}><input inputMode="numeric" defaultValue={p.pack?.pcs ?? ''} disabled={ro} onBlur={e => { const n = num(e.target.value); if (n && n >= 1 && Number.isInteger(n)) set({ pack: { ...p.pack, pcs: n } }); else if (!e.target.value.trim()) set({}, ['pack']); }} /></Field>
        <Field label={t('Opakowanie – m²', 'Pack – m²')}><input inputMode="decimal" defaultValue={p.pack?.m2 ?? ''} disabled={ro || !p.pack} onBlur={e => { const n = num(e.target.value); if (p.pack) set({ pack: n && n > 0 ? { ...p.pack, m2: n } : { pcs: p.pack.pcs } }); }} /></Field>
      </>}
      <Field label={t('Tagi (przecinek)', 'Tags (comma)')} wide><input defaultValue={p.tags.join(', ')} disabled={ro} onBlur={e => { const tags = [...new Set(e.target.value.split(',').map(s => s.trim()).filter(Boolean))]; if (tags.join(',') !== p.tags.join(',')) set({ tags }); }} /></Field>
    </div>

    {FINISH_SPEC[p.category] && <><h3>{t('Parametry wykończenia', 'Finish parameters')}</h3>
      <SpecForm key={p.category} p={p} spec={FINISH_SPEC[p.category]!} locale={locale} ro={ro} onSave={v => set({ [FINISH_SPEC[p.category]!]: v })} /></>}
    <Field label={t('Kolor podglądu', 'Preview colour')}><input type="color" value={p.color ?? '#e8e4dc'} disabled={ro} onChange={e => set({ color: e.target.value })} aria-label={t('Kolor podglądu', 'Preview colour')} /></Field>
    <h3>{t('Ceny (z datą i źródłem)', 'Prices (dated, with source)')}</h3>
    {p.prices.length ? <table><thead><tr><th>{t('Data', 'Date')}</th><th className="r">{t('Cena', 'Price')}</th><th>{t('Źródło', 'Source')}</th><th /></tr></thead>
      <tbody>{p.prices.map((x, i) => <tr key={i}><td>{x.date}</td><td className="r">{money(x.amount, locale)} zł/{x.unit === 'm2' ? 'm²' : x.unit}</td><td>{x.source}{x.supplier ? ` · ${x.supplier}` : ''}{x.status === 'ordered' ? <span className="lib-pill ok">{t('zamówienie', 'order')}</span> : null}</td>
        <td><button className="lib-link" disabled={ro} aria-label={t(`Usuń cenę z ${x.date}`, `Remove price of ${x.date}`)} onClick={() => run('library.removePrice', { id: p.id, index: i })}>✕</button></td></tr>)}</tbody></table>
      : <p className="meta">{t('Brak cen.', 'No prices.')}</p>}
    {m2 !== undefined && <p className="meta">{t('Aktualnie', 'Currently')} ≈ {money(m2, locale)} zł/m²</p>}
    {!ro && <form className="lib-form" onSubmit={e => { e.preventDefault(); addPrice(); }}>
      <Field label={t('Kwota [zł]', 'Amount [PLN]')}><input inputMode="decimal" required value={price.amount} onChange={e => setPrice({ ...price, amount: e.target.value })} /></Field>
      <Field label={t('Za', 'Per')}><select value={price.unit} onChange={e => setPrice({ ...price, unit: e.target.value })}><option value="m2">m²</option><option value="pcs">{t('szt.', 'pcs')}</option><option value="pack">{t('opak.', 'pack')}</option><option value="m">m</option><option value="l">l</option><option value="kg">kg</option></select></Field>
      <Field label={t('Data', 'Date')}><input type="date" required value={price.date} onChange={e => setPrice({ ...price, date: e.target.value })} /></Field>
      <Field label={t('Dostawca', 'Supplier')}><input value={price.supplier} onChange={e => setPrice({ ...price, supplier: e.target.value })} /></Field>
      <Field label={t('Źródło (sklep, oferta, faktura)', 'Source (shop, offer, invoice)')} wide><input required value={price.source} onChange={e => setPrice({ ...price, source: e.target.value })} /></Field>
      <button className="lib-btn" type="submit" disabled={num(price.amount) === undefined || !price.source.trim()}>{t('Dodaj cenę', 'Add price')}</button>
    </form>}

    <h3>{t('Pliki, tekstura, model 3D', 'Files, texture, 3D model')}</h3>
    {p.assets.length ? <ul>{p.assets.map(a => <li key={a.blob}><a href={blobUrl(a.blob)} target="_blank" rel="noreferrer">{a.name ?? a.blob.split('/').pop()}</a> <span className="lib-pill">{({ image: t('zdjęcie', 'image'), texture: t('tekstura', 'texture'), datasheet: t('karta techniczna', 'datasheet'), model: t('model 3D', '3D model') })[a.kind]}</span>
      {!ro && <button className="lib-link" aria-label={t('Odłącz plik', 'Detach file')} onClick={() => run('library.detachAsset', { id: p.id, blob: a.blob })}>✕</button>}</li>)}</ul> : <p className="meta">{t('Brak plików.', 'No files.')}</p>}
    {p.geometry && <p className="meta">{t('Model', 'Model')}: {p.size_mm ? `${p.size_mm.w}×${p.size_mm.d}×${p.size_mm.h} mm` : ''} · {p.geometry.triangles ?? '?'} {t('trójkątów', 'triangles')}{p.geometry.lods?.length ? ` · LOD ${p.geometry.lods.map(l => l.triangles).join('/')}` : ''} · {t('symbol na rzucie z obrysu', 'plan symbol from footprint')}</p>}
    {p.geometry?.footprint_mm && <Footprint pts={p.geometry.footprint_mm} label={t('Symbol na rzucie', 'Plan symbol')} />}
    {!ro && host.stageFile && <div className="lib-bar">
      <label>{t('Rodzaj pliku', 'File kind')}<select value={assetKind} onChange={e => setAssetKind(e.target.value as typeof assetKind)}><option value="image">{t('zdjęcie', 'image')}</option><option value="texture">{t('tekstura PBR', 'PBR texture')}</option><option value="datasheet">{t('karta techniczna', 'datasheet')}</option></select></label>
      <button className="lib-btn" disabled={!!busy} onClick={() => files.current?.click()}>{busy === 'upload' ? t('Przesyłanie…', 'Uploading…') : t('Dołącz plik', 'Attach file')}</button>
      <button className="lib-btn" disabled={!!busy} onClick={() => model.current?.click()}>{busy === 'model' ? t('Wczytywanie modelu…', 'Loading model…') : t('Model 3D (GLB/glTF)', '3D model (GLB/glTF)')}</button>
      {p.geometry && <button className="lib-btn danger" onClick={() => run('library.setGeometry', { id: p.id, geometry: null })}>{t('Usuń model', 'Remove model')}</button>}
      <input ref={files} type="file" multiple hidden onChange={e => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={model} type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importGlb(f); e.target.value = ''; }} />
    </div>}

    <h3>{t('Użyte w', 'Used in')}</h3>
    {uses.length ? <ul>{uses.map(u => <li key={u.component}>{openComponent ? <button className="lib-link" onClick={() => openComponent(u.component, [])}>{u.name}</button> : u.name} <span className="meta">{u.type.replace('myhouse.', '')}{u.direct ? '' : t(' (pośrednio)', ' (indirect)')}</span></li>)}</ul>
      : <p className="meta">{t('Nie jest jeszcze użyty. Zmiana ceny nie wpływa na inne składniki.', 'Not used yet. A price change affects no other component.')}</p>}
    {uses.length > 0 && <p className="meta">{t('Zmiana ceny lub wymiaru oznaczy powyższe składniki do aktualizacji.', 'Changing a price or size flags the components above for update.')}</p>}
    {!ro && <button className="lib-btn danger" onClick={() => run('library.removeProduct', { id: p.id })} disabled={uses.length > 0} title={uses.length ? t('Produkt jest używany', 'The product is in use') : undefined}>{t('Usuń produkt', 'Remove product')}</button>}
  </>;
}

function Footprint({ pts, label }: { pts: [number, number][]; label: string }) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0), pad = Math.max(w, h) * 0.05;
  return <svg role="img" aria-label={label} viewBox={`${x0 - pad} ${y0 - pad} ${w + 2 * pad} ${h + 2 * pad}`} style={{ width: '100%', maxHeight: 120, background: 'var(--canvas)', borderRadius: 6 }}>
    <polygon points={pts.map(p => p.join(',')).join(' ')} fill="var(--surface)" stroke="var(--ink)" strokeWidth={Math.max(w, h) / 150} />
  </svg>;
}

function Section({ section, lib, locale, run, ro }: { section: Exclude<Collection, 'products'>; lib: LibraryPart; locale: 'pl' | 'en'; run: Run; ro: boolean }) {
  const t = L(locale);
  const [name, setName] = useState('');
  const [extra, setExtra] = useState('');
  const [kind, setKind] = useState('');
  const ids = (c: Collection) => lib[c].map(x => x.id);
  const remove = (verb: string, id: string) => run(`library.remove${verb}`, { id });
  const del = (verb: string, id: string) => !ro && <button className="lib-link" aria-label={t('Usuń', 'Remove') + ' ' + id} onClick={() => remove(verb, id)}>✕</button>;
  const add = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const n = name.trim(); if (!n) return;
    const id = uniqueId(slug(n), ids(section));
    if (section === 'materials') run('library.putMaterial', { id, name: n, kind: kind || 'other', ...(num(extra) ? { lambda: num(extra) } : {}) });
    if (section === 'assemblies') {
      // "15 tynk; 240 beton-komorkowy; 15 tynk"
      const layers = extra.split(';').map(s => s.trim().match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/)).filter(Boolean).map(m => ({ thickness_mm: Number(m![1].replace(',', '.')), material: m![2].trim() }));
      if (!layers.length) return;
      run('library.putAssembly', { id, name: n, kind: kind === 'slab' ? 'slab' : 'wall', layers });
    }
    if (section === 'openingTypes') {
      const m = extra.match(/^(\d+)\s*[x×]\s*(\d+)$/); if (!m) return;
      run('library.putOpeningType', { id, name: n, kind: kind === 'window' ? 'window' : 'door', nominal: { width_mm: Number(m[1]), height_mm: Number(m[2]) } });
    }
    if (section === 'templates') run('library.putTemplate', { id, name: n, kind: (kind || 'finish'), products: extra.split(',').map(s => s.trim()).filter(x => lib.products.some(p => p.id === x)) });
    if (section === 'patterns') run('library.putPattern', { id, name: n, kind: kind || 'grid', ...(num(extra) !== undefined ? { offset: Math.min(1, Math.max(0, num(extra)!)) } : {}) });
    if (section === 'symbols') {
      const m = extra.match(/^(\d+)\s*[x×]\s*(\d+)$/); if (!m) return;
      const w = Number(m[1]) / 2, d = Number(m[2]) / 2;
      run('library.putSymbol', { id, name: n, footprint_mm: [[-w, -d], [w, -d], [w, d], [-w, d]] });
    }
    setName(''); setExtra('');
  };
  const kinds: Record<string, [string, string][]> = {
    materials: [['masonry', t('mur', 'masonry')], ['concrete', t('beton', 'concrete')], ['insulation', t('izolacja', 'insulation')], ['board', t('płyta', 'board')], ['finish', t('wykończenie', 'finish')], ['membrane', t('membrana', 'membrane')], ['timber', t('drewno', 'timber')], ['metal', t('metal', 'metal')], ['other', t('inny', 'other')]],
    assemblies: [['wall', t('ściana', 'wall')], ['slab', t('strop / podłoga', 'slab')]],
    openingTypes: [['door', t('drzwi', 'door')], ['window', t('okno', 'window')]],
    templates: [['finish', t('wykończenie', 'finish')], ['room', t('pomieszczenie', 'room')], ['schedule', t('zestawienie', 'schedule')], ['other', t('inny', 'other')]],
    patterns: [['grid', t('siatka', 'grid')], ['brick', t('cegiełka', 'brick')], ['herringbone', t('jodełka', 'herringbone')], ['chevron', t('jodełka francuska', 'chevron')], ['custom', t('własny', 'custom')]],
    symbols: [],
  };
  const extraLabel: Record<string, string> = {
    materials: t('λ [W/(m·K)]', 'λ [W/(m·K)]'), assemblies: t('Warstwy: „15 tynk; 240 beton”', 'Layers: “15 plaster; 240 concrete”'), openingTypes: t('Wymiar nominalny „800×2000”', 'Nominal size “800×2000”'),
    templates: t('Produkty (id, przecinek)', 'Products (ids, comma)'), patterns: t('Przesunięcie 0–1', 'Offset 0–1'), symbols: t('Obrys „600×450” mm', 'Outline “600×450” mm'),
  };
  let body: ReactNode;
  if (section === 'materials') body = <table><thead><tr><th>{t('Nazwa', 'Name')}</th><th>{t('Rodzaj', 'Kind')}</th><th className="r">λ</th><th className="r">{t('Gęstość', 'Density')}</th><th /></tr></thead>
    <tbody>{lib.materials.map(m => <tr key={m.id}><td>{m.name}</td><td>{kinds.materials.find(k => k[0] === m.kind)?.[1]}</td><td className="r">{m.lambda ?? ''}</td><td className="r">{m.density ?? ''}</td><td>{del('Material', m.id)}</td></tr>)}</tbody></table>;
  else if (section === 'assemblies') body = <table><thead><tr><th>{t('Nazwa', 'Name')}</th><th>{t('Rodzaj', 'Kind')}</th><th>{t('Warstwy', 'Layers')}</th><th className="r">{t('Grubość', 'Thickness')}</th><th /></tr></thead>
    <tbody>{lib.assemblies.map(a => <tr key={a.id}><td>{a.name}</td><td>{a.kind === 'wall' ? t('ściana', 'wall') : t('strop', 'slab')}</td><td>{a.layers.map(l => `${l.thickness_mm} ${lib.materials.find(m => m.id === l.material)?.name ?? l.material}`).join(' | ')}</td><td className="r">{a.layers.reduce((s, l) => s + l.thickness_mm, 0)} mm</td><td>{del('Assembly', a.id)}</td></tr>)}</tbody></table>;
  else if (section === 'openingTypes') body = <table><thead><tr><th>{t('Nazwa', 'Name')}</th><th>{t('Rodzaj', 'Kind')}</th><th className="r">{t('Nominalny', 'Nominal')}</th><th className="r">{t('W świetle muru', 'Structural')}</th><th /></tr></thead>
    <tbody>{lib.openingTypes.map(o => <tr key={o.id}><td>{o.name}</td><td>{o.kind === 'door' ? t('drzwi', 'door') : t('okno', 'window')}</td><td className="r">{o.nominal.width_mm}×{o.nominal.height_mm}</td><td className="r">{o.structural ? `${o.structural.width_mm}×${o.structural.height_mm}` : '–'}</td><td>{del('OpeningType', o.id)}</td></tr>)}</tbody></table>;
  else if (section === 'symbols') body = <div className="lib-grid">{lib.symbols.map(s => <div key={s.id} className="lib-card"><Footprint pts={s.footprint_mm} label={s.name} /><b>{s.name}</b><span className="meta">{s.product ? t('z modelu produktu', 'from product model') : t('ręczny', 'manual')} {del('Symbol', s.id)}</span></div>)}</div>;
  else if (section === 'templates') body = <ul>{lib.templates.map(x => <li key={x.id}><b>{x.name}</b> <span className="meta">{x.description}</span><div>{x.products.map(pid => <span key={pid} className="lib-pill">{lib.products.find(p => p.id === pid)?.name ?? `⚠ ${pid}`}</span>)}</div>{del('Template', x.id)}</li>)}</ul>;
  else body = <table><thead><tr><th>{t('Nazwa', 'Name')}</th><th>{t('Rodzaj', 'Kind')}</th><th className="r">{t('Przesunięcie', 'Offset')}</th><th className="r">{t('Kąt', 'Angle')}</th><th /></tr></thead>
    <tbody>{lib.patterns.map(p => <tr key={p.id}><td>{p.name} <span className="meta">{p.id}</span></td><td>{kinds.patterns.find(k => k[0] === p.kind)?.[1]}</td><td className="r">{p.offset ?? ''}</td><td className="r">{p.angleDeg ?? ''}</td><td>{del('Pattern', p.id)}</td></tr>)}</tbody></table>;
  return <>
    <h2>{SECTIONS.find(s => s.id === section)![locale]}</h2>
    {lib[section].length ? body : <div className="lib-empty">{t('Pusto.', 'Empty.')}</div>}
    {!ro && <form className="lib-bar" onSubmit={add}>
      <label>{t('Nazwa', 'Name')}<input value={name} onChange={e => setName(e.target.value)} required /></label>
      {kinds[section].length > 0 && <label>{t('Rodzaj', 'Kind')}<select value={kind} onChange={e => setKind(e.target.value)}>{kinds[section].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
      <label>{extraLabel[section]}<input value={extra} onChange={e => setExtra(e.target.value)} /></label>
      <button className="lib-btn" type="submit">{t('Dodaj', 'Add')}</button>
    </form>}
  </>;
}
