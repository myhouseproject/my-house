import { z } from 'zod';
import { defineCommand, fmtMm, readPart, withPart } from '../../sdk';
import { MODEL, type ModelPart } from './model';

export const setCut = defineCommand<{ cut_mm: number | null }>({
  type: 'model.setCut',
  schema: z.object({ cut_mm: z.number().positive().max(100000).nullable() }),
  update: (_ctx, parts, p) => withPart(parts, MODEL, { ...readPart<ModelPart>(parts, MODEL), cut_mm: p.cut_mm }),
  describe: (p, l) => (p.cut_mm ? (l === 'pl' ? 'Przekrój poziomy ' : 'Horizontal cut ') + fmtMm(p.cut_mm, l) : l === 'pl' ? 'Bez przekroju' : 'No cut'),
  examples: () => [{ cut_mm: 1600 }, { cut_mm: null }],
});

export const setSurfaceDatum = defineCommand<{ datum: ModelPart['surfaceDatum'] }>({
  type: 'model.setSurfaceDatum',
  schema: z.object({ datum: z.enum(['core', 'finished']) }),
  update: (_ctx, parts, p) => withPart(parts, MODEL, { ...readPart<ModelPart>(parts, MODEL), surfaceDatum: p.datum }),
  describe: (p, l) => (l === 'pl' ? `Powierzchnie liczone po licu: ${p.datum === 'core' ? 'rdzenia' : 'wykończenia'}` : `Surfaces measured on ${p.datum} faces`),
  examples: () => [{ datum: 'finished' as const }],
});

export const commands = [setCut, setSurfaceDatum];
