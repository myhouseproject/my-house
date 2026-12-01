// Tolerances and integer topology (system-design §2.2, E11-F01-S02). One place for every constant.
// Lengths are millimetres quantised to 0.1 mm; every topological decision (equal? on face? touching?) is
// taken on integers in units of 0.1 mm (`Q`), so equality is exact and slivers cannot appear from rounding.
import { TOL } from './api';
export { TOL };

/** Integer units per millimetre. */
export const Q = Math.round(1 / TOL.quantum);
/** Coincidence tolerance in integer units (0.5 mm → 5). */
export const COINCIDE_Q = Math.round(TOL.coincide * Q);
/** Join search distance in integer units (2 mm → 20). */
export const JOIN_Q = Math.round(TOL.joinSearch * Q);
/** Faces with an area below this are slivers (reported as info, never as rooms). 0.01 m² in mm². */
export const SLIVER_MM2 = 10_000;
/** Area tolerance for evidence checks (m²), as in the parity rule ± 0.01 m². */
export const AREA_TOL_M2 = 0.01;

/** mm → integer units (round half away from zero, deterministic for negative values). */
export function toQ(mm: number): number {
  if (!Number.isFinite(mm)) return 0;
  const v = mm * Q;
  const r = v < 0 ? -Math.round(-v) : Math.round(v);
  return r === 0 ? 0 : r;                     // no -0
}
/** integer units → mm. */
export const fromQ = (u: number): number => (u === 0 ? 0 : u / Q);
/** Quantise a millimetre value to the 0.1 mm policy (idempotent: q(q(x)) === q(x)). */
export const qmm = (mm: number): number => fromQ(toQ(mm));
/** Equal within the coincidence tolerance (decided on integers). */
export const coincide = (a: number, b: number): boolean => Math.abs(toQ(a) - toQ(b)) <= COINCIDE_Q;
/** Round m² to 3 decimals (quantity take-off precision). */
export const m2 = (mm2: number): number => { const r = Math.round(mm2 / 1e3) / 1e3; return r === 0 ? 0 : r; };
/** Round m to 3 decimals. */
export const m3dec = (v: number): number => { const r = Math.round(v * 1e3) / 1e3; return r === 0 ? 0 : r; };
