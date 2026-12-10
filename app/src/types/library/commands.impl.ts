// Library commands – bodies (update/apply) of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the editor imports it statically, the runtime loads it right after a workspace opens.
// Library commands. Every collection (products, materials, assemblies, opening types, symbols, templates,
// patterns) has put (add or replace by id) and remove; products have field updates, prices, assets, geometry and
// a bulk import (the part file written by scripts/import-legacy-library.ts or exported from another workspace).
// Every command bumps `revision`, so consumers see a new library version and can pin it.
import {
  Price, Product, emptyLibrary, } from './model';
import { starterLibrary } from './starter';
import { footprintSymbol } from './footprint';
import { body } from '../../sdk';
import { bodies, put, mergeLibrary, part } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'library.updateProduct': body<P<'updateProduct'>>({ update: (_ctx, parts, { id, patch, unset }) => {
    const lib = part(parts), p = lib.products.find(x => x.id === id);
    if (!p) throw new Error(`Brak produktu ${id}`);
    const next = { ...p, ...patch } as Record<string, unknown>;
    for (const k of unset ?? []) if (!['id', 'name', 'category', 'prices', 'assets', 'tags', 'status'].includes(k)) delete next[k];
    const parsed = Product.parse(next);
    return put(parts, { ...lib, products: lib.products.map(x => (x.id === id ? parsed : x)) });
  } }),
  'library.addPrice': body<P<'addPrice'>>({ update: (_ctx, parts, { id, price }) => {
    const lib = part(parts), p = lib.products.find(x => x.id === id);
    if (!p) throw new Error(`Brak produktu ${id}`);
    const pr = Price.parse(price);
    return put(parts, { ...lib, products: lib.products.map(x => (x.id === id ? { ...x, prices: [...x.prices, pr] } : x)) });
  } }),
  'library.removePrice': body<P<'removePrice'>>({ update: (_ctx, parts, { id, index }) => {
    const lib = part(parts), p = lib.products.find(x => x.id === id);
    if (!p || index >= p.prices.length) throw new Error(`Brak ceny ${index} produktu ${id}`);
    return put(parts, { ...lib, products: lib.products.map(x => (x.id === id ? { ...x, prices: x.prices.filter((_, i) => i !== index) } : x)) });
  } }),
  'library.attachAsset': body<P<'attachAsset'>>({ update: (_ctx, parts, { id, asset, texture_mm }) => {
    const lib = part(parts), p = lib.products.find(x => x.id === id);
    if (!p) throw new Error(`Brak produktu ${id}`);
    const assets = [...p.assets.filter(a => a.blob !== asset.blob), asset];
    const tex = asset.kind === 'texture' ? { texture: { blob: asset.blob, size_mm: texture_mm ?? (p.actual_mm ? [p.actual_mm.w, p.actual_mm.h] as [number, number] : [600, 600] as [number, number]) } } : {};
    return put(parts, { ...lib, products: lib.products.map(x => (x.id === id ? { ...x, assets, ...tex } : x)) });
  } }),
  'library.detachAsset': body<P<'detachAsset'>>({ update: (_ctx, parts, { id, blob }) => {
    const lib = part(parts), p = lib.products.find(x => x.id === id);
    if (!p || !p.assets.some(a => a.blob === blob)) throw new Error(`Brak pliku ${blob}`);
    return put(parts, { ...lib, products: lib.products.map(x => {
      if (x.id !== id) return x;
      const { texture, ...rest } = x;
      return { ...rest, assets: x.assets.filter(a => a.blob !== blob), ...(texture && texture.blob !== blob ? { texture } : {}) };
    }) });
  } }),
  'library.setGeometry': body<P<'setGeometry'>>({ update: (_ctx, parts, { id, geometry }) => {
    const lib = part(parts), p = lib.products.find(x => x.id === id);
    if (!p) throw new Error(`Brak produktu ${id}`);
    if (!geometry) {
      const { geometry: _g, ...rest } = p;
      return put(parts, { ...lib, products: lib.products.map(x => (x.id === id ? { ...rest, assets: rest.assets.filter(a => a.kind !== 'model' || a.blob !== p.geometry?.blob) } : x)), symbols: lib.symbols.filter(s => s.id !== `sym-${id}`) });
    }
    const [min, max] = [geometry.bbox_m.min, geometry.bbox_m.max];
    const size = { w: Math.max(1, Math.round((max[0] - min[0]) * 1000)), d: Math.max(1, Math.round((max[2] - min[2]) * 1000)), h: Math.max(1, Math.round((max[1] - min[1]) * 1000)) };
    const sym = footprintSymbol(id, p.name, geometry);
    const assets = [...p.assets.filter(a => a.kind !== 'model'), { kind: 'model' as const, blob: geometry.blob }];
    const symbols = [...lib.symbols.filter(s => s.id !== sym.id), sym];
    return put(parts, { ...lib, products: lib.products.map(x => (x.id === id ? { ...x, geometry, size_mm: size, assets } : x)), symbols });
  } }),
  'library.import': body<P<'importLibrary'>>({ update: (_ctx, parts, { library, mode }) => mergeLibrary(parts, library, mode) }),
  'library.clear': body<P<'clearLibrary'>>({ update: (_ctx, parts) => { const lib = part(parts); return put(parts, { ...emptyLibrary(), revision: lib.revision }); } }),
  'library.loadStarter': body<P<'loadStarter'>>({ update: (_ctx, parts) => mergeLibrary(parts, starterLibrary(), 'merge') }),
};

bodies.install(impl);
