// Connected overlays (E15-F04-S01/S02), read tolerantly from the editor inputs:
//  • Underlay: ScaledUnderlay@1 ({ blob, transform: Mat3 px→mm, crop, opacity }) or the underlay component's
//    page list ({ pages: [{ image | blob | tileUrl, transform | calibration, rotation, crop, opacity }] }).
//    Drawn as a locked, non-pickable layer (opacity default 40 %); vector lines (if any) feed Trace snaps.
//  • Measurements@1 readings with geometry – thin cyan lines with the value; an amber Δ badge where the model
//    disagrees beyond tolerance (default 5 mm). Readings carry geometry as `a`/`b` points (mm) or face refs
//    `between: [{ wall, side }, { wall, side }]` (assumption until the mapping component defines it).
import type { PlanSolution } from '../../../kernel/api';
import type { ResolvedInputs } from '../../../sdk';
import type { DItem, Pt } from '../../../sdk/ui';
import { DELTA_AMBER, MEASURE_CYAN, add, dist, dot, mid, mul, sub } from '../../../sdk/ui';
import { fmtNum } from '../../../sdk';
import { faceOffset, frame, wallOf } from './plan';
import { mmSegments, type Seg } from './trace';

export type Affine = [number, number, number, number, number, number];
export interface UnderlayPage { src: string; width: number; height: number; transform: Affine; opacity: number; crop?: [number, number, number, number]; vectors: Pt[][]; segments?: Seg[]; label: string; connectorId: string }

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function affineOf(p: Record<string, unknown>): Affine | null {
  const t = p.transform;
  if (Array.isArray(t) && t.length === 9 && t.every(num)) { const m = t as number[]; return [m[0], m[3], m[1], m[4], m[2], m[5]]; }   // row-major Mat3
  if (Array.isArray(t) && t.length === 6 && t.every(num)) return t as Affine;
  const c = p.calibration as Record<string, unknown> | undefined;
  if (c && num(c.scale)) {                                       // { scale mm/px, origin [mm], rotation deg }
    const k = c.scale as number, r = ((num(p.rotation) ? p.rotation as number : num(c.rotation) ? c.rotation as number : 0) * Math.PI) / 180;
    const o = Array.isArray(c.origin) ? c.origin as number[] : [0, 0];
    return [k * Math.cos(r), k * Math.sin(r), -k * Math.sin(r), k * Math.cos(r), o[0] ?? 0, o[1] ?? 0];
  }
  return null;
}

export function underlayPages(inputs: ResolvedInputs): UnderlayPage[] {
  const out: UnderlayPage[] = [];
  for (const [port, list] of Object.entries(inputs)) for (const { connectorId, payload } of list) {
    if (!payload || typeof payload !== 'object') continue;
    const pl = payload as Record<string, unknown>;
    const pages = Array.isArray(pl.pages) ? pl.pages as Record<string, unknown>[] : (pl.transform && (pl.blob || pl.image)) ? [pl] : [];
    pages.forEach((p, i) => {
      const tr = affineOf(p);
      // S6c: a PDF page is drawn from its raster (`image`, ScaledUnderlay 1.2) – a PDF blob cannot be drawn as an image
      const pdf = p.kind === 'pdf' || (typeof p.blob === 'string' && /\.pdf$/i.test(p.blob));
      const src = (p.image ?? p.tileUrl ?? (pdf ? undefined : p.blob) ?? p.src) as string | undefined;
      if (!tr || typeof src !== 'string') return;
      const crop = Array.isArray(p.crop) && p.crop.length === 4 && p.crop.every(num) ? p.crop as [number, number, number, number] : undefined;
      const size = Array.isArray(p.size) && p.size.length === 2 && p.size.every(num) ? p.size as [number, number] : undefined;
      const width = num(p.width) ? p.width as number : num(p.width_px) ? p.width_px as number : size?.[0] ?? crop?.[2] ?? 2000;
      const height = num(p.height) ? p.height as number : num(p.height_px) ? p.height_px as number : size?.[1] ?? crop?.[3] ?? 1400;
      const vectors = Array.isArray(p.vectors) ? (p.vectors as unknown[]).filter((l): l is Pt[] => Array.isArray(l)) : [];
      const segments = mmSegments(p.vectors);   // R2: { a, b } segments already in mm (agent B's underlay output)
      out.push({ src, width, height, transform: tr, ...(crop ? { crop } : {}), opacity: num(p.opacity) ? p.opacity as number : num(pl.opacity) ? pl.opacity as number : 0.4, vectors, segments, label: `${port} ${i + 1}`, connectorId });
    });
  }
  return out;
}

/** Round 8: correcting an underlay's scale left the walls traced on it at the old size. From the page's placement
 *  before (a) and after (b): the factor and the fixed point that take the traced walls to the drawing again – null
 *  when the scale did not change (< 0.1 %) or the page was also turned. */
export function rescaleOf(a: Affine, b: Affine): { factor: number; about: Pt } | null {
  const ka = Math.hypot(a[0], a[1]), kb = Math.hypot(b[0], b[1]), k = kb / ka;
  if (!(ka > 0) || !(kb > 0) || Math.abs(k - 1) < 1e-3) return null;
  // outside what one command may scale (×0.2 … ×5): a first calibration, not a correction – no offer
  if (k < 0.2 || k > 5) return null;
  if (Math.abs(Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0])) > 1e-3) return null;
  // q' = k·q + (e_b − k·e_a): its fixed point
  return { factor: Math.round(k * 1e6) / 1e6, about: [Math.round(((b[4] - k * a[4]) / (1 - k)) * 10) / 10, Math.round(((b[5] - k * a[5]) / (1 - k)) * 10) / 10] };
}

export function underlayItems(pages: UnderlayPage[]): DItem[] {
  return pages.map(p => ({ k: 'image' as const, src: p.src, width: p.width, height: p.height, transform: p.transform, ...(p.crop ? { crop: p.crop } : {}) }));
}
/** Box (mm) of the shown underlay pages – Fit all and the first view include the underlay (acceptance-5 A). */
export function underlayBounds(pages: UnderlayPage[]): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pages) {
    const [cx, cy, cw, ch] = p.crop ?? [0, 0, p.width, p.height], t = p.transform;
    for (const [x, y] of [[cx, cy], [cx + cw, cy], [cx, cy + ch], [cx + cw, cy + ch]]) {
      const X = t[0] * x + t[2] * y + t[4], Y = t[1] * x + t[3] * y + t[5];
      x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y);
    }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}
export function unionBox(a: [number, number, number, number] | null, b: [number, number, number, number] | null): [number, number, number, number] | null {
  if (!a) return b; if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}
/** Vector lines of the underlay in mm (Trace mode snaps). */
export function underlayVectors(pages: UnderlayPage[]): Pt[][] {
  return pages.flatMap(p => [
    ...p.vectors.map(l => l.map(([x, y]) => [p.transform[0] * x + p.transform[2] * y + p.transform[4], p.transform[1] * x + p.transform[3] * y + p.transform[5]] as Pt)),
    ...(p.segments ?? []).map(s => [s.a, s.b]),
  ]);
}

export interface MeasureLine { key: string; label: string; value: number; model: number | null; a: Pt; b: Pt; delta: number | null; status: string; connectorId: string }

/** Readings that carry geometry, with the model distance where it can be computed. */
export function measureLines(inputs: ResolvedInputs, sol: PlanSolution): MeasureLine[] {
  const out: MeasureLine[] = [];
  for (const list of Object.values(inputs)) for (const { connectorId, payload } of list) {
    const rs = (payload as { readings?: unknown })?.readings;
    if (!Array.isArray(rs)) continue;
    for (const r of rs as Record<string, unknown>[]) {
      if (!num(r.value_mm)) continue;
      let a: Pt | null = null, b: Pt | null = null, model: number | null = null;
      if (Array.isArray(r.a) && Array.isArray(r.b)) { a = r.a as Pt; b = r.b as Pt; model = dist(a, b); }
      const bt = r.between as { wall: string; side: -1 | 1 }[] | undefined;
      if (Array.isArray(bt) && bt.length === 2) {
        const w1 = wallOf(sol, bt[0].wall), w2 = wallOf(sol, bt[1].wall);
        if (w1 && w2) {
          const f = frame(w1), t = f.L / 2, base = add(w1.a, mul(f.dir, t));
          a = add(base, mul(f.n, faceOffset(w1, bt[0].side)));
          const off = dot(sub(w2.a, w1.a), f.n), same = dot(frame(w2).n, f.n) > 0 ? 1 : -1;
          b = add(base, mul(f.n, off + same * faceOffset(w2, bt[1].side)));
          model = dist(a, b);
        }
      }
      if (!a || !b) continue;
      out.push({ key: String(r.key), label: String(r.label ?? r.key), value: r.value_mm as number, model, a, b, delta: model === null ? null : model - (r.value_mm as number), status: String(r.status), connectorId });
    }
  }
  return out;
}

export function measurementItems(lines: MeasureLine[], urn: (id: string) => string, tolerance: number, locale: 'pl' | 'en'): DItem[] {
  const out: DItem[] = [];
  for (const m of lines) {
    out.push({ k: 'path', pts: [m.a, m.b], style: { stroke: MEASURE_CYAN, width: 1 } });
    for (const p of [m.a, m.b]) out.push({ k: 'glyph', at: p, shape: 'dot', size: 2, color: MEASURE_CYAN });
    const c = mid(m.a, m.b);
    out.push({ k: 'text', at: c, text: `${fmtNum(m.value, locale)}`, size: 11, color: MEASURE_CYAN, halo: '#fff', baseline: 'bottom', weight: 600 });
    if (m.delta !== null && Math.abs(m.delta) > tolerance)
      out.push({ k: 'text', id: urn('meas:' + m.key), at: [c[0], c[1]], text: `Δ ${m.delta > 0 ? '+' : ''}${fmtNum(m.delta, locale)}`, size: 11, color: '#fff', halo: DELTA_AMBER, baseline: 'top', weight: 700 });
  }
  return out;
}
