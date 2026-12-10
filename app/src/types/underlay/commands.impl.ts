// Underlay commands – bodies (update/apply) of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the editor imports it statically, the runtime loads it right after a workspace opens.
// Underlay commands. A calibrated page is locked by default (E14-F01-S04); edits of a locked page are refused
// until `underlay.setLocked { locked: false }`. Distances keep the expression as typed ('9450', '9,45 m').
import { alignAngle } from './calibrate';
import { type UnderlayPage } from './model';
import { PageVectors } from './vectors';
import { body } from '../../sdk';
import { bodies, part, put, r2, rp, rpair, edit, drop, nextPageId } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'underlay.addPage': body<P<'addPage'>>({ update: (_ctx, parts, a) => {
    const u = part(parts), id = a.id ?? nextPageId(u);
    if (u.pages.some(p => p.id === id)) throw new Error(`Page ${id} already exists`);
    const page: UnderlayPage = { id, name: a.name.trim(), source: a.source, rotationDeg: 0, opacity: 0.4, locked: false, ...(a.declaredScale ? { declaredScale: a.declaredScale } : {}), ...(a.raster && a.source.kind === 'pdf' ? { raster: a.raster } : {}) };
    return put(parts, { pages: [...u.pages, page] });
  } }),
  'underlay.removePage': body<P<'removePage'>>({ update: (_ctx, parts, { page }) => { const u = part(parts); if (!u.pages.some(p => p.id === page)) throw new Error(`No page ${page}`); return put(parts, { pages: u.pages.filter(p => p.id !== page) }); } }),
  'underlay.renamePage': body<P<'renamePage'>>({ update: (_ctx, parts, { page, name }) => edit(parts, page, p => ({ ...p, name: name.trim() }), { evenIfLocked: true }) }),
  'underlay.calibrate': body<P<'calibrate'>>({ update: (_ctx, parts, { page, calibration, lock }) => edit(parts, page, p => {
    if (calibration.mode === 'declared' && p.source.kind !== 'pdf') throw new Error('Declared scale needs a PDF page (an image has no physical size) – use two points');
    const c = { ...calibration, ...(calibration.pair ? { pair: rpair(calibration.pair) } : {}), ...(calibration.check ? { check: rpair(calibration.check) } : {}) };
    return { ...p, calibration: c, locked: lock ?? true };
  }) }),
  'underlay.setCheck': body<P<'setCheck'>>({ update: (_ctx, parts, { page, check }) => edit(parts, page, p => {
    if (!p.calibration) throw new Error(`Page ${page} is not calibrated yet`);
    return { ...p, calibration: check ? { ...p.calibration, check: rpair(check) } : drop(p.calibration, 'check') };
  }) }),
  'underlay.setDeclaredScale': body<P<'setDeclaredScale'>>({ update: (_ctx, parts, { page, scale }) => edit(parts, page, p => (scale ? { ...p, declaredScale: scale } : drop(p, 'declaredScale') as UnderlayPage), { evenIfLocked: true }) }),
  'underlay.setRotation': body<P<'setRotation'>>({ update: (_ctx, parts, { page, deg, align }) => edit(parts, page, p => {
    if (align) { if (align.a[0] === align.b[0] && align.a[1] === align.b[1]) throw new Error('the two points must differ'); return { ...p, rotationDeg: alignAngle(align.a, align.b), align: rpair(align) }; }
    return { ...drop(p, 'align') as UnderlayPage, rotationDeg: Math.round(deg! * 1e6) / 1e6 };
  }) }),
  'underlay.setCrop': body<P<'setCrop'>>({ update: (_ctx, parts, { page, crop }) => edit(parts, page, p => (crop ? { ...p, crop: crop.map(r2) as [number, number, number, number] } : drop(p, 'crop') as UnderlayPage)) }),
  'underlay.setRaster': body<P<'setRaster'>>({ update: (_ctx, parts, { page, raster }) => edit(parts, page, p => {
    if (raster && p.source.kind !== 'pdf') throw new Error('Only a PDF page needs a raster');
    return raster ? { ...p, raster: { blob: raster.blob, size: rp(raster.size) } } : drop(p, 'raster') as UnderlayPage;
  }, { evenIfLocked: true }) }),
  'underlay.setOpacity': body<P<'setOpacity'>>({ update: (_ctx, parts, { page, opacity }) => edit(parts, page, p => ({ ...p, opacity: Math.round(opacity * 100) / 100 }), { evenIfLocked: true }) }),
  'underlay.setLocked': body<P<'setLocked'>>({ update: (_ctx, parts, { page, locked }) => edit(parts, page, p => ({ ...p, locked }), { evenIfLocked: true }) }),
  'underlay.setAnchor': body<P<'setAnchor'>>({ update: (_ctx, parts, { page, px, mm }) => edit(parts, page, p => ({ ...p, anchor: { px: rp(px), mm: [Math.round(mm[0] * 10) / 10, Math.round(mm[1] * 10) / 10] } })) }),
  'underlay.setVectors': body<P<'setVectors'>>({ update: (_ctx, parts, { page, vectors }) => edit(parts, page, p => {
    if (!vectors) return drop(p, 'vectors') as UnderlayPage;
    if (p.source.kind !== 'pdf') throw new Error('Warstwa wektorowa tylko dla stron PDF / vectors only for PDF pages');
    return { ...p, vectors: PageVectors.parse(vectors) };
  }, { evenIfLocked: true }) }),
};

bodies.install(impl);
