// Stairs (E11-F02-S07): straight / L / U between two levels along a walking-line path. Risers are computed from
// the level heights (unless given); Polish WT 2002 (Dz.U. 2019 poz. 1065) checks for single-family houses are
// reported as warnings (Problems), never blocks:
//   §68 ust. 1 – usable flight width ≥ 0.80 m, landing ≥ 0.80 m, riser ≤ 0.19 m (budynek jednorodzinny)
//   §68 ust. 3 – tread proportion 2h + s = 0.60…0.65 m
//   §69 ust. 1 – at most 17 steps per flight (does not apply to single-family houses → info)
//   headroom   – clear height above flights ≥ 2.00 m: the slab above needs a void over the stair
import type { KProblem, KStair, Loop, PlanSolution, Pt, SolvedStair } from '../api';
import { cell, problem, weakestStatus } from './cells';
import { area, ccw, q, rectsOutline } from './geom';

export interface Tread { outline: Loop; z: number }
export interface SolvedStairEx extends SolvedStair {
  kind: KStair['kind']; from: string; to: string; width: number; rise: number;
  flights: number[];               // steps per flight
  treads: Tread[];                 // walkable treads (top of tread, mm above ±0) – scene
  landings: Tread[];
}

export const WT = { maxRiser: 190, minWidth: 800, minLanding: 800, stepRule: [600, 650] as [number, number], maxStepsPerFlight: 17, headroom: 2000 } as const;

/** Rectangle of width w centred on the segment a→b (any direction). */
function band(a: Pt, b: Pt, w: number, extendStart = 0, extendEnd = 0): Loop {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, nx = -uy * w / 2, ny = ux * w / 2;
  const s: Pt = [a[0] - ux * extendStart, a[1] - uy * extendStart], e: Pt = [b[0] + ux * extendEnd, b[1] + uy * extendEnd];
  return ccw([[s[0] + nx, s[1] + ny], [s[0] - nx, s[1] - ny], [e[0] - nx, e[1] - ny], [e[0] + nx, e[1] + ny]].map(([x, y]) => [q(x), q(y)] as Pt));
}

export function solveStair(stair: KStair, from: PlanSolution, to: PlanSolution | undefined): { stair: SolvedStairEx; problems: KProblem[]; void: Loop } {
  const problems: KProblem[] = [];
  const warn = (code: string, en: string, pl: string, severity: KProblem['severity'] = 'warning') => problems.push(problem(code, severity, `Stair ${stair.id}: ${en}`, `Schody ${stair.id}: ${pl}`, [stair.id]));
  const z0 = from.level.elevation.v;
  if (!to) warn('stair-no-target', `target level ${stair.to} not found`, `nie znaleziono kondygnacji docelowej ${stair.to}`, 'error');
  const rise = Math.max(0, (to?.level.elevation.v ?? z0) - z0);
  if (to && rise <= 0) warn('stair-rise', `target level ${stair.to} is not above ${from.level.id}`, `kondygnacja ${stair.to} nie leży nad ${from.level.id}`, 'error');
  const width = stair.width.value, going = stair.going.value;
  let n = stair.risers && stair.risers > 0 ? Math.round(stair.risers) : Math.max(1, Math.ceil(rise / WT.maxRiser - 1e-9));
  if (!stair.risers) {
    // prefer the riser count whose 2h + s is closest to 625 mm, without exceeding the max riser
    let best = n, score = Infinity;
    for (let k = n; k <= n + 3; k++) { const s = Math.abs(2 * (rise / k) + going - 625); if (s < score - 1e-9) { score = s; best = k; } }
    n = best;
  }
  const h = rise / n;
  const path = stair.path.length >= 2 ? stair.path : [[0, 0], [0, (n - 1) * going]] as Pt[];
  const segs = path.slice(1).map((b, i) => ({ a: path[i], b, len: Math.hypot(b[0] - path[i][0], b[1] - path[i][1]) }));
  const expected = stair.kind === 'straight' ? 1 : stair.kind === 'L' ? 2 : 3;
  if (segs.length !== expected) warn('stair-path', `${stair.kind} stair needs ${expected + 1} path points, got ${path.length}`, `schody ${stair.kind} wymagają ${expected + 1} punktów linii biegu, podano ${path.length}`, 'error');
  // flights: straight = the one segment; L = both segments minus half a landing at the corner; U = 1st and 3rd segment,
  // the middle segment crosses the landing.
  const flightSegs = stair.kind === 'U' && segs.length >= 3 ? [segs[0], segs[2]] : segs;
  const landingCut = (i: number) => (stair.kind === 'straight' ? 0 : stair.kind === 'L' ? width / 2 : (i === 0 ? width / 2 : width / 2));
  const lengths = flightSegs.map((s, i) => Math.max(0, s.len - landingCut(i)));
  const available = lengths.reduce((a, b) => a + b, 0);
  const landingCount = stair.kind === 'straight' ? 0 : 1;
  const treadsTotal = Math.max(0, n - 1 - landingCount);
  // distribute treads over flights proportionally to their length
  const flights: number[] = [];
  let left = treadsTotal;
  lengths.forEach((L, i) => { const k = i === lengths.length - 1 ? left : Math.min(left, Math.round((treadsTotal * L) / (available || 1))); flights.push(k); left -= k; });
  if (treadsTotal * going > available + 0.5) warn('stair-run', `${treadsTotal} treads × ${going} mm need ${Math.round(treadsTotal * going)} mm, the path gives ${Math.round(available)} mm`, `${treadsTotal} stopni × ${going} mm wymaga ${Math.round(treadsTotal * going)} mm, linia biegu ma ${Math.round(available)} mm`);
  if (h > WT.maxRiser + 0.05) warn('stair-rule', `riser ${h.toFixed(1)} mm > 190 mm (WT §68)`, `wysokość stopnia ${h.toFixed(1).replace('.', ',')} mm > 190 mm (WT §68)`);
  if (width < WT.minWidth) warn('stair-rule', `flight width ${width} mm < 800 mm (WT §68)`, `szerokość biegu ${width} mm < 800 mm (WT §68)`);
  const step = 2 * h + going;
  if (step < WT.stepRule[0] - 0.05 || step > WT.stepRule[1] + 0.05) warn('stair-rule', `2h + s = ${step.toFixed(0)} mm outside 600–650 mm (WT §68)`, `2h + s = ${step.toFixed(0)} mm poza zakresem 600–650 mm (WT §68)`);
  if (flights.some(k => k + 1 > WT.maxStepsPerFlight)) warn('stair-rule', `more than 17 steps in one flight (WT §69 – not binding for single-family houses)`, `więcej niż 17 stopni w jednym biegu (WT §69 – nie dotyczy budynków jednorodzinnych)`, 'info');
  // geometry: treads along each flight, landings at the turns
  const treads: Tread[] = [], landings: Tread[] = [], rects: Loop[] = [];
  let stepNo = 0;
  flightSegs.forEach((s, fi) => {
    const k = flights[fi] ?? 0;
    if (!k || s.len <= 0) return;
    const ux = (s.b[0] - s.a[0]) / s.len, uy = (s.b[1] - s.a[1]) / s.len;
    const start = fi === 0 ? 0 : landingCut(fi);
    for (let j = 0; j < k; j++) {
      stepNo++;
      const a: Pt = [s.a[0] + ux * (start + j * going), s.a[1] + uy * (start + j * going)];
      const b: Pt = [a[0] + ux * going, a[1] + uy * going];
      treads.push({ outline: band(a, b, width), z: q(z0 + stepNo * h) });
    }
    if (fi < flightSegs.length - 1) stepNo++;                       // the landing takes one riser
  });
  if (stair.kind === 'L' && segs.length >= 2) landings.push({ outline: band(segs[0].b, segs[0].b, width, width / 2, width / 2), z: q(z0 + (flights[0] + 1) * h) });
  if (stair.kind === 'U' && segs.length >= 3) {
    landings.push({ outline: band(segs[1].a, segs[1].b, width, width / 2, width / 2), z: q(z0 + (flights[0] + 1) * h) });
    if (segs[1].len + width < 2 * width - 0.5) warn('stair-rule', 'landing narrower than the two flights', 'spocznik węższy niż dwa biegi');
  }
  for (const s of segs) rects.push(band(s.a, s.b, width, stair.kind === 'straight' ? 0 : width / 2, stair.kind === 'straight' ? 0 : width / 2));
  const axisAligned = segs.every(s => Math.abs(s.a[0] - s.b[0]) < 0.05 || Math.abs(s.a[1] - s.b[1]) < 0.05);
  const outline = rects.length === 1 ? rects[0] : axisAligned ? rectsOutline(rects) : rects[0];
  const status = weakestStatus([stair.width.status, stair.going.status, from.level.elevation.status, to?.level.elevation.status]);
  return {
    stair: {
      id: stair.id, kind: stair.kind, from: from.level.id, to: stair.to, width, rise: q(rise), outline, risers: n,
      riser: cell(Math.round(h * 10) / 10, status), going: cell(going, stair.going.status, [`stairs/${stair.id}/going`]),
      flights, treads, landings, status,
    },
    problems,
    void: area(outline) > 0 ? outline : [],
  };
}
