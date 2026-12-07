// Catalog page model (ux-v2 S6e, spec §3.3 "Catalog: products, layouts, plants, materials"). Pure: builds the browse
// entries of the open project's catalog parts from their published contracts (ProductRef 1.1 – the whole catalogue in
// `products` – and TypeLibrary 1.1: wall, slab and opening types), filters them, and works out where an entry is used
// (parts downstream of the catalog whose content mentions its id) and which parts can use the catalog.
import type { ProjectState } from '../../../sdk';

/** Where an entry comes from (library Product.source; E35 External sources will add 'external' providers). */
export interface SourceInfo { kind: 'local' | 'library' | 'external'; provider?: string; ref?: string; url?: string; fetchedAt?: string }
export type SourceKind = SourceInfo['kind'];

/** Price units of ProductRef (contracts/r2b PriceObservation). */
export type PriceUnit = 'pcs' | 'm2' | 'pack' | 'm' | 'l' | 'kg';
/** Product categories of ProductRef 1.1+ (library categories ∪ furniture catalogue categories). */
export const CATEGORIES = ['tile', 'stone', 'board', 'panel', 'paint', 'plaster', 'wallpaper', 'carpet', 'ceiling', 'trim', 'material', 'fixture', 'sanitary',
  'kitchen', 'storage', 'bed', 'seating', 'table', 'decor', 'furniture', 'lighting', 'appliance', 'door', 'window', 'other'] as const;
export type Category = typeof CATEGORIES[number];
/** Categories a local product can be added with (the catalog part's own list). */
export const LOCAL_CATEGORIES = ['tile', 'stone', 'board', 'panel', 'paint', 'plaster', 'wallpaper', 'carpet', 'ceiling', 'trim', 'material', 'fixture', 'furniture', 'lighting', 'appliance', 'door', 'window', 'other'] as const satisfies readonly Category[];
export type ReadingStatus = 'project' | 'ordered' | 'measured' | 'assumed' | 'derived' | 'to_verify';
export interface PriceObs { amount: number; unit: PriceUnit; date: string; source: string; supplier?: string }
/** The ProductRef 1.1 product fields the page reads (contracts/r2b ProductV1_1). */
export interface ProductLike {
  urn: string; id?: string; name: string; category?: Category; sku?: string; manufacturer?: string; collection?: string; supplier?: string;
  finish?: string; colour?: string; nominal?: string; actual_mm?: { w: number; h: number }; thickness_mm?: number; pack?: { pcs: number; m2?: number };
  size_mm?: { w: number; d: number; h: number }; prices?: PriceObs[]; status?: ReadingStatus; color?: string; paint?: { hex?: string; code?: string }; tags?: string[];
  source?: SourceInfo;
}
interface Layer { material: string; thickness_mm: number; function?: string }
interface TypeLib {
  wallTypes?: { id: string; name: string; layers: Layer[] }[];
  slabTypes?: { id: string; name: string; layers: Layer[] }[];
  openingTypes?: { id: string; kind: 'door' | 'window'; name: string; width_mm: number; height_mm: number; nominal?: { width_mm: number; height_mm: number } }[];
}

export type Group = 'tiles' | 'finishes' | 'windows' | 'doors' | 'fixtures' | 'furniture' | 'wallTypes' | 'other';
export const GROUPS: Group[] = ['tiles', 'finishes', 'windows', 'doors', 'fixtures', 'furniture', 'wallTypes', 'other'];
const GROUP_OF: Partial<Record<Category, Group>> = {
  tile: 'tiles', stone: 'tiles', sanitary: 'fixtures', kitchen: 'furniture', storage: 'furniture', bed: 'furniture', seating: 'furniture', table: 'furniture', decor: 'other',
  board: 'finishes', panel: 'finishes', paint: 'finishes', plaster: 'finishes', wallpaper: 'finishes', carpet: 'finishes', ceiling: 'finishes', trim: 'finishes', material: 'finishes',
  window: 'windows', door: 'doors', fixture: 'fixtures', lighting: 'fixtures', appliance: 'fixtures', furniture: 'furniture',
};
export const groupOf = (category: Category | undefined): Group => (category ? GROUP_OF[category] : undefined) ?? 'other';

export interface Entry {
  /** Unique across the page: `<catalog part>:<kind>:<id>`. */
  key: string;
  kind: 'product' | 'wallType' | 'slabType' | 'openingType';
  id: string;
  name: string;
  group: Group;
  /** The catalog part that holds it. */
  lib: string;
  /** Products: local (entered in this project), library (copied from a catalog) or external (a provider's feed, with
   *  its fetch date). Wall, slab and opening types are catalog content: 'library'. */
  source: SourceInfo;
  category?: Category;
  supplier?: string;
  size?: string;
  price?: PriceObs;
  product?: ProductLike;
  layers?: Layer[];
  opening?: { kind: 'door' | 'window'; width_mm: number; height_mm: number };
}

export const latest = (prices: PriceObs[] | undefined): PriceObs | undefined => {
  let best: PriceObs | undefined;
  for (const x of prices ?? []) if (!best || x.date >= best.date) best = x;
  return best;
};
const LIB: SourceInfo = { kind: 'library' };
const idOf = (p: ProductLike) => p.id ?? p.urn.split('#').pop()!;

/** Browse entries of one catalog part from its outputs (`products`: ProductRef, `types`: TypeLibrary). `basic`: ids of
 *  the basic catalog – a product with no recorded source and such an id was loaded from it before sources existed
 *  (shown as from the basic catalog; the stored data is not rewritten). */
export function entriesOf(lib: string, outputs: Record<string, unknown> | undefined, basic?: { ids: ReadonlySet<string>; provider: string }): Entry[] {
  const out: Entry[] = [];
  const ref = outputs?.products as { products?: ProductLike[]; product?: ProductLike } | undefined;
  const products = ref?.products ?? [];
  for (const p of products) {
    const id = idOf(p);
    out.push({ key: `${lib}:product:${id}`, kind: 'product', id, name: p.name, group: groupOf(p.category), lib, category: p.category,
      source: p.source ?? (basic?.ids.has(id) ? { kind: 'library', provider: basic.provider } : { kind: 'local' }),
      supplier: p.supplier ?? p.manufacturer, size: p.nominal ?? (p.actual_mm ? `${p.actual_mm.w}×${p.actual_mm.h}` : undefined), price: latest(p.prices), product: p });
  }
  const types = outputs?.types as TypeLib | undefined;
  for (const w of types?.wallTypes ?? []) out.push({ key: `${lib}:wallType:${w.id}`, kind: 'wallType', id: w.id, name: w.name, group: 'wallTypes', lib, source: LIB, layers: w.layers, size: `${thickness(w.layers)} mm` });
  for (const s of types?.slabTypes ?? []) out.push({ key: `${lib}:slabType:${s.id}`, kind: 'slabType', id: s.id, name: s.name, group: 'wallTypes', lib, source: LIB, layers: s.layers, size: `${thickness(s.layers)} mm` });
  for (const o of types?.openingTypes ?? []) {
    const n = o.nominal ?? { width_mm: o.width_mm, height_mm: o.height_mm };
    out.push({ key: `${lib}:openingType:${o.id}`, kind: 'openingType', id: o.id, name: o.name, group: o.kind === 'door' ? 'doors' : 'windows', lib, source: LIB,
      size: `${n.width_mm}×${n.height_mm}`, opening: { kind: o.kind, width_mm: n.width_mm, height_mm: n.height_mm } });
  }
  return out;
}
export const thickness = (layers: Layer[]) => Math.round(layers.reduce((s, l) => s + l.thickness_mm, 0) * 10) / 10;

export type PriceFilter = 'any' | 'with' | 'without';
export interface Filter { q?: string; group?: Group; size?: string; supplier?: string; price?: PriceFilter; source?: SourceKind }

export function filterEntries(entries: Entry[], f: Filter): Entry[] {
  const q = (f.q ?? '').trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  return entries.filter(e => {
    if (f.group && e.group !== f.group) return false;
    if (f.size && e.size !== f.size) return false;
    if (f.supplier && e.supplier !== f.supplier && e.product?.manufacturer !== f.supplier) return false;
    if (f.source && e.source.kind !== f.source) return false;
    if (f.price === 'with' && !e.price) return false;
    if (f.price === 'without' && e.price) return false;
    if (words.length) {
      const p = e.product;
      const hay = [e.name, e.category, e.group === 'tiles' ? 'tile tiles' : e.group, e.kind === 'wallType' ? 'wall type' : e.kind === 'slabType' ? 'slab type' : '',
        p?.sku, p?.manufacturer, p?.collection, p?.supplier, p?.colour, p?.finish, p?.nominal, ...(p?.tags ?? [])].filter(Boolean).join(' ').toLowerCase();
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  });
}

/** Distinct values for the Size and Supplier filters (sorted). */
export const facets = (entries: Entry[]) => ({
  sizes: [...new Set(entries.map(e => e.size).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
  suppliers: [...new Set(entries.flatMap(e => [e.supplier, e.product?.manufacturer]).filter(Boolean) as string[])].sort(),
  sources: (['local', 'library', 'external'] as SourceKind[]).filter(k => entries.some(e => e.source.kind === k)),
});

const lastId = (ref: unknown) => String(ref).split('/').pop()!;

/** Parts downstream of `lib` (through connections), with whether they use it directly. */
export function downstream(state: ProjectState, lib: string): Map<string, boolean> {
  const out = new Map<string, boolean>(), queue = [lib];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const lc of Object.values(state.components)) {
      const c = lc.component;
      if (c.lifecycle.deleted || out.has(c.id) || c.id === lib) continue;
      if (c.connectors.some(k => lastId(k.source.component) === cur)) { out.set(c.id, cur === lib); queue.push(c.id); }
    }
  }
  return out;
}

export interface Use { part: string; name: string; type: string; direct: boolean }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where entries of one catalog part are used: parts downstream of it whose content names the entry id (as a whole
 *  word or after '#' in a URN). One pass over each downstream part. */
export function usesOf(state: ProjectState, lib: string, ids: string[]): Map<string, Use[]> {
  const res = new Map<string, Use[]>(ids.map(id => [id, []]));
  for (const [part, direct] of downstream(state, lib)) {
    const lc = state.components[part];
    const text = JSON.stringify(lc.parts);
    for (const id of ids) {
      if (!text.includes(id)) continue;
      if (new RegExp(`(^|[^A-Za-z0-9._-])${esc(id)}($|[^A-Za-z0-9._-])`).test(text))
        res.get(id)!.push({ part, name: lc.component.name, type: lc.component.type.id, direct });
    }
  }
  return res;
}

export interface Consumer { part: string; name: string; type: string; port: string; connected: boolean }

/** Parts that can use the catalog's products (an input compatible with the catalog's product contract), and whether
 *  this catalog part already feeds that input. */
export function consumersOf(state: ProjectState, lib: string, accepts: (typeId: string) => string[]): Consumer[] {
  const out: Consumer[] = [];
  for (const lc of Object.values(state.components)) {
    const c = lc.component;
    if (c.lifecycle.deleted || c.id === lib) continue;
    for (const port of accepts(c.type.id)) {
      const connected = c.connectors.some(k => k.target.port === port && lastId(k.source.component) === lib);
      out.push({ part: c.id, name: c.name, type: c.type.id, port, connected });
    }
  }
  return out.sort((a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name));
}

/** A product id from a name (deterministic, diacritics folded) that is not taken yet. */
export function newId(name: string, taken: Iterable<string>): string {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 48) || 'product';
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** The commands that add a catalog part as ONE changeset: the part (it starts with the basic catalog) and, for
 *  "Start empty", its clearing – one Undo returns to a project without a catalog. */
export function createCatalogCommands(ws: string, id: string, name: string, type: string, empty: boolean): { type: string; target: `${string}/${string}` | `${string}/`; payload: Record<string, string> }[] {
  return [
    { type: 'core.createComponent', target: `${ws}/` as const, payload: { id, type, name } },
    ...(empty ? [{ type: 'library.clear', target: `${ws}/${id}` as const, payload: {} }] : []),
  ];
}
