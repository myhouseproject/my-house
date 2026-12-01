import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { DrawingBuilder, pageToSvg, type Drawing, type Prim } from '../../sdk/drawing';
import { writePdf } from '../../sdk/drawing/pdf';
import sheet from './index';
import { arrangeViews, findSlot, occupied, placeOn, usableArea, viewSize } from './layout';
import { SHEETS, SheetSetSchema, watermarkOf, type SheetOutput, type SheetSetPart } from './model';
import { normalizeDrawing, planSheets, renderAll, sourcesOf } from './pages';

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
    const p3 = placeOn(part, part.sheets[0], d, 50);     // 1:50 ≈ 252 × 192 mm: no room left
    expect(p3.sheet).toBeUndefined(); expect(p3.newSheet).toBe('A02');
    part = run(part, 'sheet.placeView', { newSheet: true, sheetTitle: 'Rzut 1:50', connector: 'c-plan3', x: p3.x, y: p3.y, w: p3.w, h: p3.h, scale: p3.scale });
    expect(part.sheets.map(s => [s.id, s.viewports.length])).toEqual([['A01', 2], ['A02', 1]]);
    expect(part.sheets[1].title).toBe('Rzut 1:50');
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
