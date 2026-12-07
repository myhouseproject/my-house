import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { SECTION, SectionPart, applyLegacyView } from './model';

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

type Props = Partial<Pick<SectionPart, 'mode' | 'name' | 'flip' | 'depth_mm' | 'direction' | 'northDeg' | 'template' | 'units' | 'terrain_mm' | 'absolute_m' | 'elevations' | 'viewAs'>> & {
  foundation?: Partial<SectionPart['foundation']>; roofLayers?: Partial<SectionPart['roofLayers']>;
};
export const setProps = defineCommand<Props>({
  type: 'section.setProps',
  // northDeg: still accepted so older histories replay, but no longer read – the project north is the floor plan's (B5)
  schema: z.object({
    mode: z.enum(['section', 'elevation']).optional(), name: z.string().min(1).max(20).optional(), flip: z.boolean().optional(), depth_mm: z.number().positive().max(1e6).nullable().optional(),
    direction: z.enum(['N', 'E', 'S', 'W']).optional(), elevations: z.array(z.enum(['N', 'E', 'S', 'W'])).max(4).optional(), viewAs: z.enum(['section', 'N', 'E', 'S', 'W']).optional(), northDeg: z.number().min(-360).max(360).optional(), template: z.enum(['permit', 'electrical', 'tiling', 'client']).optional(), units: z.enum(['cm', 'mm']).optional(),
    terrain_mm: z.number().min(-5000).max(5000).optional(), absolute_m: z.number().min(-500).max(9000).nullable().optional(),
    foundation: z.object({ depth_mm: z.number().positive().max(5000), width_mm: z.number().positive().max(3000), footing_mm: z.number().positive().max(2000) }).partial().optional(),
    roofLayers: z.object({ covering_mm: z.number().min(0).max(500), rafters_mm: z.number().min(0).max(600), insulation_mm: z.number().min(0).max(600) }).partial().optional(),
  }),
  update: (_c, parts, p0) => {
    // part v2 (acceptance-5 B): "mode: elevation" (older histories) never replaces the section – it adds the elevation
    const cur = read(parts);
    // part v2: `mode` / `direction` of older histories replay through the same rule as the v1 → v2 migration
    const legacy = p0.mode !== undefined || (p0.direction !== undefined && p0.viewAs === undefined) ? applyLegacyView(cur, p0) : {};
    const { mode: _m, ...p } = p0;
    const set = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
    return write(parts, SectionPart.parse({ ...cur, ...set, ...legacy, mode: 'section', elevations: [...new Set(p.elevations ?? cur.elevations)], foundation: { ...cur.foundation, ...(p.foundation ?? {}) }, roofLayers: { ...cur.roofLayers, ...(p.roofLayers ?? {}) } }));
  },
  describe: (p, l) => (p.elevations ? (l === 'pl' ? 'Elewacje obok przekroju' : 'Elevations alongside the section') : p.template ? (l === 'pl' ? `Szablon widoku: ${p.template}` : `View template: ${p.template}`) : l === 'pl' ? 'Ustawienia widoku' : 'View settings'),
  examples: () => [{ mode: 'elevation', direction: 'N' }, { elevations: ['S', 'N'] }, { template: 'client', flip: true }, { depth_mm: 3000, name: 'B-B' }, { mode: 'section', depth_mm: null }, { terrain_mm: -450, absolute_m: 215.3 }, { foundation: { depth_mm: 1200, width_mm: 700 } }],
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
