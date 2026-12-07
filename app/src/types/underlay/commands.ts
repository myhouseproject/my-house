// Underlay commands. A calibrated page is locked by default (E14-F01-S04); edits of a locked page are refused
// until `underlay.setLocked { locked: false }`. Distances keep the expression as typed ('9450', '9,45 m').
import { z } from 'zod';
import { defineCommand, readPart, withPart, type Parts } from '../../sdk';
import { alignAngle } from './calibrate';
import { Calibration, PageSource, Pair, UNDERLAY, type UnderlayPage, type UnderlayPart } from './model';
import { PageVectors, cleanSegments, encodeSegments } from './vectors';

const part = (parts: Readonly<Parts>) => readPart<UnderlayPart>(parts, UNDERLAY);
const put = (parts: Readonly<Parts>, p: UnderlayPart) => withPart(parts, UNDERLAY, p);
const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const r2 = (v: number) => Math.round(v * 100) / 100;
const rp = (p: [number, number]): [number, number] => [r2(p[0]), r2(p[1])];
const rpair = <T extends { a: [number, number]; b: [number, number] }>(x: T): T => ({ ...x, a: rp(x.a), b: rp(x.b) });

function edit(parts: Readonly<Parts>, id: string, fn: (p: UnderlayPage) => UnderlayPage, opts: { evenIfLocked?: boolean } = {}): Parts {
  const u = part(parts), page = u.pages.find(p => p.id === id);
  if (!page) throw new Error(`No page ${id}`);
  if (page.locked && !opts.evenIfLocked) throw new Error(`Page ${id} is locked – unlock it first (Podkład zablokowany)`);
  return put(parts, { pages: u.pages.map(p => (p.id === id ? fn(p) : p)) });
}
const first = (parts: Readonly<Parts>) => part(parts).pages.slice(0, 1);
const drop = <T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> => { const { [k]: _x, ...rest } = o; return rest; };

export function nextPageId(u: UnderlayPart): string {
  const used = new Set(u.pages.map(p => p.id));
  let n = u.pages.length + 1;
  while (used.has('p' + n)) n++;
  return 'p' + n;
}

const Raster = z.object({ blob: z.string().min(1), size: Pt });

export const addPage = defineCommand<{ id?: string; name: string; source: z.infer<typeof PageSource>; declaredScale?: number; raster?: z.infer<typeof Raster> }>({
  type: 'underlay.addPage',
  schema: z.object({ id: z.string().regex(/^[A-Za-z0-9_-]+$/).optional(), name: z.string().min(1), source: PageSource, declaredScale: z.number().positive().optional(), raster: Raster.optional() }),
  update: (_ctx, parts, a) => {
    const u = part(parts), id = a.id ?? nextPageId(u);
    if (u.pages.some(p => p.id === id)) throw new Error(`Page ${id} already exists`);
    const page: UnderlayPage = { id, name: a.name.trim(), source: a.source, rotationDeg: 0, opacity: 0.4, locked: false, ...(a.declaredScale ? { declaredScale: a.declaredScale } : {}), ...(a.raster && a.source.kind === 'pdf' ? { raster: a.raster } : {}) };
    return put(parts, { pages: [...u.pages, page] });
  },
  describe: (a, l) => (l === 'pl' ? `Nowa strona podkładu „${a.name}”` : `New underlay page “${a.name}”`),
  examples: () => [{ name: 'Rzut piętra', source: { kind: 'pdf', blob: 'blobs/demo/projekt.pdf', page: 8, size: [1190.6, 841.9] }, declaredScale: 100 }],
});

export const removePage = defineCommand<{ page: string }>({
  type: 'underlay.removePage',
  schema: z.object({ page: z.string() }),
  update: (_ctx, parts, { page }) => { const u = part(parts); if (!u.pages.some(p => p.id === page)) throw new Error(`No page ${page}`); return put(parts, { pages: u.pages.filter(p => p.id !== page) }); },
  describe: (p, l) => (l === 'pl' ? `Usuń stronę ${p.page}` : `Remove page ${p.page}`),
  examples: parts => first(parts).map(p => ({ page: p.id })),
});

export const renamePage = defineCommand<{ page: string; name: string }>({
  type: 'underlay.renamePage',
  schema: z.object({ page: z.string(), name: z.string().min(1) }),
  update: (_ctx, parts, { page, name }) => edit(parts, page, p => ({ ...p, name: name.trim() }), { evenIfLocked: true }),
  describe: (p, l) => (l === 'pl' ? `Nazwa strony: ${p.name}` : `Page name: ${p.name}`),
  examples: parts => first(parts).map(p => ({ page: p.id, name: 'Rzut parteru (rev B)' })),
});

/** Two-point or scale-bar calibration (pair = points + real distance), optional check pair; locks the page. */
export const calibrate = defineCommand<{ page: string; calibration: z.infer<typeof Calibration>; lock?: boolean }>({
  type: 'underlay.calibrate',
  schema: z.object({ page: z.string(), calibration: Calibration, lock: z.boolean().optional() }).superRefine((p, ctx) => {
    const c = p.calibration;
    if ((c.mode === 'two-point' || c.mode === 'scale-bar') && !c.pair) ctx.addIssue({ code: 'custom', message: `${c.mode} calibration needs a pair of points with a distance` });
    if (c.mode === 'declared' && !c.scale) ctx.addIssue({ code: 'custom', message: 'declared calibration needs a scale (1:n)' });
    if (c.pair && c.pair.a[0] === c.pair.b[0] && c.pair.a[1] === c.pair.b[1]) ctx.addIssue({ code: 'custom', message: 'the two points must differ' });
  }),
  update: (_ctx, parts, { page, calibration, lock }) => edit(parts, page, p => {
    if (calibration.mode === 'declared' && p.source.kind !== 'pdf') throw new Error('Declared scale needs a PDF page (an image has no physical size) – use two points');
    const c = { ...calibration, ...(calibration.pair ? { pair: rpair(calibration.pair) } : {}), ...(calibration.check ? { check: rpair(calibration.check) } : {}) };
    return { ...p, calibration: c, locked: lock ?? true };
  }),
  describe: (p, l) => (l === 'pl' ? `Kalibracja strony ${p.page} (${{ 'two-point': 'dwa punkty', 'scale-bar': 'podziałka', declared: 'skala deklarowana' }[p.calibration.mode]})` : `Calibrate page ${p.page} (${p.calibration.mode})`),
  examples: parts => first(parts).map(p => ({ page: p.id, calibration: { mode: 'two-point' as const, pair: { a: [100, 100] as [number, number], b: [367.8, 100] as [number, number], distance_mm: 9450, expression: '9450' }, check: { a: [100, 100] as [number, number], b: [100, 300] as [number, number], distance_mm: 7056 } } })),
});

export const setCheck = defineCommand<{ page: string; check: z.infer<typeof Pair> | null }>({
  type: 'underlay.setCheck',
  schema: z.object({ page: z.string(), check: Pair.nullable() }),
  update: (_ctx, parts, { page, check }) => edit(parts, page, p => {
    if (!p.calibration) throw new Error(`Page ${page} is not calibrated yet`);
    return { ...p, calibration: check ? { ...p.calibration, check: rpair(check) } : drop(p.calibration, 'check') };
  }),
  describe: (p, l) => (p.check ? (l === 'pl' ? 'Para kontrolna kalibracji' : 'Calibration check pair') : l === 'pl' ? 'Usuń parę kontrolną' : 'Remove check pair'),
  examples: parts => first(parts).filter(p => p.calibration).map(p => ({ page: p.id, check: { a: [50, 50] as [number, number], b: [50, 250] as [number, number], distance_mm: 7056 } })),
});

/** What the drawing says (1:100) – compared with the measured scale (warning when they differ). */
export const setDeclaredScale = defineCommand<{ page: string; scale: number | null }>({
  type: 'underlay.setDeclaredScale',
  schema: z.object({ page: z.string(), scale: z.number().positive().nullable() }),
  update: (_ctx, parts, { page, scale }) => edit(parts, page, p => (scale ? { ...p, declaredScale: scale } : drop(p, 'declaredScale') as UnderlayPage), { evenIfLocked: true }),
  describe: (p, l) => (p.scale ? (l === 'pl' ? `Skala z rysunku 1:${p.scale}` : `Stated scale 1:${p.scale}`) : l === 'pl' ? 'Bez skali z rysunku' : 'No stated scale'),
  examples: parts => first(parts).map(p => ({ page: p.id, scale: 50 })),
});

/** Rotation: either a number of degrees or a line to align to horizontal (E14-F01-S04). */
export const setRotation = defineCommand<{ page: string; deg?: number; align?: { a: [number, number]; b: [number, number] } }>({
  type: 'underlay.setRotation',
  schema: z.object({ page: z.string(), deg: z.number().finite().min(-360).max(360).optional(), align: z.object({ a: Pt, b: Pt }).optional() }).refine(p => (p.deg === undefined) !== (p.align === undefined), 'give either deg or align'),
  update: (_ctx, parts, { page, deg, align }) => edit(parts, page, p => {
    if (align) { if (align.a[0] === align.b[0] && align.a[1] === align.b[1]) throw new Error('the two points must differ'); return { ...p, rotationDeg: alignAngle(align.a, align.b), align: rpair(align) }; }
    return { ...drop(p, 'align') as UnderlayPage, rotationDeg: Math.round(deg! * 1e6) / 1e6 };
  }),
  describe: (p, l) => (p.align ? (l === 'pl' ? 'Wyrównaj linię do poziomu' : 'Align a line to horizontal') : (l === 'pl' ? `Obrót ${p.deg}°` : `Rotate ${p.deg}°`)),
  examples: parts => first(parts).map(p => ({ page: p.id, align: { a: [100, 100] as [number, number], b: [400, 103] as [number, number] } })),
});

export const setCrop = defineCommand<{ page: string; crop: [number, number, number, number] | null }>({
  type: 'underlay.setCrop',
  schema: z.object({ page: z.string(), crop: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]).nullable() }),
  update: (_ctx, parts, { page, crop }) => edit(parts, page, p => (crop ? { ...p, crop: crop.map(r2) as [number, number, number, number] } : drop(p, 'crop') as UnderlayPage)),
  describe: (p, l) => (p.crop ? (l === 'pl' ? 'Przytnij podkład' : 'Crop underlay') : l === 'pl' ? 'Bez przycięcia' : 'No crop'),
  examples: parts => first(parts).map(p => ({ page: p.id, crop: [20, 20, 800, 560] as [number, number, number, number] })),
});

/** S6c: the PNG raster of a PDF page that plans draw (rendered by the editor, store path). Allowed on a locked page –
 *  it does not change the calibration. `raster: null` removes it. */
export const setRaster = defineCommand<{ page: string; raster: z.infer<typeof Raster> | null }>({
  type: 'underlay.setRaster',
  schema: z.object({ page: z.string(), raster: Raster.nullable() }),
  update: (_ctx, parts, { page, raster }) => edit(parts, page, p => {
    if (raster && p.source.kind !== 'pdf') throw new Error('Only a PDF page needs a raster');
    return raster ? { ...p, raster: { blob: raster.blob, size: rp(raster.size) } } : drop(p, 'raster') as UnderlayPage;
  }, { evenIfLocked: true }),
  describe: (p, l) => (p.raster ? (l === 'pl' ? 'Obraz strony dla rzutu' : 'Page image for the floor plan') : l === 'pl' ? 'Usuń obraz strony' : 'Remove page image'),
  examples: parts => first(parts).filter(p => p.source.kind === 'pdf').map(p => ({ page: p.id, raster: { blob: 'blobs/demo/raster-p1.png', size: [2381, 1684] as [number, number] } })),
});

/** Opacity is a viewing preference: allowed on a locked page. */
export const setOpacity = defineCommand<{ page: string; opacity: number }>({
  type: 'underlay.setOpacity',
  schema: z.object({ page: z.string(), opacity: z.number().min(0).max(1) }),
  update: (_ctx, parts, { page, opacity }) => edit(parts, page, p => ({ ...p, opacity: Math.round(opacity * 100) / 100 }), { evenIfLocked: true }),
  describe: (p, l) => (l === 'pl' ? `Krycie ${Math.round(p.opacity * 100)}%` : `Opacity ${Math.round(p.opacity * 100)}%`),
  examples: parts => first(parts).map(p => ({ page: p.id, opacity: 0.6 })),
});

export const setLocked = defineCommand<{ page: string; locked: boolean }>({
  type: 'underlay.setLocked',
  schema: z.object({ page: z.string(), locked: z.boolean() }),
  update: (_ctx, parts, { page, locked }) => edit(parts, page, p => ({ ...p, locked }), { evenIfLocked: true }),
  describe: (p, l) => (p.locked ? (l === 'pl' ? 'Zablokuj podkład' : 'Lock underlay') : l === 'pl' ? 'Odblokuj podkład' : 'Unlock underlay'),
  examples: parts => first(parts).map(p => ({ page: p.id, locked: !p.locked })),
});

/** Place a page point at a project point (e.g. grid intersection A/1 at 0,0). */
export const setAnchor = defineCommand<{ page: string; px: [number, number]; mm: [number, number] }>({
  type: 'underlay.setAnchor',
  schema: z.object({ page: z.string(), px: Pt, mm: Pt }),
  update: (_ctx, parts, { page, px, mm }) => edit(parts, page, p => ({ ...p, anchor: { px: rp(px), mm: [Math.round(mm[0] * 10) / 10, Math.round(mm[1] * 10) / 10] } })),
  describe: (_p, l) => (l === 'pl' ? 'Punkt odniesienia podkładu' : 'Underlay reference point'),
  examples: parts => first(parts).map(p => ({ page: p.id, px: [100, 100] as [number, number], mm: [0, 0] as [number, number] })),
});

/** E14-F01-S07: store the PDF vector snap layer of a page (extracted in the render worker). Allowed on a locked page –
 *  it does not change the calibration. `vectors: null` removes the layer. */
export const setVectors = defineCommand<{ page: string; vectors: z.input<typeof PageVectors> | null }>({
  type: 'underlay.setVectors',
  schema: z.object({ page: z.string(), vectors: PageVectors.nullable() }) as never,
  update: (_ctx, parts, { page, vectors }) => edit(parts, page, p => {
    if (!vectors) return drop(p, 'vectors') as UnderlayPage;
    if (p.source.kind !== 'pdf') throw new Error('Warstwa wektorowa tylko dla stron PDF / vectors only for PDF pages');
    return { ...p, vectors: PageVectors.parse(vectors) };
  }, { evenIfLocked: true }),
  describe: (p, l) => (p.vectors ? (l === 'pl' ? `Wektory PDF strony ${p.page} (${p.vectors.count})` : `PDF vectors of page ${p.page} (${p.vectors.count})`) : l === 'pl' ? `Usuń wektory strony ${p.page}` : `Remove vectors of page ${p.page}`),
  examples: parts => first(parts).filter(p => p.source.kind === 'pdf').map(p => { const c = cleanSegments([100, 200, 400, 200, 100, 200, 100, 500]); return { page: p.id, vectors: { data: encodeSegments(c.segments), count: c.segments.length / 4, truncated: false, minLength_pt: 1 } }; }),
});

export const commands = [setRaster, addPage, removePage, renamePage, calibrate, setCheck, setDeclaredScale, setRotation, setCrop, setOpacity, setLocked, setAnchor, setVectors];
