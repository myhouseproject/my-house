import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, lazyCommandBodies, readPart, withPart } from '../../sdk';
import { ROOM, type RoomPart } from './model';

// Boot budget: the bodies (update) are a lazy chunk, commands.impl.ts; the editor imports it statically.
export const bodies = lazyCommandBodies('Room commands', () => import('./commands.impl'));

export const read = (parts: Readonly<Parts>): RoomPart => readPart<RoomPart>(parts, ROOM) ?? { room: null };
export const write = (parts: Readonly<Parts>, p: RoomPart) => withPart(parts, ROOM, p);

export const selectRoom = defineCommand<{ room: string | null }>({
  type: 'room.selectRoom',
  schema: z.object({ room: z.string().min(1).nullable() }),
  apply: bodies.apply('room.selectRoom'),
  describe: (p, l) => (p.room ? (l === 'pl' ? 'Pomieszczenie: ' : 'Room: ') + p.room.split('#').pop() : l === 'pl' ? 'Pierwsze pomieszczenie' : 'First room'),
  examples: () => [{ room: 'R02' }, { room: null }],
});

/** Owned metadata (E18-F01-S01): function, notes, required finishes. Empty strings/lists remove the field. */
export const setMeta = defineCommand<{ function?: string; notes?: string; requiredFinishes?: string[] }>({
  type: 'room.setMeta',
  schema: z.object({ function: z.string().max(200).optional(), notes: z.string().max(5000).optional(), requiredFinishes: z.array(z.string().min(1).max(200)).max(50).optional() }),
  apply: bodies.apply('room.setMeta'),
  describe: { pl: 'Opis pomieszczenia', en: 'Room description' },
  examples: () => [{ function: 'łazienka', notes: 'Wentylacja grawitacyjna' }, { requiredFinishes: ['płytki do 210 cm', 'farba lateksowa powyżej'] }, { function: '' }],
});

export const addCheck = defineCommand<{ text: string }>({
  type: 'room.addCheck',
  schema: z.object({ text: z.string().min(1).max(500) }),
  apply: bodies.apply('room.addCheck'),
  describe: (p, l) => (l === 'pl' ? `Do zrobienia: ${p.text}` : `To do: ${p.text}`),
  examples: () => [{ text: 'Sprawdzić spadek posadzki' }],
});

export const toggleCheck = defineCommand<{ id: string; done: boolean }>({
  type: 'room.toggleCheck',
  schema: z.object({ id: z.string(), done: z.boolean() }),
  apply: bodies.apply('room.toggleCheck'),
  describe: { pl: 'Lista kontrolna', en: 'Checklist' },
  examples: parts => (read(parts).checklist ?? []).slice(0, 1).map(x => ({ id: x.id, done: !x.done })),
});

export const removeCheck = defineCommand<{ id: string }>({
  type: 'room.removeCheck',
  schema: z.object({ id: z.string() }),
  apply: bodies.apply('room.removeCheck'),
  describe: { pl: 'Usuń z listy kontrolnej', en: 'Remove checklist item' },
  examples: parts => (read(parts).checklist ?? []).slice(-1).map(x => ({ id: x.id })),
});

/** Unfolding layout, start wall (0-based) and direction (E18-F01-S03). */
export const setUnfolding = defineCommand<{ layout?: 'cross' | 'strip'; start?: number; direction?: 'cw' | 'ccw' }>({
  type: 'room.setUnfolding',
  schema: z.object({ layout: z.enum(['cross', 'strip']).optional(), start: z.number().int().min(0).max(64).optional(), direction: z.enum(['cw', 'ccw']).optional() }),
  apply: bodies.apply('room.setUnfolding'),
  describe: (p, l) => (l === 'pl' ? `Rozwinięcie ścian${p.layout ? (p.layout === 'cross' ? ': krzyżowe' : ': pasmowe') : ''}` : `Wall unfolding${p.layout ? `: ${p.layout}` : ''}`),
  examples: () => [{ layout: 'strip', start: 1, direction: 'ccw' }, { layout: 'cross' }],
});

export const setUnits = defineCommand<{ units: 'cm' | 'mm' }>({
  type: 'room.setUnits',
  schema: z.object({ units: z.enum(['cm', 'mm']) }),
  apply: bodies.apply('room.setUnits'),
  describe: (p, l) => (l === 'pl' ? `Jednostki rysunków: ${p.units}` : `Drawing units: ${p.units}`),
  examples: () => [{ units: 'mm' }, { units: 'cm' }],
});

export const commands = [selectRoom, setMeta, addCheck, toggleCheck, removeCheck, setUnfolding, setUnits];
