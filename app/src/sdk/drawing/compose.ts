// Composition: Drawing2D (model mm) → paper primitives through a viewport at a true scale 1:n.
//   paper_mm = (model_mm − centre) / n + viewport centre      (y flipped for yUp drawings)
// Dimensions, hatches, text sizes and pen widths are resolved in paper space here, so every backend (SVG on screen,
// vector PDF) renders identical geometry.
import { hatchPrims } from './hatch';
import { CAP, normalizeText, textWidth } from './metrics';
import type { Category, DItem, Drawing, P, PathPrim, PenStyle, Prim, Seg, TextPrim } from './types';
import { PENS } from './types';
import { drawingBounds } from './build';
import { textOrigin } from './text';

export interface Viewport {
  /** paper rectangle (mm, top-left origin) the view is placed in. */
  x: number; y: number; w: number; h: number;
  /** scale denominator (50 = 1:50). */
  scale: number;
  /** model point shown at the viewport centre; default: centre of the drawing bounds (or of `crop`). */
  center?: P;
  /** model-space crop [minx, miny, maxx, maxy]; content outside is clipped. */
  crop?: [number, number, number, number];
  /** hidden layers / categories (visibility overrides). */
  hidden?: string[];
  /** pen width multiplier (view templates). */
  weight?: number;
  /** clip to the viewport rectangle (default true). */
  clip?: boolean;
}

export interface Xform { toPaper(p: P): P; k: number; yUp: boolean }

export function xformFor(d: Drawing, v: Viewport): Xform {
  const c = v.center ?? (() => { const b = v.crop ?? drawingExtents(d, v.scale); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as P; })();
  const k = 1 / v.scale, cx = v.x + v.w / 2, cy = v.y + v.h / 2, yUp = !!d.yUp;
  return { k, yUp, toPaper: ([x, y]) => [cx + (x - c[0]) * k, yUp ? cy - (y - c[1]) * k : cy + (y - c[1]) * k] };
}

/** Largest standard scale at which the drawing (plus `pad` paper mm) fits the paper rect. */
export function fitScale(d: Drawing, w: number, h: number, pad = 12, scales: readonly number[] = [10, 20, 25, 50, 100, 200, 250, 500, 1000]): number {
  for (const s of scales) {
    const b = drawingExtents(d, s), bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]);
    if (bw / s + 2 * pad <= w && bh / s + 2 * pad <= h) return s;
  }
  return scales[scales.length - 1];
}

const pen = (it: DItem, weight: number): PenStyle => {
  const p = PENS[it.pen ?? 'outline'];
  const width = (it.style?.width_mm ?? p.width) * weight;
  const color = it.style?.stroke ?? p.color;
  const dash = it.style?.dash ?? p.dash;
  return { width, color, ...(dash ? { dash } : {}) };
};
const ring = (pts: P[], close: boolean): Seg[] => [['M', pts[0][0], pts[0][1]], ...pts.slice(1).map(p => ['L', p[0], p[1]] as Seg), ...(close ? [['Z'] as Seg] : [])];

/** Paper primitives of a dimension a→b (already in paper mm). Polish/ISO architectural style: extension lines with a
 *  1 mm gap and 1.5 mm overshoot, 45° oblique ticks, text centred above the dimension line, reading from the bottom
 *  or the right. */
export function dimensionPrims(a: P, b: P, offset: number, text: string, style: PenStyle, size = 2.2, pick?: string): Prim[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 1e-6) return [];
  const u: P = [dx / L, dy / L];
  // paper y is down: "left of a→b" on paper = (u.y, −u.x)
  const n: P = [u[1], -u[0]];
  const A: P = [a[0] + n[0] * offset, a[1] + n[1] * offset], B: P = [b[0] + n[0] * offset, b[1] + n[1] * offset];
  const sg = Math.sign(offset) || 1, gap = 1, over = 1.5;
  const ext = (p: P, q: P): Seg[] => Math.abs(offset) < gap + 0.2 ? [] : [['M', p[0] + n[0] * gap * sg, p[1] + n[1] * gap * sg], ['L', q[0] + n[0] * over * sg, q[1] + n[1] * over * sg]];
  const t = 1.25;   // half tick length
  const tk: P = [(u[0] + n[0]) * t / Math.SQRT2, (u[1] + n[1]) * t / Math.SQRT2];
  const tick = (p: P): Seg[] => [['M', p[0] - tk[0], p[1] - tk[1]], ['L', p[0] + tk[0], p[1] + tk[1]]];
  const d: Seg[] = [...ext(a, A), ...ext(b, B), ['M', A[0] - u[0] * over, A[1] - u[1] * over], ['L', B[0] + u[0] * over, B[1] + u[1] * over], ...tick(A), ...tick(B)];
  const out: Prim[] = [{ t: 'path', d, stroke: style, ...(pick ? { pick } : {}) }];
  // text: readable from the bottom or the right side of the sheet
  let ang = (Math.atan2(-dy, dx) * 180) / Math.PI;   // paper CCW angle
  if (ang > 90.5 || ang <= -89.5) ang = ang > 0 ? ang - 180 : ang + 180;
  const ar = (ang * Math.PI) / 180;
  const up: P = [-Math.sin(ar), -Math.cos(ar)];   // reader's "up" on y-down paper
  const tw = textWidth(text, size);
  const mid: P = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  // text above the dimension line; when it does not fit between the ticks it moves one line further out
  const lift = tw > L - 1.5 ? 0.6 + size * CAP + 0.6 : 0.6;
  const side = up[0] * n[0] * sg + up[1] * n[1] * sg >= 0 ? 1 : (tw > L - 1.5 ? -1 : 1);
  const at: P = [mid[0] + up[0] * lift * side, mid[1] + up[1] * lift * side];
  out.push({ t: 'text', x: at[0], y: at[1], size, str: text, anchor: 'middle', baseline: side > 0 ? 'bottom' : 'top', rot: Math.round(ang * 1000) / 1000, bold: false, color: style.color });
  return out;
}

/** Arc as cubic Béziers (paper space, angles in paper CCW degrees). */
function arcSegs(c: P, r: number, a0: number, a1: number): Seg[] {
  const segs: Seg[] = [];
  let sweep = a1 - a0;
  if (sweep < 0) sweep += 360;
  const n = Math.max(1, Math.ceil(sweep / 90));
  const step = (sweep / n) * Math.PI / 180;
  const pt = (a: number): P => [c[0] + r * Math.cos(a), c[1] - r * Math.sin(a)];
  let a = a0 * Math.PI / 180;
  const p0 = pt(a);
  segs.push(['M', p0[0], p0[1]]);
  const kk = (4 / 3) * Math.tan(step / 4);
  for (let i = 0; i < n; i++) {
    const b = a + step, p1 = pt(a), p2 = pt(b);
    const c1: P = [p1[0] - kk * r * Math.sin(a), p1[1] - kk * r * Math.cos(a)];
    const c2: P = [p2[0] + kk * r * Math.sin(b), p2[1] + kk * r * Math.cos(b)];
    segs.push(['C', c1[0], c1[1], c2[0], c2[1], p2[0], p2[1]]);
    a = b;
  }
  return segs;
}
export const circleSegs = (c: P, r: number): Seg[] => [...arcSegs(c, r, 0, 360), ['Z']];

/** A drawing's own scale caption ('skala 1:100' under its title) always states the scale it is shown at: a drawing
 *  placed at 1:50 reads 'skala 1:50', so the sheet never shows two scales for one view. */
export const scaleCaption = (text: string, scale: number): string => text.replace(/^(\s*(?:skala|scale)\s+1:)\d+(\s*)$/i, `$1${scale}$2`);

/** Render a drawing into paper primitives for one viewport. */
export function composeView(d: Drawing, v: Viewport, opts: { hiddenCats?: Category[]; hatches?: boolean } = {}): Prim[] {
  const X = xformFor(d, v), weight = v.weight ?? 1;
  const hidden = new Set([...(v.hidden ?? []), ...(opts.hiddenCats ?? [])]);
  const layerVisible = new Map(d.layers.map(l => [l.id, l.visible !== false]));
  const out: Prim[] = [];
  // item order is kept (painter's algorithm for elevations); texts go on top
  const fills: Prim[] = out, lines: Prim[] = out, texts: Prim[] = [];
  for (const it of d.items) {
    if (layerVisible.get(it.layer) === false || hidden.has(it.layer) || (it.cat && hidden.has(it.cat))) continue;
    const P = it.points.map(X.toPaper);
    const pick = it.pick;
    switch (it.kind) {
      case 'line': case 'polyline':
        if (P.length >= 2) lines.push({ t: 'path', d: ring(P, false), stroke: pen(it, weight), ...(pick ? { pick } : {}) });
        break;
      case 'polygon': case 'hatch': {
        if (P.length < 3) break;
        const holes = (it.holes ?? []).map(h => h.map(X.toPaper));
        const rings = [P, ...holes];
        const dd = rings.flatMap(r => ring(r, true));
        if (it.style?.fill) fills.push({ t: 'path', d: dd, fill: it.style.fill, evenOdd: true, ...(pick ? { pick } : {}) });
        if (it.hatch && opts.hatches !== false) fills.push(...hatchPrims(rings, it.hatch, pick));
        if (it.kind === 'polygon' && (it.pen || it.style?.stroke || it.style?.width_mm !== undefined || (!it.style?.fill && !it.hatch))) lines.push({ t: 'path', d: dd, stroke: pen(it, weight), ...(pick && !it.style?.fill ? { pick } : {}) });
        break;
      }
      case 'circle': {
        // r on the item, else Drawing2D@1 convention: points = [centre, point on circle]
        const rm = it.r ?? (it.points[1] ? Math.hypot(it.points[1][0] - it.points[0][0], it.points[1][1] - it.points[0][1]) : 0);
        const r = it.paperR ? (it.r ?? 1) : rm * X.k;
        const dd = circleSegs(P[0], r);
        lines.push({ t: 'path', d: dd, ...(it.style?.fill ? { fill: it.style.fill } : {}), ...(it.pen || it.style?.stroke || !it.style?.fill ? { stroke: pen(it, weight) } : {}), ...(pick ? { pick } : {}) });
        break;
      }
      case 'arc': {
        if (it.r === undefined && P.length >= 3) {
          // Drawing2D@1 convention: [centre, start, end], counter-clockwise in model space – resolved on paper
          const r = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
          const ang = (q: P) => (Math.atan2(-(q[1] - P[0][1]), q[0] - P[0][0]) * 180) / Math.PI;
          const s0 = ang(P[1]), s1 = ang(P[2]);
          const [a0, a1] = X.yUp ? [s0, s1] : [s1, s0];
          lines.push({ t: 'path', d: arcSegs(P[0], r, a0, a1), stroke: pen(it, weight), ...(pick ? { pick } : {}) });
          break;
        }
        const r = (it.r ?? 0) * X.k;
        const flip = !X.yUp;   // model y down → angles mirror on paper
        const a0 = flip ? -(it.a1 ?? 0) : (it.a0 ?? 0), a1 = flip ? -(it.a0 ?? 0) : (it.a1 ?? 90);
        lines.push({ t: 'path', d: arcSegs(P[0], r, a0, a1), stroke: pen(it, weight) });
        break;
      }
      case 'text': {
        if (!it.text) break;
        const tp: TextPrim = { t: 'text', x: P[0][0], y: P[0][1], size: it.size ?? 2.5, str: normalizeText(scaleCaption(it.text, v.scale)), anchor: it.anchor ?? 'middle', baseline: it.baseline ?? 'middle', rot: it.rot ?? 0, bold: !!it.bold, color: it.style?.fill ?? '#000', ...(pick ? { pick } : {}) };
        texts.push(tp);
        break;
      }
      case 'dimension': {
        if (P.length < 2) break;
        // offset: own key; else Drawing2D@1 convention [from, to, offset point]; else the line through the points
        let off = it.offset ?? 0;
        if (it.offset === undefined && P[2]) { const dx = P[1][0] - P[0][0], dy = P[1][1] - P[0][1], L = Math.hypot(dx, dy) || 1; off = ((P[2][0] - P[0][0]) * dy - (P[2][1] - P[0][1]) * dx) / L; }
        for (const p of dimensionPrims(P[0], P[1], off, normalizeText(it.text ?? ''), pen({ ...it, pen: it.pen ?? 'dim' }, weight), it.size ?? 2.2, pick)) (p.t === 'text' ? texts : lines).push(p);
        break;
      }
    }
  }
  out.push(...texts);
  if (v.clip === false) return out;
  return [{ t: 'clip', rect: [v.x, v.y, v.w, v.h], prims: out }];
}

// ---------- paper-space helpers for sheet furniture (frames, title blocks, tables) ----------
export const P_ = {
  rect(x: number, y: number, w: number, h: number, stroke?: PenStyle, fill?: string): PathPrim {
    return { t: 'path', d: [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']], ...(stroke ? { stroke } : {}), ...(fill ? { fill } : {}) };
  },
  line(x0: number, y0: number, x1: number, y1: number, stroke: PenStyle): PathPrim { return { t: 'path', d: [['M', x0, y0], ['L', x1, y1]], stroke }; },
  text(x: number, y: number, str: string, o: Partial<Omit<TextPrim, 't' | 'x' | 'y' | 'str'>> = {}): TextPrim {
    return { t: 'text', x, y, str: normalizeText(str), size: o.size ?? 2.5, anchor: o.anchor ?? 'start', baseline: o.baseline ?? 'bottom', rot: o.rot ?? 0, bold: o.bold ?? false, color: o.color ?? '#000', ...(o.pick ? { pick: o.pick } : {}) };
  },
};

/** Paper corners of a text primitive's box (baseline to cap height, plus a small descent). */
export function textBox(t: TextPrim): P[] {
  const o = textOrigin(t), r = (t.rot * Math.PI) / 180, dir: P = [Math.cos(r), -Math.sin(r)], up: P = [-Math.sin(r), -Math.cos(r)];
  const asc = CAP * t.size, desc = 0.25 * t.size;
  const at = (a: number, h: number): P => [o.x + dir[0] * a + up[0] * h, o.y + dir[1] * a + up[1] * h];
  return [at(0, -desc), at(o.w, -desc), at(o.w, asc), at(0, asc)];
}

const EXT_CACHE = new WeakMap<Drawing, Map<string, [number, number, number, number]>>();
/** Model extents of everything a drawing shows on paper at 1:scale: geometry plus annotations whose size is given in
 *  paper mm (texts, level-mark labels, titles, dimension lines with their offsets and texts). Viewports, auto-layout
 *  and single-view pages use these so nothing drawn is cropped. Explicit `bounds` win. */
export function drawingExtents(d: Drawing, scale: number, opts: { hiddenCats?: Category[]; hidden?: string[] } = {}): [number, number, number, number] {
  if (d.bounds) return d.bounds;
  const key = `${scale}|${(opts.hiddenCats ?? []).join(',')}|${(opts.hidden ?? []).join(',')}`;
  let m = EXT_CACHE.get(d);
  const hit = m?.get(key);
  if (hit) return hit;
  const g = drawingBounds(d), c: P = [(g[0] + g[2]) / 2, (g[1] + g[3]) / 2];
  const prims = composeView(d, { x: 0, y: 0, w: 0, h: 0, scale, center: c, clip: false, ...(opts.hidden ? { hidden: opts.hidden } : {}) }, { hatches: false, ...(opts.hiddenCats ? { hiddenCats: opts.hiddenCats } : {}) });
  const pb = primsBounds(prims);
  const toModel = (x: number, y: number): P => [c[0] + x * scale, d.yUp ? c[1] - y * scale : c[1] + y * scale];
  let out: [number, number, number, number] = g;
  if (Number.isFinite(pb[0])) {
    const a = toModel(pb[0], pb[1]), b = toModel(pb[2], pb[3]);
    out = [Math.min(g[0], a[0], b[0]), Math.min(g[1], a[1], b[1]), Math.max(g[2], a[0], b[0]), Math.max(g[3], a[1], b[1])];
  }
  if (!m) { m = new Map(); EXT_CACHE.set(d, m); }
  m.set(key, out);
  return out;
}

/** Bounding box of paper primitives (for tests and fitting). */
export function primsBounds(prims: Prim[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const visit = (ps: Prim[]) => { for (const p of ps) {
    if (p.t === 'clip') visit(p.prims);
    else if (p.t === 'text') for (const [x, y] of textBox(p)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    else for (const s of p.d) for (let i = 1; i + 1 < s.length; i += 2) { const x = s[i] as number, y = s[i + 1] as number; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  } };
  visit(prims);
  return [x0, y0, x1, y1];
}

/** A page sized to the drawing at scale 1:n plus a margin (paper mm) – for previews and single-view exports. */
export function drawingPage(d: Drawing, scale: number, margin = 18, opts: { hiddenCats?: Category[] } = {}): import('./types').Page {
  // bounds include texts, level marks and dimension lines (paper sizes resolved at this scale)
  const b = drawingExtents(d, scale, opts);
  const w = Math.max(40, (b[2] - b[0]) / scale + 2 * margin), h = Math.max(30, (b[3] - b[1]) / scale + 2 * margin);
  return { id: 'view', w, h, prims: composeView(d, { x: 0, y: 0, w, h, scale, clip: false, crop: b }, opts), title: d.title };
}

type Box = [number, number, number, number];
const boxOf = (pts: P[]): Box => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
const hit = (p: Box, q: Box, m: number) => p[0] < q[2] + m && q[0] < p[2] + m && p[1] < q[3] + m && q[1] < p[3] + m;
const textBoxes = (prims: Prim[]): Box[] => { const out: Box[] = []; const visit = (ps: Prim[]) => { for (const p of ps) { if (p.t === 'clip') visit(p.prims); else if (p.t === 'text') out.push(boxOf(textBox(p))); } }; visit(prims); return out; };

/** Optional labels (e.g. opening names) that would overlap another text on paper at 1:scale – dimension texts, level
 *  marks, other labels – are lifted by one line when that frees them, else dropped. Labels are tried in order; the
 *  drawing's other texts always stay. */
export function declutterTexts(d: Drawing, scale: number, optional: (it: DItem) => boolean, margin = 0.4): Drawing {
  const g = drawingBounds(d), c: P = [(g[0] + g[2]) / 2, (g[1] + g[3]) / 2];
  const view: Viewport = { x: 0, y: 0, w: 0, h: 0, scale, center: c, clip: false };
  const cand = d.items.filter(i => i.kind === 'text' && optional(i));
  if (!cand.length) return d;
  const others = textBoxes(composeView({ ...d, items: d.items.filter(i => !cand.includes(i)) }, view, { hatches: false }));
  const keep = new Map<DItem, DItem | null>();
  for (const it of cand) {
    const lift = (it.size ?? 2.5) * 1.3 * scale * (d.yUp ? 1 : -1);
    let placed: DItem | null = null;
    for (const dy of [0, lift]) {
      const moved: DItem = dy ? { ...it, points: [[it.points[0][0], it.points[0][1] + dy]] } : it;
      const bx = textBoxes(composeView({ ...d, items: [moved] }, view, { hatches: false }));
      if (bx.length && !bx.some(b => others.some(o => hit(b, o, margin)))) { placed = moved; others.push(...bx); break; }
    }
    keep.set(it, placed);
  }
  return { ...d, items: d.items.flatMap(i => (keep.has(i) ? (keep.get(i) ? [keep.get(i)!] : []) : [i])) };
}
