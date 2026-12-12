// Live price total of the kitchen (feature 6): a rough estimate while planning – PLN per metre of unit width by unit
// type (carcass + front, without appliances) plus the worktop per metre. The person's own rates (settings.prices)
// replace the defaults. Shown in the status bar and the part panel; the Shopping list schedule stays the real list.
import type { Analysis } from './compute';
import { type UnitType, UNIT_LABEL } from './model';
import { styleById } from '../../kernel/interiors/styles';

/** Default rates, PLN per metre (synthetic, rounded mid-range guides). */
export const DEFAULT_RATES: Record<UnitType | 'worktop', number> = {
  base: 1500, drawers: 2200, sink: 1700, hob: 1600, oven: 2000, dishwasher: 900, fridge: 2200, tall: 3000, filler: 300,
  wall: 1200, hood: 900, worktop: 600,
};
export const RATE_KEYS = Object.keys(DEFAULT_RATES) as (UnitType | 'worktop')[];
export const rateLabel = (k: UnitType | 'worktop') => (k === 'worktop' ? 'Worktop' : UNIT_LABEL[k].en);

export interface KitchenPrice { total: number; units: number; worktop_m: number; byType: { key: UnitType | 'worktop'; total: number; count: number }[] }

/** PLN per metre for a unit type (or the worktop): the person's own rate, else the default scaled by the style. */
export const rateOf = (a: Pick<Analysis, 's'>) => { const f = styleById(a.s.style)?.priceFactor ?? 1; return (k: UnitType | 'worktop') => a.s.prices?.[k] ?? DEFAULT_RATES[k] * f; };

export function kitchenPrice(a: Analysis, room?: string): KitchenPrice {
  const rate = rateOf(a);
  const by = new Map<UnitType | 'worktop', { total: number; count: number }>();
  const add = (k: UnitType | 'worktop', v: number, n = 1) => { const c = by.get(k) ?? { total: 0, count: 0 }; c.total += v; c.count += n; by.set(k, c); };
  let units = 0, worktop = 0;
  for (const r of a.runs) {
    if (!r.placed || (room && r.room?.id !== room)) continue;
    for (const x of r.units) { units++; add(x.unit.type, (x.unit.width / 1000) * rate(x.unit.type)); }
    for (const w of r.worktops) worktop += (w.u1 - w.u0) / 1000;
  }
  if (worktop > 0) add('worktop', worktop * rate('worktop'), 0);
  const byType = [...by].map(([key, v]) => ({ key, total: Math.round(v.total), count: v.count })).sort((p, q) => q.total - p.total);
  return { total: byType.reduce((t, x) => t + x.total, 0), units, worktop_m: Math.round(worktop * 100) / 100, byType };
}

const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
export const money = (v: number) => `${nf.format(v).replace(/ /g, ' ')} zł`;
export const kitchenChip = (p: KitchenPrice) => (p.units ? `About ${money(p.total)} · ${p.units} unit${p.units === 1 ? '' : 's'}${p.worktop_m ? ` · ${String(p.worktop_m).replace('.', ',')} m worktop` : ''}` : 'About 0 zł');
