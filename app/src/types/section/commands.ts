import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { SECTION, SectionPart } from './model';

const read = (parts: Readonly<Parts>): SectionPart => SectionPart.parse(readPart<SectionPart>(parts, SECTION) ?? {});
const write = (parts: Readonly<Parts>, p: SectionPart) => withPart(parts, SECTION, p);
const Pt = z.tuple([z.number().finite(), z.number().finite()]);

export const setCut = defineCommand<{ a: [number, number]; b: [number, number] } | { a: null; b: null }>({
  type: 'section.setCut',
  schema: z.union([z.object({ a: Pt, b: Pt }).refine(p => Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) >= 100, 'Linia przekroju musi mieć co najmniej 100 mm'), z.object({ a: z.null(), b: z.null() })]) as z.ZodType<{ a: [number, number]; b: [number, number] } | { a: null; b: null }>,
  update: (_c, parts, p) => write(parts, { ...read(parts), cut: p.a && p.b ? { a: p.a, b: p.b } : null }),
  describe: (p, l) => (p.a ? (l === 'pl' ? 'Linia przekroju' : 'Section line') : l === 'pl' ? 'Usuń linię przekroju' : 'Clear section line'),
  examples: () => [{ a: [-1000, 3000], b: [10000, 3000] }, { a: [4500, -1000], b: [4500, 7000] }],
});

export const setProps = defineCommand<Partial<Pick<SectionPart, 'mode' | 'name' | 'flip' | 'depth_mm' | 'direction' | 'northDeg' | 'template' | 'units'>>>({
  type: 'section.setProps',
  schema: z.object({
    mode: z.enum(['section', 'elevation']).optional(), name: z.string().min(1).max(20).optional(), flip: z.boolean().optional(), depth_mm: z.number().positive().max(1e6).nullable().optional(),
    direction: z.enum(['N', 'E', 'S', 'W']).optional(), northDeg: z.number().min(-360).max(360).optional(), template: z.enum(['permit', 'electrical', 'tiling', 'client']).optional(), units: z.enum(['cm', 'mm']).optional(),
  }),
  update: (_c, parts, p) => write(parts, SectionPart.parse({ ...read(parts), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) })),
  describe: (p, l) => (p.template ? (l === 'pl' ? `Szablon widoku: ${p.template}` : `View template: ${p.template}`) : l === 'pl' ? 'Ustawienia widoku' : 'View settings'),
  examples: () => [{ mode: 'elevation', direction: 'N' }, { template: 'client', flip: true }, { depth_mm: 3000, name: 'B-B' }, { mode: 'section', depth_mm: null }],
});

export const addNote = defineCommand<{ at: [number, number]; text: string }>({
  type: 'section.addNote',
  schema: z.object({ at: Pt, text: z.string().min(1).max(500) }),
  update: (_c, parts, p) => { const s = read(parts); let i = s.notes.length + 1; while (s.notes.some(n => n.id === `n${i}`)) i++; return write(parts, { ...s, notes: [...s.notes, { id: `n${i}`, at: p.at, text: p.text }] }); },
  describe: { pl: 'Opis na przekroju', en: 'Section note' },
  examples: () => [{ at: [1000, 1500], text: 'Strop gęstożebrowy' }],
});

export const removeNote = defineCommand<{ id: string }>({
  type: 'section.removeNote',
  schema: z.object({ id: z.string() }),
  update: (_c, parts, p) => { const s = read(parts); if (!s.notes.some(n => n.id === p.id)) throw new Error(`Brak opisu ${p.id}`); return write(parts, { ...s, notes: s.notes.filter(n => n.id !== p.id) }); },
  describe: { pl: 'Usuń opis', en: 'Remove note' },
  examples: parts => read(parts).notes.slice(-1).map(n => ({ id: n.id })),
});

export const commands = [setCut, setProps, addNote, removeNote];
