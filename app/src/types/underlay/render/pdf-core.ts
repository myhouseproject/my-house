// pdf.js usage shared by the Web Worker and node tests: safe document options (no scripting, no eval – CSP),
// vector endpoints for the loupe snap, and page rendering into an OffscreenCanvas (tiles). No DOM access.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

/** Options that keep pdf.js inside the CSP (E37-F02-S02): no eval, no embedded JavaScript, no font injection into a document. */
export const SAFE_DOC_OPTIONS = {
  isEvalSupported: false,          // no new Function() for PostScript/fonts → works under script-src 'self'
  enableXfa: false,
  disableFontFace: true,           // glyphs as paths: no @font-face, works inside a worker
  useSystemFonts: false,
  stopAtErrors: false,
  isOffscreenCanvasSupported: true,
} as const;

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export interface Vectors { endpoints: number[]; segments: number[]; truncated: boolean }

/** Line endpoints (and straight segments) of a page in viewport px at scale 1 (pt, y down) – for snapping. */
export async function pageVectors(pdfjs: { OPS: Record<string, number> }, page: PDFPageProxy, limit = 40000): Promise<Vectors> {
  const OPS = pdfjs.OPS;
  const vp = page.getViewport({ scale: 1 });
  const list = await page.getOperatorList();
  let ctm: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  const seen = new Set<string>(), endpoints: number[] = [], segments: number[] = [];
  let truncated = false;
  const vt = vp.transform as Mat;
  const toPx = (x: number, y: number) => { const p = ap(ctm, x, y); return ap(vt, p[0], p[1]); };
  const point = (p: [number, number]) => {
    const k = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    if (seen.has(k)) return;
    if (seen.size >= limit) { truncated = true; return; }
    seen.add(k); endpoints.push(Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100);
  };
  const seg = (a: [number, number], b: [number, number]) => { if (segments.length < limit * 4) segments.push(a[0], a[1], b[0], b[1]); point(a); point(b); };
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], args = list.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, args as Mat);
    else if (fn === OPS.constructPath) {
      const ops = args[0] as number[], xs = args[1] as number[];
      let j = 0, cur: [number, number] | null = null, start: [number, number] | null = null;
      for (const op of ops) {
        if (op === OPS.moveTo) { cur = toPx(xs[j], xs[j + 1]); start = cur; point(cur); j += 2; }
        else if (op === OPS.lineTo) { const p = toPx(xs[j], xs[j + 1]); if (cur) seg(cur, p); cur = p; j += 2; }
        else if (op === OPS.rectangle) {
          const [x, y, w, h] = [xs[j], xs[j + 1], xs[j + 2], xs[j + 3]], c = [toPx(x, y), toPx(x + w, y), toPx(x + w, y + h), toPx(x, y + h)];
          for (let q = 0; q < 4; q++) seg(c[q], c[(q + 1) % 4]);
          j += 4;
        }
        else if (op === OPS.curveTo) { const p = toPx(xs[j + 4], xs[j + 5]); point(p); cur = p; j += 6; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { const p = toPx(xs[j + 2], xs[j + 3]); point(p); cur = p; j += 4; }
        else if (op === OPS.closePath) { if (cur && start) seg(cur, start); cur = start; }
      }
    }
  }
  return { endpoints, segments, truncated };
}

/** Minimal OffscreenCanvas factory so pdf.js can render inside a worker (no `document`). */
export class OffscreenCanvasFactory {
  constructor(_opts?: unknown) {}
  create(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    const canvas = new OffscreenCanvas(Math.ceil(width), Math.ceil(height));
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: false }) };
  }
  reset(cc: { canvas: OffscreenCanvas | null }, width: number, height: number) { if (!cc.canvas) throw new Error('Canvas is not specified'); cc.canvas.width = Math.ceil(width); cc.canvas.height = Math.ceil(height); }
  destroy(cc: { canvas: OffscreenCanvas | null; context: unknown }) { if (cc.canvas) { cc.canvas.width = 0; cc.canvas.height = 0; } cc.canvas = null; cc.context = null; }
}
/** pdf.js SVG filters need a DOM; in a worker we simply skip them. */
export class NoFilterFactory {
  constructor(_opts?: unknown) {}
  addFilter() { return 'none'; }
  addHCMFilter() { return 'none'; }
  addAlphaFilter() { return 'none'; }
  addLuminosityFilter() { return 'none'; }
  addHighlightHCMFilter() { return 'none'; }
  destroy() {}
}

/** Render a page region at `scale` (device px per pt) into a w×h canvas whose top-left is page px (x0, y0)·scale. */
export async function renderRegion(page: PDFPageProxy, scale: number, x0: number, y0: number, w: number, h: number): Promise<OffscreenCanvas> {
  const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  const viewport = page.getViewport({ scale, offsetX: -x0, offsetY: -y0 });
  await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport, intent: 'display', annotationMode: 0 }).promise;
  return canvas;
}

export type { PDFDocumentProxy, PDFPageProxy };
