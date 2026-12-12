// Sheet set commands (pure). Ids are derived from the data; dates/authors come from the ApplyContext.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart, lazyCommandBodies } from '../../sdk';
import { SCALE_PRESETS, SHEETS, STAGES, SheetSetSchema, SourceSummarySchema, TEMPLATES, ViewportSchema, sheetNo, type SheetPart, type SheetSetPart, type Stage } from './model';

/** The bodies (update/apply) live in commands.impl.ts, a lazy chunk loaded with the editor or right after a workspace
 *  opens (boot budget); this module keeps the catalogue: type, schema, describe, examples. */
export const bodies = lazyCommandBodies('Sheet commands', () => import('./commands.impl'));

export const read = (parts: Readonly<Parts>): SheetSetPart => SheetSetSchema.parse(readPart<SheetSetPart>(parts, SHEETS) ?? {});
export const write = (parts: Readonly<Parts>, s: SheetSetPart) => withPart(parts, SHEETS, s);
/** Next free sheet/viewport id ('A01', 'V02'); the editor uses it to select the sheet it is about to create. */
export const nextId = (prefix: string, taken: string[]) => { let i = 1; while (taken.includes(`${prefix}${String(i).padStart(2, '0')}`)) i++; return `${prefix}${String(i).padStart(2, '0')}`; };
export function sheetOf(s: SheetSetPart, id: string): SheetPart {
  const sh = s.sheets.find(x => x.id === id);
  if (!sh) throw new Error(`Sheet ${id} does not exist`);
  return sh;
}
export const mapSheet = (s: SheetSetPart, id: string, f: (sh: SheetPart) => SheetPart): SheetSetPart => { sheetOf(s, id); return { ...s, sheets: s.sheets.map(x => (x.id === id ? f(x) : x)) }; };
export const Size = z.enum(['A4', 'A3', 'A2']), Orientation = z.enum(['landscape', 'portrait']);

export const setProps = defineCommand<{ title?: string; project?: string; room?: string; address?: string; client?: string; author?: string; stage?: Stage; preliminary?: boolean; template?: typeof TEMPLATES[number]; units?: 'cm' | 'mm'; size?: 'A4' | 'A3' | 'A2'; orientation?: 'landscape' | 'portrait' }>({
  type: 'sheet.setProps',
  schema: z.object({ title: z.string().min(1).optional(), project: z.string().optional(), room: z.string().optional(), address: z.string().max(200).optional(), client: z.string().max(120).optional(), author: z.string().optional(), stage: z.enum(STAGES).optional(), preliminary: z.boolean().optional(), template: z.enum(TEMPLATES).optional(), units: z.enum(['cm', 'mm']).optional(), size: Size.optional(), orientation: Orientation.optional() }),
  apply: bodies.apply('sheet.setProps'),
  describe: { pl: 'Ustawienia zestawu arkuszy', en: 'Sheet set settings' },
  examples: () => [{ title: 'Plan dla glazurnika' }, { template: 'permit', units: 'mm' }, { size: 'A4', orientation: 'portrait' }, { stage: 'survey' as const, preliminary: true }],
});

export const addSheet = defineCommand<{ title?: string; size?: 'A4' | 'A3' | 'A2'; orientation?: 'landscape' | 'portrait' }>({
  type: 'sheet.addSheet',
  schema: z.object({ title: z.string().optional(), size: Size.optional(), orientation: Orientation.optional() }),
  apply: bodies.apply('sheet.addSheet'),
  describe: (p, l) => (l === 'pl' ? `Nowy arkusz${p.title ? ` „${p.title}”` : ''}` : `New sheet${p.title ? ` “${p.title}”` : ''}`),
  examples: () => [{ title: 'Rzut' }, { size: 'A4', orientation: 'portrait' }],
});

export const updateSheet = defineCommand<{ id: string; title?: string; size?: 'A4' | 'A3' | 'A2' | null; orientation?: 'landscape' | 'portrait' | null }>({
  type: 'sheet.updateSheet',
  schema: z.object({ id: z.string(), title: z.string().min(1).optional(), size: Size.nullable().optional(), orientation: Orientation.nullable().optional() }),
  apply: bodies.apply('sheet.updateSheet'),
  describe: { pl: 'Zmiana arkusza', en: 'Edit sheet' },
  examples: parts => read(parts).sheets.slice(0, 1).map(s => ({ id: s.id, title: `${s.title} (zm.)`, size: 'A2' as const })),
});

export const removeSheet = defineCommand<{ id: string }>({
  type: 'sheet.removeSheet',
  schema: z.object({ id: z.string() }),
  apply: bodies.apply('sheet.removeSheet'),
  describe: (p, l) => (l === 'pl' ? `Usuń arkusz ${p.id}` : `Remove sheet ${p.id}`),
  examples: parts => read(parts).sheets.slice(-1).map(s => ({ id: s.id })),
});

export const moveSheet = defineCommand<{ id: string; to: number }>({
  type: 'sheet.moveSheet',
  schema: z.object({ id: z.string(), to: z.number().int().min(0) }),
  apply: bodies.apply('sheet.moveSheet'),
  describe: (p, l) => (l === 'pl' ? `Przesuń arkusz ${p.id}` : `Move sheet ${p.id}`),
  examples: parts => read(parts).sheets.slice(0, 1).map(s => ({ id: s.id, to: 1 })),
});

export const PlacedView = { connector: z.string().min(1), x: z.number().finite(), y: z.number().finite(), w: z.number().positive().max(2000).optional(), h: z.number().positive().max(2000).optional(), scale: z.number().positive().max(5000), title: z.string().optional() };
/** Digests of the placed sources (connector id → digest) recorded with a placement – the "To review" baseline. */
export const Seen = z.record(z.string()).optional();
export const withSeen = (s: SheetSetPart, seen: Record<string, string> | undefined): SheetSetPart => (seen && Object.keys(seen).length ? { ...s, seen: { ...s.seen, ...seen } } : s);
export const viewportOf = (sh: SheetPart, p: { connector: string; x: number; y: number; w?: number; h?: number; scale: number; title?: string }) =>
  ViewportSchema.parse({ id: nextId('V', sh.viewports.map(v => v.id)), connector: p.connector, x: p.x, y: p.y, w: p.w ?? 160, h: p.h ?? 110, scale: p.scale, ...(p.title ? { title: p.title } : {}) });

/** Place a view on a sheet – or, with `newSheet`, on a new sheet created in the same step (the current one is full). */
export const placeView = defineCommand<{ sheet?: string; newSheet?: boolean; sheetTitle?: string; sheetSize?: 'A4' | 'A3' | 'A2'; connector: string; x: number; y: number; w?: number; h?: number; scale: number; title?: string; seen?: Record<string, string> }>({
  type: 'sheet.placeView',
  schema: z.object({ sheet: z.string().optional(), newSheet: z.boolean().optional(), sheetTitle: z.string().optional(), sheetSize: Size.optional(), ...PlacedView, seen: Seen }).refine(p => p.newSheet || !!p.sheet, 'sheet or newSheet'),
  apply: bodies.apply('sheet.placeView'),
  describe: (p, l) => (p.newSheet ? (l === 'pl' ? `Widok na nowym arkuszu (1:${p.scale})` : `View on a new sheet (1:${p.scale})`) : l === 'pl' ? `Widok na arkuszu ${sheetNo(p.sheet ?? '')} (1:${p.scale})` : `View on sheet ${sheetNo(p.sheet ?? '')} (1:${p.scale})`),
  examples: parts => [...read(parts).sheets.slice(0, 1).map(s => ({ sheet: s.id, connector: 'c-view', x: 120, y: 100, scale: 50 })), { newSheet: true, sheetTitle: 'Elewacje', connector: 'c-view', x: 200, y: 130, w: 300, h: 180, scale: 100 }],
});

/** Automatic layout (computed by the editor from the drawings' extents, see layout.ts): every listed sheet gets exactly
 *  these viewports (existing ones are replaced; unknown ids are created in order). Tables stay where they are. */
export const ArrangeVp = ViewportSchema.omit({ id: true });
export const arrange = defineCommand<{ mode?: 'perSheet' | 'grid'; sheets: { id: string; title?: string; size?: 'A4' | 'A3' | 'A2'; viewports: z.input<typeof ArrangeVp>[] }[]; seen?: Record<string, string> }>({
  type: 'sheet.arrange',
  schema: z.object({ mode: z.enum(['perSheet', 'grid']).optional(), sheets: z.array(z.object({ id: z.string().regex(/^[A-Z]\d{2,}$/), title: z.string().min(1).optional(), size: Size.optional(), viewports: z.array(ArrangeVp) })).min(1), seen: Seen }),
  apply: bodies.apply('sheet.arrange'),
  describe: (p, l) => (l === 'pl' ? `Rozmieść automatycznie (${p.mode === 'perSheet' ? 'rysunek na arkusz' : 'siatka'})` : `Arrange automatically (${p.mode === 'perSheet' ? 'one per sheet' : 'grid'})`),
  examples: parts => read(parts).sheets.slice(0, 1).map(s => ({ mode: 'perSheet' as const, sheets: [{ id: s.id, viewports: s.viewports.slice(0, 1).map(({ id: _id, ...v }) => v) }, { id: 'A99', title: 'Elewacje', viewports: [] }] })),
});

export const ViewportPatch = z.object({
  x: z.number().finite().optional(), y: z.number().finite().optional(), w: z.number().positive().max(2000).optional(), h: z.number().positive().max(2000).optional(),
  scale: z.number().positive().max(5000).optional(), center: z.tuple([z.number(), z.number()]).nullable().optional(),
  crop: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable().optional(), hidden: z.array(z.string()).optional(), title: z.string().optional(),
});
export const updateViewport = defineCommand<{ sheet: string; id: string; patch: z.infer<typeof ViewportPatch> }>({
  type: 'sheet.updateViewport',
  schema: z.object({ sheet: z.string(), id: z.string(), patch: ViewportPatch }),
  apply: bodies.apply('sheet.updateViewport'),
  describe: (p, l) => (p.patch.scale ? (l === 'pl' ? `Skala widoku 1:${p.patch.scale}` : `View scale 1:${p.patch.scale}`) : l === 'pl' ? 'Zmiana widoku na arkuszu' : 'Edit viewport'),
  examples: parts => read(parts).sheets.flatMap(s => s.viewports.slice(0, 1).map(v => ({ sheet: s.id, id: v.id, patch: { scale: SCALE_PRESETS[1], x: v.x + 10 } }))),
});

export const removeViewport = defineCommand<{ sheet: string; id: string }>({
  type: 'sheet.removeViewport',
  schema: z.object({ sheet: z.string(), id: z.string() }),
  apply: bodies.apply('sheet.removeViewport'),
  describe: { pl: 'Usuń widok z arkusza', en: 'Remove viewport' },
  examples: parts => read(parts).sheets.flatMap(s => s.viewports.slice(-1).map(v => ({ sheet: s.id, id: v.id }))),
});

export const placeTable = defineCommand<{ sheet: string; connector: string; x: number; y: number; w: number }>({
  type: 'sheet.placeTable',
  schema: z.object({ sheet: z.string(), connector: z.string().min(1), x: z.number().finite(), y: z.number().finite(), w: z.number().positive().max(2000) }),
  apply: bodies.apply('sheet.placeTable'),
  describe: { pl: 'Tabela na arkuszu', en: 'Table on sheet' },
  examples: parts => read(parts).sheets.slice(0, 1).map(s => ({ sheet: s.id, connector: 'c-table', x: 30, y: 30, w: 150 })),
});

export const removeTable = defineCommand<{ sheet: string; id: string }>({
  type: 'sheet.removeTable',
  schema: z.object({ sheet: z.string(), id: z.string() }),
  apply: bodies.apply('sheet.removeTable'),
  describe: { pl: 'Usuń tabelę z arkusza', en: 'Remove table' },
  examples: parts => read(parts).sheets.flatMap(s => s.tables.slice(-1).map(t => ({ sheet: s.id, id: t.id }))),
});

export const setTiler = defineCommand<{ enabled?: boolean; option?: string | null; overview?: boolean; quantities?: boolean; finishes?: boolean }>({
  type: 'sheet.setTiler',
  schema: z.object({ enabled: z.boolean().optional(), option: z.string().min(1).nullable().optional(), overview: z.boolean().optional(), quantities: z.boolean().optional(), finishes: z.boolean().optional() }),
  apply: bodies.apply('sheet.setTiler'),
  describe: { pl: 'Arkusze dla glazurnika', en: 'Tiler sheets' },
  examples: () => [{ enabled: true, option: 'A' }, { overview: false }, { option: null, quantities: true }],
});

/** Issue a revision: freezes the summaries of what the sheets show (computed by the editor from its inputs) and
 *  optionally records the issued PDF blob. Not available to the assistant (issuing is a human decision). */
export const issue = defineCommand<{ note?: string; provisional?: boolean; sources: Record<string, z.input<typeof SourceSummarySchema>>; pdf?: { blob: string; pages: number; sha256?: string } }>({
  type: 'sheet.issue',
  schema: z.object({ note: z.string().optional(), provisional: z.boolean().optional(), sources: z.record(SourceSummarySchema), pdf: z.object({ blob: z.string().min(1), pages: z.number().int().positive(), sha256: z.string().optional() }).optional() }),
  apply: bodies.apply('sheet.issue'),
  rights: { aiAllowed: false },
  describe: (p, l) => (l === 'pl' ? `Wydanie rewizji${p.provisional ? ' (wstępna)' : ''}` : `Issue revision${p.provisional ? ' (provisional)' : ''}`),
  examples: () => [{ note: 'Do wykonania', sources: { 'c-finishes': { digest: '0123456789abcdef', records: {} } } }],
});

/** "Reviewed": the sheets that changed together with their sources were checked – the current digests become the
 *  new baseline (the "To review" state ends). */
export const markReviewed = defineCommand<{ seen: Record<string, string> }>({
  type: 'sheet.markReviewed',
  schema: z.object({ seen: z.record(z.string()) }),
  apply: bodies.apply('sheet.markReviewed'),
  describe: { pl: 'Arkusze przejrzane', en: 'Sheets reviewed' },
  examples: () => [{ seen: { 'c-view': '0123456789abcdef' } }],
});

export const commands = [setProps, addSheet, updateSheet, removeSheet, moveSheet, placeView, arrange, updateViewport, removeViewport, placeTable, removeTable, setTiler, issue, markReviewed];
