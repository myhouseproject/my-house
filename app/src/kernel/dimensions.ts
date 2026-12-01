// Driving dimensions (E11-F04-S02/S03): a measured distance between two faces drives ONE free parameter –
// the line of an axis wall (and its collinear run) – solved by 1-D propagation along the chain:
// free = target − Σ(other terms). Choice by priority: the `drives` override if given; otherwise never an
// exterior wall, never a measured/ordered line, never a line already driven; partition before structural.
// When no free parameter is left, the disagreement is reported as an over-constraint with its residual –
// never silently distributed.
import type { Cell, DimensionResult, DrivingDimension, KWall, ParamPath, Status, WallType } from './api';
import { cell, weakestStatus } from './cells';
import { fmt, fmtPl, type Problems } from './problems';
import { KIND_PRIORITY, faceKey, faceStatus, resolveType, type RType } from './walls';
import { qmm } from './tolerance';

export interface DriveResult { lines: Map<string, number>; lineStatus: Map<string, Status>; driven: Record<ParamPath, Cell>; pending: { dim: DrivingDimension; drove?: ParamPath }[] }

const PROTECTED: Status[] = ['measured', 'ordered'];
export const linePath = (id: string): ParamPath => `walls/${id}/line`;

export function solveDimensions(walls: KWall[], types: Map<string, WallType>, dims: DrivingDimension[], probs: Problems): DriveResult {
  const byId = new Map(walls.map(w => [w.id, w]));
  const rtypes = new Map<string, RType>();
  const rt = (w: KWall) => { let t = rtypes.get(w.id); if (!t) { t = resolveType(w, types, probs); rtypes.set(w.id, t); } return t; };
  const lines = new Map<string, number>(), lineStatus = new Map<string, Status>();
  const driven: Record<ParamPath, Cell> = {};
  const fixed = new Set<string>();         // walls whose line was set by a dimension
  const run = (w: KWall) => walls.filter(x => x.group === w.group && x.axis === w.axis && x.line && w.line && Math.abs(x.line.value - w.line.value) < 0.5);
  const lineOf = (w: KWall) => lines.get(w.id) ?? w.line?.value ?? 0;
  const statusOf = (w: KWall) => lineStatus.get(w.id) ?? w.line?.status ?? 'derived';
  const pending: DriveResult['pending'] = [];

  const valid = dims.filter(d => {
    const A = byId.get(d.a.wall), B = byId.get(d.b.wall);
    if (!A || !B) { probs.error('dimension-unresolved', [d.id], `${d.id}: unknown wall ${!A ? d.a.wall : d.b.wall}`, `${d.id}: nieznana ściana ${!A ? d.a.wall : d.b.wall}`); return false; }
    const perp = d.axis === 'x' ? 'y' : 'x';
    if (A.axis !== perp || B.axis !== perp) { probs.error('dimension-unsupported', [d.id, A.id, B.id], `${d.id}: both faces must belong to walls running along ${perp} to measure ${d.axis}`, `${d.id}: obie ściany muszą biec wzdłuż ${perp}, aby mierzyć ${d.axis}`); return false; }
    if (!Number.isFinite(d.target.value) || d.target.value < 0) { probs.error('dimension-bad-target', [d.id], `${d.id}: target must be ≥ 0`, `${d.id}: wymiar musi być ≥ 0`); return false; }
    return true;
  });
  // choose the driven wall per dimension, then order by dependency (reference wall driven first)
  const pick = new Map<string, { drive: KWall | null; ref: KWall }>();
  const claimed = new Map<string, string>();
  for (const d of [...valid].sort((x, y) => x.id.localeCompare(y.id))) {
    const A = byId.get(d.a.wall)!, B = byId.get(d.b.wall)!;
    let drive: KWall | null = null;
    if (d.drives) {
      const m = /^walls\/([^/]+)\/line$/.exec(d.drives);
      const w = m ? byId.get(m[1]) : undefined;
      if (!w || (w !== A && w !== B)) probs.error('dimension-bad-drives', [d.id], `${d.id}: drives must be the line of ${A.id} or ${B.id}`, `${d.id}: parametr sterowany musi być osią ${A.id} lub ${B.id}`);
      else drive = w;
    } else {
      const cands = [B, A].filter(w => w.kind !== 'exterior' && !PROTECTED.includes(w.line?.status ?? 'derived') && !claimed.has(w.id));
      cands.sort((x, y) => KIND_PRIORITY[x.kind] - KIND_PRIORITY[y.kind]);
      drive = cands[0] ?? null;
    }
    if (drive) { if (claimed.has(drive.id) && !d.drives) drive = null; else claimed.set(drive.id, d.id); }
    pick.set(d.id, { drive, ref: drive === A ? B : A });
  }
  const order: DrivingDimension[] = [];
  const state = new Map<string, 0 | 1 | 2>();
  const drivenBy = new Map<string, string>();
  for (const [id, p] of pick) if (p.drive) drivenBy.set(p.drive.id, id);
  const dimById = new Map(valid.map(d => [d.id, d]));
  const visit = (d: DrivingDimension): boolean => {
    const s = state.get(d.id);
    if (s === 2) return true;
    if (s === 1) { probs.error('cycle', [d.id], `${d.id}: driving dimensions form a cycle`, `${d.id}: wymiary sterujące tworzą cykl`); return false; }
    state.set(d.id, 1);
    const ref = pick.get(d.id)!.ref, dep = drivenBy.get(ref.id);
    if (dep && dep !== d.id) { const dd = dimById.get(dep); if (dd && !visit(dd)) { state.set(d.id, 2); return false; } }
    state.set(d.id, 2); order.push(d);
    return true;
  };
  for (const d of [...valid].sort((x, y) => x.id.localeCompare(y.id))) visit(d);

  for (const d of order) {
    const A = byId.get(d.a.wall)!, B = byId.get(d.b.wall)!;
    const oa = rt(A).faces[faceKey(d.a)] ?? 0, ob = rt(B).faces[faceKey(d.b)] ?? 0;
    const fa = lineOf(A) + oa, fb = lineOf(B) + ob;
    const sign = fb - fa < 0 ? -1 : 1;
    const { drive } = pick.get(d.id)!;
    const ins: Status[] = [d.target.status, faceStatus(rt(A), faceKey(d.a)), faceStatus(rt(B), faceKey(d.b))];
    if (!drive || fixed.has(drive.id)) {
      const residual = qmm(Math.abs(fb - fa) - d.target.value);
      if (Math.abs(residual) >= 0.05) {
        probs.error('over-constrained', [d.id, A.id, B.id],
          `${d.id}: measured ${fmt(d.target.value)} mm but the model gives ${fmt(Math.abs(fb - fa))} mm (residual ${fmt(residual)} mm); no free parameter – pick a claim, mark one as an error or re-measure`,
          `${d.id}: pomiar ${fmtPl(d.target.value)} mm, a model daje ${fmtPl(Math.abs(fb - fa))} mm (różnica ${fmtPl(residual)} mm); brak wolnego parametru – wybierz twierdzenie, oznacz błędny pomiar albo zmierz ponownie`,
          { residual_mm: residual, params: [linePath(A.id), linePath(B.id), `dimensions/${d.id}/target`] });
      }
      pending.push({ dim: d });
      continue;
    }
    const ref = drive === A ? B : A;
    const refFace = drive === A ? fb : fa;
    const newFace = drive === A ? refFace - sign * d.target.value : refFace + sign * d.target.value;
    const newLine = qmm(newFace - (drive === A ? oa : ob));
    const st = weakestStatus([...ins, statusOf(ref)]);
    for (const w of run(drive)) {
      lines.set(w.id, newLine); lineStatus.set(w.id, st); fixed.add(w.id);
      driven[linePath(w.id)] = cell(newLine, { status: st, from: [`dimensions/${d.id}/target`, linePath(ref.id)] });
    }
    fixed.add(ref.id);
    pending.push({ dim: d, drove: linePath(drive.id) });
  }
  return { lines, lineStatus, driven, pending };
}

/** Residual report after the walls are solved: actual distance between the two faces. */
export function dimensionResults(pending: DriveResult['pending'], faceCoord: (f: DrivingDimension['a'], axis: 'x' | 'y') => { v: number; status: Status } | null): DimensionResult[] {
  return pending.map(({ dim, drove }) => {
    const fa = faceCoord(dim.a, dim.axis), fb = faceCoord(dim.b, dim.axis);
    const actual = fa && fb ? qmm(Math.abs(fb.v - fa.v)) : 0;
    return {
      id: dim.id,
      target: cell(dim.target.value, { status: dim.target.status, from: [`dimensions/${dim.id}/target`] }),
      actual: cell(actual, { status: fa?.status ?? 'derived' }, { status: fb?.status ?? 'derived' }),
      ...(drove ? { drove } : {}),
      residual_mm: qmm(actual - dim.target.value),
    };
  });
}
