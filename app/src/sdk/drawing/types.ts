// Drawing primitives shared by the room sheet, sections/elevations and drawing sheets (E17, E18, E28).
//
// Two spaces:
//   MODEL space – a Drawing2D@1 payload (mm). Items may carry the additive presentation keys below (pen, text size in
//                 PAPER mm, anchor, rotation, hatch, holes, dimension offset). The engine validates Drawing2D@1 with
//                 a non-strict zod object, so these keys travel through unchanged (requested as Drawing2D@1.1 in
//                 docs/dev/INTERFACE_REQUESTS.md, "R2 – C drawings").
//   PAPER space – a Page of primitives in paper millimetres (origin top-left, y down), produced by compose.ts from
//                 viewports (model → paper at a true scale 1:n). The SVG and PDF writers render pages only, so what
//                 the screen shows is exactly what the tiler gets.
import type { Drawing2D } from '../../contracts';

export type P = [number, number];

/** Named pens (ISO 128 line weights, paper mm). */
export type Pen = 'cut' | 'outline' | 'beyond' | 'thin' | 'dim' | 'hidden' | 'axis' | 'tile' | 'frame' | 'highlight' | 'cloud';
export interface PenStyle { width: number; dash?: number[]; color: string }
export const PENS: Record<Pen, PenStyle> = {
  frame: { width: 0.7, color: '#000' },
  cut: { width: 0.5, color: '#000' },
  outline: { width: 0.35, color: '#000' },
  tile: { width: 0.18, color: '#333' },
  beyond: { width: 0.18, color: '#000' },
  dim: { width: 0.18, color: '#000' },
  thin: { width: 0.13, color: '#000' },
  hidden: { width: 0.18, dash: [2, 1], color: '#000' },
  axis: { width: 0.13, dash: [6, 1, 1, 1], color: '#000' },
  highlight: { width: 0.5, color: '#0B7A3E' },
  cloud: { width: 0.35, color: '#C0392B' },
};

/** Hatch patterns (Polish drawing conventions, PN-B-01025 / ISO 128-50 customary symbols). */
export type HatchId = 'masonry' | 'rc' | 'concrete' | 'insulation' | 'partition' | 'aac' | 'drywall' | 'solid' | 'wood' | 'ground' | 'cutpiece' | 'small' | 'none'
  // interior finishes (legend on plans, unfoldings, ceiling plans)
  | 'f-tiles' | 'f-boards-v' | 'f-paint' | 'f-plaster' | 'f-wallpaper' | 'f-panel' | 'f-slats' | 'f-boards' | 'f-carpet' | 'f-stone' | 'f-ceiling' | 'f-cove' | 'f-other';

export type Anchor = 'start' | 'middle' | 'end';
export type Baseline = 'top' | 'middle' | 'bottom';

/** One Drawing2D@1 item with the additive presentation keys. */
export interface DItem {
  id: string;
  layer: string;
  kind: 'line' | 'polyline' | 'polygon' | 'circle' | 'arc' | 'text' | 'dimension' | 'hatch';
  points: P[];
  text?: string;
  style?: { stroke?: string; fill?: string; width_mm?: number; dash?: number[] };
  pick?: string;
  // ---- additive presentation keys (Drawing2D@1.1 request) ----
  pen?: Pen;
  /** text height in PAPER mm (default 2.5). */
  size?: number;
  anchor?: Anchor;
  baseline?: Baseline;
  /** text rotation, degrees counter-clockwise on paper. */
  rot?: number;
  bold?: boolean;
  /** polygon/hatch fill pattern; polygons keep `style.fill` as background. */
  hatch?: HatchId;
  /** polygon holes (same space as points). */
  holes?: P[][];
  /** dimension: offset of the dimension line from the measured points, PAPER mm, + = left of a→b on paper. */
  offset?: number;
  /** circle: radius (model mm) – or paper mm when `paperR` is set (symbols that keep their size). */
  r?: number;
  paperR?: boolean;
  /** arc: start/end angle in degrees (model space, counter-clockwise from +x in the drawing's own orientation). */
  a0?: number; a1?: number;
  /** category for view templates (structure, openings, finishes, services, furniture, annotation, dimensions). */
  cat?: Category;
}

export type Category = 'structure' | 'openings' | 'finishes' | 'tiles' | 'services' | 'furniture' | 'annotation' | 'dimensions' | 'grid';

/** Drawing2D@1 payload with the additive keys. `yUp`: model y points up (elevations, surface frames); plans keep the
 *  floor plan's screen-like orientation (y down). `scale`: suggested denominator. */
export interface Drawing extends Omit<Drawing2D, 'items'> {
  items: DItem[];
  title?: string;
  yUp?: boolean;
  scale?: number;
  /** model-space extent hint [minx, miny, maxx, maxy]. */
  bounds?: [number, number, number, number];
  /** what the dimensions are measured from ('lico wykończenia, narożnik N1'). */
  datum?: string;
  /** element urns whose value is assumed / to verify, for the pre-flight check (E28-F01-S06). */
  assumed?: { urn: string; label: string; status: string }[];
}

// ---------- paper space ----------
export type Seg = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export interface PathPrim { t: 'path'; d: Seg[]; stroke?: PenStyle; fill?: string; evenOdd?: boolean; pick?: string; opacity?: number }
export interface TextPrim { t: 'text'; x: number; y: number; size: number; str: string; anchor: Anchor; baseline: Baseline; rot: number; bold: boolean; color: string; pick?: string }
export interface ClipPrim { t: 'clip'; rect: [number, number, number, number]; prims: Prim[] }
export type Prim = PathPrim | TextPrim | ClipPrim;

/** One sheet page in paper mm (origin top-left). */
export interface Page { id: string; w: number; h: number; prims: Prim[]; title?: string }

export const PAPER: Record<'A4' | 'A3' | 'A2' | 'A1', [number, number]> = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841] };
export type PaperSize = keyof typeof PAPER;
export const SCALES = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500] as const;
