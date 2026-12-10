// Live price total while furnishing (feature 6): the cost of what is placed in this part, from the catalogue prices
// (PLN per piece). A stretchable item (built-in, panel, shelf…) is priced by its width: the catalogue price is for the
// catalogue width. Items without a price are counted and listed, never guessed. A planning guide only: the Shopping
// list schedule (Interior 4) prices Library products and stays the place for shops, links and quantities to buy.
import type { Analysis, Resolved } from './compute';
import { stretch } from './compute';
import type { Category } from './model';

export interface PriceLine { id: string; name: string; product: string; category: Category; room?: string; price?: number }
export interface PriceTotal { total: number; priced: number; unpriced: PriceLine[]; lines: PriceLine[]; byCategory: { category: Category; total: number; count: number }[] }

const r0 = (v: number) => Math.round(v);

/** Price of one placed item (undefined = no price known). `factor` scales generic prices (style price level, §3). */
export function itemPrice(r: Resolved, entry: { price?: number; size: { w: number } } | undefined, factor = 1): number | undefined {
  if (entry?.price === undefined) return undefined;
  // a real product filling the space is priced as it is (its own size), never stretched
  if (r.item.fill && (entry as { key?: string }).key === r.item.fill) return r0(entry.price);
  const generic = r.item.product.startsWith('generic:') ? factor : 1;
  const k = stretch(r.cat) && entry.size.w > 0 ? r.cat.size.w / entry.size.w : 1;
  return r0(entry.price * k * generic);
}

/** Totals over the placed items, optionally only in one room. */
export function priceTotal(a: Analysis, room?: string, factor = 1): PriceTotal {
  const lines: PriceLine[] = [];
  for (const r of a.resolved) {
    if (!r.placed || (room && r.room?.id !== room)) continue;
    const key = r.fill ? r.fill.key : r.item.product;
    const price = itemPrice(r, a.catalog.find(c => c.key === key), factor);
    lines.push({ id: r.item.id, name: r.item.label ?? (r.fill ?? r.cat).name.en, product: key, category: r.cat.category, ...(r.room ? { room: r.room.id } : {}), ...(price !== undefined ? { price } : {}) });
  }
  const cats = new Map<Category, { total: number; count: number }>();
  for (const l of lines) { const c = cats.get(l.category) ?? { total: 0, count: 0 }; c.count++; c.total += l.price ?? 0; cats.set(l.category, c); }
  const priced = lines.filter(l => l.price !== undefined);
  return { total: priced.reduce((t, l) => t + l.price!, 0), priced: priced.length, unpriced: lines.filter(l => l.price === undefined), lines,
    byCategory: [...cats].map(([category, v]) => ({ category, ...v })).sort((x, y) => y.total - x.total) };
}

const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
/** "12 480 zł" (Polish grouping; the app's prices are in PLN). */
export const money = (v: number) => `${nf.format(v).replace(/ /g, ' ')} zł`;

/** The status-bar chip: "Total 12 480 zł · 9 items · 2 without price". */
export function priceChip(t: PriceTotal): string {
  const n = t.lines.length;
  if (!n) return 'Total 0 zł';
  return `Total ${money(t.total)} · ${n} item${n === 1 ? '' : 's'}${t.unpriced.length ? ` · ${t.unpriced.length} without price` : ''}`;
}
