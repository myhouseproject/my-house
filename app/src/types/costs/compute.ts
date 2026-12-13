// Cost estimate – compute: every quantity line of the connected items, priced by your own price, else the newest
// catalogue price in the line's unit, else the producer's estimate (Quantities@1.1 unitPrice); plus your own lines.
// Quantities are amounts to buy (waste is already in them). One product often has several lines (tile area, pieces,
// packs): only the line in the unit of its newest price is costed, the others are left out so nothing counts twice.
import type { MeasureDef, OutputDef, ReadingStatus, ResolvedInputs } from '../../sdk';
import { readPart, weakest } from '../../sdk';
import { PART, type CostsPart } from './model';

interface QLine { id: string; item: string; product?: string; unit: string; qty: number; scope: string[]; status: ReadingStatus; unitPrice?: { amount: number } }
interface Prod { urn: string; id?: string; name: string; supplier?: string; prices?: { amount: number; unit: string; date?: string }[] }
export type PriceFrom = 'yours' | 'catalog' | 'estimate' | 'none';
export interface CostRow {
  key: string; item: string; product: string; supplier: string; unit: string; qty: number;
  price: number | null; from: PriceFrom; total: number; source: string; status?: ReadingStatus; excluded: boolean; extra: boolean;
}
export interface Estimate { rows: CostRow[]; net: number; vat: number; gross: number; unpriced: number; skipped: number }

const r2 = (v: number) => Math.round(v * 100) / 100;
const short = (u: string) => u.split('#').pop() ?? u;
const compOf = (scope: string[], fallback: string) => scope[0]?.match(/^[^/#]+\/([^/#]+)#/)?.[1] ?? fallback;
const newest = (p: Prod | undefined, unit?: string) =>
  (p?.prices ?? []).filter(x => unit === undefined || x.unit === unit).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0];

export function estimate(part: CostsPart, inputs: ResolvedInputs): Estimate {
  const products: Prod[] = (inputs.products ?? []).flatMap(x => { const p = x.payload as { product?: Prod; products?: Prod[] } | undefined; return p?.products ?? (p?.product ? [p.product] : []); });
  const find = (id?: string) => (id ? products.find(p => p.urn === id || p.id === id || p.urn.endsWith(`#${id}`) || p.urn.endsWith(`/${id}`)) : undefined);
  const rows: CostRow[] = [];
  let skipped = 0;
  for (const q of inputs.quantities ?? []) {
    const lines = (((q.payload as { lines?: QLine[] } | undefined)?.lines) ?? []).filter(l => l.qty > 0);
    const keyOf = (l: QLine) => `${compOf(l.scope, q.connectorId)}#${l.id}`;
    // per product: the one unit that is costed (newest catalogue price, else a unit you priced, else the first line's)
    const unitFor = new Map<string, string>();
    for (const l of lines) if (l.product && !unitFor.has(l.product)) {
      const mine = lines.filter(x => x.product === l.product), units = new Set(mine.map(x => x.unit));
      const cat = (find(l.product)?.prices ?? []).filter(x => units.has(x.unit)).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0]?.unit;
      unitFor.set(l.product, cat ?? mine.find(x => part.prices[keyOf(x)] !== undefined)?.unit ?? l.unit);
    }
    for (const l of lines) {
      if (l.product && unitFor.get(l.product) !== l.unit) { skipped++; continue; }
      const key = keyOf(l), prod = find(l.product), own = part.prices[key], cat = newest(prod, l.unit)?.amount, est = l.unitPrice?.amount;
      const [price, from]: [number | null, PriceFrom] = own !== undefined ? [own, 'yours'] : cat !== undefined ? [cat, 'catalog'] : est !== undefined ? [est, 'estimate'] : [null, 'none'];
      const excluded = part.excluded.includes(key), qty = r2(l.qty);
      rows.push({ key, item: l.item, product: l.product ? prod?.name ?? short(l.product) : '', supplier: prod?.supplier ?? '', unit: l.unit, qty,
        price, from, total: price === null || excluded ? 0 : r2(qty * price), source: compOf(l.scope, q.connectorId), status: l.status, excluded, extra: false });
    }
  }
  for (const x of part.extra) rows.push({ key: x.id, item: x.item, product: '', supplier: '', unit: x.unit, qty: x.qty, price: x.price, from: 'yours', total: r2(x.qty * x.price), source: '', excluded: false, extra: true });
  const net = r2(rows.reduce((a, r) => a + r.total, 0)), vat = r2(net * part.vat);
  return { rows, net, vat, gross: r2(net + vat), unpriced: rows.filter(r => r.price === null && !r.excluded).length, skipped };
}

const UNIT_TEXT: Record<string, string> = { m2: 'm²', m3: 'm³', lump: 'lump sum' };
export const unitText = (u: string) => UNIT_TEXT[u] ?? u;

export const outputs: Record<string, OutputDef> = {
  budget: { dependsOn: { parts: [PART], inputs: ['quantities', 'products'] }, compute: (_c, parts, inputs) => {
    const e = estimate(readPart<CostsPart>(parts, PART), inputs);
    const priced = e.rows.filter(r => r.price !== null && !r.excluded);
    return {
      lines: priced.map(r => ({ id: r.key, quantityRef: r.key, price: { amount: r.price!, unit: r.unit, currency: 'PLN' as const }, source: r.from, total: r.total, status: r.status ?? 'project' })),
      totals: { net: e.net, gross: e.gross, currency: 'PLN' as const }, status: weakest(priced.map(r => r.status)) ?? 'derived',
    };
  } },
  table: { dependsOn: { parts: [PART], inputs: ['quantities', 'products'] }, compute: (_c, parts, inputs) => {
    const e = estimate(readPart<CostsPart>(parts, PART), inputs), rows = e.rows.filter(r => !r.excluded);
    const col = (id: string, label: string, money?: boolean) => ({ id, label, type: money || id === 'qty' ? 'number' : 'string', ...(money ? { unit: 'PLN', digits: 2 } : {}) });
    return {
      title: 'Cost estimate',
      columns: [col('item', 'Item'), col('product', 'Product'), col('qty', 'Qty'), col('unit', 'Unit'), col('price', 'Unit price (net)', true), col('total', 'Total (net)', true)],
      rows: rows.map(r => ({ id: r.key, cells: { item: r.item, product: r.product, qty: r.qty, unit: unitText(r.unit), price: r.price, total: r.price === null ? null : r.total }, ...(r.status ? { status: r.status } : {}) })),
      totals: { item: 'Total (net)', total: e.net }, status: weakest(rows.map(r => r.status)) ?? 'derived',
    };
  } },
};

/** The workspace's "Estimated cost" fact (gross, PLN). */
export const measures: MeasureDef[] = [{ id: 'costs.gross', label: { pl: 'Koszt brutto', en: 'Cost (gross)' }, unit: 'PLN', port: 'budget', evaluate: p => (p as { totals: { net: number; gross?: number } }).totals.gross ?? (p as { totals: { net: number } }).totals.net }];
