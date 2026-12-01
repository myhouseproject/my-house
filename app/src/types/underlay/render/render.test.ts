// pdf.js in node (legacy build) on synthetic PDFs built here: vector endpoints for snapping, safe options, and a
// hostile PDF (JavaScript OpenAction, launch action) that must load as plain geometry without running anything.
import { describe, expect, it } from 'vitest';
import { SAFE_DOC_OPTIONS, pageVectors } from './pdf-core';
import { Lru, fitsWhole, levelFor, nearest, tileSize, tilesFor, TILE } from './tiles';

/** A minimal valid PDF (A4 portrait) with one content stream and optional extra catalog entries. */
export function makePdf(content: string, catalogExtra = '', extraObjects: string[] = []): Uint8Array {
  const objs = [
    `<< /Type /Catalog /Pages 2 0 R ${catalogExtra} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.3 841.9] /Contents 4 0 R /Resources << >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ...extraObjects,
  ];
  let out = '%PDF-1.7\n';
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const load = async (bytes: Uint8Array) => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes, ...SAFE_DOC_OPTIONS, isOffscreenCanvasSupported: false, verbosity: 0 } as never).promise;
  return { pdfjs, doc };
};

describe('pdf.js vectors for the loupe snap (E14-F01-S02)', () => {
  it('extracts line and rectangle endpoints in page px (pt, y down)', async () => {
    const { pdfjs, doc } = await load(makePdf('0.5 w 100 700 m 400 700 l S 50 100 200 300 re S q 2 0 0 2 0 0 cm 10 10 m 20 10 l S Q'));
    const v = await pageVectors(pdfjs as never, await doc.getPage(1));
    const pts = new Set<string>();
    for (let i = 0; i < v.endpoints.length; i += 2) pts.add(`${v.endpoints[i]},${v.endpoints[i + 1]}`);
    expect(pts.has('100,141.9')).toBe(true);       // (100, 700) → y = 841.9 − 700
    expect(pts.has('400,141.9')).toBe(true);
    expect(pts.has('50,741.9')).toBe(true);        // rectangle corner (50, 100)
    expect(pts.has('250,441.9')).toBe(true);       // (250, 400)
    expect(pts.has('40,821.9')).toBe(true);        // (20, 10) scaled by the 2× cm → (40, 20)
    expect(v.truncated).toBe(false);
    await doc.destroy();
  });

  it('a hostile PDF (JavaScript OpenAction, Launch) loads as plain geometry; nothing runs', async () => {
    (globalThis as { __pwned?: boolean }).__pwned = false;
    const js = '<< /Type /Action /S /JavaScript /JS (globalThis.__pwned = true; app.alert\\(1\\)) >>';
    const bytes = makePdf('100 100 m 200 100 l S', '/OpenAction 5 0 R /AA << /O 6 0 R >>', [js, '<< /Type /Action /S /Launch /F (calc.exe) >>']);
    const { pdfjs, doc } = await load(bytes);
    const v = await pageVectors(pdfjs as never, await doc.getPage(1));
    expect(v.endpoints.length).toBe(4);
    expect((globalThis as { __pwned?: boolean }).__pwned).toBe(false);
    expect(SAFE_DOC_OPTIONS).toMatchObject({ isEvalSupported: false, enableXfa: false, disableFontFace: true });
    await doc.destroy();
  });
});

describe('tiles and LRU (E14-F01-S01)', () => {
  it('picks the zoom level from screen px per page px and the device ratio', () => {
    expect(levelFor(1, 1)).toBe(0);
    expect(levelFor(1, 2)).toBe(1);
    expect(levelFor(3, 1)).toBe(2);
    expect(levelFor(0.2, 1)).toBe(-2);
    expect(levelFor(1000, 3)).toBe(5);
  });
  it('lists the tiles under a view and sizes edge tiles', () => {
    const a3: [number, number] = [1190.6, 841.9];
    expect(tilesFor(a3, 0, [0, 0, 1190.6, 841.9]).length).toBe(3 * 2);
    expect(tilesFor(a3, 2, [600, 400, 700, 420])).toEqual([{ tx: 4, ty: 3 }, { tx: 5, ty: 3 }]);
    expect(tileSize(a3, 0, 2, 1)).toEqual([1191 - 2 * TILE, 842 - TILE]);
    expect(fitsWhole(a3, 1)).toBe(true);
    expect(fitsWhole(a3, 3)).toBe(false);
  });
  it('LRU evicts the least recently used and reports evictions', () => {
    const gone: string[] = [];
    const l = new Lru<string, number>(2, (_v, k) => gone.push(k));
    l.set('a', 1); l.set('b', 2); l.get('a'); l.set('c', 3);
    expect(gone).toEqual(['b']);
    expect(l.has('a') && l.has('c')).toBe(true);
  });
  it('snaps to the nearest vector endpoint within the radius', () => {
    const ep = [100, 100, 200, 200];
    expect(nearest(ep, [103, 98], 5)).toEqual([100, 100]);
    expect(nearest(ep, [150, 150], 5)).toBeNull();
  });
});
