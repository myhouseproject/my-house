import { z } from 'zod';
import { defineCommand, readPart, withPart } from '../../sdk';
import { SCHEDULE, type SchedulePart } from './model';

export const setSort = defineCommand<{ sort: SchedulePart['sort'] }>({
  type: 'schedule.setSort',
  schema: z.object({ sort: z.enum(['number', 'area']) }),
  update: (_ctx, parts, p) => withPart(parts, SCHEDULE, { ...readPart<SchedulePart>(parts, SCHEDULE), sort: p.sort }),
  describe: (p, l) => (l === 'pl' ? `Sortuj wg ${p.sort === 'area' ? 'pola' : 'numeru'}` : `Sort by ${p.sort}`),
  examples: () => [{ sort: 'area' as const }, { sort: 'number' as const }],
});

export const setTitle = defineCommand<{ title: string }>({
  type: 'schedule.setTitle',
  schema: z.object({ title: z.string().min(1).max(200) }),
  update: (_ctx, parts, p) => withPart(parts, SCHEDULE, { ...readPart<SchedulePart>(parts, SCHEDULE), title: p.title }),
  describe: (p, l) => (l === 'pl' ? `Tytuł: ${p.title}` : `Title: ${p.title}`),
  examples: () => [{ title: 'Zestawienie powierzchni – parter' }],
});

export const commands = [setSort, setTitle];
