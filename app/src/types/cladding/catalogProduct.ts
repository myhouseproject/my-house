// Kept out of engine.ts: only the editor needs it, and engine.ts is in the boot bundle.
import type { Json } from '../../sdk';

/** One owner of a product (owner rule 2026-12-12): a finish made with "New product" goes into the Catalog this item
 *  reads, as a Catalog product that `fromLibrary` (engine.ts) reads back as the same kind. Kinds with no such round trip
 *  (veneer, acoustic, cornice, profile, layer) return undefined and stay in this item. The Catalog then asks for the missing spec (coverage,
 *  pack…) where its category needs one. */
const TO_CATEGORY: Record<string, { category: string; tag?: string }> = {
  tile: { category: 'tile' }, stone: { category: 'stone' }, board: { category: 'board' }, panel: { category: 'panel' }, paint: { category: 'paint' },
  plaster: { category: 'plaster' }, wallpaper: { category: 'wallpaper' }, carpet: { category: 'carpet' }, ceiling: { category: 'ceiling' },
  skirting: { category: 'trim' }, laminate: { category: 'material', tag: 'laminate' }, vinyl: { category: 'material', tag: 'vinyl' },
  slat: { category: 'material', tag: 'slat' }, resin: { category: 'material', tag: 'microcement' }, plasterboard: { category: 'material', tag: 'plasterboard' },
  primer: { category: 'material', tag: 'primer' },
};
export function toCatalogProduct(p: { id: string; name: string; kind: string; length_mm?: number; width_mm?: number }): Record<string, Json> | undefined {
  const c = TO_CATEGORY[p.kind];
  if (!c) return undefined;
  return { id: p.id, name: p.name, category: c.category, ...(p.length_mm && p.width_mm ? { actual_mm: { w: p.length_mm, h: p.width_mm } } : {}),
    prices: [], assets: [], tags: c.tag ? [c.tag] : [], status: 'project' };
}
