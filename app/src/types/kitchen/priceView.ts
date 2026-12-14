// The kitchen price as the editor shows it (status chip, part panel) – editor only, kept out of price.ts (boot chunk).
import type { Analysis } from './compute';
import { type UnitType, UNIT_LABEL } from './model';
import { DEFAULT_RATES, rateOf, type KitchenPrice } from './price';

export const RATE_KEYS = Object.keys(DEFAULT_RATES) as (UnitType | 'worktop')[];
export const rateLabel = (k: UnitType | 'worktop') => (k === 'worktop' ? 'Worktop' : UNIT_LABEL[k].en);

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
