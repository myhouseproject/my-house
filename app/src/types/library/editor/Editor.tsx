// Catalog part editor (ux-v2 S6e) on the editor contract: the canvas is the catalog itself – search and filters over
// product cards (or the table of another section); the ribbon, view bar, Properties pane (the selected product), List
// pane (everything in the catalog by kind), status and canvas summary are declared through useEditorChrome
// (./chrome.ts). The shell's Catalog page (#/catalog) browses the same products for the whole project; this editor is
// where prices, files, 3D models, wall types and the other sections are kept. Every edit is a library command.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../../sdk';
import { frameOf, hostExtras, inputPayloads, readPart, useEditorChrome } from '../../../sdk';
import { Button, Checkbox, ListRows, SearchBox, Select, StateView } from '../../../sdk/ui/kit';
import { CATEGORIES, LIBRARY, LibraryPart, latestPrice, slug, uniqueId, type Collection, type Product } from '../model';
import { pricePerM2 } from '../labels';
import { filterProducts, usedIn, type ProductFilter } from '../usage';
import { AssembliesSection } from '../assemblies-editor';
import { buildLibraryChrome, SECTION_LABEL, SECTIONS } from './chrome';
import { CatalogFacts, ProductProps, categoryLabel } from './ProductProps';
import { Section } from './sections';
import { money, perUnit } from './fields';
import '../library.css';
import '../commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them

const AddFrom = lazy(() => import('./AddFrom'));

type PriceFilter = '' | 'with' | 'without';

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function LibraryEditor(props: EditorProps) {
  const { component, dispatch, project, openComponent, blobUrl, select, selection } = props;
  const frame = frameOf(props), host = hostExtras(props);
  const ro = !!frame?.readOnly;
  const lib = useMemo(() => LibraryPart.parse(readPart<LibraryPart>(component.parts, LIBRARY)), [component.parts]);
  const ws = component.component.workspace, libId = component.component.id;
  const [section, setSection] = useState<Collection>('products');
  const [filter, setFilter] = useState<ProductFilter>({});
  const [price, setPrice] = useState<PriceFilter>('');
  const [asm, setAsm] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const selId = selection.map(u => u.split('#').pop()!).find(id => lib.products.some(p => p.id === id));
  const current = lib.products.find(p => p.id === selId);
  const uses = useMemo(() => usedIn(project, libId, lib), [project, libId, lib]);
  const shown = filterProducts(lib.products, filter, uses, p => latestPrice(p)?.amount)
    .filter(p => !price || (price === 'with') === p.prices.length > 0);
  const priceFiles = inputPayloads<{ files: { blob: string; name: string }[] }>(props.inputs, 'pricelists').flatMap(x => x.files ?? []);
  const report = (text: string, undo = true) => frame?.report?.(text, { undo });
  const fail = (text: string) => frame?.notify(text, 'danger');
  const run = (type: string, payload: unknown, label?: string) => { if (!ro) dispatch(type, payload as Json, label ? { label } : undefined); };
  const applyCmds = (label: string, cmds: { type: string; payload: unknown }[]) => {
    if (ro || !cmds.length) return;
    if (cmds.length === 1) { dispatch(cmds[0].type, cmds[0].payload as Json, { label }); return; }
    const target = `${ws}/${libId}`;
    if (props.transact) props.transact(label, cmds.map(c => ({ type: c.type, target, payload: c.payload as Json })));
    else for (const c of cmds) dispatch(c.type, c.payload as Json, { label });
  };
  const urnOf = (id: string) => `${ws}/${libId}#${id}`;
  const pick = (id: string | undefined) => select(id ? [urnOf(id)] : []);

  // "Show" from the host's Check pane (a remark on a product) and from the List pane
  const reveal = useRef<(urns: string[]) => void>(() => undefined);
  reveal.current = urns => {
    const id = urns.map(u => u.split('#').pop()!).find(x => lib.products.some(p => p.id === x));
    if (!id) return;
    setSection('products'); setFilter({}); setPrice(''); pick(id);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }));
  };
  useEffect(() => frame?.onReveal?.(urns => reveal.current(urns)), [frame]);

  const importFile = async (f: File) => {
    try {
      const text = await f.text();
      const data: unknown = /\.ya?ml$/i.test(f.name) ? (await import('js-yaml')).load(text) : JSON.parse(text);
      const parsed = LibraryPart.safeParse((data as { library?: unknown })?.library ?? data);
      if (!parsed.success) throw new Error(parsed.error.issues.slice(0, 2).map(i => `${i.path.join('.')}: ${i.message}`).join('; '));
      run('library.import', { library: parsed.data, mode: 'merge' }, `Import ${f.name}`);
      report(`Imported ${parsed.data.products.length} products from ${f.name}`);
    } catch (e) { fail(`${f.name} is not a catalog file. ${(e as Error).message}`); }
  };
  const addProduct = () => {
    if (ro) return;
    const name = 'New product';
    const id = uniqueId(slug(name), lib.products.map(p => p.id));
    run('library.putProduct', { id, name, category: (filter.category as Product['category']) ?? 'tile', prices: [], assets: [], tags: [], status: 'project' }, 'Add product');
    setSection('products'); pick(id);
    frame?.openPane?.('props');
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-lib-focus="name"]')?.select());
  };
  const loadSample = async () => {
    const { DEMO_LIBRARY } = await import('../fixtures');
    run('library.import', { library: DEMO_LIBRARY, mode: 'merge' }, 'Load sample products');
    report('Sample products added');
  };

  const suppliers = [...new Set(lib.products.flatMap(p => [p.supplier, p.manufacturer]).filter(Boolean) as string[])].sort();
  const sizes = [...new Set(lib.products.map(p => p.nominal).filter(Boolean) as string[])].sort();
  const counts = Object.fromEntries(SECTIONS.map(s => [s, lib[s].length])) as Record<Collection, number>;
  const filtered = !!(filter.text || filter.category || filter.size || filter.supplier || filter.usedOnly || price);

  useEditorChrome(props, () => buildLibraryChrome(
    { section, readOnly: ro, counts, shown: shown.length, selectedName: current?.name },
    {
      addProduct, importFile: () => fileInput.current?.click(),
      addFrom: () => setAdding(true),
      exportFile: () => void (async () => {
        // a catalog file leaves the project: files whose licence forbids sharing stay behind (facts and links go)
        const { shareable } = await import('../sources/licence');
        let withheld = 0;
        const products = lib.products.map(p => { const r = shareable(p); withheld += r.withheld; return r.product; });
        download(`${slug(component.component.name)}.catalog.json`, JSON.stringify({ library: { ...lib, products } }, null, 2));
        report(withheld ? `Catalog exported. ${withheld} ${withheld === 1 ? 'file was' : 'files were'} left out: their licence does not allow sharing.` : 'Catalog exported', false);
      })(),
      loadStarter: () => { run('library.loadStarter', {}, 'Load the basic catalog'); report('Basic catalog loaded'); },
      loadSample: () => void loadSample(),
      clear: () => { run('library.clear', {}, 'Clear the catalog'); report('Catalog cleared'); },
      setSection,
    },
    {
      props: {
        subtitle: current ? categoryLabel(current.category) : section === 'products' ? 'Catalog' : SECTION_LABEL[section],
        render: ctx => current
          ? <ProductProps key={current.id} p={current} mode={ctx.mode} ro={ro || ctx.readOnly} run={run} uses={uses.get(current.id) ?? []} openComponent={openComponent}
            blobUrl={blobUrl} host={host} notify={(t, tone) => (tone === 'danger' ? fail(t) : report(t, false))} onRemoved={() => pick(undefined)} />
          : <CatalogFacts products={lib.products.length} revision={lib.revision} priceFiles={priceFiles} blobUrl={blobUrl} />,
      },
      list: {
        subtitle: 'Everything in this catalog',
        render: () => <ListRows label="Catalog" selected={current?.id ?? (section === 'assemblies' ? asm : undefined)}
          empty="Nothing in the catalog yet."
          groups={[
            { id: 'products', label: `Products (${lib.products.length})`, rows: lib.products.map(p => ({ id: p.id, label: p.name, value: categoryLabel(p.category), testId: `lib-row-${p.id}` })) },
            { id: 'assemblies', label: `Wall and slab types (${lib.assemblies.length})`, rows: lib.assemblies.map(a => ({ id: 'asm:' + a.id, label: a.name, value: a.kind === 'wall' ? 'wall' : 'slab' })) },
            { id: 'sections', label: 'Other sections', rows: SECTIONS.filter(s => s !== 'products' && s !== 'assemblies').map(s => ({ id: 'sec:' + s, label: SECTION_LABEL[s], value: String(lib[s].length) })) },
          ].filter(g => g.rows.length)}
          onSelect={id => {
            if (id.startsWith('asm:')) { setSection('assemblies'); setAsm(id.slice(4)); }
            else if (id.startsWith('sec:')) setSection(id.slice(4) as Collection);
            else reveal.current([urnOf(id)]);
          }} />,
      },
    },
  ));

  const fileBox = <input ref={fileInput} type="file" accept=".json,.yaml,.yml" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />;

  const addDialog = adding && <Suspense fallback={null}><AddFrom open onClose={() => setAdding(false)} lib={lib} host={host}
    put={(p, label) => {
      // a 3D model goes through library.setGeometry (plan symbol, model file entry, size) in the same undo step
      if (p.geometry) { const { geometry, ...rest } = p; applyCmds(label, [{ type: 'library.putProduct', payload: rest }, { type: 'library.setGeometry', payload: { id: p.id, geometry } }]); }
      else run('library.putProduct', p, label);
      setSection('products'); pick(p.id);
    }}
    importMany={(ps, label) => run('library.import', { library: { products: ps }, mode: 'merge' }, label)}
    notify={(t, tone) => (tone === 'danger' ? fail(t) : report(t))} /></Suspense>;

  if (section !== 'products') return <div className="lib lib--section" data-canvas-focus tabIndex={-1} aria-label={SECTION_LABEL[section]}>{fileBox}{addDialog}
    {section === 'assemblies'
      ? <AssembliesSection lib={lib} ro={ro} apply={applyCmds} selected={asm ?? lib.assemblies[0]?.id} onSelect={setAsm} />
      : <Section section={section} lib={lib} run={run} ro={ro} />}
  </div>;

  return <div className="lib">{fileBox}{addDialog}
    <div className="lib-bar" role="search" aria-label="Filter the catalog">
      <div className="lib-search"><SearchBox label="Search the catalog" placeholder="Name, code, collection…" value={filter.text ?? ''} onChange={v => setFilter({ ...filter, text: v || undefined })} /></div>
      <Select label="Category" value={filter.category ?? ''} placeholder="All categories" onChange={v => setFilter({ ...filter, category: v || undefined })} options={CATEGORIES.map(c => ({ value: c, label: categoryLabel(c) }))} />
      <Select label="Size" value={filter.size ?? ''} placeholder="All sizes" onChange={v => setFilter({ ...filter, size: v || undefined })} options={sizes.map(s => ({ value: s, label: s }))} />
      <Select label="Supplier" value={filter.supplier ?? ''} placeholder="All suppliers" onChange={v => setFilter({ ...filter, supplier: v || undefined })} options={suppliers.map(s => ({ value: s, label: s }))} />
      <Select label="Price" value={price} onChange={v => setPrice(v as PriceFilter)} options={[{ value: '', label: 'Any' }, { value: 'with', label: 'With a price' }, { value: 'without', label: 'Without a price' }]} />
      <Checkbox label="Used in this project" checked={!!filter.usedOnly} onChange={v => setFilter({ ...filter, usedOnly: v || undefined })} />
    </div>
    {shown.length ? <div ref={grid} className="lib-grid" role="list" aria-label="Products" data-canvas-focus tabIndex={-1}>
      {shown.map(p => <ProductCard key={p.id} p={p} on={current?.id === p.id} used={uses.get(p.id)?.length ?? 0} blobUrl={blobUrl} onPick={() => { pick(p.id); frame?.openPane?.('props'); }} />)}
    </div>
      : !lib.products.length ? <StateView kind="empty" text="The catalog is empty. Load the basic catalog (tiles, paints, boards, fittings, doors and windows), import a catalog file, or add your own product."
        primary={ro ? undefined : { label: 'Load the basic catalog', onClick: () => { run('library.loadStarter', {}, 'Load the basic catalog'); report('Basic catalog loaded'); }, testId: 'lib-load-starter' }}
        secondary={ro ? undefined : { label: 'Add from a source…', onClick: () => setAdding(true) }} />
      : <div className="ds-state ds-state--empty ds-state--compact">
        <p className="ds-state__text">{filter.text ? `Nothing matches “${filter.text}”.` : 'No product matches these filters.'}</p>
        {filtered && <Button size="sm" onClick={() => { setFilter({}); setPrice(''); }}>Clear filters</Button>}
      </div>}
  </div>;
}

function ProductCard({ p, on, used, blobUrl, onPick }: { p: Product; on: boolean; used: number; blobUrl(path: string): string; onPick(): void }) {
  const lp = latestPrice(p), m2 = pricePerM2(p);
  const img = p.texture?.blob ?? p.assets.find(a => a.kind === 'image')?.blob;
  const remote = !img && p.source?.image && /^https:\/\//.test(p.source.image) ? p.source.image : undefined;   // shown from the shop's page, never copied
  const swatch = img ? { backgroundImage: `url("${blobUrl(img)}")` } : remote ? { backgroundImage: `url("${remote.replace(/["\\]/g, '')}")` } : p.color || p.paint?.hex ? { background: p.paint?.hex ?? p.color } : undefined;
  return <div role="listitem">
    <button type="button" className="lib-card" aria-pressed={on} data-id={p.id} data-testid={`lib-card-${p.id}`} onClick={onPick}>
      <span className="lib-swatch" style={swatch} aria-hidden="true">{img || swatch ? '' : categoryLabel(p.category)}</span>
      {p.source?.channel && <span className="lib-pill lib-card__src">{CHANNEL_SHORT[p.source.channel]}</span>}
      <b>{p.name}</b>
      <span className="lib-meta">{[categoryLabel(p.category), p.manufacturer ?? p.supplier, p.nominal, p.actual_mm ? `${p.actual_mm.w}×${p.actual_mm.h} mm` : p.size_mm ? `${Math.round(p.size_mm.w / 10)}×${Math.round(p.size_mm.d / 10)}×${Math.round(p.size_mm.h / 10)} cm` : undefined].filter(Boolean).join(' · ')}</span>
      <span className="lib-meta">{lp ? `${money(lp.amount)} zł/${perUnit(lp.unit)}${m2 !== undefined && lp.unit !== 'm2' ? ` (${money(m2)} zł/m²)` : ''} · ${lp.date}` : 'No price'}{used ? ` · used in ${used} ${used === 1 ? 'part' : 'parts'}` : ''}</span>
    </button>
  </div>;
}


const CHANNEL_SHORT: Record<NonNullable<NonNullable<Product['source']>['channel']>, string> = { generic: 'Generic', open: 'CC0', link: 'Link', bim: 'BIM', upload: 'File', drawn: 'Own' };
