// Display helpers of the library (category names, price per m², product source) – read only by the library editor and
// its panes, so they live outside model.ts, which the boot chunk imports (docs/dev/editor-contract.md "Boot budget").
import { latestPrice, type Category, type Product, type ProductSource } from './model';

export const CATEGORY_LABEL: Record<Category, { pl: string; en: string }> = {
  tile: { pl: 'Płytki', en: 'Tiles' }, board: { pl: 'Deski, panele podłogowe, LVT', en: 'Wood, laminate, LVT' }, paint: { pl: 'Farby', en: 'Paints' },
  stone: { pl: 'Kamień', en: 'Stone' }, panel: { pl: 'Panele ścienne, lamele', en: 'Wall panels, slats' }, plaster: { pl: 'Tynki dekoracyjne, mikrocement', en: 'Decorative plaster, microcement' },
  wallpaper: { pl: 'Tapety', en: 'Wallpaper' }, carpet: { pl: 'Wykładziny', en: 'Carpet' }, ceiling: { pl: 'Sufity', en: 'Ceilings' }, trim: { pl: 'Listwy i profile', en: 'Trims and profiles' },
  material: { pl: 'Materiały', en: 'Materials' }, fixture: { pl: 'Armatura i ceramika', en: 'Fittings' }, furniture: { pl: 'Meble', en: 'Furniture' },
  lighting: { pl: 'Oświetlenie', en: 'Lighting' }, appliance: { pl: 'AGD', en: 'Appliances' }, door: { pl: 'Drzwi', en: 'Doors' },
  window: { pl: 'Okna', en: 'Windows' }, other: { pl: 'Inne', en: 'Other' },
  storage: { pl: 'Szafy i regały', en: 'Storage' }, kitchen: { pl: 'Meble kuchenne', en: 'Kitchen units' }, seating: { pl: 'Sofy i fotele', en: 'Seating' },
  bed: { pl: 'Łóżka', en: 'Beds' }, table: { pl: 'Stoły i biurka', en: 'Tables' }, decor: { pl: 'Dekoracje, obrazy', en: 'Decor and art' },
  sanitary: { pl: 'Ceramika sanitarna', en: 'Sanitary ware' },
};

export const sourceOf = (p: { source?: ProductSource }): ProductSource => p.source ?? { kind: 'local' };

/** Price per m² of a tile/board when derivable (m² price, pack price with pack m², piece price with actual size). */
export function pricePerM2(p: Product): number | undefined {
  const x = latestPrice(p);
  if (!x) return undefined;
  if (x.unit === 'm2') return x.amount;
  if (x.unit === 'pack' && p.pack?.m2) return Math.round((x.amount / p.pack.m2) * 100) / 100;
  if (x.unit === 'pcs' && p.board) return Math.round((x.amount / ((p.board.length_mm * p.board.width_mm) / 1e6)) * 100) / 100;
  if (x.unit === 'pcs' && p.actual_mm) return Math.round((x.amount / ((p.actual_mm.w * p.actual_mm.h) / 1e6)) * 100) / 100;
  return undefined;
}
