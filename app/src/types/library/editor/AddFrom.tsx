// "Add to catalog" – the six catalogue sources in one dialog (loaded on demand from the catalog editor):
//   Generic shapes · Open libraries · Product link · BIM portal · Upload · Draw your own.
// Every source ends in ONE undo step (library.putProduct – plus library.setGeometry for a 3D model, so the plan symbol
// and model file entry are made the usual way – or library.import for "all generic shapes"). Each new entry carries its channel and licence (ProductRef 1.3).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { hostExtras } from '../../../sdk';
import { Banner, Button, Dialog, Disclosure, Input, NumberField, Select, Tabs, TextArea } from '../../../sdk/ui/kit';
import { CATEGORIES, Product, type LibraryPart } from '../model';
import { categoryLabel } from './ProductProps';
import { drawnProduct, GENERIC_SHAPES, genericProduct, missingGeneric, type GenericShape } from '../sources/generic';
import { CHANNEL_LABEL, licenceLine } from '../sources/licence';
import { BIM_PORTALS, checkLink, pageProduct, parseProductPage, type ParsedPage } from '../sources/pageparse';
import { fetchBytes, fetchPage, PageBlockedError, proxyUrl, setProxyUrl } from '../sources/fetchers';
import { openProduct, polyHavenFiles, searchPaintings, searchPolyHaven, type OpenHit } from '../sources/openlib';
import { fileStem, ifcFacts, sheetFacts, tileDrafts, uploadKind, uploadProduct, type IfcFacts, type SheetFacts, type TileDraft, type UploadKind } from '../sources/upload';

type Tab = 'generic' | 'open' | 'link' | 'bim' | 'upload' | 'drawn';
type Size = { w: number; d: number; h: number };
const TABS: { id: Tab; label: string }[] = [
  { id: 'generic', label: 'Generic shapes' }, { id: 'open', label: 'Open libraries' }, { id: 'link', label: 'Product link' },
  { id: 'bim', label: 'BIM portal' }, { id: 'upload', label: 'Upload' }, { id: 'drawn', label: 'Draw your own' },
];
const today = () => new Date().toISOString().slice(0, 10);
const catOptions = CATEGORIES.map(c => ({ value: c, label: categoryLabel(c) }));

export interface AddFromProps {
  open: boolean; onClose(): void; lib: LibraryPart; host: ReturnType<typeof hostExtras>;
  /** Save one product (library.putProduct) or several (library.import); returns nothing, selects the new one. */
  put(p: Product, label: string): void;
  importMany(ps: Product[], label: string): void;
  notify(text: string, tone?: 'success' | 'danger'): void;
  initial?: Tab;
}

export default function AddFrom(props: AddFromProps) {
  const [tab, setTab] = useState<Tab>(props.initial ?? 'generic');
  const [draft, setDraft] = useState<GenericShape | undefined>();
  const taken = props.lib.products.map(p => p.id);
  const save = (p: Product, label: string) => {
    const ok = Product.safeParse(p);
    if (!ok.success) { props.notify(`${p.name} could not be added: ${ok.error.issues.slice(0, 2).map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`, 'danger'); return; }
    props.put(ok.data, label);
    props.notify(`${p.name} added to the catalog (${CHANNEL_LABEL[p.source!.channel!].toLowerCase()}).`, 'success');
  };
  return <Dialog open={props.open} onClose={props.onClose} title="Add to catalog" width={960}
    subtitle="Pick where the product comes from. Every entry keeps its source and licence, so the app knows what it may store and share.">
    <div className="lib-add" data-testid="lib-add">
      <Tabs label="Source" items={TABS} value={tab} onChange={id => setTab(id as Tab)} />
      <div className="lib-add__body">
        {tab === 'generic' && <GenericTab lib={props.lib} onAdd={g => save(genericProduct(g), `Add ${g.name}`)}
          onAll={() => { const ps = missingGeneric(props.lib.products); if (ps.length) { props.importMany(ps, 'Add the generic library'); props.notify(`${ps.length} generic shapes added.`, 'success'); } }}
          onCustomise={g => { setDraft(g); setTab('drawn'); }} />}
        {tab === 'open' && <OpenTab taken={taken} host={props.host} notify={props.notify} save={save} />}
        {tab === 'link' && <LinkTab taken={taken} save={save} notify={props.notify} />}
        {tab === 'bim' && <BimTab taken={taken} host={props.host} save={save} notify={props.notify} />}
        {tab === 'upload' && <UploadTab taken={taken} host={props.host} save={save} importMany={props.importMany} notify={props.notify} />}
        {tab === 'drawn' && <DrawTab key={draft?.id} taken={taken} from={draft} save={save} />}
      </div>
    </div>
  </Dialog>;
}

const sizeText = (s?: { w?: number; d?: number; h?: number }) => (s ? [s.w, s.d, s.h].map(v => (v ? Math.round(v / 10) : '?')).join(' × ') + ' cm' : 'no size');

// ---------- 1 Generic shapes ----------
function GenericTab({ lib, onAdd, onAll, onCustomise }: { lib: LibraryPart; onAdd(g: GenericShape): void; onAll(): void; onCustomise(g: GenericShape): void }) {
  const have = new Set(lib.products.map(p => p.id));
  const missing = GENERIC_SHAPES.filter(g => !have.has(g.id)).length;
  return <>
    <p className="lib-meta">Plain grey shapes for every kind of furniture. Place them first, then put a real product in their place. Free, always available.</p>
    <div className="lib-add__row"><Button size="sm" variant="primary" disabled={!missing} onClick={onAll} data-testid="lib-add-generic-all">
      {missing ? `Add all ${missing} generic shapes` : 'All generic shapes are in the catalog'}</Button></div>
    <ul className="lib-add__grid" aria-label="Generic shapes">{GENERIC_SHAPES.map(g => <li key={g.id} className="lib-add__card">
      <b>{g.name}</b><span className="lib-meta">{categoryLabel(g.category)} · {sizeText(g.size)}</span>
      <span className="lib-add__acts">
        <Button size="sm" disabled={have.has(g.id)} onClick={() => onAdd(g)} data-testid={`lib-add-${g.id}`}>{have.has(g.id) ? 'In the catalog' : 'Add'}</Button>
        <Button size="sm" variant="ghost" onClick={() => onCustomise(g)}>Change sizes…</Button>
      </span></li>)}</ul>
  </>;
}

// ---------- 6 Draw your own ----------
function DrawTab({ taken, from, save }: { taken: string[]; from?: GenericShape; save(p: Product, l: string): void }) {
  const [base, setBase] = useState<GenericShape>(from ?? GENERIC_SHAPES[1]);
  const [name, setName] = useState(from ? `My ${from.name.toLowerCase()}` : '');
  const [size, setSize] = useState<Size>({ ...(from ?? GENERIC_SHAPES[1]).size });
  const [opts, setOpts] = useState<Record<string, number>>({ ...(from ?? GENERIC_SHAPES[1]).shape.options });
  const [colour, setColour] = useState('#c9c9c9');
  const [material, setMaterial] = useState('');
  const pickBase = (id: string) => { const g = GENERIC_SHAPES.find(x => x.id === id)!; setBase(g); setSize({ ...g.size }); setOpts({ ...g.shape.options }); };
  const OPT = { doors: 'Doors', drawers: 'Drawers', seats: 'Seats' } as const;
  return <>
    <p className="lib-meta">Start from a generic shape and give it your own sizes, doors or drawers, colour and material – for joinery made to measure or a piece you have at home.</p>
    <div className="lib-add__form">
      <Select label="Start from" value={base.id} onChange={pickBase} options={GENERIC_SHAPES.map(g => ({ value: g.id, label: g.name }))} />
      <Input label="Name" value={name} placeholder={base.name} onChange={e => setName(e.target.value)} data-testid="lib-draw-name" />
      <NumberField label="Width" value={size.w} min={10} onCommit={v => setSize({ ...size, w: v })} />
      <NumberField label="Depth" value={size.d} min={5} onCommit={v => setSize({ ...size, d: v })} />
      <NumberField label="Height" value={size.h} min={5} onCommit={v => setSize({ ...size, h: v })} />
      {(base.options ?? []).map(k => <NumberField key={k} label={OPT[k]} kind="number" value={opts[k] ?? 0} min={k === 'seats' ? 1 : 0} max={8} step={1} onCommit={v => setOpts({ ...opts, [k]: v })} />)}
      <Input label="Colour" type="color" value={colour} onChange={e => setColour(e.target.value)} />
      <Input label="Material" value={material} placeholder="Oak veneer, white lacquer…" onChange={e => setMaterial(e.target.value)} />
    </div>
    {(opts.drawers ?? 0) > 0 && (base.options ?? []).includes('doors') && <p className="lib-meta">With drawers set, the shape shows drawers instead of doors.</p>}
    <div className="lib-add__row"><Button variant="primary" data-testid="lib-draw-add"
      onClick={() => { const p = drawnProduct({ from: base, name, size, options: opts, colour, material }, taken); save(p, `Add ${p.name}`); }}>Add to catalog</Button></div>
  </>;
}

// ---------- 2 Open libraries ----------
type OpenSrc = 'texture' | 'model' | 'painting';
function OpenTab({ taken, host, notify, save }: { taken: string[]; host: AddFromProps['host']; notify: AddFromProps['notify']; save(p: Product, l: string): void }) {
  const [src, setSrc] = useState<OpenSrc>('texture');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<OpenHit[] | undefined>();
  const [busy, setBusy] = useState<string>('');
  const [err, setErr] = useState('');
  const search = async () => {
    setBusy('search'); setErr('');
    try { setHits(src === 'painting' ? await searchPaintings(q) : await searchPolyHaven(q, src)); }
    catch (e) { setErr((e as Error).message); setHits(undefined); } finally { setBusy(''); }
  };
  const add = async (h: OpenHit) => {
    if (!host.stageFile) { notify('Files cannot be stored here.', 'danger'); return; }
    setBusy(h.id); setErr('');
    try {
      if (h.kind === 'model') {
        const { url } = await polyHavenFiles(h.id, 'model');
        const { importModelUrl } = await import('../glb');
        const m = await importModelUrl(url);
        const staged = await host.stageFile(new File([m.glb as BlobPart], `${h.id}.glb`, { type: 'model/gltf-binary' }));
        const lods = await stageLod(m, `${h.id}.glb`, host);
        save(openProduct(h, taken, { geometry: { blob: staged.path, format: 'glb', bbox_m: m.analysis.bbox, ...(m.analysis.footprint.length >= 3 ? { footprint_mm: m.analysis.footprint } : {}), triangles: m.analysis.triangles, ...(lods.length ? { lods } : {}) } }), `Add ${h.name}`);
      } else {
        const url = h.kind === 'texture' ? (await polyHavenFiles(h.id, 'texture')).url : (h as OpenHit & { image: string }).image;
        const bytes = await fetchBytes(url);
        const staged = await host.stageFile(new File([bytes as BlobPart], `${h.id}.jpg`, { type: 'image/jpeg' }));
        save(openProduct(h, taken, { image: staged.path }), `Add ${h.name}`);
      }
    } catch (e) { setErr(`${h.name} could not be added. ${(e as Error).message}`); } finally { setBusy(''); }
  };
  return <>
    <p className="lib-meta">Free, public-domain (CC0) content: textures with their real size, 3D models, and paintings from open-access museum collections. Only what you pick is downloaded.</p>
    <div className="lib-add__row" role="search">
      <Select label="Library" value={src} onChange={v => { setSrc(v as OpenSrc); setHits(undefined); }} options={[
        { value: 'texture', label: 'Textures and materials (Poly Haven)' }, { value: 'model', label: '3D models (Poly Haven)' }, { value: 'painting', label: 'Paintings (Art Institute of Chicago)' }]} />
      <Input label="Search" value={q} placeholder={src === 'painting' ? 'Monet, landscape, flowers…' : src === 'model' ? 'chair, lamp, plant…' : 'oak, marble, terrazzo, fabric…'}
        onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void search(); }} data-testid="lib-open-q" />
      <Button onClick={() => void search()} loading={busy === 'search'} data-testid="lib-open-search">Search</Button>
    </div>
    {err && <Banner tone="danger">{err}</Banner>}
    {hits && !hits.length && <p className="lib-meta">Nothing found. Try another word (in English).</p>}
    {hits && hits.length > 0 && <ul className="lib-add__grid" aria-label="Results">{hits.map(h => <li key={h.id} className="lib-add__card">
      {h.thumb && <img className="lib-add__thumb" src={h.thumb} alt="" loading="lazy" crossOrigin="anonymous" referrerPolicy="no-referrer" />}
      <b>{h.name}</b><span className="lib-meta">{h.size_mm ? `${Math.round(h.size_mm[0] / 10)} × ${Math.round(h.size_mm[1] / 10)} cm` : ''}</span>
      <span className="lib-add__acts"><Button size="sm" loading={busy === h.id} disabled={!!busy && busy !== h.id} onClick={() => void add(h)}>Add</Button>
        <a className="lib-link" href={h.page} target="_blank" rel="noreferrer">Details</a></span></li>)}</ul>}
    <p className="lib-meta lib-add__credit">{src === 'painting' ? 'Paintings: Art Institute of Chicago open access (CC0).' : 'Powered by Poly Haven (polyhaven.com) – CC0 assets.'}</p>
  </>;
}

// ---------- 3 Product link (and the page half of 4 BIM portal) ----------
function useReader(notify: AddFromProps['notify']) {
  const [page, setPage0] = useState<ParsedPage | undefined>();
  const [rev, setRev] = useState(0);                  // review form key: a new reading always starts a fresh form
  const [blocked, setBlocked] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const setPage = (p: ParsedPage | undefined) => { setPage0(p); setRev(r => r + 1); };
  const parse = (html: string, url: string): ParsedPage => { try { return parseProductPage(html, url); } catch { return parseProductPage('', url); } };
  const read = async (raw: string) => {
    const c = checkLink(raw);
    if (!c.ok) { setErr(c.reason); return; }
    setBusy(true); setErr(''); setBlocked(undefined); setPage(undefined);
    try { setPage(parse(await fetchPage(c.url), c.url)); }
    catch (e) {
      // any failure (blocked, bot protection, reader down) offers the pasted source and a form to fill by hand
      if (!(e instanceof PageBlockedError)) setErr((e as Error).message);
      setBlocked(c.url); setPage(parse('', c.url));
    } finally { setBusy(false); }
  };
  const fromSource = (html: string) => { if (blocked) { setPage(parse(html, blocked)); setBlocked(undefined); setErr(''); notify('Page read from the pasted source.', 'success'); } };
  return { page, rev, setPage, blocked, busy, err, read, fromSource };
}

function PageReview({ page, taken, save, onDone, extra }: { page: ParsedPage; taken: string[]; save(p: Product, l: string): void; onDone(): void; extra?: (p: Product) => Promise<Product> | Product }) {
  const [name, setName] = useState(page.name ?? '');
  const [cat, setCat] = useState<Product['category']>(page.category ?? 'furniture');
  const [size, setSize] = useState<Partial<Size>>({ ...page.size_mm });
  const [busy, setBusy] = useState(false);
  const full = size.w && size.d && size.h ? size as Size : undefined;
  const preview = pageProduct(page, taken, today(), { name: name || undefined, category: cat, ...(full ? { size_mm: full } : {}) });
  return <div className="lib-add__review" data-testid="lib-link-review">
    {page.image && <img className="lib-add__photo" src={page.image} alt="" referrerPolicy="no-referrer" />}
    <div className="lib-add__form">
      <Input label="Name" value={name} onChange={e => setName(e.target.value)} data-testid="lib-link-name" />
      <Select label="Category" value={cat} onChange={v => setCat(v as Product['category'])} options={catOptions} />
      <NumberField label="Width" value={size.w ?? null} min={1} onCommit={v => setSize({ ...size, w: v })} />
      <NumberField label="Depth" value={size.d ?? null} min={1} onCommit={v => setSize({ ...size, d: v })} />
      <NumberField label="Height" value={size.h ?? null} min={1} onCommit={v => setSize({ ...size, h: v })} />
    </div>
    <p className="lib-meta">{[page.brand, page.sku && `code ${page.sku}`, page.price && `${page.price.amount} ${page.price.currency}${page.price.currency !== 'PLN' ? ' (not saved: prices are kept in złoty)' : ''}`, page.siteName ?? page.host].filter(Boolean).join(' · ')}</p>
    {!full && <p className="lib-meta">No full size found on the page. Enter width, depth and height to place it as a shape; without them it is kept as a list entry.</p>}
    <p className="lib-meta">{licenceLine(preview)}</p>
    <div className="lib-add__row"><Button variant="primary" loading={busy} data-testid="lib-link-add" onClick={async () => {
      setBusy(true);
      try { save(extra ? await extra(preview) : preview, `Add ${preview.name}`); onDone(); } finally { setBusy(false); }
    }}>Add to catalog</Button></div>
  </div>;
}

function PasteSource({ onSource }: { onSource(html: string): void }) {
  const [html, setHtml] = useState('');
  return <div className="lib-add__paste">
    <Banner tone="warning">The shop does not let the browser read its page. Open the page, press Ctrl+U (view source), select all, copy, and paste it here – or fill in the details below by hand.</Banner>
    <TextArea label="Page source" rows={4} value={html} onChange={e => setHtml(e.target.value)} data-testid="lib-link-source" />
    <Button size="sm" disabled={!html.trim()} onClick={() => onSource(html)}>Read the pasted source</Button>
  </div>;
}

function ReaderSettings() {
  const [v, setV] = useState(proxyUrl() ?? '');
  return <Disclosure label="Link reader (advanced)">
    <p className="lib-meta">Most shops do not let a web app read their pages directly. A small link reader (our Cloudflare Worker) reads one page at a time when you paste its link. Enter its address once in this browser.</p>
    <div className="lib-add__row"><Input label="Link reader address" value={v} placeholder="https://link-reader.example.workers.dev" onChange={e => setV(e.target.value)} />
      <Button size="sm" onClick={() => setProxyUrl(v || null)}>Save</Button></div>
  </Disclosure>;
}

function LinkTab({ taken, save, notify }: { taken: string[]; save(p: Product, l: string): void; notify: AddFromProps['notify'] }) {
  const [url, setUrl] = useState('');
  const r = useReader(notify);
  return <>
    <p className="lib-meta">Paste the address of one product page from a shop or a producer. Its name, sizes, price, picture and link become a catalog entry; with no 3D model it is drawn as a generic shape of its kind.</p>
    <div className="lib-add__row"><Input label="Product page" value={url} placeholder="https://…" onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void r.read(url); }} data-testid="lib-link-url" />
      <Button onClick={() => void r.read(url)} loading={r.busy} data-testid="lib-link-read">Read page</Button></div>
    {r.err && <Banner tone="danger">{r.err}</Banner>}
    {r.blocked && <PasteSource onSource={r.fromSource} />}
    {r.page && <PageReview key={r.rev} page={r.page} taken={taken} save={save} onDone={() => { r.setPage(undefined); setUrl(''); }} />}
    <p className="lib-meta">The picture is shown from the shop's page and is not copied. One page is read per paste; nothing is crawled.</p>
    <ReaderSettings />
  </>;
}

// ---------- 4 BIM portal ----------
type Imported = Awaited<ReturnType<typeof import('../glb')['importModel']>>;
async function stageLod(m: Imported, name: string, host: AddFromProps['host']): Promise<{ triangles: number; blob?: string }[]> {
  if (!m.lod || !m.analysis.lod || !host.stageFile) return [];
  const s = await host.stageFile(new File([m.lod as BlobPart], 'lod1-' + name.replace(/\.[^.]+$/, '') + '.glb', { type: 'model/gltf-binary' }));
  return [{ triangles: m.analysis.lod.triangles, blob: s.path }];
}
async function attachModel(p: Product, f: File, host: AddFromProps['host']): Promise<Product> {
  if (!host.stageFile) return p;
  const k = uploadKind(f.name);
  if (k === 'gltf' || k === 'obj') {
    const g = await import('../glb');
    const m = k === 'obj' ? await g.importObj(f) : await g.importModel(f);
    const staged = await host.stageFile(new File([m.glb as BlobPart], f.name.replace(/\.[^.]+$/, '') + '.glb', { type: 'model/gltf-binary' }));
    const bb = m.analysis.bbox, lods = await stageLod(m, f.name, host);
    return {
      ...p, geometry: { blob: staged.path, format: 'glb', bbox_m: bb, ...(m.analysis.footprint.length >= 3 ? { footprint_mm: m.analysis.footprint } : {}), triangles: m.analysis.triangles, ...(lods.length ? { lods } : {}), sourceUnit: m.analysis.unit, sourceUp: m.analysis.up },
      size_mm: p.size_mm ?? { w: Math.max(1, Math.round((bb.max[0] - bb.min[0]) * 1000)), d: Math.max(1, Math.round((bb.max[2] - bb.min[2]) * 1000)), h: Math.max(1, Math.round((bb.max[1] - bb.min[1]) * 1000)) },
    };
  }
  const staged = await host.stageFile(f);
  return { ...p, assets: [...p.assets, { kind: k === 'sheet' ? 'datasheet' : 'model', blob: staged.path, name: f.name }] };
}

function BimTab({ taken, host, save, notify }: { taken: string[]; host: AddFromProps['host']; save(p: Product, l: string): void; notify: AddFromProps['notify'] }) {
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | undefined>();
  const r = useReader(notify);
  const fileRef = useRef<HTMLInputElement>(null);
  return <>
    <p className="lib-meta">Producers publish real products with real sizes on BIM portals. Find the product there, download its model (the portal asks you to sign in), then paste the product page and add the file. Their terms allow use in your own project, not passing the files on – the app keeps them in this project and leaves them out of exports.</p>
    <ul className="lib-add__links">{BIM_PORTALS.map(p => <li key={p.id}><a className="lib-link" href={`https://${p.id === 'nbs' ? 'source.thenbs.com' : p.id === '3dwarehouse' ? '3dwarehouse.sketchup.com' : `www.${p.id}.com`}`} target="_blank" rel="noreferrer">{p.name}</a></li>)}</ul>
    <div className="lib-add__row"><Input label="Product page on the portal" value={url} placeholder="https://www.bimobject.com/…" onChange={e => setUrl(e.target.value)} data-testid="lib-bim-url" />
      <Button onClick={() => void r.read(url)} loading={r.busy}>Read page</Button></div>
    <div className="lib-add__row">
      <input ref={fileRef} type="file" hidden accept=".ifc,.glb,.gltf,.obj,.pdf" onChange={e => { setFile(e.target.files?.[0]); e.target.value = ''; }} />
      <Button size="sm" onClick={() => fileRef.current?.click()}>{file ? `Model: ${file.name}` : 'Add the downloaded model (IFC, glTF, OBJ)…'}</Button>
    </div>
    {r.err && <Banner tone="danger">{r.err}</Banner>}
    {r.blocked && <PasteSource onSource={r.fromSource} />}
    {r.page && <PageReview key={r.rev} page={{ ...r.page, portal: r.page.portal ?? { id: 'bim', name: 'BIM portal', terms: '' } }} taken={taken} save={save}
      onDone={() => { r.setPage(undefined); setUrl(''); setFile(undefined); }}
      extra={async p => { let out = p; if (file) { if (uploadKind(file.name) === 'ifc') { const f = ifcFacts(await file.text()); out = { ...out, ...(f.size_mm?.w && f.size_mm.d && f.size_mm.h && !out.size_mm ? { size_mm: f.size_mm as Size } : {}), ...(f.manufacturer && !out.manufacturer ? { manufacturer: f.manufacturer } : {}) }; } out = await attachModel(out, file, host); } return out; }} />}
  </>;
}

// ---------- 5 Upload ----------
async function pdfText(f: File): Promise<string> {
  const w = new Worker(new URL('../sources/pdftext.worker.ts', import.meta.url), { type: 'module', name: 'catalog-pdf' });
  try {
    const bytes = await f.arrayBuffer();
    return await new Promise<string>((res, rej) => {
      w.onmessage = (e: MessageEvent<{ ok: boolean; text?: string; error?: string }>) => (e.data.ok ? res(e.data.text ?? '') : rej(new Error(e.data.error)));
      w.onerror = e => rej(new Error(e.message));
      w.postMessage({ bytes, pages: 4 }, [bytes]);
    });
  } finally { w.terminate(); }
}

function UploadTab({ taken, host, save, importMany, notify }: { taken: string[]; host: AddFromProps['host']; save(p: Product, l: string): void; importMany: AddFromProps['importMany']; notify: AddFromProps['notify'] }) {
  const ref = useRef<HTMLInputElement>(null);
  const [batch, setBatch] = useState<File[] | undefined>();
  const [file, setFile] = useState<File | undefined>();
  const [kind, setKind] = useState<UploadKind>('unknown');
  const [facts, setFacts] = useState<SheetFacts | IfcFacts | undefined>();
  const [name, setName] = useState('');
  const [cat, setCat] = useState<Product['category'] | ''>('');
  const [size, setSize] = useState<Partial<Size>>({});
  const [tile, setTile] = useState<{ w?: number; h?: number }>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const current = useRef<File | undefined>();
  const pick = async (f: File) => {
    current.current = f;
    const k = uploadKind(f.name);
    setFile(f); setKind(k); setErr(''); setFacts(undefined); setSize({}); setTile({}); setCat(k === 'photo' ? 'tile' : '');
    setName(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    if (k === 'unknown') { setErr('Supported files: product sheet PDF, 3D model (GLB, glTF, OBJ, IFC), photo (JPG, PNG, WebP).'); return; }
    try {
      setBusy(true);
      const fx = k === 'sheet' ? sheetFacts(await pdfText(f), f.name) : k === 'ifc' ? ifcFacts(await f.text()) : undefined;
      if (current.current !== f) return;   // another file was picked meanwhile
      if (fx) { setFacts(fx); if (fx.name) setName(fx.name); if (fx.size_mm) setSize({ ...fx.size_mm }); if ('category' in fx && fx.category) setCat(fx.category); }
    } catch (e) { setErr(`The file could not be read. ${(e as Error).message}`); } finally { setBusy(false); }
  };
  const full = size.w && size.d && size.h ? size as Size : undefined;
  const tileOk = kind !== 'photo' || (tile.w && tile.h);
  const add = async () => {
    if (!file || !host.stageFile) return;
    setBusy(true); setErr('');
    try {
      let p = uploadProduct({ name, taken, kind, facts: facts ? { ...facts, name } : { name }, ...(cat ? { category: cat } : {}), ...(full ? { size_mm: full } : {}),
        ...(kind === 'photo' && tile.w && tile.h ? { tile_mm: { w: tile.w, h: tile.h } } : {}) });
      if (kind === 'photo') {
        const clean = await import('../../../sdk/image-clean');
        const f = clean.isImageFile(file) ? (await clean.withoutLocation(file)).file : file;
        const s = await host.stageFile(f);
        p = { ...p, texture: { blob: s.path, size_mm: [tile.w!, tile.h!] } };
      } else p = await attachModel(p, file, host);
      save(p, `Add ${p.name}`);
      setFile(undefined); setFacts(undefined);
    } catch (e) { setErr(`${file.name} could not be added. ${(e as Error).message}`); notify('Upload failed.', 'danger'); } finally { setBusy(false); }
  };
  return <>
    <p className="lib-meta">Bring your own file: a product sheet PDF (name, maker and sizes are read from it), a 3D model (GLB, glTF, OBJ, IFC) or a photo of a tile with its real size.</p>
    <input ref={ref} type="file" hidden multiple accept=".pdf,.glb,.gltf,.obj,.ifc,.jpg,.jpeg,.png,.webp,.zip" data-testid="lib-upload-input" onChange={e => {
      const fs = [...(e.target.files ?? [])]; e.target.value = '';
      if (fs.length === 1 && !/\.zip$/i.test(fs[0].name)) { setBatch(undefined); void pick(fs[0]); } else if (fs.length) { setFile(undefined); setBatch(fs); }
    }} />
    <div className="lib-add__row"><Button onClick={() => ref.current?.click()} loading={busy && !file}>{file ? `File: ${file.name}` : 'Choose files…'}</Button>
      <span className="lib-meta">Several tiles at once: pick all the files (or a ZIP). The size is read from the file name, e.g. "Marble 60x120.jpg".</span></div>
    {batch && <TileBatch key={batch.map(f => f.name).join('|')} files={batch} taken={taken} host={host} importMany={importMany} notify={notify} onDone={() => setBatch(undefined)} />}
    {err && <Banner tone="danger">{err}</Banner>}
    {file && kind !== 'unknown' && <>
      <div className="lib-add__form">
        <Input label="Name" value={name} onChange={e => setName(e.target.value)} data-testid="lib-upload-name" />
        <Select label="Category" value={cat} placeholder="Guess from the name" onChange={v => setCat(v as Product['category'])} options={catOptions} />
        {kind === 'photo'
          ? <><NumberField label="Tile width" value={tile.w ?? null} min={1} onCommit={v => setTile({ ...tile, w: v })} /><NumberField label="Tile height" value={tile.h ?? null} min={1} onCommit={v => setTile({ ...tile, h: v })} /></>
          : <><NumberField label="Width" value={size.w ?? null} min={1} onCommit={v => setSize({ ...size, w: v })} />
            <NumberField label="Depth" value={size.d ?? null} min={1} onCommit={v => setSize({ ...size, d: v })} />
            <NumberField label="Height" value={size.h ?? null} min={1} onCommit={v => setSize({ ...size, h: v })} /></>}
      </div>
      {facts && <p className="lib-meta">Read from the file: {[facts.manufacturer, facts.sku && `code ${facts.sku}`, facts.size_mm && sizeText(facts.size_mm), 'ifcClass' in facts && facts.ifcClass].filter(Boolean).join(' · ') || 'the name only'}.</p>}
      {kind === 'photo' && !tileOk && <p className="lib-meta">Enter the real tile size, so the photo repeats at the right scale.</p>}
      <p className="lib-meta">Kept in this project only until you say where the file comes from (Properties › Licence).</p>
      <div className="lib-add__row"><Button variant="primary" loading={busy} disabled={!tileOk || !name.trim()} onClick={() => void add()} data-testid="lib-upload-add">Add to catalog</Button></div>
    </>}
  </>;
}

// ---------- 5b Several tiles at once ----------
/** Tile models from several files or a ZIP: a photo and its IFC / PDF with the same name become one tile; the size
 *  comes from the file name (or the IFC / sheet sizes) and can be corrected before adding. */
function TileBatch({ files, taken, host, importMany, notify, onDone }: { files: File[]; taken: string[]; host: AddFromProps['host']; importMany: AddFromProps['importMany']; notify: AddFromProps['notify']; onDone(): void }) {
  const [rows, setRows] = useState<(TileDraft & { on: boolean })[] | undefined>();
  const [all, setAll] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const out: File[] = [];
        for (const f of files) {
          if (!/\.zip$/i.test(f.name)) { out.push(f); continue; }
          const { readZip } = await import('../../../kernel/zip');
          for (const e of await readZip(new Uint8Array(await f.arrayBuffer()))) if (!e.name.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(e.name)) out.push(new File([e.bytes as BlobPart], e.name.replace(/^.*\//, '')));
        }
        const withFacts = await Promise.all(out.map(async f => {
          const k = uploadKind(f.name);
          try { return { name: f.name, facts: k === 'ifc' ? ifcFacts(await f.text()) : k === 'sheet' ? sheetFacts(await pdfText(f), f.name) : undefined }; } catch { return { name: f.name }; }
        }));
        if (!live) return;
        setAll(out); setRows(tileDrafts(withFacts).map(d => ({ ...d, on: true })));
      } catch (e) { if (live) setErr(`The files could not be read. ${(e as Error).message}`); }
    })();
    return () => { live = false; };
  }, [files]);
  const set = (i: number, patch: Partial<TileDraft & { on: boolean }>) => setRows(r => r?.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const chosen = (rows ?? []).filter(r => r.on);
  const ready = chosen.length > 0 && chosen.every(r => r.tile?.w && r.tile.h && r.name.trim());
  const add = async () => {
    if (!host.stageFile) { notify('Files cannot be stored here.', 'danger'); return; }
    setBusy(true); setErr('');
    try {
      const clean = await import('../../../sdk/image-clean');
      const ids = [...taken], ps: Product[] = [];
      for (const r of chosen) {
        const photo = all.find(f => uploadKind(f.name) === 'photo' && fileStem(f.name) === r.key);
        let p = uploadProduct({ name: r.name, taken: ids, kind: photo ? 'photo' : r.files[0].kind, category: 'tile', tile_mm: r.tile!, facts: { name: r.name, ...(r.manufacturer ? { manufacturer: r.manufacturer } : {}), ...(r.sku ? { sku: r.sku } : {}) } });
        if (photo) {
          const f = clean.isImageFile(photo) ? (await clean.withoutLocation(photo)).file : photo;
          p = { ...p, texture: { blob: (await host.stageFile(f)).path, size_mm: [r.tile!.w, r.tile!.h] } };
        }
        const ok = Product.safeParse(p);
        if (!ok.success) throw new Error(`${r.name}: ${ok.error.issues[0]?.message ?? 'invalid'}`);
        ids.push(ok.data.id); ps.push(ok.data);
      }
      importMany(ps, `Add ${ps.length} tiles`);
      notify(`${ps.length} tiles added to the catalog. Pick them in a tile layout with "Tile from catalog".`, 'success');
      onDone();
    } catch (e) { setErr(`The tiles could not be added. ${(e as Error).message}`); } finally { setBusy(false); }
  };
  if (err) return <Banner tone="danger">{err}</Banner>;
  if (!rows) return <p className="lib-meta">Reading {files.length} file{files.length === 1 ? '' : 's'}…</p>;
  if (!rows.length) return <Banner tone="danger">No tile files found. Use photos (JPG, PNG, WebP), IFC or PDF sheets, or a ZIP of them.</Banner>;
  return <div className="lib-tiles" data-testid="lib-tile-batch">
    <table className="lib-tiles__table"><thead><tr><th scope="col">Add</th><th scope="col">Name</th><th scope="col">Width (mm)</th><th scope="col">Length (mm)</th><th scope="col">Files</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.key}>
        <td><input type="checkbox" checked={r.on} onChange={e => set(i, { on: e.target.checked })} aria-label={`Add ${r.name}`} /></td>
        <td><Input label="Name" hideLabel value={r.name} onChange={e => set(i, { name: e.target.value })} /></td>
        <td><NumberField label={`Width of ${r.name}`} hideLabel value={r.tile?.w ?? null} min={20} onCommit={v => set(i, { tile: { w: v, h: r.tile?.h ?? 0 } })} /></td>
        <td><NumberField label={`Length of ${r.name}`} hideLabel value={r.tile?.h || null} min={20} onCommit={v => set(i, { tile: { w: r.tile?.w ?? 0, h: v } })} /></td>
        <td className="lib-meta">{r.files.map(f => f.kind === 'photo' ? 'photo' : f.kind.toUpperCase()).join(' + ')}{r.files.some(f => f.kind === 'photo') ? '' : ' · no photo: plain colour'}</td>
      </tr>)}</tbody></table>
    {!ready && <p className="lib-meta">Enter the size of every tile you add (the file name had none).</p>}
    <div className="lib-add__row"><Button variant="primary" loading={busy} disabled={!ready} onClick={() => void add()} data-testid="lib-tile-batch-add">Add {chosen.length} tile{chosen.length === 1 ? '' : 's'} to catalog</Button></div>
  </div>;
}

/** Products whose licence status the editor shows (for tests and the list pane). */
export const useChannelCounts = (lib: LibraryPart) => useMemo(() => {
  const c: Record<string, number> = {};
  for (const p of lib.products) { const k = p.source?.channel ?? 'own'; c[k] = (c[k] ?? 0) + 1; }
  return c;
}, [lib]);
