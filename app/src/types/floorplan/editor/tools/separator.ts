// Room separator tool (house test: split the kitchen from the living room without a wall). A separator is a line
// with no thickness that divides one closed area into two rooms (Revit "room separation line", ArchiCAD zone
// boundary). Click the start, then click the end or type the length ⏎ (Tab → angle); End = to the next wall.
// An end that stops in the open room is carried on to the next wall along the line (one clicked outside the
// building is trimmed back to the wall it crossed) – a separator that touches no
// wall divides nothing. One floorplan.addSeparator per line; the room stays on the larger part and the other part
// gets a new room (same rule as a new wall).
import type { PlanSolution } from '../../../../kernel/api';
import type { DItem, PointerInfo, Pt, Tool, ToolAction, ValueField } from '../../../../sdk/ui';
import { add, dist, fromScreenAngle, mul, norm, parseLengthExpr, parseNumber, pointInPolygon, rpt, screenAngle, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import { axisDir, toNextWall } from '../walldraw';
import type { PlanToolCtx } from './context';
import { T } from './context';

export interface StoredSeparator { id: string; a: Pt; b: Pt }
const MIN_MM = 50;

const onSegment = (p: Pt, a: Pt, b: Pt, tol: number) => {
  const d = sub(b, a), L2 = d[0] * d[0] + d[1] * d[1];
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L2)) : 0;
  return dist(p, add(a, mul(d, t))) <= tol;
};
/** Does the point touch a wall (inside or on its outline) or another separator? */
function touches(sol: PlanSolution, seps: readonly StoredSeparator[], p: Pt, tol = 2): boolean {
  for (const w of sol.walls) {
    if (pointInPolygon(p, w.outline)) return true;
    for (let i = 0; i < w.outline.length; i++) if (onSegment(p, w.outline[i], w.outline[(i + 1) % w.outline.length], tol)) return true;
  }
  return seps.some(s => onSegment(p, s.a, s.b, tol));
}

/** The separator a→b with each free end (touching no wall and no separator) carried on to the next wall along the
 *  line. `free` = ends that found no wall. Exported for tests. */
export function reachWalls(sol: PlanSolution, seps: readonly StoredSeparator[], a: Pt, b: Pt): { a: Pt; b: Pt; free: number } {
  let free = 0;
  const reach = (p: Pt, from: Pt): Pt => {
    if (touches(sol, seps, p)) return p;
    const hit = toNextWall(sol, p, norm(sub(p, from)));
    if (hit) return rpt(hit.at);
    // clicked just outside the building: trim back to the first wall the line crosses on its way in
    const back = toNextWall(sol, p, norm(sub(from, p)));
    if (back && back.t < dist(p, from)) return rpt(back.at);
    free++; return p;
  };
  const a2 = reach(a, b), b2 = reach(b, a);
  return { a: a2, b: b2, free };
}

export class SeparatorTool implements Tool {
  readonly id = 'separator';
  private start: Pt | null = null;
  private cursor: Pt | null = null;
  private typed: { length?: string; angle?: string } = {};
  constructor(private ctx: PlanToolCtx, private separators: () => readonly StoredSeparator[]) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    return this.start
      ? t('Kliknij koniec linii na ścianie naprzeciw albo wpisz długość ⏎ · End = do ściany · Esc anuluje', 'Click the end on the opposite wall or type the length ⏎ · End = to the wall · Esc cancels')
      : t('Linia podziału pomieszczeń · dzieli pomieszczenie bez ściany (np. kuchnia / salon) · kliknij początek na ścianie', 'Room separator · divides a room without a wall (e.g. kitchen / living room) · click the start on a wall');
  }
  anchor() { return this.start ?? undefined; }
  snaps() { return true; }
  busy() { return !!this.start; }
  move(p: PointerInfo) { this.cursor = p.at; }
  up(p: PointerInfo) {
    const pt = rpt(p.at);
    if (!this.start) { this.start = pt; this.typed = {}; return; }
    if (dist(this.start, pt) < 10) { this.cancel(); return; }
    const err = this.commit(pt);
    if (err) this.ctx.notify(err);
  }
  cancel() { if (this.start) { this.start = null; this.typed = {}; return true; } return false; }
  typing(values: Record<string, string>) { this.typed = { ...(values.length?.trim() ? { length: values.length } : {}), ...(values.angle?.trim() ? { angle: values.angle } : {}) }; }

  private dir(): Pt { return this.start && this.cursor && dist(this.cursor, this.start) > 1 ? norm(sub(this.cursor, this.start)) : [1, 0]; }
  private end(values = this.typed): Pt | string | null {
    if (!this.start) return null;
    if (values.length === undefined && values.angle === undefined) return this.cursor;
    let dir = values.angle === undefined ? axisDir(this.dir()) : null;
    if (values.angle !== undefined) { const a = parseNumber(values.angle); if (a === null) return T(this.ctx)('Kąt w stopniach, np. 90', 'Angle in degrees, e.g. 90'); dir = fromScreenAngle(a); }
    const cur = this.cursor ? dist(this.cursor, this.start) : 0;
    let len = cur;
    if (values.length !== undefined) { const r = parseLengthExpr(values.length); if (!r.ok) return r.error[this.ctx.locale()]; len = r.relative ? cur + r.mm : r.mm; }
    return add(this.start, mul(dir!, len));
  }

  private commit(end: Pt): string | null {
    const t = T(this.ctx), a = this.start!;
    if (dist(a, end) < MIN_MM) return t(`Za krótka linia – najkrótsza to ${MIN_MM} mm`, `Line too short – the minimum is ${MIN_MM} mm`);
    const r = reachWalls(this.ctx.sol(), this.separators(), a, rpt(end));
    this.ctx.emit({ type: 'floorplan.addSeparator', payload: { a: rpt(r.a), b: rpt(r.b) } });
    this.start = null; this.typed = {};
    return r.free ? t('Linia nie dochodzi do ściany na jednym końcu, więc jeszcze nie dzieli pomieszczenia.', 'The line does not reach a wall at one end, so it does not divide the room yet.') : null;
  }

  submit(values: Record<string, string>): string | null {
    if (!this.start) return T(this.ctx)('Najpierw kliknij początek linii', 'Click the start of the line first');
    const e = this.end({ ...(values.length !== undefined ? { length: values.length } : {}), ...(values.angle !== undefined ? { angle: values.angle } : {}) });
    if (typeof e === 'string') return e;
    if (!e) return T(this.ctx)('Kliknij koniec linii', 'Click the end of the line');
    return this.commit(e);
  }
  actions(): ToolAction[] { return this.start ? [{ id: 'toWall', label: { pl: 'Do ściany', en: 'To wall' }, key: 'End' }] : []; }
  action(id: string): string | null {
    if (id !== 'toWall' || !this.start) return null;
    let dir = axisDir(this.dir());
    if (this.typed.angle !== undefined) { const a = parseNumber(this.typed.angle); if (a !== null) dir = fromScreenAngle(a); }
    const hit = toNextWall(this.ctx.sol(), this.start, dir);
    if (!hit || hit.t < 10) return T(this.ctx)('W tym kierunku nie ma ściany', 'No wall in this direction');
    return this.commit(hit.at);
  }

  fields(): ValueField[] {
    if (!this.start) return [];
    const l = this.ctx.locale();
    return [
      { id: 'length', kind: 'length', label: { pl: 'Długość', en: 'Length' }, live: fmtNum(this.cursor ? dist(this.cursor, this.start) : 0, l) },
      { id: 'angle', kind: 'angle', label: { pl: 'Kąt °', en: 'Angle °' }, live: fmtNum(screenAngle(this.dir()), l) },
    ];
  }
  overlay(): DItem[] {
    const e = this.end();
    if (!this.start || !e || typeof e === 'string' || dist(this.start, e) < 1) return [];
    return [
      { k: 'path', pts: [this.start, e], style: { stroke: '#1E4E8C', width: 2, dash: [8, 4] } },
      { k: 'dim', a: this.start, b: e, offset: 250, text: `${fmtNum(dist(this.start, e), this.ctx.locale())} · ${fmtNum(screenAngle(sub(e, this.start)), this.ctx.locale())}°`, color: '#1E4E8C', emphasis: true },
    ];
  }
}
