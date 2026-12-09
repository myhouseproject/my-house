// Wall tool (E15-F03-S02): click-chain; after the first click type the length ⏎ (Tab → angle) – the wall goes in
// the cursor direction (within 3° of an axis: exactly on it); Shift = ortho (inference engine); location line and
// wall type from the tool options; ends snapped onto a wall face carry snapA/snapB so the kernel makes the L/T join.
// A typed length is kept as typed; only when it already reaches a wall (plaster tolerance) does the end attach to it
// ("do ściany W3"); End = to the next wall along the direction. The chain ends when it
// closes on its start, on a click on the last point (double-click), or on Enter with nothing typed. While a value
// is typed the preview shows the typed length/angle. After the chain ends the last wall's length stays editable.
// One command per wall.
import type { DItem, PointerInfo, Pt, Tool, ToolAction, ValueField } from '../../../../sdk/ui';
import { add, dist, fromScreenAngle, mul, norm, parseLengthExpr, parseNumber, perp, rpt, screenAngle, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import type { FaceData } from '../snapsource';
import { nextId } from '../plan';
import { typeDefOf } from '../presets';
import { axisDir, chainInside, closesChain, snapTypedEnd, toNextWall, wallPlacement, type EndSnap, type KernelReference } from '../walldraw';
import type { PlanToolCtx } from './context';
import { T } from './context';

type Node = { p: Pt; snap?: FaceData };
/** Shortest wall the tool adds (mm). Shorter segments are almost always a slip – a value typed into the wrong field
 *  (an angle of 90 read as 90 mm) or a double click – and leave an invisible sliver in the plan. */
export const MIN_WALL_MM = 50;
const tooShort = (t: (pl: string, en: string) => string, len: number) =>
  t(`Za krótka ściana (${Math.round(len)} mm) – najkrótsza to ${MIN_WALL_MM} mm. Wpisz długość w polu „Długość”, kąt w polu „Kąt”.`,
    `Wall too short (${Math.round(len)} mm) – the minimum is ${MIN_WALL_MM} mm. Type the length in “Length”, the angle in “Angle”.`);
interface Planned { from: Pt; to: Pt; dir: Pt; len: number; snap?: EndSnap; closes: boolean }
/** Ortho lock (F8, rebuild bug 17): every wall runs horizontally or vertically – the cursor direction is set on the
 *  nearest plan axis, for clicks and typed lengths alike. Holding Shift does the same for one move, but cannot be held
 *  while a length is typed. Kept for the session, across tool switches. */
let orthoLock = false;
export const isOrthoLocked = () => orthoLock;
export const setOrthoLock = (on: boolean) => { orthoLock = on; };
/** The nearest plan axis direction. */
export const orthoDir = (d: Pt): Pt => (Math.abs(d[0]) >= Math.abs(d[1]) ? [Math.sign(d[0]) || 1, 0] : [0, Math.sign(d[1]) || 1]);

export class WallTool implements Tool {
  readonly id = 'wall';
  private chain: Node[] = [];
  private cursor: Node | null = null;
  private last: { id: string; a: Pt; dir: Pt; len: number; snapA?: FaceData } | null = null;
  private created: string[] = [];
  /** walls of the current chain with the reference/type they got (re-sided when the chain's orientation changes) */
  private drawn: { id: string; a: Pt; b: Pt; reference: KernelReference; type: string }[] = [];
  private typed: { length?: string; angle?: string } = {};

  constructor(private ctx: PlanToolCtx) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    return this.chain.length
      ? t('Kliknij koniec ściany albo wpisz długość ⏎ · Tab = kąt · End = do ściany · Shift = poziomo/pionowo · F8 = blokada orto · ⏎ / dwuklik / Esc kończy', 'Click the wall end or type the length ⏎ · Tab = angle · End = to the wall · Shift = ortho · F8 = ortho lock · ⏎ / double-click / Esc ends')
      : t('Ściana · kliknij początek albo ⏎, aby zacząć w krzyżyku; strzałki go przesuwają', 'Click the start, or press Enter to start at the crosshair; arrows move it');
  }
  anchor() { return this.chain.at(-1)?.p; }
  snaps() { return true; }
  busy() { return this.chain.length > 0; }

  move(p: PointerInfo) { this.cursor = { p: p.at, snap: faceOf(p) }; }
  up(p: PointerInfo) {
    const pt = rpt(p.at), snap = faceOf(p);
    if (!this.chain.length) { this.ctx.autoWallType?.(pt); this.chain = [{ p: pt, snap }]; this.last = null; this.typed = {}; return; }
    const from = this.chain.at(-1)!;
    if (dist(from.p, pt) < 10) { this.finish(); return; }            // click on the last point (double-click) ends the chain
    if (orthoLock) {   // the click end projected onto the axis through the last point; a wall face there still binds
      const d = orthoDir(sub(pt, from.p)), l = (pt[0] - from.p[0]) * d[0] + (pt[1] - from.p[1]) * d[1];
      const q = rpt(add(from.p, mul(d, l)));
      const s = dist(q, pt) < 1 ? null : snapTypedEnd(this.ctx.sol(), from.p, d, l);
      const err = this.commit(from, s ? { p: rpt(add(from.p, mul(d, s.t))), snap: s.snap } : { p: q, snap: dist(q, pt) < 1 ? snap : undefined });
      if (err) this.ctx.notify(err);
      return;
    }
    const err = this.commit(from, { p: pt, snap });
    if (err) this.ctx.notify(err);
  }

  private closeTol() { return Math.max(10, this.ctx.tol()); }

  /** Adds the wall from → to; a point on the chain's start (within the snap tolerance) closes and ends the chain. */
  private commit(from: Node, to: Node): string | null {
    const closes = closesChain(this.chain.map(c => c.p), to.p, this.closeTol());
    const end = closes ? { p: this.chain[0].p, snap: this.chain[0].snap } : to;
    if (dist(from.p, end.p) < MIN_WALL_MM) return tooShort(T(this.ctx), dist(from.p, end.p));
    const o = this.ctx.options(), id = nextId(this.ctx.sol(), 'W', this.created);
    this.created.push(id);
    // the side of the location line follows the chain's orientation: the exterior face stays outside (B4)
    const inside = chainInside(closes ? this.chain.map(c => c.p) : [...this.chain.map(c => c.p), end.p]);
    const place = wallPlacement(o.location, from.p, end.p, inside, o.wallType);
    const payload: Record<string, unknown> = { id, group: id, kind: o.wallType.kind, type: place.type, a: rpt(from.p), b: rpt(end.p), reference: place.reference, ...typeDefOf(o.wallType) };
    const fix = this.drawn.flatMap(d => {
      const q = wallPlacement(o.location, d.a, d.b, inside, o.wallType);
      if (q.reference === d.reference && q.type === d.type) return [];
      d.reference = q.reference; d.type = q.type;
      return [{ wall: d.id, reference: q.reference, type: q.type }];
    });
    if (fix.length) payload.chainFix = fix;
    this.drawn.push({ id, a: from.p, b: end.p, reference: place.reference, type: place.type });
    if (from.snap && from.snap.face !== 'axis') payload.snapA = from.snap;
    if (end.snap && end.snap.face !== 'axis' && end.snap.wall !== id) payload.snapB = end.snap;
    this.ctx.emit({ type: 'floorplan.addWall', payload });
    this.last = { id, a: from.p, dir: norm(sub(end.p, from.p)), len: dist(from.p, end.p), snapA: from.snap };
    this.typed = {};
    if (closes) { this.finish(); return null; }
    this.chain.push(end);
    return null;
  }
  private finish() { this.chain = []; this.cursor = null; this.typed = {}; this.drawn = []; }
  /** Enter with nothing typed: end the chain. */
  endChain(): boolean { if (!this.chain.length) return false; this.finish(); return true; }

  cancel() { if (this.chain.length) { this.finish(); return true; } this.last = null; return false; }

  /** Cursor distance from the last point – along the axis while the ortho lock is on. */
  private curLen(from: Pt): number {
    if (!this.cursor) return 0;
    if (!orthoLock) return dist(this.cursor.p, from);
    const d = this.dir(); return Math.abs((this.cursor.p[0] - from[0]) * d[0] + (this.cursor.p[1] - from[1]) * d[1]);
  }
  private dir(): Pt {
    const from = this.chain.at(-1)?.p;
    const d = from && this.cursor && dist(this.cursor.p, from) > 1 ? norm(sub(this.cursor.p, from)) : this.last?.dir ?? [1, 0];
    return orthoLock ? orthoDir(d) : d;
  }

  typing(values: Record<string, string>) { this.typed = { ...(values.length?.trim() ? { length: values.length } : {}), ...(values.angle?.trim() ? { angle: values.angle } : {}) }; }

  /** The wall the current input would add: typed length/angle win over the cursor; a typed end near a wall snaps. */
  private plan(values: { length?: string; angle?: string } = this.typed): Planned | string | null {
    const from = this.chain.at(-1);
    if (!from) return null;
    const t = T(this.ctx);
    let dir = this.dir();
    if (values.angle !== undefined) { const a = parseNumber(values.angle); if (a === null) return t('Kąt w stopniach, np. 90', 'Angle in degrees, e.g. 90'); dir = fromScreenAngle(a); }
    const cur = this.curLen(from.p);
    let len = cur, snap: EndSnap | undefined;
    if (values.length !== undefined) {
      if (values.angle === undefined) dir = axisDir(dir);      // a typed length along a nearly straight cursor runs on the axis
      const r = parseLengthExpr(values.length); if (!r.ok) return r.error[this.ctx.locale()];
      len = r.relative ? cur + r.mm : r.mm;
      const raw = add(from.p, mul(dir, len));
      if (len >= 10 && !closesChain(this.chain.map(c => c.p), raw, this.closeTol())) {
        const s = snapTypedEnd(this.ctx.sol(), from.p, dir, len);
        if (s) { snap = s; len = s.t; }
      }
    } else if (values.angle === undefined) {
      if (!this.cursor) return null;
      const to = orthoLock ? add(from.p, mul(dir, (this.cursor.p[0] - from.p[0]) * dir[0] + (this.cursor.p[1] - from.p[1]) * dir[1])) : this.cursor.p;
      return { from: from.p, to, dir, len: dist(to, from.p), closes: closesChain(this.chain.map(c => c.p), to, this.closeTol()) };
    }
    const to = add(from.p, mul(dir, len));
    return { from: from.p, to, dir, len, snap, closes: closesChain(this.chain.map(c => c.p), to, this.closeTol()) };
  }

  fields(): ValueField[] {
    const l = this.ctx.locale(), from = this.chain.at(-1)?.p;
    if (from) {
      const len = this.curLen(from), pl = this.plan();
      const sn = pl && typeof pl === 'object' ? pl.snap : undefined;
      return [
        { id: 'length', kind: 'length', label: sn ? { pl: `Długość · do ściany ${sn.wall}`, en: `Length · to wall ${sn.wall}` } : { pl: 'Długość', en: 'Length' }, live: fmtNum(len, l) },
        { id: 'angle', kind: 'angle', label: { pl: 'Kąt °', en: 'Angle °' }, live: fmtNum(screenAngle(this.dir()), l) },
      ];
    }
    if (this.last) return [{ id: 'fix', kind: 'length', label: { pl: `Popraw długość ${this.last.id}`, en: `Correct ${this.last.id} length` }, live: fmtNum(this.lastLen(), l) }];
    return [];
  }
  private lastLen() { return this.last ? (this.ctx.sol().walls.find(w => w.id === this.last!.id)?.length.v ?? this.last.len) : 0; }

  actions(): ToolAction[] {
    const ortho: ToolAction = { id: 'ortho', label: orthoLock ? { pl: 'Orto: wł.', en: 'Ortho: on' } : { pl: 'Orto: wył.', en: 'Ortho: off' }, key: 'F8', toggle: true };
    return this.chain.length ? [{ id: 'toWall', label: { pl: 'Do ściany', en: 'To wall' }, key: 'End' }, ortho] : [ortho];
  }
  action(id: string): string | null {
    if (id === 'ortho') { orthoLock = !orthoLock; return null; }
    return id === 'toWall' ? this.toWall() : null;
  }

  /** End: extend to the next wall along the typed angle (or the cursor direction). */
  toWall(): string | null {
    const from = this.chain.at(-1), t = T(this.ctx);
    if (!from) return t('Najpierw kliknij początek ściany', 'Click the wall start first');
    let dir = axisDir(this.dir());
    if (this.typed.angle !== undefined) { const a = parseNumber(this.typed.angle); if (a !== null) dir = fromScreenAngle(a); }
    const hit = toNextWall(this.ctx.sol(), from.p, dir);
    if (!hit || hit.t < 10) return t('W tym kierunku nie ma ściany', 'No wall in this direction');
    return this.commit(from, { p: hit.at, snap: hit.snap });
  }

  submit(values: Record<string, string>, l: 'pl' | 'en'): string | null {
    const t = T(this.ctx);
    if (values.fix !== undefined && this.last) {
      const r = parseLengthExpr(values.fix); if (!r.ok) return r.error[l];
      const len = r.relative ? this.lastLen() + r.mm : r.mm;
      if (len < MIN_WALL_MM) return tooShort(t, len);
      this.ctx.emit({ type: 'floorplan.setWallEnd', payload: { wall: this.last.id, end: 'end', length: Math.round(len * 10) / 10, expression: r.expression } });
      this.last = { ...this.last, len };
      return null;
    }
    const from = this.chain.at(-1);
    if (!from) return t('Najpierw kliknij początek ściany', 'Click the wall start first');
    const pl = this.plan({ ...(values.length !== undefined ? { length: values.length } : {}), ...(values.angle !== undefined ? { angle: values.angle } : {}) });
    if (typeof pl === 'string') return pl;
    if (!pl) return t('Za krótka ściana', 'Wall too short');
    if (pl.len < MIN_WALL_MM) return tooShort(t, pl.len);
    return this.commit(from, { p: pl.to, snap: pl.snap?.snap });
  }

  overlay(): DItem[] {
    const out: DItem[] = [];
    for (let i = 0; i + 1 < this.chain.length; i++) out.push({ k: 'path', pts: [this.chain[i].p, this.chain[i + 1].p], style: { stroke: '#1E4E8C', width: 1, dash: [2, 2] } });
    const pl = this.plan();
    if (!pl || typeof pl === 'string') return out;
    const { from } = pl, to = pl.closes ? this.chain[0].p : pl.to, L = dist(from, to);
    if (L < 1) return out;
    const o = this.ctx.options(), th = o.wallType.thickness, n = perp(norm(sub(to, from)));
    const rel = wallPlacement(o.location, from, to, chainInside([...this.chain.map(c => c.p), to]), o.wallType).rel, off = -rel * th / 2;
    const c0 = add(from, mul(n, off)), c1 = add(to, mul(n, off)), h = th / 2;
    out.push({ k: 'path', pts: [add(c0, mul(n, -h)), add(c1, mul(n, -h)), add(c1, mul(n, h)), add(c0, mul(n, h))], closed: true, style: { fill: 'rgba(30,78,140,0.25)', stroke: '#1E4E8C', width: 1.5 } });
    out.push({ k: 'path', pts: [from, to], style: { stroke: '#1E4E8C', width: 1, dash: [6, 3] } });
    const loc = this.ctx.locale(), tail = pl.snap ? ` · ${loc === 'pl' ? 'do ściany' : 'to wall'} ${pl.snap.wall}` : pl.closes ? ` · ${loc === 'pl' ? 'zamyka obrys' : 'closes the outline'}` : '';
    out.push({ k: 'dim', a: from, b: to, offset: th / 2 + 250, text: `${fmtNum(L, loc)} · ${fmtNum(screenAngle(sub(to, from)), loc)}°${tail}`, color: '#1E4E8C', emphasis: true });
    return out;
  }
}

function faceOf(p: PointerInfo): FaceData | undefined {
  const d = p.snap?.seg?.data as FaceData | undefined;
  return d && (p.snap!.kind === 'onFace' || p.snap!.kind === 'perpendicular' || p.snap!.kind === 'intersection') ? d : undefined;
}
