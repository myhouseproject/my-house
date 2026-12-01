import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { runConformance, formatReport } from '../../sdk/conformance';
import { runFuzz, formatFuzzReport } from '../../sdk/fuzz';
import { ScaledUnderlayV1_1, contracts } from '../../contracts';
import underlay from './index';
import { cleanSegments, decodeSegments, encodeSegments, segmentsToMm } from './vectors';
import { SAFE_DOC_OPTIONS, pageVectors } from './render/pdf-core';

function makePdf(content: string): Uint8Array {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.3 841.9] /Contents 4 0 R /Resources << >> >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let out = '%PDF-1.7\n'; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

describe('PDF vector snap layer (E14-F01-S07)', () => {
  it('encodes segments compactly and losslessly at 0.01 pt', () => {
    const s = [0, 0, 100.25, 0, -5.5, 3.33, 7, 8];
    expect(decodeSegments(encodeSegments(s))).toEqual(s);
    expect(decodeSegments('')).toEqual([]);
  });
  it('cleans: drops short and duplicate segments, merges collinear overlaps, longest first', () => {
    const c = cleanSegments([0, 0, 100, 0, 100, 0, 0, 0, 50, 0, 150, 0, 0, 0, 0.2, 0, 10, 10, 20, 20, 300, 0, 400, 0]);
    expect(c.segments).toEqual([0, 0, 150, 0, 300, 0, 400, 0, 10, 10, 20, 20]);
    expect(c.truncated).toBe(false);
  });
  it('maps px → mm with the row-major transform and keeps only segments touching the crop', () => {
    const m = [10, 0, 1000, 0, 10, 2000, 0, 0, 1];
    expect(segmentsToMm([0, 0, 10, 0, 500, 500, 600, 500], m, [0, 0, 100, 100])).toEqual([1000, 2000, 1100, 2000]);
  });
  it('real pdf.js operator list → clean layer → command → ScaledUnderlay 1.1 vectors in mm', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: makePdf('0.5 w 100 700 m 400 700 l S 50 100 200 300 re S'), ...SAFE_DOC_OPTIONS, isOffscreenCanvasSupported: false, verbosity: 0 } as never).promise;
    const v = await pageVectors(pdfjs as never, await doc.getPage(1));
    const c = cleanSegments(v.segments);
    expect(c.segments.length / 4).toBe(5);                                   // 1 line + 4 rectangle sides
    const base = (await underlay.fixtures!()).cases[0];
    const parts = applyCommand(underlay, base.component, 'underlay.setVectors', { page: 'p1', vectors: { data: encodeSegments(c.segments), count: 5, truncated: false, minLength_pt: 1 } });
    const out = computeOutput(underlay, { ...base.component, parts }, 'underlay', base.inputs) as { vectors: { segments: number[]; count: number }; pages: { vectors?: unknown }[] };
    expect(ScaledUnderlayV1_1.schema.safeParse(out).success).toBe(true);
    expect(contracts.get('ScaledUnderlay', '1.0.0')!.schema.safeParse(out).success).toBe(true);
    expect(out.vectors.count).toBe(5);
    expect(out.pages[1].vectors).toBeUndefined();
    // the 300 pt line is 300 × mmPerPx long in mm
    const [x1, y1, x2, y2] = out.vectors.segments;
    expect(Math.hypot(x2 - x1, y2 - y1)).toBeCloseTo(300 * (9450 / 271.4), -1);
    // locked page still accepts vectors; images refuse them; null removes
    const img = (await underlay.fixtures!()).cases[1].component;
    expect(() => applyCommand(underlay, img, 'underlay.setVectors', { page: 'p1', vectors: { data: '', count: 0, truncated: false } })).toThrow(/PDF/);
    const off = applyCommand(underlay, { ...base.component, parts }, 'underlay.setVectors', { page: 'p1', vectors: null });
    expect((computeOutput(underlay, { ...base.component, parts: off }, 'underlay', base.inputs) as { vectors?: unknown }).vectors).toBeUndefined();
  });
  it('underlay passes the conformance kit and the shared 300-step fuzz', async () => {
    const r = await runConformance(underlay);
    expect(r.ok, formatReport(r)).toBe(true);
    const fx = (await underlay.fixtures!()).cases[0];
    const f = runFuzz(underlay, { fixture: { component: fx.component, inputs: fx.inputs }, steps: 300, seed: 9 });
    expect(f.ok, formatFuzzReport(f)).toBe(true);
  }, 60_000);
});
