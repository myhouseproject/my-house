// PDF export off the main thread when Workers exist (E28-F01-S03), main-thread fallback otherwise.
import type { Page } from '../../../sdk/drawing';
import type { PdfInfo } from '../../../sdk/drawing/pdf';

export async function pdfBytes(pages: Page[], info: PdfInfo): Promise<Uint8Array> {
  if (typeof Worker !== 'undefined') {
    try {
      const w = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
      const bytes = await new Promise<Uint8Array>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 20_000);
        w.onmessage = e => { clearTimeout(t); const d = e.data as { ok: boolean; bytes?: Uint8Array; error?: string }; if (d.ok && d.bytes) resolve(d.bytes); else reject(new Error(d.error ?? 'PDF')); };
        w.onerror = e => { clearTimeout(t); reject(new Error(e.message)); };
        w.postMessage({ pages, info });
      });
      w.terminate();
      return bytes;
    } catch { /* fall back to the main thread */ }
  }
  const { writePdf } = await import('../../../sdk/drawing/pdf');
  return writePdf(pages, info);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string | undefined> {
  try {
    const h = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return undefined; }
}

export function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fileName = (title: string, rev: string) => `${title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'arkusze'}-rev-${rev}.pdf`;
