// Cost estimate – commands (the catalogue). The bodies (update) are a lazy chunk, commands.impl.ts (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, lazyCommandBodies, readPart, withPart } from '../../sdk';
import { CostsPart, ExtraLine, PART } from './model';

export const bodies = lazyCommandBodies('Cost estimate commands', () => import('./commands.impl'));
export const read = (parts: Readonly<Parts>) => CostsPart.parse(readPart<CostsPart>(parts, PART) ?? {});
export const write = (parts: Readonly<Parts>, p: CostsPart): Parts => withPart(parts, PART, CostsPart.parse(p));

/** A line of another item: your unit price (null = the listed price again), leave it out, its own VAT rate (null = the
 *  estimate's rate again). */
export const setPrice = defineCommand({
  type: 'costs.setPrice', schema: z.object({ key: z.string().min(1).max(300), amount: z.number().finite().nonnegative().nullable().optional(), excluded: z.boolean().optional(), vat: z.number().min(0).max(0.5).nullable().optional() }),
  describe: (p, l) => (p.vat !== undefined ? `VAT ${p.vat === null ? '–' : `${Math.round(p.vat * 100)}%`}` : p.excluded !== undefined ? (l === 'pl' ? (p.excluded ? 'Pomiń pozycję' : 'Uwzględnij pozycję') : (p.excluded ? 'Leave the line out' : 'Count the line')) : l === 'pl' ? 'Zmień cenę' : 'Change the unit price'),
  apply: bodies.apply('costs.setPrice'),
  examples: () => [{ key: 'kitchen#U1', amount: 1200 }, { key: 'kitchen#U1', amount: null, excluded: true }],
});

export const setVat = defineCommand({
  type: 'costs.setVat', schema: z.object({ rate: z.number().min(0).max(0.5) }),
  describe: (p, l) => `${l === 'pl' ? 'Stawka VAT' : 'VAT rate'} ${Math.round(p.rate * 100)}%`,
  apply: bodies.apply('costs.setVat'),
  examples: () => [{ rate: 0.08 }],
});

/** Your own line: no id adds one, an id changes it, `remove` deletes it. */
export const putLine = defineCommand({
  type: 'costs.putLine', schema: ExtraLine.partial().extend({ remove: z.boolean().optional(), link: z.string().min(1).max(300).nullable().optional() }),
  describe: (p, l) => (p.remove ? (l === 'pl' ? 'Usuń pozycję' : 'Remove a line') : p.id ? (l === 'pl' ? 'Zmień pozycję' : 'Change a line') : (l === 'pl' ? 'Dodaj pozycję' : 'Add a line')),
  apply: bodies.apply('costs.putLine'),
  examples: parts => [{ item: 'Tiling labour', unit: 'm2' as const, qty: 24, price: 120 }, ...read(parts).extra.slice(0, 1).map(x => ({ id: x.id, qty: x.qty + 1 }))],
});

export const commands = [setPrice, setVat, putLine];
