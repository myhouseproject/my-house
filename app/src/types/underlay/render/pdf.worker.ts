/// <reference lib="webworker" />
// Underlay render worker (E14-F01-S01, E37-F02-S02): pdf.js runs entirely here – parsing ("fake worker" in this
// thread) and rendering into OffscreenCanvas – so the UI thread never parses untrusted PDF bytes. Images are decoded
// here too (createImageBitmap). Answers: open → size, tile → PNG blob, vectors → endpoints for the loupe snap.
import * as pdfjs from 'pdfjs-dist';
import * as pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { NoFilterFactory, OffscreenCanvasFactory, SAFE_DOC_OPTIONS, pageVectors, renderRegion, type PDFDocumentProxy } from './pdf-core';
import { assertRenderable } from './sniff';
import { PDF_DATA_OPTIONS } from '../../../sdk/pdfData';
import { fitsWhole, scaleOf, tileSize, TILE } from './tiles';
import type { Req, Res } from './protocol';

(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfWorker;

const docs = new Map<string, Promise<{ kind: 'pdf'; doc: PDFDocumentProxy } | { kind: 'image'; bitmap: ImageBitmap }>>();
const wholes = new Map<string, OffscreenCanvas>();      // last rendered whole pages (tiny LRU)

async function open(key: string, url: string, kind: 'pdf' | 'image') {
  let p = docs.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      assertRenderable(buf, kind);
      if (kind === 'image') return { kind: 'image' as const, bitmap: await createImageBitmap(new Blob([buf])) };
      const doc = await pdfjs.getDocument({ data: buf, ...SAFE_DOC_OPTIONS, ...PDF_DATA_OPTIONS, CanvasFactory: OffscreenCanvasFactory, FilterFactory: NoFilterFactory } as never).promise;
      return { kind: 'pdf' as const, doc };
    })();
    docs.set(key, p);
    p.catch(() => docs.delete(key));
  }
  return p;
}

async function pageSize(key: string, page: number): Promise<[number, number]> {
  const d = await docs.get(key)!;
  if (d.kind === 'image') return [d.bitmap.width, d.bitmap.height];
  const vp = (await d.doc.getPage(page)).getViewport({ scale: 1 });
  return [vp.width, vp.height];
}

async function whole(key: string, page: number, z: number, size: [number, number]): Promise<OffscreenCanvas> {
  const id = `${key}#${page}@${z}`, hit = wholes.get(id);
  if (hit) return hit;
  const d = await docs.get(key)!, s = scaleOf(z), w = Math.ceil(size[0] * s), h = Math.ceil(size[1] * s);
  let c: OffscreenCanvas;
  if (d.kind === 'pdf') c = await renderRegion(await d.doc.getPage(page), s, 0, 0, w, h);
  else { c = new OffscreenCanvas(w, h); const ctx = c.getContext('2d')!; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(d.bitmap, 0, 0, w, h); }
  wholes.set(id, c);
  while (wholes.size > 3) wholes.delete(wholes.keys().next().value as string);
  return c;
}

async function tile(key: string, page: number, z: number, tx: number, ty: number): Promise<Blob> {
  const size = await pageSize(key, page), [w, h] = tileSize(size, z, tx, ty);
  let out: OffscreenCanvas;
  if (fitsWhole(size, z)) {
    const src = await whole(key, page, z, size);
    out = new OffscreenCanvas(w, h);
    out.getContext('2d')!.drawImage(src, tx * TILE, ty * TILE, w, h, 0, 0, w, h);
  } else {
    const d = await docs.get(key)!;
    if (d.kind === 'pdf') out = await renderRegion(await d.doc.getPage(page), scaleOf(z), tx * TILE, ty * TILE, w, h);
    else { out = new OffscreenCanvas(w, h); const s = scaleOf(z); out.getContext('2d')!.drawImage(d.bitmap, (tx * TILE) / s, (ty * TILE) / s, w / s, h / s, 0, 0, w, h); }
  }
  return out.convertToBlob({ type: 'image/png' });
}

const post = (m: Res, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<Req>) => {
  const m = e.data;
  try {
    if (m.type === 'open') { await open(m.key, m.url, m.kind); post({ id: m.id, ok: true, size: await pageSize(m.key, m.page), pages: await pageCount(m.key) }); }
    else if (m.type === 'tile') { await open(m.key, m.url, m.kind); post({ id: m.id, ok: true, blob: await tile(m.key, m.page, m.z, m.tx, m.ty) }); }
    else if (m.type === 'vectors') {
      const d = await open(m.key, m.url, m.kind);
      if (d.kind !== 'pdf') { post({ id: m.id, ok: true, endpoints: new Float32Array(0), truncated: false }); return; }
      const v = await pageVectors(pdfjs, await d.doc.getPage(m.page));
      const ep = new Float32Array(v.endpoints), sg = new Float32Array(v.segments);
      post({ id: m.id, ok: true, endpoints: ep, segments: sg, truncated: v.truncated }, [ep.buffer, sg.buffer]);
    } else if (m.type === 'close') { const d = docs.get(m.key); docs.delete(m.key); (await d)?.kind === 'pdf' && ((await d) as { doc: PDFDocumentProxy }).doc.destroy(); post({ id: m.id, ok: true }); }
  } catch (err) { post({ id: m.id, ok: false, error: (err as Error).message ?? String(err) }); }
};

async function pageCount(key: string) { const d = await docs.get(key)!; return d.kind === 'pdf' ? d.doc.numPages : 1; }
