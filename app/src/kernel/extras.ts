// Per-storey slabs, roofs and stairs (baseline for the building model, which refines them across levels).
// Slabs follow the outer core or finish boundary of the walls (or an explicit loop) with holes; roofs are
// generated from the footprint bounding box plus overhang (gable/hip/mono/flat); stairs get an outline from
// their path and risers from the storey height, with Polish WT §68–70 checks as warnings.
import type { Cell, KRoof, KSlab, KStair, LevelDef, Loop, SolvedRoof, SolvedSlab, SolvedStair, Status } from './api';
import { cell, src } from './cells';
import { add, area, bbox, dist, lineIntersect, mul, sub, unit, type V } from './geom';
import { fmt, fmtPl, type Problems } from './problems';
import { m2, m3dec, qmm } from './tolerance';

const q = (p: V): [number, number] => [qmm(p[0]), qmm(p[1])];

export function solveSlabs(slabs: KSlab[], outer: { finish: V[] | null; core: () => V[] | null }, level: LevelDef, geoStatus: Status, probs: Problems): SolvedSlab[] {
  return slabs.map(s => {
    let outline: V[] = [];
    if ('loop' in s.boundary) outline = s.boundary.loop as V[];
    else {
      const o = s.boundary.follow === 'outer-core' ? outer.core() : outer.finish;
      if (!o) probs.warn('slab-no-boundary', [s.id], `${s.id}: walls do not form a closed outline to follow`, `${s.id}: ściany nie tworzą zamkniętego obrysu`);
      outline = o ?? [];
    }
    const holes = (s.holes ?? []).map(h => h.map(p => q(p as V)));
    const a = area(outline) - holes.reduce((t, h) => t + area(h as V[]), 0);
    const thick = cell(s.thickness.value, src(s.thickness, `slabs/${s.id}/thickness`));
    const geo = { status: 'loop' in s.boundary ? 'project' as Status : geoStatus };
    const ar = cell(m2(a), geo);
    return {
      id: s.id, outline: outline.map(q), holes, thickness: thick,
      top: cell(level.elevation.value, src(level.elevation, 'level/elevation')),
      area_m2: ar, volume_m3: cell(m3dec((a * s.thickness.value) / 1e9), ar, thick),
      status: cell(0, geo, thick).status,
    };
  });
}

export function solveRoofs(roofs: KRoof[], footprint: V[] | null, level: LevelDef, geoStatus: Status, probs: Problems): SolvedRoof[] {
  return roofs.map(r => {
    const fp = (r.footprint as V[] | undefined) ?? footprint ?? [];
    const st: Cell<unknown>[] = [cell(0, src(r.pitchDeg)), cell(0, src(r.overhang)), cell(0, { status: r.footprint ? 'project' : geoStatus })];
    if (fp.length < 3) {
      probs.warn('roof-no-footprint', [r.id], `${r.id}: no footprint – walls do not close`, `${r.id}: brak obrysu dachu – ściany nie są zamknięte`);
      return { id: r.id, outline: [], planes: [], pitchDeg: cell(r.pitchDeg.value, ...st), ridge: cell(0, ...st), slopeArea_m2: cell(0, ...st), status: cell(0, ...st).status };
    }
    const [x0, y0, x1, y1] = bbox(fp);
    if (Math.abs(area(fp) - (x1 - x0) * (y1 - y0)) > 1) probs.info('roof-footprint-simplified', [r.id], `${r.id}: roof generated over the footprint's bounding rectangle`, `${r.id}: dach wygenerowano nad prostokątem obejmującym obrys`);
    const ov = r.overhang.value, X0 = x0 - ov, Y0 = y0 - ov, X1 = x1 + ov, Y1 = y1 + ov;
    const z = level.elevation.value + level.wallTop.value;
    const t = Math.tan((Math.max(0, Math.min(89, r.pitchDeg.value)) * Math.PI) / 180);
    const along = r.ridgeAxis ?? (X1 - X0 >= Y1 - Y0 ? 'x' : 'y');
    const span = along === 'x' ? Y1 - Y0 : X1 - X0;
    type P3 = [number, number, number];
    const P = (x: number, y: number, h: number): P3 => [qmm(x), qmm(y), qmm(h)];
    let planes: P3[][] = [], rise = 0;
    if (r.kind === 'flat') planes = [[P(X0, Y0, z), P(X1, Y0, z), P(X1, Y1, z), P(X0, Y1, z)]];
    else if (r.kind === 'mono') {
      rise = span * t;
      planes = along === 'x' ? [[P(X0, Y0, z + rise), P(X1, Y0, z + rise), P(X1, Y1, z), P(X0, Y1, z)]] : [[P(X0, Y0, z + rise), P(X1, Y0, z), P(X1, Y1, z), P(X0, Y1, z + rise)]];
    } else {
      rise = (span / 2) * t;
      const zr = z + rise;
      if (along === 'x') {
        const ym = (Y0 + Y1) / 2, inset = r.kind === 'hip' ? Math.min(span / 2, (X1 - X0) / 2) : 0;
        const rx0 = X0 + inset, rx1 = X1 - inset;
        planes = [[P(X0, Y0, z), P(X1, Y0, z), P(rx1, ym, zr), P(rx0, ym, zr)], [P(X1, Y1, z), P(X0, Y1, z), P(rx0, ym, zr), P(rx1, ym, zr)]];
        if (r.kind === 'hip') planes.push([P(X0, Y1, z), P(X0, Y0, z), P(rx0, ym, zr)], [P(X1, Y0, z), P(X1, Y1, z), P(rx1, ym, zr)]);
      } else {
        const xm = (X0 + X1) / 2, inset = r.kind === 'hip' ? Math.min(span / 2, (Y1 - Y0) / 2) : 0;
        const ry0 = Y0 + inset, ry1 = Y1 - inset;
        planes = [[P(X0, Y1, z), P(X0, Y0, z), P(xm, ry0, zr), P(xm, ry1, zr)], [P(X1, Y0, z), P(X1, Y1, z), P(xm, ry1, zr), P(xm, ry0, zr)]];
        if (r.kind === 'hip') planes.push([P(X0, Y0, z), P(X1, Y0, z), P(xm, ry0, zr)], [P(X1, Y1, z), P(X0, Y1, z), P(xm, ry1, zr)]);
      }
    }
    const plan = (X1 - X0) * (Y1 - Y0), cos = Math.cos((r.pitchDeg.value * Math.PI) / 180);
    const slope = r.kind === 'flat' || cos <= 0 ? plan : plan / cos;
    return {
      id: r.id, outline: [P(X0, Y0, 0), P(X1, Y0, 0), P(X1, Y1, 0), P(X0, Y1, 0)].map(p => [p[0], p[1]] as [number, number]),
      planes: planes.map(o => ({ outline3d: o })), pitchDeg: cell(r.pitchDeg.value, ...st), ridge: cell(qmm(z + rise), ...st, cell(0, src(level.wallTop))),
      slopeArea_m2: cell(m2(slope), ...st), status: cell(0, ...st).status,
    };
  });
}

export function solveStairs(stairs: KStair[], level: LevelDef, probs: Problems): SolvedStair[] {
  return stairs.map(s => {
    const path = s.path as V[];
    const w = s.width.value;
    const H = level.ceiling.value + level.slab.value;   // floor-to-floor estimate; the building model refines it
    const risers = s.risers && s.risers > 0 ? Math.round(s.risers) : Math.max(1, Math.ceil(H / 175));
    const riser = H / risers;
    const st = [src(s.width), src(s.going), src(level.ceiling), src(level.slab)];
    const outline = path.length >= 2 ? strip(path, w) : [];
    const runLen = path.reduce((t, p, i) => (i ? t + dist(path[i - 1], p) : 0), 0);
    if (riser > 190) probs.warn('stair-rule', [s.id], `${s.id}: riser ${fmt(riser)} mm exceeds 190 mm (WT §68)`, `${s.id}: wysokość stopnia ${fmtPl(riser)} mm przekracza 190 mm (WT §68)`);
    const step = 2 * riser + s.going.value;
    if (step < 600 || step > 650) probs.warn('stair-rule', [s.id], `${s.id}: 2h + s = ${fmt(step)} mm outside 600–650 mm (WT §69)`, `${s.id}: 2h + s = ${fmtPl(step)} mm poza zakresem 600–650 mm (WT §69)`);
    if (w < 800) probs.warn('stair-rule', [s.id], `${s.id}: flight width ${fmt(w)} mm below 800 mm (WT §68)`, `${s.id}: szerokość biegu ${fmtPl(w)} mm poniżej 800 mm (WT §68)`);
    if (runLen + 1 < (risers - 1) * s.going.value) probs.warn('stair-rule', [s.id], `${s.id}: path ${fmt(runLen)} mm is shorter than ${risers - 1} goings`, `${s.id}: linia biegu ${fmtPl(runLen)} mm krótsza niż ${risers - 1} stopni`);
    return { id: s.id, outline, risers, riser: cell(qmm(riser), ...st), going: cell(s.going.value, src(s.going)), status: cell(0, ...st).status };
  });
}

/** Outline of a polyline swept with width w (mitred corners). */
function strip(path: V[], w: number): Loop {
  const h = w / 2;
  const offs = (sgn: 1 | -1): V[] => path.map((p, i) => {
    const dPrev = i > 0 ? unit(sub(p, path[i - 1])) : null, dNext = i + 1 < path.length ? unit(sub(path[i + 1], p)) : null;
    const nrm = (d: V): V => [-d[1] * sgn, d[0] * sgn];
    if (!dPrev) return add(p, mul(nrm(dNext!), h));
    if (!dNext) return add(p, mul(nrm(dPrev), h));
    const x = lineIntersect(add(p, mul(nrm(dPrev), h)), dPrev, add(p, mul(nrm(dNext), h)), dNext);
    return x ?? add(p, mul(nrm(dNext), h));
  });
  return [...offs(1), ...offs(-1).reverse()].map(q);
}
