// Cost estimate – compute: every quantity line of the connected items, priced by your own price, else the newest
// catalogue price in the line's unit, else the producer's estimate (Quantities@1.1 unitPrice); plus your own lines.
// Quantities are amounts to buy (waste is already in them). One product often has several lines (tile area, pieces,
// packs): only one of them is costed – the packs when there are any (the order quantity, a m² or piece price is
// turned into a pack price), else the line in the unit of its newest price – the others are listed as repeats so
// nothing counts twice. Adhesive and grout (kg, l) are materials of their own and are always costed.
// The building model (SemanticModel) adds floor m² per room, wall surfaces and door and window counts.
import type { MeasureDef, OutputDef, ReadingStatus, ResolvedInputs } from '../../sdk';
import { productLabel, readPart, weakest } from '../../sdk';
import { PART, type CostsPart } from './model';

interface QLine { id: string; item: string; product?: string; unit: string; qty: number; scope: string[]; status: ReadingStatus; unitPrice?: { amount: number } }
interface Prod { urn: string; id?: string; name: string; supplier?: string; actual_mm?: { w: number; h: number }; pack?: { pcs: number; m2?: number }; prices?: { amount: number; unit: string; date?: string }[] }
type Row = Record<string, unknown>;
export type PriceFrom = 'yours' | 'catalog' | 'estimate' | 'none';
export interface CostRow {
  key: string; item: string; product: string; supplier: string; unit: string; qty: number;
  price: number | null; from: PriceFrom; total: number; source: string; status?: ReadingStatus; excluded: boolean; extra: boolean;
  /** VAT rate and amount of the line; `stage` it is paid in (model and own lines) */
  vatRate: number; vat: number; stage?: string;
  /** own lines: the line whose quantity this one follows (missing = that line is gone) */
  link?: string; linkGone?: boolean;
  /** the connector the line came in by (#874: the editor groups lines by the item behind it, not by the scope) */
  via?: string;
  /** #846: your price typed on a line of the same product that is not counted, carried here converted (`carried`), or,
   *  when no unit conversion is known, the key of that line (`typedElsewhere`) so the editor can warn */
  carried?: string; typedElsewhere?: string;
}
/** A line not costed because the same product is costed in another unit (`of` = the key of the costed line). */
export interface Repeat { key: string; item: string; qty: number; unit: string; of: string }
export interface Estimate {
  rows: CostRow[]; net: number; vat: number; gross: number; unpriced: number; skipped: number;
  repeats: Repeat[];
  /** net and VAT per rate, highest rate first */
  rates: { rate: number; net: number; vat: number }[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const compOf = (scope: string[], fallback: string) => scope[0]?.match(/^[^/#]+\/([^/#]+)#/)?.[1] ?? fallback;
const byDate = <T extends { date?: string }>(xs: T[]) => xs.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Units of the product itself (area, pieces, packs, length); kg and l are its adhesive or grout, costed on their own. */
const SAME = new Set(['m2', 'pcs', 'pack', 'm']);

type MLine = QLine & { stage?: string };
/** Lines of the building model: floor area per room, net wall surfaces, doors and windows (per stage). */
function modelLines(payload: unknown): MLine[] {
  const t = (payload as { tables?: Record<string, Row[]> } | undefined)?.tables ?? {}, out: MLine[] = [];
  const line = (id: string, item: string, unit: string, rows: Row[], qty: number, stage?: unknown) =>
    out.push({ id, item, unit, qty, scope: [String(rows[0].urn)], status: weakest(rows.map(r => r.status as ReadingStatus)) ?? 'derived', ...(stage ? { stage: String(stage) } : {}) });
  for (const r of t.Rooms ?? []) line(`floor:${r.id}`, `Floor – ${r.name || r.id}`, 'm2', [r], num(r.area_m2), 'interior');
  const walls = (t.Surfaces ?? []).filter(r => r.kind === 'wall');
  if (walls.length) line('walls', 'Wall surfaces (net, inside)', 'm2', walls, walls.reduce((a, r) => a + num(r.netArea_m2), 0), 'developer');
  const groups = new Map<string, Row[]>();
  for (const o of t.Openings ?? []) if (o.kind === 'door' || o.kind === 'window') { const k = `${o.kind}:${o.stage ?? ''}`; groups.set(k, [...groups.get(k) ?? [], o]); }
  for (const [k, os] of groups) {
    const st = os[0].stage, name = k === 'door:raw-closed' ? 'External doors' : k === 'door:interior' ? 'Internal doors' : k === 'window:raw-closed' ? 'Windows' : `${os[0].kind === 'door' ? 'Doors' : 'Windows'} (${st || 'no stage'})`;
    line(k, name, 'pcs', os, os.length, st);
  }
  return out;
}

export function estimate(part: CostsPart, inputs: ResolvedInputs): Estimate {
  const products: Prod[] = (inputs.products ?? []).flatMap(x => { const p = x.payload as { product?: Prod; products?: Prod[] } | undefined; return p?.products ?? (p?.product ? [p.product] : []); });
  const find = (id?: string) => (id ? products.find(p => p.urn === id || p.id === id || p.urn.endsWith(`#${id}`) || p.urn.endsWith(`/${id}`)) : undefined);
  const vatOf = (key: string) => part.vatOf?.[key] ?? part.vat;
  const rows: CostRow[] = [], repeats: Repeat[] = [];
  const sources = [
    ...(inputs.quantities ?? []).map(q => ({ connectorId: q.connectorId, lines: ((q.payload as { lines?: MLine[] } | undefined)?.lines) ?? [] })),
    ...(inputs.semantic ?? []).map(s => ({ connectorId: s.connectorId, lines: modelLines(s.payload) })),
  ];
  for (const q of sources) {
    const lines = q.lines.filter(l => l.qty > 0);
    const keyOf = (l: QLine) => `${compOf(l.scope, q.connectorId)}#${l.id}`;
    const group = (l: QLine) => (l.product && SAME.has(l.unit) ? l.product : undefined);
    // per product: the one line that is costed – the packs (the order), else the unit of the newest catalogue price,
    // else a unit you priced, else the first line's
    const chosen = new Map<string, QLine>();
    for (const l of lines) { const g = group(l); if (g && !chosen.has(g)) {
      const mine = lines.filter(x => group(x) === g), units = new Set(mine.map(x => x.unit));
      const cat = byDate((find(g)?.prices ?? []).filter(x => units.has(x.unit)))?.unit;
      chosen.set(g, mine.find(x => x.unit === 'pack') ?? mine.find(x => x.unit === cat) ?? mine.find(x => part.prices[keyOf(x)] !== undefined) ?? l);
    } }
    for (const l of lines) {
      const g = group(l), key = keyOf(l);
      if (g && chosen.get(g) !== l) { repeats.push({ key, item: l.item, qty: r2(l.qty), unit: l.unit, of: keyOf(chosen.get(g)!) }); continue; }
      const prod = g ? find(g) : undefined, own = part.prices[key], est = l.unitPrice?.amount;
      let cat = byDate((prod?.prices ?? []).filter(x => x.unit === l.unit))?.amount;
      if (cat === undefined && l.unit === 'pack' && prod?.pack) {   // a m² or piece price turned into a pack price
        const m2 = prod.pack.m2 ?? (prod.actual_mm ? prod.pack.pcs * prod.actual_mm.w * prod.actual_mm.h / 1e6 : undefined);
        const p = byDate((prod.prices ?? []).filter(x => (x.unit === 'm2' && m2) || x.unit === 'pcs'));
        if (p) cat = r2(p.amount * (p.unit === 'pcs' ? prod.pack.pcs : m2!));
      }
      // #846: a price you typed on a repeat of this product (e.g. m²) carries to the counted line (e.g. packs)
      let carried: { price?: number; key: string } | undefined;
      if (own === undefined && g) {
        const x = lines.find(o => o !== l && group(o) === g && part.prices[keyOf(o)] !== undefined);
        if (x) { const f = unitFactor(prod, x.unit, l.unit); carried = { key: keyOf(x), ...(f !== undefined ? { price: r2(part.prices[keyOf(x)] * f) } : {}) }; }
      }
      const [price, from]: [number | null, PriceFrom] = own !== undefined ? [own, 'yours'] : carried?.price !== undefined ? [carried.price, 'yours'] : cat !== undefined ? [cat, 'catalog'] : est !== undefined ? [est, 'estimate'] : [null, 'none'];
      const excluded = part.excluded.includes(key), qty = r2(l.qty), total = price === null || excluded ? 0 : r2(qty * price), vatRate = vatOf(key);
      rows.push({ key, item: l.item, product: g ? prod?.name ?? productLabel(g) : '', supplier: prod?.supplier ?? '', unit: l.unit, qty,
        price, from, total, source: compOf(l.scope, q.connectorId), via: q.connectorId, status: l.status, excluded, extra: false, vatRate, vat: r2(total * vatRate), ...(l.stage ? { stage: l.stage } : {}),
        ...(carried ? carried.price !== undefined ? { carried: carried.key } : { typedElsewhere: carried.key } : {}) });
    }
  }
  for (const x of part.extra) {
    const linked = x.link ? rows.find(r => r.key === x.link) : undefined, qty = x.link ? linked?.qty ?? 0 : x.qty;
    const total = r2(qty * x.price), vatRate = x.vat ?? part.vat;
    rows.push({ key: x.id, item: x.item, product: '', supplier: '', unit: x.unit, qty, price: x.price, from: 'yours', total, source: '', excluded: false, extra: true, vatRate, vat: r2(total * vatRate),
      ...(x.stage ? { stage: x.stage } : {}), ...(x.link ? { link: x.link, ...(linked ? {} : { linkGone: true }) } : {}) });
  }
  return { rows, ...totalsOf(rows), skipped: repeats.length, repeats };
}

/** How many `from` units make one `to` unit of a product (m², pieces, packs), so a price per `from` × factor = price per
 *  `to`; undefined when the product does not say (no pack size or tile size). */
export function unitFactor(prod: Prod | undefined, from: string, to: string): number | undefined {
  if (from === to) return 1;
  const pcs = prod?.pack?.pcs, packM2 = prod?.pack?.m2 ?? (pcs && prod?.actual_mm ? pcs * prod.actual_mm.w * prod.actual_mm.h / 1e6 : undefined);
  const pieceM2 = prod?.actual_mm ? prod.actual_mm.w * prod.actual_mm.h / 1e6 : packM2 && pcs ? packM2 / pcs : undefined;
  const m2: Record<string, number | undefined> = { m2: 1, pack: packM2, pcs: pieceM2 };   // m² in one unit
  const a = m2[from], b = m2[to];
  return a && b ? b / a : undefined;
}

/** Net, VAT per rate, gross and unpriced count of a set of rows (the whole estimate, or a stage slice of it – #849). */
export function totalsOf(rows: CostRow[]): Pick<Estimate, 'net' | 'vat' | 'gross' | 'unpriced' | 'rates'> {
  const rates = new Map<number, { rate: number; net: number; vat: number }>();
  for (const r of rows) if (r.total) { const m = rates.get(r.vatRate) ?? { rate: r.vatRate, net: 0, vat: 0 }; m.net = r2(m.net + r.total); m.vat = r2(m.vat + r.vat); rates.set(r.vatRate, m); }
  const net = r2(rows.reduce((a, r) => a + r.total, 0)), vat = r2(rows.reduce((a, r) => a + r.vat, 0));
  return { net, vat, gross: r2(net + vat), unpriced: rows.filter(r => r.price === null && !r.excluded).length, rates: [...rates.values()].sort((a, b) => b.rate - a.rate) };
}

const UNIT_TEXT: Record<string, string> = { m2: 'm²', m3: 'm³', lump: 'lump sum' };
export const unitText = (u: string) => UNIT_TEXT[u] ?? u;

const deps = { parts: [PART], inputs: ['quantities', 'products', 'semantic'] };
export const outputs: Record<string, OutputDef> = {
  budget: { dependsOn: deps, compute: (_c, parts, inputs) => {
    const e = estimate(readPart<CostsPart>(parts, PART), inputs);
    const priced = e.rows.filter(r => r.price !== null && !r.excluded);
    return {
      lines: priced.map(r => ({ id: r.key, quantityRef: r.key, price: { amount: r.price!, unit: r.unit, currency: 'PLN' as const }, source: r.from, total: r.total,
        vatRate: r.vatRate, vat: r.vat, ...(r.stage ? { stage: r.stage } : {}), status: r.status ?? 'project' })),
      totals: { net: e.net, vat: e.vat, gross: e.gross, currency: 'PLN' as const }, status: weakest(priced.map(r => r.status)) ?? 'derived',
      ...(e.rows.some(r => r.excluded) ? { excluded: e.rows.filter(r => r.excluded).map(r => r.key) } : {}),   // Budget@1.2 (#873)
    };
  } },
  table: { dependsOn: deps, compute: (_c, parts, inputs) => {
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
