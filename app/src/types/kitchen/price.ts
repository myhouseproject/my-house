// Live price total of the kitchen (feature 6): a rough estimate while planning – PLN per metre of unit width by unit
// type (carcass + front, without appliances) plus the worktop per metre. The person's own rates (settings.prices)
// replace the defaults. Shown in the status bar and the part panel; the Shopping list schedule stays the real list.
import type { Analysis } from './compute';
import type { UnitType } from './model';
import { styleById } from '../../kernel/interiors/styles';

/** Default rates, PLN per metre (synthetic, rounded mid-range guides). */
/** What has a rate: a unit type, the worktop and the plinth (both per metre of run). */
export type RateKey = UnitType | 'worktop' | 'plinth';
export const DEFAULT_RATES: Record<RateKey, number> = {
  base: 1500, drawers: 2200, sink: 1700, hob: 1600, oven: 2000, dishwasher: 900, fridge: 2200, tall: 3000, filler: 300,
  wall: 1200, hood: 900, worktop: 600, plinth: 120,
};
/** A filler in the wall-unit row is a gap (nothing to buy): it costs nothing and is not on the order list (#863). */
export const priced = (x: { row: string; unit: { type: UnitType } }) => !(x.row === 'upper' && x.unit.type === 'filler');
export interface KitchenPrice { total: number; units: number; worktop_m: number; byType: { key: RateKey; total: number; count: number }[] }

/** PLN per metre for a unit type (or the worktop): the person's own rate, else the default scaled by the style. */
export const rateOf = (a: Pick<Analysis, 's'>) => { const f = styleById(a.s.style)?.priceFactor ?? 1; return (k: RateKey) => a.s.prices?.[k] ?? DEFAULT_RATES[k] * f; };
