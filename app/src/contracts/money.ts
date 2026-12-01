// Quantities and money.
import { z } from 'zod';
import { PayloadStatus, ReadingStatusSchema, Urn, defineContract, keyBy, statusOfCollection } from './common';

// ---------- Quantities@1 ----------
export const QuantitiesSchema = z.object({
  lines: z.array(z.object({
    id: z.string(),
    item: z.string(),
    product: Urn.optional(),
    unit: z.enum(['pcs', 'm2', 'm', 'm3', 'kg', 'pack', 'l']),
    qty: z.number().nonnegative(),
    waste: z.number().min(0).max(1).optional(),       // fraction, 0.1 = 10 %
    scope: z.array(Urn),
    status: ReadingStatusSchema,
    derivation: z.string(),                          // human/AI-readable formula
  })),
  status: PayloadStatus,
});
export type Quantities = z.infer<typeof QuantitiesSchema>;
export const Quantities = defineContract({
  id: 'Quantities', version: '1.0.0', schema: QuantitiesSchema, collection: 'lines', key: keyBy('id'),
  statusOf: statusOfCollection('lines'),
  description: 'Bill of quantities lines with scope URNs, status and derivation.',
});

// ---------- Budget@1 ----------
export const BudgetSchema = z.object({
  lines: z.array(z.object({
    id: z.string(),
    quantityRef: z.string(),                         // '<component>#<line id>'
    price: z.object({ amount: z.number().nonnegative(), unit: z.string(), currency: z.literal('PLN') }),
    source: z.string(),
    date: z.string().optional(),
    total: z.number().nonnegative(),
    status: ReadingStatusSchema,
  })),
  totals: z.object({ net: z.number().nonnegative(), gross: z.number().nonnegative().optional(), currency: z.literal('PLN') }),
  status: PayloadStatus,
});
export type Budget = z.infer<typeof BudgetSchema>;
export const Budget = defineContract({
  id: 'Budget', version: '1.0.0', schema: BudgetSchema, collection: 'lines', key: keyBy('id'),
  statusOf: statusOfCollection('lines'),
  description: 'Priced quantity lines and totals (PLN).',
});
