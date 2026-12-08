// Library outputs: ProductRef (1.2: 1.1 + product source; superset – the whole catalogue in `products`, `product` = the first one),
// TypeLibrary (assemblies + opening types, 1.1 superset with nominal/structural sizes) and PatternLibrary.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem } from '../../sdk';
import { readPart, weakest } from '../../sdk';
import type { ProductRefV1_2, ProductV1_2 } from '../../contracts/catalog';
import { FINISH_SPEC, LIBRARY, LibraryPart, latestPrice, type Product } from './model';
import { assemblyUse } from './use';

const lib = (parts: Readonly<Parts>): LibraryPart => LibraryPart.parse(readPart<LibraryPart>(parts, LIBRARY));
export const productUrn = (ws: string, comp: string, id: string) => `${ws}/${comp}#${id}`;

export function productPayload(p: Product, ws: string, comp: string): ProductV1_2 {
  const o: ProductV1_2 = {
    urn: productUrn(ws, comp, p.id), id: p.id, name: p.name, category: p.category,
    prices: p.prices.map(x => ({ ...x })), assets: p.assets.map(a => ({ kind: a.kind, blob: a.blob })), tags: [...p.tags], status: p.status,
  };
  const opt = ['sku', 'manufacturer', 'collection', 'supplier', 'finish', 'colour', 'nominal', 'actual_mm', 'thickness_mm', 'pack', 'size_mm', 'texture', 'color', 'source',
    'paint', 'plaster', 'wallpaper', 'panel', 'board', 'carpet', 'stone', 'ceiling', 'trim'] as const;
  for (const k of opt) if (p[k] !== undefined) (o as Record<string, unknown>)[k] = structuredCloneJson(p[k]);
  if (p.geometry) {
    const { sourceUnit: _u, sourceUp: _up, ...g } = p.geometry;
    o.geometry = structuredCloneJson(g);
  }
  return o;
}
const structuredCloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function productRef(l: LibraryPart, ws: string, comp: string): ProductRefV1_2 {
  const products = l.products.map(p => productPayload(p, ws, comp));
  // ProductRef 1.0 requires one `product`; an empty library publishes a placeholder and an empty catalogue.
  const product = products[0] ?? { urn: productUrn(ws, comp, '_empty'), name: '(pusta biblioteka)', prices: [], assets: [], tags: [], status: 'assumed' as const };
  const status = weakest(products.map(p => p.status));
  return { product, products, library: { component: comp, revision: l.revision }, ...(status ? { status } : {}) };
}

export function typeLibrary(l: LibraryPart) {
  return {
    wallTypes: l.assemblies.filter(a => a.kind === 'wall').map(a => ({ id: a.id, name: a.name, layers: a.layers.map(x => ({ ...x })), use: assemblyUse(a) })),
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

/** Catalog hygiene (good practice, never a rule): tiles without actual size or pack, finishes without their
 *  parameters, products without a dated price, stale prices (older than the newest by more than a year), references
 *  to missing products. Texts come from one small table (boot budget: short remark texts). */
const PRACTICE = { kind: 'practice' as const, label: 'Good practice, not a rule' };
const RULE = {
  size: (n: string) => [`${n}: no actual size`, 'Tile layouts use the nominal size until you enter the actual (rectified) size.'],
  pack: (n: string) => [`${n}: no pack size`, 'Enter pieces and m² per pack to count the boxes to buy.'],
  spec: (n: string, s: string) => [`${n}: finish parameters missing (${s})`, 'Quantities to buy cannot be worked out without them.'],
  price: (n: string) => [`${n}: no dated price`, 'Add a price with its date and source (shop, quote or invoice).'],
  stale: (n: string, d: string) => [`${n}: price from ${d} is over a year old`, 'Check the current price before you order.'],
  tpl: (n: string, id: string) => [`Template “${n}” uses a missing product (${id})`, 'Remove it from the template or add the product again.'],
  ot: (n: string, id: string) => [`Opening type “${n}” uses a missing product (${id})`, 'Pick another product for this opening type.'],
  mat: (n: string, id: string) => [`Material “${n}” uses a missing product (${id})`, 'Pick another product for this material.'],
};
function remark(id: string, severity: Problem['severity'], comp: string, [title, hint]: string[], urn?: string): Problem {
  return { id, severity, component: comp, ...(urn ? { urn } : {}), message: title, text: `${title}\n${hint}`, hint, basis: PRACTICE };
}
export function libraryProblems(l: LibraryPart, comp: string): Problem[] {
  const out: Problem[] = [];
  const ids = new Set(l.products.map(p => p.id));
  const newest = l.products.flatMap(p => p.prices.map(x => x.date)).sort().at(-1);
  const months = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  for (const p of l.products) {
    const urn = `${comp}#${p.id}`;
    if ((p.category === 'tile' || p.category === 'stone') && !p.actual_mm && !p.stone?.slab_mm) out.push(remark(`library.size.${comp}.${p.id}`, 'warning', comp, RULE.size(p.name), urn));
    if ((p.category === 'tile' || p.category === 'board' || p.category === 'panel') && !p.pack) out.push(remark(`library.pack.${comp}.${p.id}`, 'info', comp, RULE.pack(p.name), urn));
    const spec = FINISH_SPEC[p.category];
    if (spec && !p[spec]) out.push(remark(`library.spec.${comp}.${p.id}`, 'warning', comp, RULE.spec(p.name, spec), urn));
    const last = latestPrice(p);
    if (!last) out.push(remark(`library.price.${comp}.${p.id}`, 'info', comp, RULE.price(p.name), urn));
    else if (newest && months(newest) - months(last.date) > 12) out.push(remark(`library.stale.${comp}.${p.id}`, 'info', comp, RULE.stale(p.name, last.date), urn));
  }
  for (const t of l.templates) for (const pid of t.products) if (!ids.has(pid)) out.push(remark(`library.tpl.${comp}.${t.id}.${pid}`, 'warning', comp, RULE.tpl(t.name, pid)));
  for (const o of l.openingTypes) if (o.product && !ids.has(o.product)) out.push(remark(`library.ot.${comp}.${o.id}`, 'warning', comp, RULE.ot(o.name, o.product)));
  for (const m of l.materials) if (m.product && !ids.has(m.product)) out.push(remark(`library.mat.${comp}.${m.id}`, 'warning', comp, RULE.mat(m.name, m.product)));
  return out;
}

export const checks: CheckDef[] = [{ id: 'library.hygiene', run: (ctx, parts) => libraryProblems(lib(parts), ctx.componentId) }];
