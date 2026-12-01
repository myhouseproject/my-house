// "Used in" (E31-F01-S05): downstream lineage of a library product – components connected (directly or through
// further connectors) to this library whose parts mention the product id or URN. Pure; reads ProjectState.
import type { ProjectState } from '../../sdk';
import type { LibraryPart, Product } from './model';

export interface Use { component: string; name: string; type: string; direct: boolean }

/** Components downstream of `libId` (BFS over connectors), with whether they connect directly. */
export function downstream(project: ProjectState, libId: string): Map<string, boolean> {
  const out = new Map<string, boolean>(), queue = [libId];
  const srcId = (s: string) => String(s).split('/').pop()!;
  while (queue.length) {
    const cur = queue.shift()!;
    for (const lc of Object.values(project.components)) {
      const c = lc.component;
      if (c.lifecycle.deleted || out.has(c.id) || c.id === libId) continue;
      if (c.connectors.some(k => srcId(k.source.component) === cur)) { out.set(c.id, cur === libId); queue.push(c.id); }
    }
  }
  return out;
}

/** Product id → components whose parts reference it (by id with word boundaries or by URN). */
export function usedIn(project: ProjectState, libId: string, lib: Pick<LibraryPart, 'products'>): Map<string, Use[]> {
  const res = new Map<string, Use[]>(lib.products.map(p => [p.id, []]));
  const down = downstream(project, libId);
  for (const [id, direct] of down) {
    const lc = project.components[id];
    const text = JSON.stringify(lc.parts);
    for (const p of lib.products) {
      const re = new RegExp(`(^|[^A-Za-z0-9._-])${p.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9._-])`);
      if (re.test(text)) res.get(p.id)!.push({ component: id, name: lc.component.name, type: lc.component.type.id, direct });
    }
  }
  return res;
}

export interface ProductFilter { text?: string; category?: string; supplier?: string; size?: string; priceMin?: number; priceMax?: number; usedOnly?: boolean; tag?: string }

export function filterProducts(products: Product[], f: ProductFilter, uses?: Map<string, Use[]>, priceOf?: (p: Product) => number | undefined): Product[] {
  const q = (f.text ?? '').trim().toLowerCase();
  return products.filter(p => {
    if (q && ![p.name, p.sku, p.manufacturer, p.collection, p.supplier, p.colour, p.finish, ...p.tags].some(s => s?.toLowerCase().includes(q))) return false;
    if (f.category && p.category !== f.category) return false;
    if (f.supplier && p.supplier !== f.supplier && p.manufacturer !== f.supplier) return false;
    if (f.size && p.nominal !== f.size) return false;
    if (f.tag && !p.tags.includes(f.tag)) return false;
    if (f.priceMin !== undefined || f.priceMax !== undefined) {
      const v = priceOf?.(p);
      if (v === undefined) return false;
      if (f.priceMin !== undefined && v < f.priceMin) return false;
      if (f.priceMax !== undefined && v > f.priceMax) return false;
    }
    if (f.usedOnly && !(uses?.get(p.id)?.length)) return false;
    return true;
  });
}
