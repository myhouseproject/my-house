// Screen ↔ world (mm) transform of a 2D viewport: screen = (world − origin) · k. y points down in both.
import type { Box, Pt } from './geom2d';

export interface View { x: number; y: number; k: number }      // world point at screen (0,0); px per mm

export const toScreen = (v: View, p: Pt): Pt => [(p[0] - v.x) * v.k, (p[1] - v.y) * v.k];
export const toWorld = (v: View, s: Pt): Pt => [s[0] / v.k + v.x, s[1] / v.k + v.y];

export const MIN_K = 0.002, MAX_K = 40;                          // 1 px = 500 mm … 1 px = 0.025 mm

/** Zoom by factor `f` keeping the screen point `s` fixed. */
export function zoomAt(v: View, s: Pt, f: number): View {
  const k = Math.min(MAX_K, Math.max(MIN_K, v.k * f)), w = toWorld(v, s);
  return { k, x: w[0] - s[0] / k, y: w[1] - s[1] / k };
}
export const panBy = (v: View, dx: number, dy: number): View => ({ ...v, x: v.x - dx / v.k, y: v.y - dy / v.k });

/** Fit a world box into a w×h screen with relative padding. */
export function fit(b: Box, w: number, h: number, pad = 0.08): View {
  const bw = Math.max(b[2] - b[0], 1), bh = Math.max(b[3] - b[1], 1);
  const k = Math.min(MAX_K, Math.max(MIN_K, Math.min((w * (1 - 2 * pad)) / bw, (h * (1 - 2 * pad)) / bh)));
  return { k, x: (b[0] + b[2]) / 2 - w / 2 / k, y: (b[1] + b[3]) / 2 - h / 2 / k };
}

/** Visible world box. */
export const visibleBox = (v: View, w: number, h: number): Box => [v.x, v.y, v.x + w / v.k, v.y + h / v.k];

/** Human scale label for the status bar, e.g. '1:50' on a 96 dpi screen. */
export function scaleLabel(v: View, dpi = 96): string {
  const mmPerPx = 25.4 / dpi, ratio = 1 / (v.k * mmPerPx);
  const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  const n = nice.reduce((a, b) => (Math.abs(Math.log(b / ratio)) < Math.abs(Math.log(a / ratio)) ? b : a));
  return `1:${n}`;
}
