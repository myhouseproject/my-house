// Main-thread client of the Documents pdf.js worker (one per tab, created on first use).
import type { DocReq, DocRes } from './protocol';
import { pdfPages as classicPages, type PdfPageInfo } from './classic';

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
let worker: Worker | null = null, seq = 0;
const pending = new Map<number, { resolve(r: DocRes & { ok: true }): void; reject(e: Error): void }>();

function call(req: DistOmit<DocReq, 'id'>, transfer: Transferable[] = []): Promise<DocRes & { ok: true }> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'documents-pdf' });
    worker.onmessage = (e: MessageEvent<DocRes>) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); if (e.data.ok) p.resolve(e.data); else p.reject(new Error(e.data.error)); };
    worker.onerror = e => { for (const p of pending.values()) p.reject(new Error(e.message || 'worker error')); pending.clear(); worker?.terminate(); worker = null; };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker!.postMessage({ ...req, id }, transfer); });
}

/** Page inventory with pdf.js in the worker; falls back to the classic text scan when workers are unavailable. */
export async function listPages(bytes: ArrayBuffer): Promise<PdfPageInfo[]> {
  if (typeof Worker === 'undefined') return classicPages(new Uint8Array(bytes));
  try { return (await call({ type: 'inventory', bytes: bytes.slice(0) }, [])).pages ?? []; }
  catch { return classicPages(new Uint8Array(bytes)); }
}

/** PNG preview of one PDF page, `width` device px wide. */
export async function renderPage(key: string, url: string, page: number, width: number): Promise<{ blob: Blob; count: number }> {
  const r = await call({ type: 'render', key, url, page, width });
  return { blob: r.blob!, count: r.count ?? 1 };
}
