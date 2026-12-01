// Library outputs: ProductRef (1.1 superset – the whole catalogue in `products`, `product` = the first one),
// TypeLibrary (assemblies + opening types, 1.1 superset with nominal/structural sizes) and PatternLibrary.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem } from '../../sdk';
import { readPart, weakest } from '../../sdk';
import type { ProductRefV1_1, ProductV1_1 } from '../../contracts/r2b';
import { FINISH_SPEC, LIBRARY, LibraryPart, latestPrice, type Product } from './model';

const lib = (parts: Readonly<Parts>): LibraryPart => LibraryPart.parse(readPart<LibraryPart>(parts, LIBRARY));
export const productUrn = (ws: string, comp: string, id: string) => `${ws}/${comp}#${id}`;

export function productPayload(p: Product, ws: string, comp: string): ProductV1_1 {
  const o: ProductV1_1 = {
    urn: productUrn(ws, comp, p.id), id: p.id, name: p.name, category: p.category,
    prices: p.prices.map(x => ({ ...x })), assets: p.assets.map(a => ({ kind: a.kind, blob: a.blob })), tags: [...p.tags], status: p.status,
  };
  const opt = ['sku', 'manufacturer', 'collection', 'supplier', 'finish', 'colour', 'nominal', 'actual_mm', 'thickness_mm', 'pack', 'size_mm', 'texture', 'color',
    'paint', 'plaster', 'wallpaper', 'panel', 'board', 'carpet', 'stone', 'ceiling', 'trim'] as const;
  for (const k of opt) if (p[k] !== undefined) (o as Record<string, unknown>)[k] = structuredCloneJson(p[k]);
  if (p.geometry) {
    const { sourceUnit: _u, sourceUp: _up, ...g } = p.geometry;
    o.geometry = structuredCloneJson(g);
  }
  return o;
}
const structuredCloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function productRef(l: LibraryPart, ws: string, comp: string): ProductRefV1_1 {
  const products = l.products.map(p => productPayload(p, ws, comp));
  // ProductRef 1.0 requires one `product`; an empty library publishes a placeholder and an empty catalogue.
  const product = products[0] ?? { urn: productUrn(ws, comp, '_empty'), name: '(pusta biblioteka)', prices: [], assets: [], tags: [], status: 'assumed' as const };
  const status = weakest(products.map(p => p.status));
  return { product, products, library: { component: comp, revision: l.revision }, ...(status ? { status } : {}) };
}

export function typeLibrary(l: LibraryPart) {
  return {
    wallTypes: l.assemblies.filter(a => a.kind === 'wall').map(a => ({ id: a.id, name: a.name, layers: a.layers.map(x => ({ ...x })) })),
    slabTypes: l.assemblies.filter(a => a.kind === 'slab').map(a => ({ id: a.id, name: a.name, layers: a.layers.map(x => ({ ...x })) })),
    openingTypes: l.openingTypes.map(o => ({
      id: o.id, kind: o.kind, name: o.name, width_mm: (o.structural ?? o.nominal).width_mm, height_mm: (o.structural ?? o.nominal).height_mm,
      nominal: { ...o.nominal }, ...(o.structural ? { structural: { ...o.structural } } : {}), ...(o.product ? { product: o.product } : {}),
    })),
  };
}

export const patternLibrary = (l: LibraryPart) => ({ patterns: l.patterns.map(p => ({ ...p })) });

export const outputs: Record<string, OutputDef> = {
  products: { dependsOn: { parts: [LIBRARY] }, compute: (ctx: ComputeContext, parts) => productRef(lib(parts), ctx.workspace, ctx.componentId) },
  types: { dependsOn: { parts: [LIBRARY] }, compute: (_ctx, parts) => typeLibrary(lib(parts)) },
  patterns: { dependsOn: { parts: [LIBRARY] }, compute: (_ctx, parts) => patternLibrary(lib(parts)) },
};

/** Library hygiene: tiles without actual size or pack, products without any dated price, stale prices (older than
 *  the newest by more than a year), references to missing products. */
export function libraryProblems(l: LibraryPart, comp: string): Problem[] {
  const out: Problem[] = [];
  const ids = new Set(l.products.map(p => p.id));
  const newest = l.products.flatMap(p => p.prices.map(x => x.date)).sort().at(-1);
  for (const p of l.products) {
    const urn = `${comp}#${p.id}`;
    if ((p.category === 'tile' || p.category === 'stone') && !p.actual_mm && !p.stone?.slab_mm) out.push({ id: `library.size.${comp}.${p.id}`, severity: 'warning', component: comp, urn, message: `${p.name}: brak wymiaru rzeczywistego (rektyfikacja) – rozkład płytek liczy z nominału / no actual size` });
    if ((p.category === 'tile' || p.category === 'board' || p.category === 'panel') && !p.pack) out.push({ id: `library.pack.${comp}.${p.id}`, severity: 'info', component: comp, urn, message: `${p.name}: brak opakowania (szt., m²) – nie policzę liczby kartonów / no pack` });
    const spec = FINISH_SPEC[p.category];
    if (spec && !p[spec]) out.push({ id: `library.spec.${comp}.${p.id}`, severity: 'warning', component: comp, urn, message: `${p.name}: brak parametrów wykończenia (${spec}) – nie policzę ilości do zakupu / missing ${spec} spec` });
    const last = latestPrice(p);
    if (!last) out.push({ id: `library.price.${comp}.${p.id}`, severity: 'info', component: comp, urn, message: `${p.name}: brak ceny z datą i źródłem / no dated price` });
    else if (newest && Number(newest.slice(0, 4)) * 12 + Number(newest.slice(5, 7)) - (Number(last.date.slice(0, 4)) * 12 + Number(last.date.slice(5, 7))) > 12)
      out.push({ id: `library.stale.${comp}.${p.id}`, severity: 'info', component: comp, urn, message: `${p.name}: cena z ${last.date} jest starsza niż rok / price older than a year` });
  }
  for (const t of l.templates) for (const pid of t.products) if (!ids.has(pid)) out.push({ id: `library.tpl.${comp}.${t.id}.${pid}`, severity: 'warning', component: comp, message: `Szablon „${t.name}”: brak produktu ${pid} / template references a missing product` });
  for (const o of l.openingTypes) if (o.product && !ids.has(o.product)) out.push({ id: `library.ot.${comp}.${o.id}`, severity: 'warning', component: comp, message: `Typ otworu „${o.name}”: brak produktu ${o.product}` });
  for (const m of l.materials) if (m.product && !ids.has(m.product)) out.push({ id: `library.mat.${comp}.${m.id}`, severity: 'warning', component: comp, message: `Materiał „${m.name}”: brak produktu ${m.product}` });
  return out;
}

export const checks: CheckDef[] = [{ id: 'library.hygiene', run: (ctx, parts) => libraryProblems(lib(parts), ctx.componentId) }];
