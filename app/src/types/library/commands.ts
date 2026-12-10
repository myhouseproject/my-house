// Library commands. Every collection (products, materials, assemblies, opening types, symbols, templates,
// patterns) has put (add or replace by id) and remove; products have field updates, prices, assets, geometry and
// a bulk import (the part file written by scripts/import-legacy-library.ts or exported from another workspace).
// Every command bumps `revision`, so consumers see a new library version and can pin it.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart, lazyCommandBodies } from '../../sdk';
import {
  Asset, Assembly, Geometry, LIBRARY, LibraryPart, Material, OpeningType, Pattern, Price, Product, SymbolDef, Template,
  type Collection, slug, uniqueId,
} from './model';
import { STARTER_NAME } from './starter';

/** The bodies (update/apply) live in commands.impl.ts, a lazy chunk loaded with the editor or right after a workspace
 *  opens (boot budget); this module keeps the catalogue: type, schema, describe, examples. */
export const bodies = lazyCommandBodies('Library commands', () => import('./commands.impl'));

export const part = (parts: Readonly<Parts>): LibraryPart => LibraryPart.parse(readPart<LibraryPart>(parts, LIBRARY));
export const put = (parts: Readonly<Parts>, lib: LibraryPart): Parts => withPart(parts, LIBRARY, { ...lib, revision: lib.revision + 1 });
type Item<C extends Collection> = LibraryPart[C][number];

export const LABEL: Record<Collection, { pl: string; en: string }> = {
  products: { pl: 'produkt', en: 'product' }, materials: { pl: 'materiał', en: 'material' }, assemblies: { pl: 'typ przegrody', en: 'assembly' },
  openingTypes: { pl: 'typ otworu', en: 'opening type' }, symbols: { pl: 'symbol', en: 'symbol' }, templates: { pl: 'szablon', en: 'template' }, patterns: { pl: 'wzór układu', en: 'pattern' },
};
export const VERB: Record<Collection, string> = { products: 'Product', materials: 'Material', assemblies: 'Assembly', openingTypes: 'OpeningType', symbols: 'Symbol', templates: 'Template', patterns: 'Pattern' };

export function collectionCommands<C extends Collection>(key: C, schema: z.ZodType<Item<C>, z.ZodTypeDef, unknown>, example: (lib: LibraryPart) => Item<C>[]) {
  const putCmd = defineCommand<Item<C>>({
    type: `library.put${VERB[key]}`,
    schema: schema as unknown as z.ZodType<Item<C>>,
    update: (_ctx, parts, raw) => {
      const item = schema.parse(raw) as Item<C>;
      const lib = part(parts), list = lib[key] as Item<C>[];
      const next = list.some(x => x.id === item.id) ? list.map(x => (x.id === item.id ? item : x)) : [...list, item];
      return put(parts, { ...lib, [key]: next });
    },
    touches: item => [item.id],
    describe: (item, l) => `${l === 'pl' ? 'Zapisz' : 'Save'} ${LABEL[key][l]} „${(item as { name: string }).name}”`,
    examples: parts => example(part(parts)),
  });
  const removeCmd = defineCommand<{ id: string }>({
    type: `library.remove${VERB[key]}`,
    schema: z.object({ id: z.string().min(1) }),
    update: (_ctx, parts, { id }) => {
      const lib = part(parts), list = lib[key] as Item<C>[];
      if (!list.some(x => x.id === id)) throw new Error(`Brak: ${LABEL[key].pl} ${id}`);
      return put(parts, { ...lib, [key]: list.filter(x => x.id !== id) });
    },
    touches: p => [p.id],
    describe: (p, l) => `${l === 'pl' ? 'Usuń' : 'Remove'} ${LABEL[key][l]} ${p.id}`,
    examples: parts => (part(parts)[key] as Item<C>[]).slice(-1).map(x => ({ id: x.id })),
  });
  return [putCmd, removeCmd] as const;
}

export const exampleProduct = (lib: LibraryPart): Product => ({
  id: uniqueId('plytka-demo-60x60', lib.products.map(p => p.id)), name: 'Płytka demo 60×60', category: 'tile', nominal: '60×60',
  actual_mm: { w: 598, h: 598 }, thickness_mm: 9, pack: { pcs: 4, m2: 1.43 }, prices: [{ amount: 89.9, currency: 'PLN', unit: 'm2', date: '2026-01-15', source: 'Cennik demo' }],
  assets: [], tags: ['demo'], status: 'project',
});

export const [putProduct, removeProduct] = collectionCommands('products', Product, lib => [exampleProduct(lib), ...lib.products.slice(0, 1).map(p => ({ ...p, name: p.name + ' (zmiana nazwy)' }))]);
export const [putMaterial, removeMaterial] = collectionCommands('materials', Material, () => [{ id: 'mat-demo', name: 'Bloczek demo', kind: 'masonry' as const, lambda: 0.3, density: 800 }]);
export const [putAssembly, removeAssembly] = collectionCommands('assemblies', Assembly, () => [{ id: 'sciana-demo', kind: 'wall' as const, name: 'Ściana demo 24', layers: [{ material: 'tynk', thickness_mm: 15, function: 'finish' as const }, { material: 'bloczek', thickness_mm: 240, function: 'structure' as const }] }]);
export const [putOpeningType, removeOpeningType] = collectionCommands('openingTypes', OpeningType, () => [{ id: 'drzwi-80', kind: 'door' as const, name: 'Drzwi 80', nominal: { width_mm: 800, height_mm: 2000 }, structural: { width_mm: 900, height_mm: 2060 } }]);
export const [putSymbol, removeSymbol] = collectionCommands('symbols', SymbolDef, () => [{ id: 'sym-demo', name: 'Symbol demo', footprint_mm: [[-300, -200], [300, -200], [300, 200], [-300, 200]] as [number, number][] }]);
export const [putTemplate, removeTemplate] = collectionCommands('templates', Template, lib => [{ id: 'tpl-demo', name: 'Łazienka demo', kind: 'finish' as const, products: lib.products.slice(0, 2).map(p => p.id) }]);
export const [putPattern, removePattern] = collectionCommands('patterns', Pattern, () => [{ id: 'brick-1/4', name: 'Cegiełka ¼', kind: 'brick' as const, offset: 0.25 }]);

/** Partial update of a product; `unset` removes optional fields. The id never changes (stable URN). */
export const updateProduct = defineCommand<{ id: string; patch: Partial<Omit<Product, 'id'>>; unset?: string[] }>({
  type: 'library.updateProduct',
  schema: z.object({ id: z.string().min(1), patch: Product.omit({ id: true }).partial(), unset: z.array(z.string()).optional() }) as never,
  apply: bodies.apply('library.updateProduct'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Zmień produkt ${p.id}` : `Edit product ${p.id}`),
  examples: parts => part(parts).products.slice(0, 1).map(p => ({ id: p.id, patch: { supplier: 'Hurtownia demo', tags: [...p.tags, 'r07'] } })),
});

export const addPrice = defineCommand<{ id: string; price: z.input<typeof Price> }>({
  type: 'library.addPrice',
  schema: z.object({ id: z.string().min(1), price: Price }) as never,
  apply: bodies.apply('library.addPrice'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Cena ${p.price.amount} zł/${p.price.unit} (${p.price.date}) – ${p.id}` : `Price ${p.price.amount} PLN/${p.price.unit} (${p.price.date}) – ${p.id}`),
  examples: parts => part(parts).products.slice(0, 1).map(p => ({ id: p.id, price: { amount: 79.5, currency: 'PLN' as const, unit: 'm2' as const, date: '2026-02-01', source: 'Promocja demo' } })),
});

export const removePrice = defineCommand<{ id: string; index: number }>({
  type: 'library.removePrice',
  schema: z.object({ id: z.string().min(1), index: z.number().int().nonnegative() }),
  apply: bodies.apply('library.removePrice'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Usuń cenę – ${p.id}` : `Remove price – ${p.id}`),
  examples: parts => part(parts).products.filter(p => p.prices.length).slice(0, 1).map(p => ({ id: p.id, index: p.prices.length - 1 })),
});

export const attachAsset = defineCommand<{ id: string; asset: Asset; texture_mm?: [number, number] }>({
  type: 'library.attachAsset',
  schema: z.object({ id: z.string().min(1), asset: Asset, texture_mm: z.tuple([z.number().positive(), z.number().positive()]).optional() }),
  apply: bodies.apply('library.attachAsset'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Dołącz plik ${p.asset.name ?? p.asset.blob.split('/').pop()} – ${p.id}` : `Attach ${p.asset.name ?? p.asset.blob.split('/').pop()} – ${p.id}`),
  examples: parts => part(parts).products.slice(0, 1).map(p => ({ id: p.id, asset: { kind: 'datasheet' as const, blob: 'blobs/demo/karta.pdf', name: 'karta.pdf' } })),
});

export const detachAsset = defineCommand<{ id: string; blob: string }>({
  type: 'library.detachAsset',
  schema: z.object({ id: z.string().min(1), blob: z.string().min(1) }),
  apply: bodies.apply('library.detachAsset'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Odłącz plik – ${p.id}` : `Detach file – ${p.id}`),
  examples: parts => part(parts).products.filter(p => p.assets.length).slice(0, 1).map(p => ({ id: p.id, blob: p.assets[0].blob })),
});

/** GLB/glTF geometry (normalised in the editor: metres, Y up, pivot at floor). Also writes the plan symbol
 *  generated from the footprint (E31-F01-S06) and fills size_mm from the bounding box. `geometry: null` removes it. */
export const setGeometry = defineCommand<{ id: string; geometry: Geometry | null }>({
  type: 'library.setGeometry',
  schema: z.object({ id: z.string().min(1), geometry: Geometry.nullable() }),
  apply: bodies.apply('library.setGeometry'),
  touches: p => [p.id],
  describe: (p, l) => (p.geometry ? (l === 'pl' ? `Model 3D produktu ${p.id}` : `3D model of ${p.id}`) : l === 'pl' ? `Usuń model 3D – ${p.id}` : `Remove 3D model – ${p.id}`),
  examples: parts => part(parts).products.slice(0, 1).map(p => ({ id: p.id, geometry: { blob: 'blobs/demo/model.glb', format: 'glb' as const, bbox_m: { min: [-0.4, 0, -0.25] as [number, number, number], max: [0.4, 0.85, 0.25] as [number, number, number] }, footprint_mm: [[-400, -250], [400, -250], [400, 250], [-400, 250]] as [number, number][], triangles: 1200 } })),
});

/** Merge (or add) a library part into the current one. */
export const mergeLibrary = (parts: Readonly<Parts>, library: z.input<typeof LibraryPart>, mode: 'merge' | 'add'): Parts => {
  const lib = part(parts), inc = LibraryPart.parse(library);
  const merge = <T extends { id: string }>(cur: T[], add: T[]): T[] => {
    if (mode === 'merge') return [...cur.filter(x => !add.some(a => a.id === x.id)), ...add];
    const out = [...cur];
    for (const a of add) out.push({ ...a, id: uniqueId(a.id, out.map(x => x.id)) });
    return out;
  };
  return put(parts, {
    ...lib,
    products: merge(lib.products, inc.products), materials: merge(lib.materials, inc.materials), assemblies: merge(lib.assemblies, inc.assemblies),
    openingTypes: merge(lib.openingTypes, inc.openingTypes), symbols: merge(lib.symbols, inc.symbols), templates: merge(lib.templates, inc.templates),
    patterns: mode === 'merge' ? merge(lib.patterns, inc.patterns.filter(p => !lib.patterns.some(x => x.id === p.id && JSON.stringify(x) === JSON.stringify(p)))) : lib.patterns,
  });
};

/** Bulk import: products (and optionally the other collections) from a library part file. 'merge' replaces
 *  products with the same id and keeps the rest; 'add' gives clashing ids a new suffix. */
export const importLibrary = defineCommand<{ library: z.input<typeof LibraryPart>; mode: 'merge' | 'add' }>({
  type: 'library.import',
  schema: z.object({ library: LibraryPart, mode: z.enum(['merge', 'add']) }) as never,
  apply: bodies.apply('library.import'),
  describe: (p, l) => (l === 'pl' ? `Import biblioteki (${(p.library.products ?? []).length} produktów)` : `Import library (${(p.library.products ?? []).length} products)`),
  examples: parts => [{ library: { products: [{ ...exampleProduct(part(parts)), id: 'import-demo', name: 'Produkt z importu' }] }, mode: 'merge' as const }],
});

/** "Wyczyść / zacznij od pustej": empty every collection (default laying patterns stay), one undoable step. */
export const clearLibrary = defineCommand<Record<string, never>>({
  type: 'library.clear',
  schema: z.object({}).strict() as never,
  apply: bodies.apply('library.clear'),
  describe: (_p, l) => (l === 'pl' ? 'Wyczyść bibliotekę' : 'Clear the library'),
  examples: () => [{}],
});

/** Load the built-in "Katalog podstawowy" (merge by id) – e.g. after clearing. */
export const loadStarter = defineCommand<Record<string, never>>({
  type: 'library.loadStarter',
  schema: z.object({}).strict() as never,
  apply: bodies.apply('library.loadStarter'),
  describe: (_p, l) => (l === 'pl' ? `Wczytaj „${STARTER_NAME.pl}”` : `Load “${STARTER_NAME.en}”`),
  examples: () => [{}],
});

/** New product id from its name (unique in the library). */
export const newProductId = (lib: LibraryPart, name: string) => uniqueId(slug(name), lib.products.map(p => p.id));

export const commands = [
  putProduct, removeProduct, updateProduct, addPrice, removePrice, attachAsset, detachAsset, setGeometry, importLibrary,
  putMaterial, removeMaterial, putAssembly, removeAssembly, putOpeningType, removeOpeningType, putSymbol, removeSymbol,
  putTemplate, removeTemplate, putPattern, removePattern, clearLibrary, loadStarter,
];
