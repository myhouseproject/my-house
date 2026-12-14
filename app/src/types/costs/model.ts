// Cost estimate – the item's own facts (costs.yaml): your unit prices for lines that come from other items, lines you
// add yourself (labour, transport, anything not drawn) and the VAT rate. Quantities stay with the items that own them.
import { z } from 'zod';
import { BuildStageSchema } from '../../contracts/stages';

export const PART = 'costs.yaml';
export const TYPE_ID = 'myhouse.costs';
export const ICON = 'M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6';
export const UNITS = ['pcs', 'm2', 'm', 'm3', 'kg', 'pack', 'l', 'h', 'lump'] as const;
export const VAT_RATES = [0, 0.05, 0.08, 0.23] as const;

export const ExtraLine = z.object({
  id: z.string().regex(/^X\d+$/),
  item: z.string().min(1).max(120),
  unit: z.enum(UNITS),
  qty: z.number().finite().nonnegative(),
  price: z.number().finite().nonnegative(),
  /** follows the quantity of another line (its key, e.g. '<model>#walls'): the drawing drives the quantity */
  link: z.string().min(1).max(300).optional(),
  /** fingerprint of the drawn quantities when the quantity was typed (a typed quantity goes stale when it changes) */
  basis: z.string().max(40).optional(),
  /** own VAT rate of this line (else the estimate's rate) */
  vat: z.number().min(0).max(0.5).optional(),
  /** construction stage the line is paid in */
  stage: BuildStageSchema.optional(),
});
export type ExtraLine = z.infer<typeof ExtraLine>;

export const CostsPart = z.object({
  vat: z.number().min(0).max(0.5).default(0.23),
  /** your unit price (PLN, net) per line of another item: key '<component>#<line id>' */
  prices: z.record(z.string(), z.number().finite().nonnegative()).default({}),
  /** lines of other items left out of the estimate (same key) */
  excluded: z.array(z.string()).default([]),
  extra: z.array(ExtraLine).max(500).default([]),
  /** own VAT rate per line of another item (same key), else `vat` */
  vatOf: z.record(z.string(), z.number().min(0).max(0.5)).default({}),
});
export type CostsPart = z.infer<typeof CostsPart>;
export const emptyPart = (): CostsPart => ({ vat: 0.23, prices: {}, excluded: [], extra: [], vatOf: {} });
export const nextExtraId = (p: CostsPart) => `X${1 + Math.max(0, ...p.extra.map(l => Number(l.id.slice(1))))}`;
