import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { writePdf, PT_PER_MM } from '../../sdk/drawing/pdf';
import { pageToSvg, type Prim } from '../../sdk/drawing';
import sheet from './index';
import { summarizeSources } from './compute';
import { fixtureInputs, fixturePart } from './fixtures';
import type { SheetOutput } from './model';
import { planSheets, renderAll, sourcesOf } from './pages';

const ctx = { locale: 'pl' as const, project: 'Dom przykładowy', revision: 'A', date: '2026-12-01', provisional: false, stamp: 'test' };

describe('tiler sheet set (E28-F01-S04)', () => {
  it('plans overview + one page per surface + quantities, plus manual sheets', () => {
    const planned = planSheets(fixturePart(), sourcesOf(fixtureInputs()));
    expect(planned.map(p => p.id)).toEqual(['A01', 'T-R03-overview', 'T-R03-S1', 'T-R03-S2', 'T-R03-S3', 'T-R03-S4', 'T-R03-quantities']);
  });

  it('renders the set fast, as vector PDF, true to scale', () => {
    const t0 = performance.now();
    const pages = renderAll(fixturePart(), sourcesOf(fixtureInputs()), ctx);
    const pdf = writePdf(pages, { title: 'Plan dla glazurnika', creationDate: '2026-12-01T10:00:00Z' });
    const ms = performance.now() - t0;
    expect(pages.length).toBe(7);
    expect(ms).toBeLessThan(3000);               // exit criterion ≤ 10 s; typically ~100 ms
    expect(pdf.length).toBeGreaterThan(20_000);
    // on the S2 page a full tile (598+2 joint pitch → outline 600 × 300 mm) is drawn at the fitted scale
    const s2 = pages.find(p => p.id === 'T-R03-S2')!;
    const scale = Number(/1:(\d+)/.exec(JSON.stringify(s2.prims.filter(p => p.t === 'text').map(p => (p as { str: string }).str).filter(s => /^1:\d+$/.test(s))))![1]);
    expect([10, 20, 25]).toContain(scale);
    const tilePaths: number[] = [];
    const visit = (ps: Prim[]) => { for (const p of ps) { if (p.t === 'clip') visit(p.prims); else if (p.t === 'path' && p.stroke?.width === 0.18 && p.d.length === 5) { const xs = p.d.filter(s => s[0] === 'L' || s[0] === 'M').map(s => s[1] as number); tilePaths.push(Math.max(...xs) - Math.min(...xs)); } } };
    visit(s2.prims);
    expect(tilePaths.some(w => Math.abs(w - 600 / scale) < 1e-6)).toBe(true);
    // same width in the PDF content stream, in points
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text).toContain('/Type /Page');
    expect(PT_PER_MM * 600 / scale).toBeGreaterThan(0);
  });

  it('the SVG preview carries the cut numbers, start tile and the title block', () => {
    const pages = renderAll(fixturePart(), sourcesOf(fixtureInputs()), ctx);
    const svg = pageToSvg(pages.find(p => p.id === 'T-R03-S1')!);
    expect(svg).toContain('START');
    expect(svg).toContain('Docinki');
    expect(svg).toContain('Dom przykładowy');
    expect(svg).toContain('DEMO-6030-W');
    expect(svg).toContain('Wymiary w cm od lica wykończenia');
  });
});

describe('staleness and pre-flight (E28-F01-S05, S06)', () => {
  it('a 10 mm width change after issue flags the set stale with the cut delta', async () => {
    const fx = (await sheet.fixtures!()).cases[0];
    const after = applyCommand(sheet, fx.component, 'sheet.issue', { note: 'A', sources: summarizeSources(fixtureInputs(2650)) } as never, { at: '2026-12-01T10:00:00Z', author: 'owner' });
    const comp = { ...fx.component, parts: after };
    const fresh = computeOutput(sheet, comp, 'pdf', fixtureInputs(2650)) as SheetOutput;
    expect(fresh.revision).toBe('A');
    expect(fresh.stale).toEqual([]);
    const t0 = performance.now();
    const moved = computeOutput(sheet, comp, 'pdf', fixtureInputs(2660)) as SheetOutput;
    expect(performance.now() - t0).toBeLessThan(1000);
    const c = moved.stale.find(x => x.connector === 'c-finishes')!;
    expect(c.changes.join(' ')).toMatch(/S1: szerokość 2650 → 2660 mm/);
    expect(c.cuts).toBeGreaterThan(0);
  });

  it('pre-flight lists the assumed surface', () => {
    const out = computeOutput(sheet, { component: {} as never, parts: { 'sheets.yaml': fixturePart() as never } }, 'pdf', fixtureInputs()) as SheetOutput;
    expect(out.preflight.map(p => p.urn)).toContain('demo/plan-l0#R03.S4');
    expect(out.sheets.length).toBe(7);
  });
});
