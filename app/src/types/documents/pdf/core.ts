// pdf.js page inventory (D-12): page count, page size in points and a vector hint – works for compressed object
// streams (all real architect PDFs), unlike the classic text scan in classic.ts. Shared by the worker and node tests.
import type { PDFDocumentProxy } from 'pdfjs-dist';

/** CSP-safe options (no eval, no scripts, no XFA, no font injection). */
export const SAFE_DOC_OPTIONS = { isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false } as const;

export interface PageInfo { sizePt: [number, number]; vector?: boolean }

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Sizes of every page (viewport at scale 1, rotation applied). The vector hint (no raster image painted) is computed
 *  for the first `vectorPages` pages only – operator lists of huge sets are expensive; later pages get no hint. */
export async function inventory(pdfjs: { OPS: Record<string, number> }, doc: PDFDocumentProxy, vectorPages = 40): Promise<PageInfo[]> {
  const out: PageInfo[] = [];
  const IMG = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject, pdfjs.OPS.paintJpegXObject].filter(x => x !== undefined));
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const info: PageInfo = { sizePt: [r1(vp.width), r1(vp.height)] };
    if (i <= vectorPages) {
      try { const ops = await page.getOperatorList(); info.vector = !ops.fnArray.some(f => IMG.has(f)); } catch { /* no hint */ }
    }
    out.push(info);
    page.cleanup();
  }
  return out;
}
