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

// ---------- Budget@1.1.0 (cost estimate, OUT-COST-006/008) ----------
// Additive: per line its VAT rate and amount and the construction stage it is paid in (model and own lines; other
// lines take the stage of the item they come from); totals carry the VAT amount.
const budgetLine = (BudgetSchema.shape.lines as unknown as z.ZodArray<z.AnyZodObject>).element;
export const BudgetSchemaV1_1 = BudgetSchema.extend({
  lines: z.array(budgetLine.extend({ vatRate: z.number().min(0).max(1).optional(), vat: z.number().nonnegative().optional(), stage: z.string().optional() })),
  totals: BudgetSchema.shape.totals.extend({ vat: z.number().nonnegative().optional() }),
});
export const BudgetV1_1 = defineContract({
  id: 'Budget', version: '1.1.0', schema: BudgetSchemaV1_1, collection: 'lines', key: keyBy('id'),
  statusOf: statusOfCollection('lines'),
  description: 'Priced quantity lines with VAT and construction stage, and totals (PLN).',
});
// ---------- Budget@1.2.0 (#873) ----------
// Additive: `excluded` – the quantity lines the user left out of the estimate ('<component>#<line id>'), so a
// shopping list fed by the same quantities leaves them out too.
export const BudgetSchemaV1_2 = BudgetSchemaV1_1.extend({ excluded: z.array(z.string()).optional() });
export const BudgetV1_2 = defineContract({
  id: 'Budget', version: '1.2.0', schema: BudgetSchemaV1_2, collection: 'lines', key: keyBy('id'),
  statusOf: statusOfCollection('lines'),
  description: 'Priced quantity lines with VAT and construction stage, totals (PLN), and the lines left out of the estimate.',
});
export const COSTS_CHANGELOG: Record<string, { version: string; note: string }> = {
  Budget: { version: '1.1.0', note: 'Additive (cost estimate): optional line `vatRate`, `vat` and `stage`; optional `totals.vat`.' },
};
/** Applied as a second entry after COSTS_CHANGELOG. */
export const BUDGET_1_2_CHANGELOG: Record<string, { version: string; note: string }> = {
  Budget: { version: '1.2.0', note: 'Additive (#873): optional `excluded` – quantity lines left out of the estimate, so the shopping list leaves them out too.' },
};
