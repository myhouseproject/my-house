// Finish and tile schedules (E26-F01-S06) read FinishLayout@1 (cladding result) and, optionally, ProductRef (names,
// packs, prices) instead of the semantic model. They become "virtual tables" with the same row shape as semantic
// rows ({ urn, …columns, status }), so the schedule pipeline (columns, filters, groups, totals) is shared.
// Calculated fields on virtual tables use the measure language's arithmetic on row columns (no aggregates).
import { MeasureError, parseExpr, type Expr } from '../../kernel/measure/lang';
import type { ReadingStatus } from '../../sdk';
import type { Unit } from './units';
import { finishQuantity, type FinishSpecs } from '../../contracts/r2b';

type Pt = [number, number];
export interface FinishLayoutIn {
  options?: { id: string; name: string; active: boolean }[];
  finishes: { surface: string; room: string; option?: string; outline: Pt[]; bands: { kind: string; product?: string; pattern?: string; from_mm: number; to_mm: number }[];
    quantities?: { product: string; area_m2: number; pieces: number; fullPieces: number; cutPieces: number; smallCuts: number; boxes?: number; wastePct: number; adhesive_kg?: number; grout_kg?: number }[];
    status: ReadingStatus }[];
  status?: ReadingStatus;
}
export interface ProductIn extends FinishSpecs { urn: string; id?: string; name: string; nominal?: string; pack?: { pcs: number; m2?: number }; actual_mm?: { w: number; h: number };
  prices?: { amount: number; unit: 'pcs' | 'm2' | 'pack' | 'm' | 'l' | 'kg'; date?: string; source?: string; status?: ReadingStatus }[]; status?: ReadingStatus }

export type Row = Record<string, unknown> & { urn: string; status?: ReadingStatus };

const r = (v: number, d = 4) => { const x = Math.round(v * 10 ** d) / 10 ** d; return Object.is(x, -0) ? 0 : x; };
const short = (urn: string) => urn.split('#').pop() ?? urn;
const ORDER: ReadingStatus[] = ['to_verify', 'assumed', 'project', 'ordered', 'measured', 'derived'];
const weak = (xs: (ReadingStatus | undefined)[]) => xs.filter(Boolean).sort((a, b) => ORDER.indexOf(a!) - ORDER.indexOf(b!))[0];

export function activeOption(fl: FinishLayoutIn | undefined, want?: string): string {
  if (want) return want;
  return fl?.options?.find(o => o.active)?.id ?? fl?.options?.[0]?.id ?? 'A';
}

export function findProduct(products: ProductIn[], id: string): ProductIn | undefined {
  return products.find(p => p.id === id || p.urn === id || p.urn.endsWith('#' + id));
}

/** Latest price per m² (m² price; pack price ÷ pack m²; piece price ÷ actual area). */
export function priceM2(p: ProductIn | undefined): { value: number; status?: ReadingStatus } | undefined {
  if (!p?.prices?.length) return undefined;
  const x = [...p.prices].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')).at(-1)!;
  const st = x.status ?? p.status;
  if (x.unit === 'm2') return { value: x.amount, status: st };
  if (x.unit === 'pack' && p.pack?.m2) return { value: r(x.amount / p.pack.m2, 2), status: st };
  if (x.unit === 'pcs' && p.actual_mm) return { value: r(x.amount / ((p.actual_mm.w * p.actual_mm.h) / 1e6), 2), status: st };
  return undefined;
}

/** One row per surface finish of the option. */
export function finishRows(fl: FinishLayoutIn | undefined, products: ProductIn[], option?: string): Row[] {
  if (!fl) return [];
  const opt = activeOption(fl, option);
  return fl.finishes.filter(f => (f.option ?? 'A') === opt).map(f => {
    const q = f.quantities ?? [];
    const names = [...new Set(f.bands.map(b => b.product).filter(Boolean) as string[])].map(id => findProduct(products, id)?.name ?? id);
    const area = q.reduce((s, x) => s + x.area_m2, 0);
    return {
      urn: f.surface, surface: short(f.surface), room: short(f.room), option: opt,
      kinds: [...new Set(f.bands.map(b => b.kind))].join(', '), products: names.join(', '), patterns: [...new Set(f.bands.map(b => b.pattern).filter(Boolean))].join(', '),
      area_m2: r(area), pieces: q.reduce((s, x) => s + x.pieces, 0), cutPieces: q.reduce((s, x) => s + x.cutPieces, 0), smallCuts: q.reduce((s, x) => s + x.smallCuts, 0),
      boxes: q.reduce((s, x) => s + (x.boxes ?? 0), 0), wastePct: area ? r(q.reduce((s, x) => s + x.wastePct * x.area_m2, 0) / area, 1) : 0,
      adhesive_kg: r(q.reduce((s, x) => s + (x.adhesive_kg ?? 0), 0), 1), grout_kg: r(q.reduce((s, x) => s + (x.grout_kg ?? 0), 0), 1),
      status: f.status,
    };
  });
}

/** One row per product used by the option (summed over surfaces), with price and cost when the product is known. */
export function tileRows(fl: FinishLayoutIn | undefined, products: ProductIn[], option?: string): Row[] {
  if (!fl) return [];
  const opt = activeOption(fl, option);
  const by = new Map<string, { area: number; pieces: number; full: number; cut: number; small: number; boxes: number; wasteA: number; surfaces: Set<string>; st: (ReadingStatus | undefined)[]; height: number }>();
  for (const f of fl.finishes.filter(x => (x.option ?? 'A') === opt)) for (const q of f.quantities ?? []) {
    const a = by.get(q.product) ?? { area: 0, pieces: 0, full: 0, cut: 0, small: 0, boxes: 0, wasteA: 0, surfaces: new Set(), st: [], height: 0 };
    for (const b of f.bands) if (b.product === q.product && b.to_mm > b.from_mm) a.height = Math.max(a.height, b.to_mm - b.from_mm);
    a.area += q.area_m2; a.pieces += q.pieces; a.full += q.fullPieces; a.cut += q.cutPieces; a.small += q.smallCuts; a.boxes += q.boxes ?? 0; a.wasteA += q.wastePct * q.area_m2;
    a.surfaces.add(short(f.surface)); a.st.push(f.status);
    by.set(q.product, a);
  }
  return [...by].map(([id, a]) => {
    const p = findProduct(products, id), price = priceM2(p);
    const waste = a.area ? r(a.wasteA / a.area, 1) : 0;
    const buy_m2 = a.boxes && p?.pack?.m2 ? r(a.boxes * p.pack.m2, 3) : r(a.area * (1 + waste / 100), 3);
    // every finish kind: paint litres/cans, plaster bags, wallpaper rolls, panels, boards packs, carpet metres, ceiling boards
    const fq = p && !(a.boxes && p.pack?.m2) ? finishQuantity(p, { area_m2: a.area, wastePct: waste, ...(a.height ? { height_mm: a.height } : {}) }) : undefined;
    const last = p?.prices?.length ? [...p.prices].sort((x, y) => (x.date ?? '').localeCompare(y.date ?? '')).at(-1) : undefined;
    const unitCost = !fq || !last ? undefined
      : (last.unit === 'pcs' && (fq.unit === 'pcs' || fq.unit === 'roll' || fq.unit === 'kg')) || (last.unit === 'pack' && fq.unit === 'pack') || (last.unit === 'l' && fq.unit === 'l') ? r(fq.buy * last.amount, 2)
        : last.unit === 'kg' && fq.unit === 'kg' && p?.plaster ? r(fq.buy * p.plaster.bag_kg * last.amount, 2)
          : last.unit === 'm' && fq.unit === 'm' ? r(fq.buy * last.amount, 2) : undefined;
    return {
      urn: p?.urn ?? id, product: p?.name ?? id, nominal: p?.nominal ?? '', surfaces: [...a.surfaces].join(', '),
      area_m2: r(a.area), pieces: a.pieces, fullPieces: a.full, cutPieces: a.cut, smallCuts: a.small, boxes: a.boxes, wastePct: waste, buy_m2,
      buy: fq?.buyUnit ?? (a.boxes ? `${a.boxes} kart.` : `${buy_m2} m²`),
      ...(unitCost !== undefined ? { price_PLNm2: price?.value ?? null, cost_PLN: unitCost } : price ? { price_PLNm2: price.value, cost_PLN: r(buy_m2 * price.value, 2) } : { price_PLNm2: null, cost_PLN: null }),
      status: weak([...a.st, price?.status, p ? undefined : 'assumed']),
    };
  });
}

export const VIRTUAL_UNITS: Record<string, Unit> = { buy_m2: { L: 2, C: 0, s: 0 }, price_PLNm2: { L: -2, C: 1, s: 0 }, cost_PLN: { L: 0, C: 1, s: 0 }, wastePct: { L: 0, C: 0, s: 0 }, adhesive_kg: { L: 0, C: 0, s: 0 }, grout_kg: { L: 0, C: 0, s: 0 } };

/** Compile an expression on virtual-table rows: column refs, numbers, + − × ÷, round/abs. Throws MeasureError. */
export function compileVirtual(expr: string, columns: string[]): (row: Row) => number | string | null {
  const ast = parseExpr(expr);
  const check = (e: Expr): void => {
    if (e.t === 'path') {
      const name = e.segs.map(s => s.name).join('.');
      if (e.segs.length !== 1 || !columns.includes(name)) throw new MeasureError({ en: `Unknown column "${name}" (available: ${columns.join(', ')})`, pl: `Nieznana kolumna „${name}” (dostępne: ${columns.join(', ')})`, at: e.at });
    } else if (e.t === 'agg') throw new MeasureError({ en: 'Aggregates are not available on this schedule – use row columns', pl: 'Agregaty nie są dostępne w tym zestawieniu – użyj kolumn wiersza', at: e.at });
    else if (e.t === 'bin') { check(e.l); check(e.r); } else if (e.t === 'neg') check(e.e); else if (e.t === 'call') e.args.forEach(check);
  };
  check(ast);
  const ev = (e: Expr, row: Row): number | string | null => {
    switch (e.t) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'path': { const v = row[e.segs[0].name]; return typeof v === 'number' || typeof v === 'string' ? v : null; }
      case 'neg': { const v = ev(e.e, row); return typeof v === 'number' ? -v : null; }
      case 'call': { const v = ev(e.args[0], row); if (typeof v !== 'number') return null; if (e.fn === 'abs') return Math.abs(v); const d = e.args[1]?.t === 'num' ? e.args[1].v : 0; return Math.round(v * 10 ** d) / 10 ** d; }
      case 'bin': {
        const a = ev(e.l, row), b = ev(e.r, row);
        if (typeof a !== 'number' || typeof b !== 'number') return null;
        return e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : b === 0 ? null : a / b;
      }
      default: return null;
    }
  };
  return row => ev(ast, row);
}
