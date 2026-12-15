// The kitchen price as the editor shows it (status chip, part panel) – editor only, kept out of price.ts (boot chunk).
import type { Analysis } from './compute';
import { UNIT_LABEL } from './model';
import { DEFAULT_RATES, priced, rateOf, type KitchenPrice, type RateKey } from './price';

export const RATE_KEYS = Object.keys(DEFAULT_RATES) as RateKey[];
export const rateLabel = (k: RateKey) => (k === 'worktop' ? 'Worktop' : k === 'plinth' ? 'Plinth' : UNIT_LABEL[k].en);

export function kitchenPrice(a: Analysis, room?: string): KitchenPrice {
  const rate = rateOf(a);
  const by = new Map<RateKey, { total: number; count: number }>();
  const add = (k: RateKey, v: number, n = 1) => { const c = by.get(k) ?? { total: 0, count: 0 }; c.total += v; c.count += n; by.set(k, c); };
  // the same lines as the kitchen's Quantities (order list): gaps in the wall row cost nothing; the plinth runs under
  // the base units (#863: the order list and this estimate must agree)
  let units = 0, worktop = 0, plinth = 0;
  for (const r of a.runs) {
    if (!r.placed || (room && r.room?.id !== room)) continue;
    for (const x of r.units.filter(priced)) { units++; add(x.unit.type, (x.unit.width / 1000) * rate(x.unit.type)); if (x.row === 'base') plinth += x.unit.width / 1000; }
    for (const w of r.worktops) worktop += (w.u1 - w.u0) / 1000;
  }
  if (worktop > 0) add('worktop', worktop * rate('worktop'), 0);
  if (a.s.plinth && plinth > 0) add('plinth', Math.round(plinth * 10) / 10 * rate('plinth'), 0);
  const byType = [...by].map(([key, v]) => ({ key, total: Math.round(v.total), count: v.count })).sort((p, q) => q.total - p.total);
  return { total: byType.reduce((t, x) => t + x.total, 0), units, worktop_m: Math.round(worktop * 100) / 100, byType };
}

const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
export const money = (v: number) => `${nf.format(v).replace(/ /g, ' ')} zł`;
export const kitchenChip = (p: KitchenPrice) => (p.units ? `About ${money(p.total)} · ${p.units} unit${p.units === 1 ? '' : 's'}${p.worktop_m ? ` · ${String(p.worktop_m).replace('.', ',')} m worktop` : ''}` : 'About 0 zł');
