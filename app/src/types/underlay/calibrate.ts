// Calibration math (E14-F01-S02..S04): two-point / scale-bar / declared scale, check-pair residual, declared vs
// measured scale, rotation by aligning a line to horizontal, and the px → mm affine transform. Pure.
import type { Pt, UnderlayPage, UnderlayPayload, UnderlayProvenance } from './model';

export const MM_PER_PT = 25.4 / 72;                // 1 PDF point in mm at 1:1
const r = (v: number, d = 4) => { const f = 10 ** d; return Math.round(v * f) / f; };
export const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Rotation that makes the line a→b horizontal, in (−90°, 90°] so the page never turns upside down. */
export function alignAngle(a: Pt, b: Pt): number {
  let phi = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (phi > 90) phi -= 180;
  if (phi <= -90) phi += 180;
  return r(-phi, 6) || 0;
}

/** Angle of a→b after rotating by `deg`, measured from the nearest axis (0 = exactly horizontal or vertical). */
export function axisResidualDeg(a: Pt, b: Pt, deg: number): number {
  const phi = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + deg;
  const m = ((phi % 90) + 90) % 90;
  return r(Math.min(m, 90 - m), 4);
}

export interface Solved {
  mmPerPx: number;
  calibrated: boolean;
  measuredScale?: number;                        // 1:n from the picked distance (PDF pages only)
  declared?: number;                             // 1:n stated on the drawing / chosen in declared mode
  deviationPct?: number;                         // (measured − declared) / declared · 100
  residual_mm?: number; residualPct?: number;    // check pair
  rotationResidualDeg?: number;                  // check pair against the nearest axis after rotation
}

/** Scale of a page from its calibration. Uncalibrated PDF pages assume the declared scale or 1:100. */
export function solve(page: UnderlayPage): Solved {
  const c = page.calibration, pdf = page.source.kind === 'pdf';
  let mmPerPx: number, calibrated = false;
  if (c && (c.mode === 'two-point' || c.mode === 'scale-bar') && c.pair && dist(c.pair.a, c.pair.b) > 0) { mmPerPx = c.pair.distance_mm / dist(c.pair.a, c.pair.b); calibrated = true; }
  else if (c?.mode === 'declared' && c.scale && pdf) { mmPerPx = c.scale * MM_PER_PT; calibrated = true; }
  else mmPerPx = pdf ? (page.declaredScale ?? 100) * MM_PER_PT : 1;
  const out: Solved = { mmPerPx: r(mmPerPx, 9), calibrated };
  if (pdf) out.measuredScale = r(mmPerPx / MM_PER_PT, 2);
  const declared = c?.mode === 'declared' ? c.scale : page.declaredScale;
  if (declared) {
    out.declared = declared;
    if (pdf && calibrated && c?.mode !== 'declared') out.deviationPct = r(((mmPerPx / MM_PER_PT - declared) / declared) * 100, 3);
  }
  if (c?.check && calibrated) {
    const got = dist(c.check.a, c.check.b) * mmPerPx;
    out.residual_mm = r(Math.abs(got - c.check.distance_mm), 2);
    out.residualPct = r((out.residual_mm / c.check.distance_mm) * 100, 4);
    out.rotationResidualDeg = axisResidualDeg(c.check.a, c.check.b, page.rotationDeg ?? 0);
  }
  return out;
}

/** px → mm (row-major Mat3): mm = anchor.mm + s·R(θ)·(px − anchor.px). Anchor default: calibration A (or 0,0) → (0,0). */
export function transformOf(page: UnderlayPage, mmPerPx = solve(page).mmPerPx): number[] {
  const th = ((page.rotationDeg ?? 0) * Math.PI) / 180, c = Math.cos(th) * mmPerPx, s = Math.sin(th) * mmPerPx;
  const ap = page.anchor?.px ?? page.calibration?.pair?.a ?? [0, 0], am = page.anchor?.mm ?? [0, 0];
  const tx = am[0] - (c * ap[0] - s * ap[1]), ty = am[1] - (s * ap[0] + c * ap[1]);
  return [r(c, 12), r(-s, 12), r(tx, 6), r(s, 12), r(c, 12), r(ty, 6), 0, 0, 1];
}

export const apply = (m: number[], p: Pt): Pt => [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]];
export function invert(m: number[]): number[] {
  const det = m[0] * m[4] - m[1] * m[3];
  if (!det) throw new Error('singular transform');
  const a = m[4] / det, b = -m[1] / det, c = -m[3] / det, d = m[0] / det;
  return [a, b, -(a * m[2] + b * m[5]), c, d, -(c * m[2] + d * m[5]), 0, 0, 1];
}

const fmtScale = (n: number, locale: 'pl' | 'en') => n.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 1, useGrouping: false });

/** 'z rysunku (PDF s.7, skala 1:98,7)' – the provenance every traced element carries (E14-F01-S06). */
export function provenanceOf(page: UnderlayPage, sv: Solved, sourceId: string): UnderlayProvenance {
  const scale = sv.measuredScale ?? (page.source.kind === 'image' ? r(sv.mmPerPx, 3) : 100);
  const file = page.source.name ?? page.source.blob.split('/').pop() ?? page.source.blob;
  const pl = page.source.kind === 'pdf' ? `z rysunku (PDF s.${page.source.page}, skala 1:${fmtScale(scale, 'pl')})` : `z rysunku (obraz ${file}, ${fmtScale(scale, 'pl')} mm/px)`;
  const en = page.source.kind === 'pdf' ? `from drawing (PDF p.${page.source.page}, scale 1:${fmtScale(scale, 'en')})` : `from drawing (image ${file}, ${fmtScale(scale, 'en')} mm/px)`;
  return { status: 'project', source_status: 'drawing', source_id: sourceId, source: { kind: page.source.kind, page: page.source.page, scale, file }, note: pl, label: { pl, en } };
}

/** The published payload of one page. */
export function payloadOf(page: UnderlayPage, sourceId: string): UnderlayPayload {
  const sv = solve(page), transform = transformOf(page, sv.mmPerPx);
  const c = page.calibration;
  const pair = c?.pair && (c.mode === 'two-point' || c.mode === 'scale-bar') ? c.pair
    : { a: [0, 0] as Pt, b: [page.source.size[0], 0] as Pt, distance_mm: r(page.source.size[0] * sv.mmPerPx, 3) };
  return {
    blob: page.source.blob, page: page.source.page, transform,
    ...(page.crop ? { crop: page.crop } : {}),
    opacity: page.opacity ?? 0.4,
    calibration: { a: pair.a, b: pair.b, distance_mm: pair.distance_mm, residual_mm: sv.residual_mm ?? 0 },
    status: sv.calibrated ? 'project' : 'assumed',
    id: page.id, name: page.name, kind: page.source.kind, size: page.source.size, width: page.source.size[0], height: page.source.size[1],
    ...(page.source.kind === 'pdf' && page.raster ? { image: page.raster.blob } : {}),
    rotationDeg: page.rotationDeg ?? 0, locked: page.locked ?? false, calibrated: sv.calibrated,
    scale: { mmPerPx: sv.mmPerPx, ...(sv.measuredScale !== undefined ? { measured: sv.measuredScale } : {}), ...(sv.declared !== undefined ? { declared: sv.declared } : {}), ...(sv.deviationPct !== undefined ? { deviationPct: sv.deviationPct } : {}) },
    ...(sv.residualPct !== undefined ? { residualPct: sv.residualPct } : {}),
    ...(sv.rotationResidualDeg !== undefined ? { rotationResidualDeg: sv.rotationResidualDeg } : {}),
    provenance: provenanceOf(page, sv, sourceId),
  };
}

/** Common paper sizes (pt) – the declared scale is computed against the page size in points (E14-F01-S03). */
export function paperOf(size: Pt): string | undefined {
  const P: Record<string, Pt> = { A4: [595.3, 841.9], A3: [841.9, 1190.6], A2: [1190.6, 1683.8], A1: [1683.8, 2383.9], A0: [2383.9, 3370.4] };
  const [w, h] = [Math.min(...size), Math.max(...size)];
  return Object.entries(P).find(([, [pw, ph]]) => Math.abs(pw - w) < 3 && Math.abs(ph - h) < 3)?.[0];
}
