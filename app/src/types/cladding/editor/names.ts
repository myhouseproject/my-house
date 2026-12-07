// English names of the stored codes (finish kinds, cut kinds, product kinds, surface kinds) – never show a code.
import type { ProductKind } from '../model';

const BAND_KIND: Record<string, string> = {
  tiles: 'Tiles', boards: 'Boards or laminate', panel: 'Wall panels', veneer: 'Stone or brick veneer', paint: 'Paint', plaster: 'Decorative plaster',
  resin: 'Microcement or resin', wallpaper: 'Wallpaper', slats: 'Slats', carpet: 'Carpet', ceiling: 'Ceiling system', none: 'No finish',
};
export const BAND_KINDS = ['tiles', 'boards', 'panel', 'veneer', 'paint', 'plaster', 'resin', 'wallpaper', 'slats', 'carpet', 'ceiling', 'none'] as const;
export const bandKindName = (k: string): string => BAND_KIND[k] ?? k;

const CUT_KIND: Record<string, string> = { straight: 'straight', L: 'L-shaped', notch: 'notched', diagonal: 'diagonal', complex: 'complex', hole: 'hole for a point' };
export const cutKindName = (k: string): string => CUT_KIND[k] ?? k;

const PRODUCT_KIND: Record<ProductKind, string> = {
  tile: 'tile', board: 'board or parquet', panel: 'wall panel', paint: 'paint', plaster: 'decorative plaster', skirting: 'skirting', laminate: 'laminate',
  vinyl: 'vinyl / LVT', carpet: 'carpet', stone: 'stone', veneer: 'stone or brick veneer', slat: 'slats', wallpaper: 'wallpaper', resin: 'microcement / resin',
  plasterboard: 'plasterboard', ceiling: 'suspended ceiling', acoustic: 'acoustic panel', cornice: 'cornice', profile: 'edge or transition profile', primer: 'primer', layer: 'build-up layer',
};
export const productKindName = (k: string): string => PRODUCT_KIND[k as ProductKind] ?? k;

const SURFACE_KIND: Record<string, string> = { floor: 'Floor', wall: 'Walls', ceiling: 'Ceiling', reveal: 'Reveals' };
export const surfaceGroupName = (k: string): string => SURFACE_KIND[k] ?? k;
export const surfaceKindWord = (k: string): string => ({ floor: 'Floor', wall: 'Wall', ceiling: 'Ceiling', reveal: 'Reveal' } as Record<string, string>)[k] ?? k;

export const isPieceKind = (k: string) => k === 'tiles' || k === 'boards' || k === 'panel' || k === 'veneer';

const UNIT: Record<string, string> = { pcs: 'pcs', m2: 'm²', m3: 'm³', l: 'l', kg: 'kg', m: 'm', pack: 'packs' };
export const unitName = (u: string): string => UNIT[u] ?? u;

/** Product id from a typed name: Polish letters transliterated (ł → l, ą → a …), lower case, dashes. */
export const productSlug = (name: string): string => name.trim().replace(/ł/g, 'l').replace(/Ł/g, 'L').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** A product reference without a catalogue entry, made readable ("lib#tile-750x600" → "Tile 750x600") – never a slug. */
export const readableProduct = (ref: string): string => { const t = (ref.split('#').pop() ?? ref).split(':').pop()!.replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : ref; };
