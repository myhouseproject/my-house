// Properties pane of the catalog part (ux-v2 spec §5–§6): the selected product in three tiers – main (≤ 6 fields:
// name, category, supplier, nominal size, status), "More settings" (maker, collection, code, finish, colour, actual
// size, thickness, pack, tags, preview colour, finish parameters) and Technical data (Pro: stable id). Prices (dated,
// with source), files / 3D model and "Used in this project" follow as blocks. Every edit is one library command.
import { useRef, useState } from 'react';
import type { EditorProps } from '../../../sdk';
import { hostExtras } from '../../../sdk';
import { Button, Checkbox, FieldList, Input, NumberField, PropsSection, Select, StateView } from '../../../sdk/ui/kit';
import { CATEGORIES, FINISH_SPEC, type Product } from '../model';
import { CATEGORY_LABEL, pricePerM2, sourceOf } from '../labels';
import { CHANNEL_LABEL, LICENCES, licenceLine, licenceOf } from '../sources/licence';
import type { Use } from '../usage';
import { SpecForm } from '../specform';
import { starterLibrary } from '../starter';
import { Footprint } from './sections';
import { TextField, money, num, perUnit } from './fields';

type Run = (type: string, payload: unknown) => void;
export const STATUS_LABEL: Record<Product['status'], string> = { project: 'Shortlisted', ordered: 'Ordered', measured: 'Measured', assumed: 'Assumed', to_verify: 'To verify', derived: 'Worked out' };
export const categoryLabel = (c: Product['category']) => CATEGORY_LABEL[c]?.en ?? c;
const today = () => new Date().toISOString().slice(0, 10);
const UNITS = [['m2', 'm²'], ['pcs', 'piece'], ['pack', 'pack'], ['m', 'm'], ['l', 'l'], ['kg', 'kg']] as const;

export function ProductProps({ p, mode, ro, run, uses, openComponent, blobUrl, host, notify, onRemoved }: {
  p: Product; mode: 'basic' | 'pro'; ro: boolean; run: Run; uses: Use[];
  openComponent?: EditorProps['openComponent']; blobUrl(path: string): string; host: ReturnType<typeof hostExtras>;
  notify(text: string, tone?: 'success' | 'danger'): void; onRemoved(): void;
}) {
  const set = (patch: Record<string, unknown>, unset: string[] = []) => run('library.updateProduct', { id: p.id, patch, ...(unset.length ? { unset } : {}) });
  const text = (k: keyof Product) => (v: string) => (v ? set({ [k]: v }) : set({}, [k]));
  const dim = (a: 'w' | 'h') => (v: number) => {
    const cur = p.actual_mm, next = { w: cur?.w ?? 0, h: cur?.h ?? 0, [a]: v };
    if (next.w > 0 && next.h > 0) set({ actual_mm: next });
    else if (!cur) set({ actual_mm: { w: v, h: v } });
  };
  const sized = p.category === 'tile' || p.category === 'stone' || p.category === 'board' || p.category === 'panel' || !!p.actual_mm;
  const spec = FINISH_SPEC[p.category];
  const m2 = pricePerM2(p);
  return <div className="lib-props">
    <PropsSection tier="main">
      <TextField label="Name" value={p.name} required readOnly={ro} onCommit={v => set({ name: v })} testId="lib-prop-name" focusKey="name" />
      <Select label="Category" value={p.category} disabled={ro} onChange={v => set({ category: v })} options={CATEGORIES.map(c => ({ value: c, label: categoryLabel(c) }))} />
      <TextField label="Supplier" value={p.supplier ?? ''} readOnly={ro} onCommit={text('supplier')} />
      <TextField label="Nominal size" value={p.nominal ?? ''} readOnly={ro} placeholder="60×60" onCommit={text('nominal')} />
      <Select label="Status" value={p.status} disabled={ro} onChange={v => set({ status: v })}
        options={(['project', 'ordered', 'measured', 'assumed', 'to_verify'] as const).map(s => ({ value: s, label: STATUS_LABEL[s] }))} />
    </PropsSection>
    <p className="lib-source" data-testid="lib-source">{sourceLine(p)}</p>
    <LicenceRow p={p} ro={ro} set={set} />
    <PropsSection tier="more" kind="product" marked={!!(p.manufacturer || p.collection || p.sku || p.actual_mm || p.pack)}>
      <TextField label="Manufacturer" value={p.manufacturer ?? ''} readOnly={ro} onCommit={text('manufacturer')} />
      <TextField label="Collection" value={p.collection ?? ''} readOnly={ro} onCommit={text('collection')} />
      <TextField label="Product code" value={p.sku ?? ''} readOnly={ro} onCommit={text('sku')} />
      <TextField label="Finish" value={p.finish ?? ''} readOnly={ro} onCommit={text('finish')} />
      <TextField label="Colour" value={p.colour ?? ''} readOnly={ro} onCommit={text('colour')} />
      {sized && <>
        <NumberField label="Actual width" value={p.actual_mm?.w ?? null} unit="mm" min={1} readOnly={ro} onCommit={dim('w')} />
        <NumberField label="Actual height" value={p.actual_mm?.h ?? null} unit="mm" min={1} readOnly={ro} onCommit={dim('h')} />
        <NumberField label="Thickness" value={p.thickness_mm ?? null} unit="mm" min={0.1} readOnly={ro} onCommit={v => set({ thickness_mm: v })} />
        <NumberField label="Pieces per pack" kind="number" value={p.pack?.pcs ?? null} min={1} step={1} readOnly={ro} onCommit={v => set({ pack: { ...p.pack, pcs: Math.max(1, Math.round(v)) } })} />
        <NumberField label="m² per pack" kind="number" unit="m²" value={p.pack?.m2 ?? null} min={0.01} readOnly={ro || !p.pack} hint={p.pack ? undefined : 'Enter pieces per pack first.'}
          onCommit={v => { if (p.pack) set({ pack: { ...p.pack, m2: v } }); }} />
      </>}
      <TextField label="Tags" hint="Separate with commas." value={p.tags.join(', ')} readOnly={ro}
        onCommit={v => set({ tags: [...new Set(v.split(',').map(s => s.trim()).filter(Boolean))] })} />
      <Input label="Preview colour" type="color" value={p.color ?? '#e8e4dc'} disabled={ro} onChange={e => set({ color: e.target.value })} />
      {spec && <div className="lib-spec"><h4 className="lib-h4">Finish parameters</h4>
        <SpecForm key={p.category} p={p} spec={spec} ro={ro} onSave={v => set({ [spec]: v })} /></div>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList rows={[['Product id', <code key="id">{p.id}</code>], ['Kept when renamed', 'Yes – parts refer to the id']]} />
    </PropsSection>
    <Prices p={p} ro={ro} run={run} m2={m2} />
    <Files p={p} ro={ro} run={run} blobUrl={blobUrl} host={host} notify={notify} />
    <section className="lib-block" aria-labelledby="lib-used-h">
      <h3 id="lib-used-h" className="lib-h3">Used in this project</h3>
      {uses.length ? <ul className="lib-uses" data-testid="lib-used-in">{uses.map(u => <li key={u.component}>
        {openComponent ? <Button size="sm" variant="ghost" onClick={() => openComponent(u.component, [])}>{u.name}</Button> : u.name}
        {!u.direct && <span className="lib-meta"> (through another part)</span>}</li>)}</ul>
        : <p className="lib-meta" data-testid="lib-used-in">Not used yet. Changing its price or size changes no other part.</p>}
      {uses.length > 0 && <p className="lib-meta">A change to its price or size reaches the parts above.</p>}
    </section>
    {!ro && <div className="lib-actions">
      <Button variant="danger" size="sm" disabled={uses.length > 0} title={uses.length ? 'The product is used in this project – remove it there first.' : undefined}
        onClick={() => { run('library.removeProduct', { id: p.id }); onRemoved(); }} data-testid="lib-remove">Remove product</Button>
      {uses.length > 0 && <p className="lib-meta">Used in this project – remove it from those parts first.</p>}
    </div>}
  </div>;
}

/** Where the product comes from (E35 prepares external providers with a fetch date). */
/** Ids of the basic catalog: a product with such an id and no recorded source was loaded from it before sources were
 *  recorded – shown as "Basic catalog" (display only; the stored data is not rewritten). */
let basicIds: Set<string> | undefined;
export function displaySource(p: Product) {
  if (p.source) return p.source;
  basicIds ??= new Set(starterLibrary().products.map(x => x.id));
  return basicIds.has(p.id) ? { kind: 'library' as const, provider: 'Basic catalog' } : sourceOf(p);
}
export function sourceLine(p: Product): string {
  const s = displaySource(p);
  if (s.channel) return `Source: ${CHANNEL_LABEL[s.channel]}${s.provider ? ` – ${s.provider}` : ''}${s.fetchedAt ? `, ${s.fetchedAt.slice(0, 10)}` : ''}.`;
  if (s.kind === 'local') return 'Source: your own product, entered in this project.';
  if (s.kind === 'library') return `Source: ${s.provider ?? 'a catalog'}.`;
  return `Source: ${s.provider ?? 'a supplier feed'}${s.fetchedAt ? `, fetched ${s.fetchedAt.slice(0, 10)}` : ''}.`;
}

function Prices({ p, ro, run, m2 }: { p: Product; ro: boolean; run: Run; m2?: number }) {
  const [price, setPrice] = useState({ amount: '', unit: p.category === 'tile' || p.category === 'board' ? 'm2' : 'pcs', date: today(), source: '', supplier: p.supplier ?? '' });
  const amount = num(price.amount);
  const add = () => {
    if (amount === undefined || !price.source.trim()) return;
    run('library.addPrice', { id: p.id, price: { amount, currency: 'PLN', unit: price.unit, date: price.date, source: price.source.trim(), ...(price.supplier.trim() ? { supplier: price.supplier.trim() } : {}) } });
    setPrice({ ...price, amount: '', source: '' });
  };
  return <section className="lib-block" aria-labelledby="lib-prices-h">
    <h3 id="lib-prices-h" className="lib-h3">Prices</h3>
    {p.prices.length ? <table className="lib-table"><caption className="lib-sr">Prices with date and source</caption>
      <thead><tr><th scope="col">Date</th><th scope="col" className="r">Price</th><th scope="col">Source</th><th scope="col"><span className="lib-sr">Remove</span></th></tr></thead>
      <tbody>{p.prices.map((x, i) => <tr key={i}><td>{x.date}</td><td className="r">{money(x.amount)} zł/{perUnit(x.unit)}</td><td>{x.source}{x.supplier ? ` · ${x.supplier}` : ''}</td>
        <td>{!ro && <button type="button" className="lib-link" aria-label={`Remove the price of ${x.date}`} onClick={() => run('library.removePrice', { id: p.id, index: i })}>✕</button>}</td></tr>)}</tbody></table>
      : <p className="lib-meta">No price yet.</p>}
    {m2 !== undefined && <p className="lib-meta">About {money(m2)} zł/m² now.</p>}
    {!ro && <form className="lib-form" onSubmit={e => { e.preventDefault(); add(); }}>
      <Input label="Amount (zł)" inputMode="decimal" value={price.amount} onChange={e => setPrice({ ...price, amount: e.target.value })} data-testid="lib-price-amount" />
      <Select label="Per" value={price.unit} onChange={v => setPrice({ ...price, unit: v })} options={UNITS.map(([v, l]) => ({ value: v, label: l }))} />
      <Input label="Date" type="date" value={price.date} onChange={e => setPrice({ ...price, date: e.target.value })} />
      <Input label="Supplier" value={price.supplier} onChange={e => setPrice({ ...price, supplier: e.target.value })} />
      <Input className="wide" label="Source" hint="Shop page, quote or invoice." value={price.source} onChange={e => setPrice({ ...price, source: e.target.value })} data-testid="lib-price-source" />
      <Button size="sm" type="submit" disabled={amount === undefined || !price.source.trim()}>Add price</Button>
    </form>}
  </section>;
}

function Files({ p, ro, run, blobUrl, host, notify }: { p: Product; ro: boolean; run: Run; blobUrl(path: string): string; host: ReturnType<typeof hostExtras>; notify(text: string, tone?: 'success' | 'danger'): void }) {
  const [busy, setBusy] = useState('');
  const [texture, setTexture] = useState(false);
  const files = useRef<HTMLInputElement>(null), model = useRef<HTMLInputElement>(null);
  const kindOf = (f: File): 'image' | 'texture' | 'datasheet' => (/\.pdf$/i.test(f.name) ? 'datasheet' : texture ? 'texture' : 'image');
  const upload = async (list: File[]) => {
    if (!host.stageFile || !list.length) return;
    setBusy('upload');
    try { const clean = await import('../../../sdk/image-clean');   // S6c privacy: images are stored without camera location
      for (const f0 of list) { const f = clean.isImageFile(f0) ? (await clean.withoutLocation(f0)).file : f0; const s = await host.stageFile(f); run('library.attachAsset', { id: p.id, asset: { kind: kindOf(f), blob: s.path, name: f.name } }); } }
    catch (e) { notify(`The file could not be attached. ${(e as Error).message}`, 'danger'); } finally { setBusy(''); }
  };
  const importGlb = async (f: File) => {
    if (!host.stageFile) return;
    setBusy('model');
    try {
      const { importModel } = await import('../glb');
      const m = await importModel(f);
      const glbFile = new File([m.glb as BlobPart], f.name.replace(/\.(glb|gltf)$/i, '') + '.glb', { type: 'model/gltf-binary' });
      const staged = await host.stageFile(glbFile);
      const lods: { triangles: number; blob?: string }[] = [];
      if (m.lod && m.analysis.lod) { const s = await host.stageFile(new File([m.lod as BlobPart], 'lod1-' + glbFile.name, { type: 'model/gltf-binary' })); lods.push({ triangles: m.analysis.lod.triangles, blob: s.path }); }
      run('library.setGeometry', { id: p.id, geometry: { blob: staged.path, format: 'glb', bbox_m: m.analysis.bbox, ...(m.analysis.footprint.length >= 3 ? { footprint_mm: m.analysis.footprint } : {}), triangles: m.analysis.triangles, ...(lods.length ? { lods } : {}), sourceUnit: m.analysis.unit, sourceUp: m.analysis.up } });
      notify(`3D model added: ${m.analysis.triangles} triangles, source unit ${m.analysis.unit}.`, 'success');
    } catch (e) { notify(`The 3D model could not be read. ${(e as Error).message}`, 'danger'); } finally { setBusy(''); }
  };
  const KIND = { image: 'photo', texture: 'texture', datasheet: 'datasheet', model: '3D model' } as const;
  return <section className="lib-block" aria-labelledby="lib-files-h">
    <h3 id="lib-files-h" className="lib-h3">Files and 3D model</h3>
    {p.assets.length ? <ul className="lib-uses">{p.assets.map(a => <li key={a.blob}><a href={blobUrl(a.blob)} target="_blank" rel="noreferrer">{a.name ?? a.blob.split('/').pop()}</a> <span className="lib-pill">{KIND[a.kind]}</span>
      {!ro && <button type="button" className="lib-link" aria-label={`Detach ${a.name ?? 'file'}`} onClick={() => run('library.detachAsset', { id: p.id, blob: a.blob })}>✕</button>}</li>)}</ul>
      : <p className="lib-meta">No files yet.</p>}
    {p.geometry && <p className="lib-meta">3D model: {p.geometry.triangles ?? '?'} triangles{p.geometry.lods?.length ? ` · simpler versions ${p.geometry.lods.map(l => l.triangles).join('/')}` : ''}; the plan symbol comes from its outline.</p>}
    {p.geometry?.footprint_mm && <Footprint pts={p.geometry.footprint_mm} label="Plan symbol" />}
    {!ro && host.stageFile && <div className="lib-actions">
      <Checkbox label="Photos are textures" checked={texture} onChange={setTexture} />
      <Button size="sm" disabled={!!busy} onClick={() => files.current?.click()}>{busy === 'upload' ? 'Attaching…' : 'Attach a photo or datasheet'}</Button>
      <Button size="sm" disabled={!!busy} onClick={() => model.current?.click()}>{busy === 'model' ? 'Reading the model…' : '3D model (GLB or glTF)'}</Button>
      {p.geometry && <Button size="sm" variant="danger" onClick={() => run('library.setGeometry', { id: p.id, geometry: null })}>Remove the 3D model</Button>}
      <input ref={files} type="file" multiple hidden onChange={e => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={model} type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importGlb(f); e.target.value = ''; }} />
    </div>}
  </section>;
}

/** Nothing selected: the hint, then the catalog part's own facts. */
export function CatalogFacts({ products, revision, priceFiles, blobUrl }: { products: number; revision: number; priceFiles: { blob: string; name: string }[]; blobUrl(p: string): string }) {
  return <>
    <StateView kind="nothing-selected" compact text="No product selected. Click a product in the catalog, or pick one in the List." />
    <PropsSection tier="main">
      <FieldList rows={[['Products', String(products)], ['Catalog version', String(revision)]]} />
    </PropsSection>
    {priceFiles.length > 0 && <section className="lib-block"><h3 className="lib-h3">Price lists</h3>
      <ul className="lib-uses">{priceFiles.map(f => <li key={f.blob}><a href={blobUrl(f.blob)} target="_blank" rel="noreferrer">{f.name}</a></li>)}</ul>
      <p className="lib-meta">When you enter a price, name the file as its source.</p></section>}
  </>;
}

/** The licence of the entry and, for your own files, who it belongs to (decides storing and sharing of its files). */
const PICKABLE = { user: LICENCES.user, cc0: LICENCES.cc0, file: LICENCES.file, bim: LICENCES.bim } as const;
function LicenceRow({ p, ro, set }: { p: Product; ro: boolean; set(patch: Record<string, unknown>): void }) {
  const lic = licenceOf(p);
  const editable = !ro && (p.source?.channel === 'upload' || p.source?.channel === 'drawn' || p.source?.channel === 'bim');
  const cur = (Object.keys(PICKABLE) as (keyof typeof PICKABLE)[]).find(k => PICKABLE[k].id === lic.id) ?? 'file';
  return <div className="lib-licence" data-testid="lib-licence">
    {editable && <Select label="Licence" value={cur} onChange={v => set({ source: { ...(p.source ?? { kind: 'local' }), licence: { ...PICKABLE[v as keyof typeof PICKABLE] } } })}
      options={[{ value: 'user', label: 'My own work' }, { value: 'cc0', label: 'CC0 / public domain' }, { value: 'bim', label: 'BIM portal (no redistribution)' }, { value: 'file', label: 'Not stated (this project only)' }]} />}
    <p className="lib-meta">{licenceLine(p)}{lic.url ? <> <a className="lib-link" href={lic.url} target="_blank" rel="noreferrer">Terms</a></> : null}</p>
    {p.url && <p className="lib-meta"><a className="lib-link" href={p.url} target="_blank" rel="noreferrer">Open the product page</a></p>}
  </div>;
}
