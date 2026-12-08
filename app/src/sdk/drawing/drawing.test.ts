import { describe, expect, it } from 'vitest';
import { DrawingBuilder } from './build';
import { composeView, dimensionPrims } from './compose';
import { fitScale } from './page';
import { hatchSegments } from './hatch';
import { normalizeText, textWidth } from './metrics';
import { PT_PER_MM, writePdf } from './pdf';
import { pageToSvg } from './svg';
import type { Page, Prim } from './types';
import { fmtLen, fmtLevel } from './units';

/** All path coordinates (pt) of a PDF content stream – used to measure true scale. */
function contentOps(pdf: Uint8Array): string {
  const s = new TextDecoder('latin1').decode(pdf);
  return [...s.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map(m => m[1]).filter(x => / [ml]\n/.test(x + '\n') || x.includes(' re ')).join('\n');
}

describe('units', () => {
  it('formats contractor centimetres with a decimal point (English, as the editors; Polish comma on request)', () => {
    expect(fmtLen(2400)).toBe('240');
    expect(fmtLen(375)).toBe('37.5');
    expect(fmtLen(375, 'cm', 'pl')).toBe('37,5');
    expect(fmtLen(2404.96)).toBe('240.5');
    expect(fmtLen(2400, 'mm')).toBe('2400');
    expect(fmtLen(2400, 'm')).toBe('2.40');
    expect(fmtLevel(1200)).toBe('+1.20');
    expect(fmtLevel(1200, 'pl')).toBe('+1,20');
    expect(fmtLevel(0)).toBe('±0.00');
  });
});

describe('metrics', () => {
  it('measures Polish text and keeps diacritics', () => {
    expect(normalizeText('Łazienka – ściana N1→N2 źdźbło')).toBe('Łazienka – ściana N1→N2 źdźbło');
    expect(normalizeText('漢')).toBe('?');
    expect(textWidth('WWW', 10)).toBeGreaterThan(textWidth('iii', 10));
  });
});

describe('hatch', () => {
  it('clips 45° lines to a square with a hole', () => {
    const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const hole: [number, number][] = [[4, 4], [6, 4], [6, 6], [4, 6]];
    const a = hatchSegments([sq], 45, 1);
    const b = hatchSegments([sq, hole], 45, 1);
    const total = (s: number[][]) => s.reduce((t, [x0, y0, x1, y1]) => t + Math.hypot(x1 - x0, y1 - y0), 0);
    expect(total(a)).toBeCloseTo(100, 0);           // area / spacing
    expect(total(a) - total(b)).toBeCloseTo(4, 0);   // hole area / spacing
    for (const [x0, y0, x1, y1] of a) for (const v of [x0, y0, x1, y1]) { expect(v).toBeGreaterThanOrEqual(-1e-6); expect(v).toBeLessThanOrEqual(10 + 1e-6); }
  });
});

describe('compose + writers', () => {
  const b = new DrawingBuilder();
  b.rect('walls', 0, 0, 3000, 250, { pen: 'cut', hatch: 'masonry' });
  b.dim('dims', [0, 0], [3000, 0], -10);
  b.text('notes', [1500, 600], 'Ściana zewnętrzna – źródło', { size: 3 });
  const d = b.drawing({ yUp: true, status: 'project' });
  const page: Page = { id: 'p1', w: 297, h: 210, prims: composeView(d, { x: 20, y: 20, w: 257, h: 170, scale: 50, center: [1500, 125] }) };

  it('places model mm at true scale on paper', () => {
    const clip = page.prims[0] as Extract<Prim, { t: 'clip' }>;
    const wall = clip.prims.find(p => p.t === 'path' && p.stroke?.width === 0.5) as Extract<Prim, { t: 'path' }>;
    const xs = wall.d.filter(s => s[0] !== 'Z').map(s => s[1] as number);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(3000 / 50, 6);
  });

  it('writes deterministic, true-to-scale vector PDF with an embedded font', () => {
    const pdf = writePdf([page], { title: 'Test – łazienka', creationDate: '2026-12-01T10:00:00Z' });
    const again = writePdf([page], { title: 'Test – łazienka', creationDate: '2026-12-01T10:00:00Z' });
    expect(Buffer.from(pdf).equals(Buffer.from(again))).toBe(true);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.7')).toBe(true);
    expect(text).toContain('/FontFile2');
    expect(text).toContain('/MediaBox [0 0 841.89 595.276]');   // A4 landscape in pt
    // the wall rectangle: 60 mm wide on paper → 170.079 pt
    const ops = contentOps(pdf);
    const xs = [...ops.matchAll(/^([\d.]+) ([\d.]+) [ml]$/gm)].map(m => Number(m[1]));
    const cx = 297 / 2 * PT_PER_MM;
    expect(xs.some(x => Math.abs(x - (cx - 30 * PT_PER_MM)) < 0.01)).toBe(true);
    expect(xs.some(x => Math.abs(x - (cx + 30 * PT_PER_MM)) < 0.01)).toBe(true);
  });

  it('PDF parses with pdf.js and the text extracts with Polish diacritics', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = writePdf([page], { title: 'x' });
    const doc = await pdfjs.getDocument({ data: pdf, useSystemFonts: false, isEvalSupported: false }).promise;
    expect(doc.numPages).toBe(1);
    const p = await doc.getPage(1);
    const vp = p.getViewport({ scale: 1 });
    expect(vp.width).toBeCloseTo(841.89, 1);
    const tc = await p.getTextContent();
    const all = tc.items.map(i => ('str' in i ? i.str : '')).join('');
    expect(all).toContain('Ściana zewnętrzna – źródło');
    expect(all).toContain('300');
  });

  it('SVG snapshot is stable', () => {
    const svg = pageToSvg(page);
    expect(svg).toContain('viewBox="0 0 297 210"');
    expect(svg.length).toBeGreaterThan(500);
    expect(svg).toMatchSnapshot();
  });

  it('dimension text reads from the bottom or the right', () => {
    const v = dimensionPrims([10, 100], [10, 50], 5, '50', { width: 0.18, color: '#000' });
    const t = v.find(p => p.t === 'text') as Extract<Prim, { t: 'text' }>;
    expect(t.rot).toBeCloseTo(90);
    const h = dimensionPrims([50, 10], [10, 10], 5, '40', { width: 0.18, color: '#000' });
    expect((h.find(p => p.t === 'text') as Extract<Prim, { t: 'text' }>).rot).toBeCloseTo(0);
  });

  it('fits a standard scale', () => {
    expect(fitScale(d, 257, 170)).toBe(20);
  });
});
