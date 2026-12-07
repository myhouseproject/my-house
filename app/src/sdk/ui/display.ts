// Renderer-agnostic display list (system-design §7.2): layers of paths, hatched polygons, dimensions, text,
// glyphs and images, all in mm with stable pick ids (URNs or element ids). Backends: Canvas2D (screen,
// canvas.ts) and SVG (export + deterministic snapshot tests, svg.ts). Picking uses the spatial index (spatial.ts).
import type { Box, Pt } from './geom2d';
import { bboxOf, boxUnion, dist, mid } from './geom2d';

export type Hatch = 'diagonal' | 'cross' | 'dots' | 'concrete' | 'insulation';
export interface Style {
  stroke?: string;
  fill?: string;
  /** Stroke width in screen px (constant while zooming). */
  width?: number;
  dash?: number[];
  hatch?: { kind: Hatch; color: string; spacing?: number };   // spacing in screen px
  opacity?: number;
}

interface Base { id?: string; /** Lower number = drawn first; picking prefers higher z. */ z?: number }
export interface PathItem extends Base { k: 'path'; pts: Pt[]; closed?: boolean; holes?: Pt[][]; style: Style }
export interface TextItem extends Base {
  k: 'text'; at: Pt; text: string;
  size: number;                                    // px
  /** Size in mm when it should scale with the drawing (room labels); the larger of px/mm wins down to `size`. */
  sizeMm?: number;
  anchor?: 'start' | 'middle' | 'end'; baseline?: 'top' | 'middle' | 'bottom';
  rotation?: number;                               // radians, screen
  color?: string; weight?: 400 | 600 | 700; halo?: string;
}
export interface DimItem extends Base {
  k: 'dim'; a: Pt; b: Pt;
  offset: number;                                  // mm, perpendicular (left of a→b)
  text: string; color?: string;
  /** Show ◀ ▶ chips at the ends (driving dimension being edited). */
  chips?: { moving: 'a' | 'b' };
  emphasis?: boolean;
}
export type GlyphShape = 'square' | 'triangle' | 'cross' | 'perp' | 'parallel' | 'circle' | 'diamond' | 'plus' | 'dot';
export interface GlyphItem extends Base { k: 'glyph'; at: Pt; shape: GlyphShape; size: number; color: string; label?: string; fill?: boolean }
export interface ImageItem extends Base {
  k: 'image'; src: string; width: number; height: number;   // image pixels
  /** Affine image px → mm: x' = a·x + c·y + e, y' = b·x + d·y + f. */
  transform: [number, number, number, number, number, number];
  opacity?: number;
  /** Additive (S6c): only this rectangle of the image is drawn – x, y, w, h in the same units as width / height. */
  crop?: [number, number, number, number];
}
export type DItem = PathItem | TextItem | DimItem | GlyphItem | ImageItem;

export interface Layer { id: string; items: DItem[]; opacity?: number; pickable?: boolean; visible?: boolean }
export interface DisplayList { layers: Layer[] }

/** Corners of an image in mm. */
export function imageCorners(im: ImageItem): Pt[] {
  const [a, b, c, d, e, f] = im.transform, T = (x: number, y: number): Pt => [a * x + c * y + e, b * x + d * y + f];
  const [x0, y0, w, h] = im.crop ?? [0, 0, im.width, im.height];
  return [T(x0, y0), T(x0 + w, y0), T(x0 + w, y0 + h), T(x0, y0 + h)];
}

/** Geometry of a dimension: extension lines and the dimension line (mm). */
export function dimGeometry(d: DimItem): { a2: Pt; b2: Pt; n: Pt; textAt: Pt; angle: number } {
  const L = dist(d.a, d.b) || 1, ux = (d.b[0] - d.a[0]) / L, uy = (d.b[1] - d.a[1]) / L, n: Pt = [uy, -ux];
  const a2: Pt = [d.a[0] + n[0] * d.offset, d.a[1] + n[1] * d.offset], b2: Pt = [d.b[0] + n[0] * d.offset, d.b[1] + n[1] * d.offset];
  let angle = Math.atan2(uy, ux);
  if (angle > Math.PI / 2 + 1e-6) angle -= Math.PI; else if (angle <= -Math.PI / 2 + 1e-6) angle += Math.PI;
  return { a2, b2, n, textAt: mid(a2, b2), angle };
}

/** Approximate bbox of an item in mm (text and glyphs use their anchor ± a size estimate at `mmPerPx`). */
export function itemBox(it: DItem, mmPerPx = 1): Box {
  switch (it.k) {
    case 'path': return bboxOf(it.pts);
    case 'image': return bboxOf(imageCorners(it));
    case 'dim': { const g = dimGeometry(it); return bboxOf([it.a, it.b, g.a2, g.b2]); }
    case 'glyph': { const r = it.size * mmPerPx; return [it.at[0] - r, it.at[1] - r, it.at[0] + r, it.at[1] + r]; }
    case 'text': {
      const h = Math.max(it.size * mmPerPx, it.sizeMm ?? 0), w = h * 0.58 * it.text.length;
      const x0 = it.anchor === 'middle' || !it.anchor ? it.at[0] - w / 2 : it.anchor === 'end' ? it.at[0] - w : it.at[0];
      return [x0, it.at[1] - h, x0 + w, it.at[1] + h * 0.3];
    }
  }
}

export function listBounds(list: DisplayList, filter: (l: Layer) => boolean = () => true): Box | null {
  let b: Box | null = null;
  for (const l of list.layers) if (l.visible !== false && filter(l)) for (const it of l.items) if (it.k === 'path' || it.k === 'image') b = b ? boxUnion(b, itemBox(it)) : itemBox(it);
  return b;
}

// ───────── status glyphs and colours used across editors (E36-F01-S03) ─────────
export const SNAP_COLORS = {
  endpoint: '#15803D', midpoint: '#0E7490', intersection: '#B91C1C', perpendicular: '#7C3AED', parallel: '#C026D3',
  extension: '#6B7280', onFace: '#1E4E8C', grid: '#6B7280', axisX: '#C2410C', axisY: '#15803D', center: '#0E7490', underlay: '#9333EA',
} as const;
export const MEASURE_CYAN = '#0891B2';
export const DELTA_AMBER = '#B45309';
export const ACCENT = '#1E4E8C';
