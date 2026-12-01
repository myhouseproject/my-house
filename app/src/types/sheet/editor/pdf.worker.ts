// Web Worker: pages (paper primitives) → PDF bytes.
import { writePdf, type PdfInfo } from '../../../sdk/drawing/pdf';
import type { Page } from '../../../sdk/drawing';

self.onmessage = (e: MessageEvent<{ pages: Page[]; info: PdfInfo }>) => {
  try {
    const bytes = writePdf(e.data.pages, e.data.info);
    (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage({ ok: true, bytes }, [bytes.buffer]);
  } catch (err) {
    (self as unknown as { postMessage(m: unknown): void }).postMessage({ ok: false, error: (err as Error).message });
  }
};
