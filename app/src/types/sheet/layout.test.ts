import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { DrawingBuilder, frameOf, pageToSvg, type Drawing, type Prim } from '../../sdk/drawing';
import { writePdf } from '../../sdk/drawing/pdf';
import sheet from './index';
import { occupied, usableArea, viewSize } from './layout';
import { arrangeViews, findSlot, fitPaper, placeOn } from './arrange';
import { SHEETS, SheetSetSchema, watermarkOf, type SheetOutput, type SheetSetPart } from './model';
import { normalizeDrawing, planSheets, sourcesOf } from './pages';
import { renderAll } from './render';

const comp = (part: SheetSetPart) => ({ component: { id: 'sheets', workspace: 'demo', connectors: [] } as never, parts: { [SHEETS]: part as never } });
const ctx = { at: '2026-12-01T10:00:00Z', author: 'owner' };
const run = (part: SheetSetPart, type: string, payload: unknown): SheetSetPart => SheetSetSchema.parse(applyCommand(sheet, comp(part), type, payload as never, ctx)[SHEETS]);

/** Synthetic 12 × 9 m floor plan drawing like the plan's 'Rzut – rysunek': hatched walls, room tags, a dimension chain. */
function planDrawing(): Drawing {
  const b = new DrawingBuilder('fp');
  b.rect('walls', 0, 0, 12000, 240, { pen: 'cut', hatch: 'masonry' });
  b.rect('walls', 0, 8760, 12000, 9000, { pen: 'cut', hatch: 'masonry' });
  b.rect('walls', 0, 0, 240, 9000, { pen: 'cut', hatch: 'masonry' });
  b.rect('walls', 11760, 0, 12000, 9000, { pen: 'cut', hatch: 'masonry' });
  b.text('tags', [3000, 3000], 'R01 Salon 32,4 m²', { size: 3, bold: true });
  b.dim('dims', [0, 9000], [12000, 9000], -10);
  const d = b.drawing({ title: 'Rzut parteru', status: 'project' });
  // kinds a richer producer might add: a chain and a tag (drawn generically)
  return { ...d, items: [...d.items, { id: 'ch1', layer: 'dims', kind: 'dimChain' as never, points: [[0, -800], [4000, -800], [12000, -800]], texts: ['400', '800'] } as never, { id: 'tg1', layer: 'tags', kind: 'tag' as never, points: [[8000, 4000]], text: 'R02 Kuchnia 12,1 m²' } as never] };
}

describe('placing drawings on sheets', () => {
  it('a new sheet is placed on the current sheet; when full the view goes to a new sheet in one step', () => {
    let part = run(SheetSetSchema.parse({ title: 'T' }), 'sheet.addSheet', {});
    const d = planDrawing();
    const p1 = placeOn(part, part.sheets[0], d, 100);
    expect(p1.sheet).toBe('A01'); expect(p1.scale).toBe(100);
    part = run(part, 'sheet.placeView', { ...p1, connector: 'c-plan' });
    const p2 = placeOn(part, part.sheets[0], d, 100);
    expect(p2.sheet).toBe('A01');                        // 1:100 plan ≈ 132 × 102 mm: two fit side by side on A3
    part = run(part, 'sheet.placeView', { ...p2, connector: 'c-plan2' });
    const r = part.sheets[0].viewports.map(occupied);
    expect(r[0].x1 <= r[1].x0 || r[1].x1 <= r[0].x0 || r[0].y1 <= r[1].y0).toBe(true);
    // 1:50 ≈ 252 × 192 mm: no room left on A3 – round 8: the sheet on screen grows to A2 and keeps both views
    const p3 = placeOn(part, part.sheets[0], d, 50, { canGrow: true });
    expect(placeOn(part, part.sheets[0], d, 50).newSheet).toBe('A02');   // not the sheet on screen: never grown
    expect(p3.sheet).toBe('A01'); expect(p3.resize).toBe('A2'); expect(p3.scale).toBe(50);
    part = run(part, 'sheet.updateSheet', { id: 'A01', size: 'A2' });
    part = run(part, 'sheet.placeView', { sheet: 'A01', connector: 'c-plan3', x: p3.x, y: p3.y, w: p3.w, h: p3.h, scale: p3.scale });
    const r3 = part.sheets[0].viewports.map(occupied);
    expect(r3.slice(0, 2).every(o => o.x1 <= r3[2].x0 || r3[2].x1 <= o.x0 || o.y1 <= r3[2].y0 || r3[2].y1 <= o.y0)).toBe(true);
    // the largest paper full: the drawing goes to a new sheet of its own
    const p4 = placeOn(part, part.sheets[0], d, 20, { canGrow: true });
    expect(p4.sheet).toBeUndefined(); expect(p4.newSheet).toBe('A02');
  });

  it('an empty sheet on screen takes a drawing too large for it at the next scale that fits (round 7)', () => {
    const part = run(SheetSetSchema.parse({ title: 'T', size: 'A4' }), 'sheet.addSheet', {});
    const p = placeOn(part, part.sheets[0], planDrawing(), 20);
    expect(p.sheet).toBe('A01'); expect(p.newSheet).toBeUndefined();
    expect(p.scale).toBeGreaterThan(20);
  });

  it('a drawing too large for the preferred scale gets the largest scale that fits', () => {
    const part = SheetSetSchema.parse({ title: 'T', size: 'A4' });
    const p = placeOn(part, undefined, planDrawing(), 20);
    expect(p.scale).toBeGreaterThan(20);
    const a = usableArea('A4', 'landscape');
    expect(p.w).toBeLessThanOrEqual(a.x1 - a.x0);
  });

  it('findSlot keeps clear of taken rectangles and returns null when full', () => {
    const a = { x0: 0, y0: 0, x1: 100, y1: 100 };
    expect(findSlot([], a, 50, 40)).toEqual({ x: 25, y: 20 });
    expect(findSlot([{ x0: 0, y0: 0, x1: 100, y1: 100 }], a, 50, 40)).toBeNull();
  });

  it('Rozmieść automatycznie: one drawing per sheet, or a grid over as few sheets as needed', () => {
    let part = SheetSetSchema.parse({ title: 'T', sheets: [{ id: 'A01', title: 'Arkusz A01', viewports: [
      { id: 'V01', connector: 'c1', x: 100, y: 100, w: 140, h: 110, scale: 100 }, { id: 'V02', connector: 'c2', x: 120, y: 110, w: 140, h: 110, scale: 100 }, { id: 'V03', connector: 'c3', x: 140, y: 120, w: 140, h: 110, scale: 100 }] }] });
    const d = planDrawing(), drawings = new Map([['c1', d], ['c2', d], ['c3', d]]);
    const items = ['c1', 'c2', 'c3'].map(c => ({ connector: c, scale: 100, title: `Rzut ${c}` }));
    const per = arrangeViews(part, items, drawings, 'perSheet', 100);
    expect(per.sheets.map(s => [s.id, s.viewports.length, s.title])).toEqual([['A01', 1, 'Rzut c1'], ['A02', 1, 'Rzut c2'], ['A03', 1, 'Rzut c3']]);
    const grid = arrangeViews(part, items, drawings, 'grid', 100);
    expect(grid.sheets.map(s => s.viewports.length)).toEqual([2, 1]);    // two 1:100 plans per A3, piles undone
    part = run(part, 'sheet.arrange', grid);
    expect(part.sheets.length).toBe(2);
    const rs = part.sheets[0].viewports.map(occupied);
    expect(rs[0].x1 <= rs[1].x0 || rs[1].x1 <= rs[0].x0 || rs[0].y1 <= rs[1].y0 || rs[1].y1 <= rs[0].y0).toBe(true);
  });
});

describe('stage, title block and the measured-vs-assumed watermark', () => {
  const assumed = [{ urn: 'w#W1', label: 'W1: ściana', status: 'assumed' }];
  it('design stages never stamp; survey with assumed values does; preliminary always does', () => {
    expect(watermarkOf({ stage: undefined, preliminary: false }, assumed)).toMatchObject({ required: false, stamp: false });
    expect(watermarkOf({ stage: 'construction', preliminary: false }, assumed).stamp).toBe(false);
    expect(watermarkOf({ stage: 'survey', preliminary: false }, assumed)).toMatchObject({ required: true, stamp: true, assumed: true });
    expect(watermarkOf({ stage: 'survey', preliminary: false }, []).stamp).toBe(false);
    expect(watermarkOf({ stage: 'concept', preliminary: true }, []).stamp).toBe(true);
  });

  it('a new design set with assumed walls: output has no watermark; Inwentaryzacja turns it on', () => {
    const d = { ...planDrawing(), status: 'assumed' as const, assumed };
    const inputs = { view: [{ connectorId: 'c-plan', payload: d }] };
    let part = SheetSetSchema.parse({ title: 'Projekt', sheets: [{ id: 'A01', title: 'Rzut parteru', viewports: [{ id: 'V01', connector: 'c-plan', x: 200, y: 120, w: 140, h: 110, scale: 100 }] }] });
    expect((computeOutput(sheet, comp(part), 'pdf', inputs) as SheetOutput).watermark).toBe(false);
    part = run(part, 'sheet.setProps', { stage: 'survey' });
    const out = computeOutput(sheet, comp(part), 'pdf', inputs) as SheetOutput;
    expect(out.stage).toBe('survey'); expect(out.watermark).toBe(true);
  });

  it('title block: project, stage, sheet title, scales, date, sheet number A-01, author; plan primitives on the page and in the PDF', () => {
    const part = SheetSetSchema.parse({ title: 'Projekt', project: 'Dom jednorodzinny', author: 'arch. J. Kowalska', stage: 'permit', sheets: [{ id: 'A01', title: 'Rzut parteru', viewports: [
      { id: 'V01', connector: 'c-plan', x: 110, y: 100, w: 140, h: 110, scale: 100 }, { id: 'V02', connector: 'c-plan', x: 300, y: 100, w: 140, h: 110, scale: 50, crop: [0, 0, 6000, 4500] }] }] });
    const s = sourcesOf({ view: [{ connectorId: 'c-plan', payload: planDrawing() }] });
    const pages = renderAll(part, s, { locale: 'pl', project: 'ws', revision: 'robocza', date: '2026-12-01', provisional: false });
    const svg = pageToSvg(pages[0]);
    for (const x of ['Dom jednorodzinny', 'PROJEKT BUDOWLANY', 'Rzut parteru', '1:50, 1:100', '2026-12-01', 'A-01', 'arch. J. Kowalska', 'Etap', 'R01 Salon', 'R02 Kuchnia', '800']) expect(svg, x).toContain(x);
    expect(svg).not.toContain('ZAWIERA WARTOŚCI');
    // hatched walls are drawn (many thin hatch strokes inside the viewport clip)
    const clip = pages[0].prims.find(p => p.t === 'clip') as Extract<Prim, { t: 'clip' }>;
    expect(clip.prims.filter(p => p.t === 'path' && p.stroke && p.stroke.width < 0.15).length).toBeGreaterThanOrEqual(4);
    expect(writePdf(pages).length).toBeGreaterThan(5000);
    expect(planSheets(part, s)[0].title).toBe('Rzut parteru');
    // preliminary stamp without assumed values says just WSTĘPNY
    const prov = pageToSvg(renderAll(part, s, { locale: 'pl', project: 'ws', revision: 'A', date: '2026-12-01', provisional: true })[0]);
    expect(prov).toContain('WSTĘPNY'); expect(prov).not.toContain('ZAWIERA WARTOŚCI');
  });

  it('unknown item kinds are drawn generically; known payloads pass through untouched', () => {
    const d = planDrawing();
    const n = normalizeDrawing(d);
    expect(n.items.filter(i => i.id.startsWith('ch1~')).map(i => [i.kind, i.text])).toEqual([['dimension', '400'], ['dimension', '800']]);
    expect(n.items.find(i => i.id.startsWith('tg1~'))).toMatchObject({ kind: 'text', text: 'R02 Kuchnia 12,1 m²' });
    const plain = { ...d, items: d.items.slice(0, 3) };
    expect(normalizeDrawing(plain)).toBe(plain);
    expect(viewSize(n, 100).w).toBeGreaterThan(120);
  });
});

describe('sections and elevations on sheets (acceptance test B5)', () => {
  /** A section-like drawing: geometry 0…8000 × −1300…5300, level-mark labels left of it (anchor end), a title above,
   *  a dimension row below with a paper offset, and its own caption 'skala 1:100'. */
  function sectionLike(): Drawing {
    const b = new DrawingBuilder('sx');
    b.rect('cut', 0, -1300, 8000, 5300, { pen: 'cut' });
    b.text('levels', [-900, 5300], '   +5,30  kalenica   ', { size: 2.5, anchor: 'end', baseline: 'bottom' });
    b.text('levels', [-900, -1300], '   −1,30  spód ławy   ', { size: 2.5, anchor: 'end', baseline: 'bottom' });
    b.text('title', [4000, 6650], 'PRZEKRÓJ A-A', { size: 5, bold: true, baseline: 'bottom' });
    b.text('scale', [4000, 6580], 'skala 1:100', { size: 2.5, baseline: 'top' });
    b.dim('dims', [0, -1700], [8000, -1700], -13, 'cm');
    return b.drawing({ title: 'Przekrój A-A', yUp: true, scale: 100 });
  }
  const strs = (prims: Prim[]): { str: string; x: number; y: number }[] => prims.flatMap(p => (p.t === 'clip' ? strs(p.prims) : p.t === 'text' ? [p] : []));
  it('auto-layout sizes the viewport to the full extents; nothing is clipped; captions show the viewport scale', async () => {
    const { composeView, primsBounds } = await import('../../sdk/drawing');
    const d = sectionLike(), views = new Map([['c-sec', d], ['c-el', d]]);
    const base = SheetSetSchema.parse({ title: 'Zestaw', size: 'A3', orientation: 'landscape', template: 'permit' });
    const plan = arrangeViews(base, [{ connector: 'c-sec', scale: 50 }, { connector: 'c-el', scale: 150 }], views, 'grid', 100);
    const part = SheetSetSchema.parse({ ...base, sheets: plan.sheets.map(sh => ({ ...sh, title: sh.title ?? 'Arkusz', viewports: sh.viewports.map((v, i) => ({ ...v, id: `V${i + 1}` })), tables: [] })) });
    for (const sh of part.sheets) for (const v of sh.viewports) {
      // every primitive of the drawing composed in its viewport lies inside the viewport rectangle
      const pb = primsBounds(composeView(d, { x: v.x - v.w / 2, y: v.y - v.h / 2, w: v.w, h: v.h, scale: v.scale, clip: false }, { hatches: false }));
      expect(pb[0]).toBeGreaterThanOrEqual(v.x - v.w / 2); expect(pb[2]).toBeLessThanOrEqual(v.x + v.w / 2);
      expect(pb[1]).toBeGreaterThanOrEqual(v.y - v.h / 2); expect(pb[3]).toBeLessThanOrEqual(v.y + v.h / 2);
    }
    const pages = renderAll(part, sourcesOf({ view: [{ connectorId: 'c-sec', payload: d }, { connectorId: 'c-el', payload: d }] } as never), { locale: 'pl', project: 'ws', revision: 'A', date: '2026-12-01', provisional: false });
    const all = pages.flatMap(p => strs(p.prims).map(t => t.str));
    // a non-standard scale (1:150) is never kept by the automatic layout (finding D2/M2): it becomes 1:100
    expect(part.sheets.flatMap(s => s.viewports.map(v => v.scale)).sort((x, y) => x - y)).toEqual([50, 100]);
    expect(all).toContain('skala 1:50');
    expect(all).toContain('skala 1:100');
    expect(all).not.toContain('skala 1:150');
    // the title block lists the real viewport scales
    expect(all.some(t => /^1:50(, 1:100)?$/.test(t))).toBe(true);
  });
  it('one title per drawing: no extra label under a drawing with its own title; one scale → the title block states it', () => {
    const d = sectionLike();
    const part = SheetSetSchema.parse({ title: 'Z', size: 'A3', orientation: 'landscape', template: 'permit', sheets: [{ id: 'A01', title: 'Section A-A', viewports: [{ id: 'V1', connector: 'c', x: 200, y: 130, ...viewSize(d, 100), scale: 100 }] }] });
    const page = renderAll(part, sourcesOf({ view: [{ connectorId: 'c', payload: d }] } as never), { locale: 'en', project: 'ws', revision: 'A', date: '2026-12-01', provisional: false })[0];
    const all = strs(page.prims).map(t => t.str);
    expect(all.filter(t => /PRZEKRÓJ A-A/.test(t))).toHaveLength(1);           // the drawing's own title, once
    expect(all.some(t => /^skala/.test(t))).toBe(false);                       // the baked (Polish) caption goes …
    expect(all.filter(t => /^scale 1:/.test(t))).toHaveLength(0);              // … and one scale on the sheet: only the title block states it (D2)
    expect(all.some(t => /Przekrój A-A\s+1:100/.test(t))).toBe(false);         // no view label under it
    expect(all).toContain('1:100');
  });
  it('review #1: a section at 1:100 and elevations at 1:200 on one sheet each print their TRUE scale (English), never the baked one', () => {
    const sec = sectionLike();
    const el: Drawing = { ...sectionLike(), title: 'Elewacje', items: sectionLike().items.map(i => (i.layer === 'title' ? { ...i, text: 'ELEWACJA PÓŁNOCNA' } : i)) };
    const part = SheetSetSchema.parse({ title: 'Z', size: 'A2', orientation: 'landscape', template: 'permit', sheets: [{ id: 'A01', title: 'Mixed', viewports: [
      { id: 'V1', connector: 's', x: 150, y: 130, ...viewSize(sec, 100), scale: 100 },
      { id: 'V2', connector: 'e', x: 420, y: 130, ...viewSize(el, 200), scale: 200 },
    ] }] });
    const page = renderAll(part, sourcesOf({ view: [{ connectorId: 's', payload: sec }, { connectorId: 'e', payload: el }] } as never), { locale: 'en', project: 'ws', revision: 'A', date: '2026-12-01', provisional: false })[0];
    const t = strs(page.prims);
    const below = (title: string) => { const a = t.find(x => x.str === title)!; return t.filter(x => /^scale 1:\d+$/.test(x.str)).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0]; };
    expect(below('PRZEKRÓJ A-A').str).toBe('scale 1:100');
    expect(below('ELEWACJA PÓŁNOCNA').str).toBe('scale 1:200');
    expect(below('ELEWACJA PÓŁNOCNA').y).toBeGreaterThan(t.find(x => x.str === 'ELEWACJA PÓŁNOCNA')!.y);   // under the title
    expect(t.some(x => /^skala/.test(x.str))).toBe(false);
  });
  it('elevations of a permit set stay at 1:100: a larger sheet before a smaller scale, never 1:150', () => {
    // four elevations side by side: about 46 × 9 m of drawing – does not fit A3 at 1:100, fits A2
    const b = new DrawingBuilder('el');
    b.rect('walls', 0, 0, 46000, 9000, { pen: 'cut' });
    const wide = b.drawing({ title: 'Elewacje', yUp: true, scale: 100 });
    const base = SheetSetSchema.parse({ title: 'Z', size: 'A3', orientation: 'landscape', template: 'permit' });
    expect(fitPaper(wide, 'A3', 'landscape', 100)).toEqual({ size: 'A2', scale: 100 });
    const pl = placeOn(base, undefined, wide, 100);
    expect(pl).toMatchObject({ newSheet: 'A01', size: 'A2', scale: 100 });
    const plan = arrangeViews(base, [{ connector: 'c-el' }], new Map([['c-el', wide]]), 'perSheet', 100);
    expect(plan.sheets[0]).toMatchObject({ size: 'A2' });
    expect(plan.sheets[0].viewports[0].scale).toBe(100);
    // too big even for A2 at 1:100 → the next STANDARD scale on the set's paper (1:200), not 1:150
    const huge = { ...wide, items: [{ ...wide.items[0], points: [[0, 0], [60000, 0], [60000, 9000], [0, 9000]] as [number, number][] }] };
    expect(fitPaper(huge as Drawing, 'A3', 'landscape', 100)).toEqual({ size: 'A3', scale: 200 });
  });
  it('a viewport stored too small (placed before the drawing grew annotations) is drawn at the full extents', async () => {
    const { viewportFrame } = await import('./layout');
    const d = sectionLike(), need = viewSize(d, 100);
    expect(viewportFrame({ w: 60, h: 50, scale: 100, crop: null }, d)).toEqual(need);
    expect(viewportFrame({ w: 60, h: 50, scale: 100, crop: [0, 0, 1000, 1000] }, d)).toEqual({ w: 60, h: 50 });   // a crop is the user's choice
    const part = SheetSetSchema.parse({ title: 'Z', size: 'A3', orientation: 'landscape', sheets: [{ id: 'A01', title: 'A', viewports: [{ id: 'V1', connector: 'c', x: 150, y: 120, w: 60, h: 50, scale: 100 }] }] });
    const page = renderAll(part, sourcesOf({ view: [{ connectorId: 'c', payload: d }] } as never), { locale: 'pl', project: 'ws', revision: 'A', date: '2026-12-01', provisional: false })[0];
    const clip = page.prims.find(p => p.t === 'clip') as { rect: number[] };
    expect(clip.rect[2]).toBe(need.w); expect(clip.rect[3]).toBe(need.h);
  });
});

describe('printed schedules (acceptance-5 D)', () => {
  const strs = (prims: Prim[]): string[] => prims.flatMap(p => (p.t === 'clip' ? strs(p.prims) : p.t === 'text' ? [p.str] : []));
  it('never truncate, keep group headings and subtotals, no row fills, symbols instead of words', () => {
    const t = {
      title: 'Room schedule',
      columns: [{ id: 'room', label: 'Room', type: 'string' }, { id: 'name', label: 'Name', type: 'string' }, { id: 'class', label: 'Area class (PN-ISO 9836 – verify)', type: 'string' },
        { id: 'area', label: 'Area', type: 'number', unit: 'm²', digits: 2 }, { id: 'symbol', label: 'Symbol', type: 'string' }],
      rows: [{ id: 'a', cells: { room: '1', name: 'Living room with kitchenette', class: 'Usable (main)', area: 32.65, symbol: 'door' }, status: 'assumed' as const },
        { id: 'b', cells: { room: '2', name: 'Vestibule', class: 'Circulation', area: 7.76, symbol: 'window' } }],
      groups: [{ key: 'Usable', label: 'Usable', depth: 0, rows: ['a'], totals: { area: 32.65 } }, { key: 'Circulation', label: 'Circulation', depth: 0, rows: ['b'], totals: { area: 7.76 } }],
      totals: { area: 40.41 },
    };
    const part = SheetSetSchema.parse({ title: 'Z', size: 'A3', orientation: 'landscape', template: 'permit', sheets: [{ id: 'A01', title: 'Schedules', tables: [{ id: 'T1', connector: 't', x: 20, y: 20, w: 120 }] }] });
    const page = renderAll(part, sourcesOf({ table: [{ connectorId: 't', payload: t }] } as never), { locale: 'en', project: 'ws', revision: 'A', date: '2026-12-01', provisional: false })[0];
    const all = strs(page.prims);
    expect(all.some(s => s.includes('…'))).toBe(false);
    expect(all.join(' ')).toContain('Living room with');
    expect(all).toEqual(expect.arrayContaining(['Usable', 'Circulation', 'Subtotal Usable', '32,65', 'Total', '40,41']));
    expect(all).not.toContain('door'); expect(all).not.toContain('window');
    expect(all.some(s => /\* assumed values/.test(s))).toBe(true);
    const fills = (prims: Prim[]): string[] => prims.flatMap(p => (p.t === 'clip' ? fills(p.prims) : p.t === 'path' && p.fill ? [p.fill] : []));
    expect(fills(page.prims).filter(f => f === '#FBE3E0' || f === '#F4F4F4')).toHaveLength(0);
  });
});

describe('printed schedules across pages (acceptance-5 review #1)', () => {
  const strs = (prims: Prim[]): { str: string; y: number }[] => prims.flatMap(p => (p.t === 'clip' ? strs(p.prims) : p.t === 'text' ? [{ str: p.str, y: p.y }] : []));
  it('a grouped room schedule with totals spanning pages prints every row, every subtotal and the Total, nothing past the title block', () => {
    const n = 70;
    const rows = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, cells: { room: String(i + 1), name: i % 7 === 0 ? 'Living room with a long name that has to wrap in the column' : `Room ${i + 1}`, area: 10 + i } }));
    const t = {
      title: 'Room schedule', columns: [{ id: 'room', label: 'Room', type: 'string' }, { id: 'name', label: 'Name', type: 'string' }, { id: 'area', label: 'Area', type: 'number', unit: 'm²', digits: 2 }],
      rows,
      groups: [{ key: 'A', label: 'Usable', depth: 0, rows: rows.slice(0, 40).map(r => r.id), totals: { area: 1 } }, { key: 'B', label: 'Circulation', depth: 0, rows: rows.slice(40).map(r => r.id), totals: { area: 2 } }],
      totals: { area: 3 },
    };
    const part = SheetSetSchema.parse({ title: 'Z', size: 'A4', orientation: 'portrait', template: 'permit', sheets: [{ id: 'A01', title: 'Schedules', tables: [{ id: 'T1', connector: 't', x: 15, y: 120, w: 120 }] }] });
    const pages = renderAll(part, sourcesOf({ table: [{ connectorId: 't', payload: t }] } as never), { locale: 'en', project: 'ws', revision: 'A', date: '2026-12-01', provisional: false });
    expect(pages.length).toBeGreaterThan(2);
    const all = pages.flatMap(p => strs(p.prims).map(x => x.str));
    for (let i = 1; i <= n; i++) expect(all, `row ${i}`).toContain(String(i));
    expect(all).toEqual(expect.arrayContaining(['Usable', 'Subtotal Usable', 'Circulation', 'Subtotal Circulation', 'Total']));
    // nothing below the top of the title block (frame titleTop) on any page
    for (const p of pages) {
      const top = frameOf(p.w, p.h).titleTop;
      const rowsBelow = strs(p.prims).filter(x => /^\d+$/.test(x.str) && x.y + 1.5 > top);
      expect(rowsBelow, p.id).toEqual([]);
    }
  });
});
