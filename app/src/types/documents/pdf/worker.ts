/// <reference lib="webworker" />
// Documents pdf.js worker (D-12, E12-F01-S03): page inventory of uploaded PDFs and page previews rendered into an
// OffscreenCanvas – untrusted PDF bytes are parsed off the UI thread, with CSP-safe options.
import * as pdfjs from 'pdfjs-dist';
import * as pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { SAFE_DOC_OPTIONS, inventory } from './core';
import type { DocReq, DocRes } from './protocol';
import { PDF_DATA_OPTIONS } from '../../../sdk/pdfData';

(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfWorker;
const isPdf = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, Math.min(1024, b.length))).includes('%PDF-');

class Canvases {
  create(w: number, h: number) { const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h))); return { canvas, context: canvas.getContext('2d') }; }
  reset(c: { canvas: OffscreenCanvas }, w: number, h: number) { c.canvas.width = Math.ceil(w); c.canvas.height = Math.ceil(h); }
  destroy(c: { canvas: OffscreenCanvas | null; context: unknown }) { if (c.canvas) { c.canvas.width = 0; c.canvas.height = 0; } c.canvas = null; c.context = null; }
}
class NoFilters { addFilter() { return 'none'; } addHCMFilter() { return 'none'; } addAlphaFilter() { return 'none'; } addLuminosityFilter() { return 'none'; } addHighlightHCMFilter() { return 'none'; } destroy() {} }

const open = (data: Uint8Array) => {
  if (!isPdf(data)) throw new Error('Plik nie jest PDF / not a PDF');
  return pdfjs.getDocument({ data, ...SAFE_DOC_OPTIONS, ...PDF_DATA_OPTIONS, isOffscreenCanvasSupported: true, CanvasFactory: Canvases, FilterFactory: NoFilters } as never).promise;
};
const docs = new Map<string, Promise<pdfjs.PDFDocumentProxy>>();
const post = (m: DocRes) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = async (e: MessageEvent<DocReq>) => {
  const m = e.data;
  try {
    if (m.type === 'inventory') {
      const doc = await open(new Uint8Array(m.bytes));
      const pages = await inventory(pdfjs, doc);
      await doc.destroy();
      post({ id: m.id, ok: true, pages, count: pages.length });
    } else {
      let p = docs.get(m.key);
      if (!p) {
        p = fetch(m.url).then(async r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return open(new Uint8Array(await r.arrayBuffer())); });
        docs.set(m.key, p); p.catch(() => docs.delete(m.key));
        while (docs.size > 4) { const k = docs.keys().next().value as string; const old = docs.get(k); docs.delete(k); void old?.then(d => d.destroy()); }
      }
      const doc = await p, page = await doc.getPage(Math.min(Math.max(1, m.page), doc.numPages));
      const vp1 = page.getViewport({ scale: 1 }), scale = Math.min(4, m.width / vp1.width), vp = page.getViewport({ scale });
      const canvas = new OffscreenCanvas(Math.ceil(vp.width), Math.ceil(vp.height)), ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport: vp, annotationMode: 0 }).promise;
      post({ id: m.id, ok: true, blob: await canvas.convertToBlob({ type: 'image/png' }), count: doc.numPages });
    }
  } catch (err) { post({ id: m.id, ok: false, error: (err as Error).message ?? String(err) }); }
};
