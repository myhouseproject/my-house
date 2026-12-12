// Move / Copy / Rotate / Mirror / Array on the selection (E15-F03-S04). Points use the inference engine; every
// step accepts typed values (distance along the cursor direction, angle, count). One floorplan.transform command.
// Match properties (eyedropper) is MatchTool below; Change type lives in the inspector (bulk setWallType).
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { add, dist, fromScreenAngle, mirror, mul, norm, parseLengthExpr, parseNumber, rotate, rpt, screenAngle, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import { openingOf, roomOf, wallOf } from '../plan';
import type { PlanSolution } from '../../../../kernel/api';
import type { PlanToolCtx } from './context';
import { T } from './context';
import { axisDir } from '../walldraw';

export type TransformOp = 'move' | 'copy' | 'rotate' | 'mirror' | 'array';
const r1 = (v: number) => (Math.round(v * 10) / 10) + 0;

export class TransformTool implements Tool {
  readonly id: string;
  private pts: Pt[] = [];
  private cursor: Pt | null = null;
  private count = 3;
  constructor(private ctx: PlanToolCtx, readonly op: TransformOp) { this.id = op; }

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    if (!this.ctx.selection().length) return t('Najpierw zaznacz elementy (albo kliknij element)', 'Select elements first (or click one)');
    const n = this.pts.length;
    switch (this.op) {
      case 'rotate': return n === 0 ? t('Obrót · kliknij środek obrotu', 'Rotate · click the centre') : n === 1 ? t('Kliknij kierunek odniesienia albo wpisz kąt ⏎', 'Click the reference direction or type the angle ⏎') : t('Kliknij kąt albo wpisz ⏎', 'Click the angle or type it ⏎');
      case 'mirror': return n === 0 ? t('Odbicie · kliknij pierwszy punkt osi', 'Mirror · click the first axis point') : t('Kliknij drugi punkt osi', 'Click the second axis point');
      default: return n === 0 ? t('Kliknij punkt bazowy', 'Click the base point') : t('Kliknij punkt docelowy albo wpisz odległość ⏎', 'Click the target or type the distance ⏎');
    }
  }
  anchor() { return this.pts.at(-1); }
  snaps() { return true; }
  busy() { return this.pts.length > 0; }
  move(p: PointerInfo) { this.cursor = p.at; }

  up(p: PointerInfo) {
    if (!this.ctx.selection().length) { if (p.hit) this.ctx.select([p.hit]); return; }
    if (!this.pts.length && this.blocked()) return;
    this.pts.push(rpt(p.at));
    const [a, b, c] = this.pts;
    if ((this.op === 'move' || this.op === 'copy' || this.op === 'array') && b) this.commitMove(sub(b, a));
    else if (this.op === 'mirror' && b) { if (dist(a, b) > 1) this.emit({ op: 'mirror', axis: { a, b } }); this.pts = []; }
    else if (this.op === 'rotate' && c) { this.emit({ op: 'rotate', about: a, angleDeg: r1(angleBetween(a, b, c)) }); this.pts = []; }
  }
  private commitMove(d: Pt) {
    if (this.op === 'array') this.emit({ op: 'array', dx: r1(d[0]), dy: r1(d[1]), count: this.count });
    else this.emit({ op: this.op, dx: r1(d[0]), dy: r1(d[1]) });
    this.pts = [];
  }
  /** A selected room takes its walls along (round 8: "Move does nothing" – only the room's label point moved). A wall
   *  shared with another room is not pulled from under it: the tool asks to select both rooms. */
  private blocked() {
    const { shared } = withRoomWalls(this.ctx.sol(), this.ctx.selection());
    if (!shared.length || this.op === 'copy' || this.op === 'array') return false;
    this.ctx.notify(T(this.ctx)(`Pomieszczenie ma wspólną ścianę z ${shared.join(', ')} – zaznacz oba pomieszczenia albo przesuń same ściany`, `The room shares a wall with ${shared.join(', ')} – select both rooms, or move the walls themselves`));
    return true;
  }
  private emit(extra: Record<string, unknown>) {
    if (!this.blocked()) this.ctx.emit({ type: 'floorplan.transform', payload: { ids: withRoomWalls(this.ctx.sol(), this.ctx.selection()).ids, ...extra } });
  }
  cancel() { if (this.pts.length) { this.pts = []; return true; } return false; }

  fields(): ValueField[] {
    const l = this.ctx.locale(), n = this.pts.length, cur = this.cursor;
    if (this.op === 'rotate' && n >= 1) return [{ id: 'angle', kind: 'angle', label: { pl: 'Kąt °', en: 'Angle °' }, live: n === 2 && cur ? fmtNum(angleBetween(this.pts[0], this.pts[1], cur), l) : '' }];
    if ((this.op === 'move' || this.op === 'copy' || this.op === 'array') && n === 1) {
      const f: ValueField[] = [{ id: 'dist', kind: 'length', label: { pl: 'Odległość', en: 'Distance' }, live: cur ? fmtNum(dist(this.pts[0], cur), l) : '' }];
      if (this.op === 'array') f.push({ id: 'count', kind: 'number', label: { pl: 'Liczba kopii', en: 'Copies' }, live: String(this.count) });
      f.push({ id: 'angle', kind: 'angle', label: { pl: 'Kierunek °', en: 'Direction °' }, live: cur ? fmtNum(screenAngle(sub(cur, this.pts[0])), l) : '' });
      return f;
    }
    return [];
  }
  submit(v: Record<string, string>, l: 'pl' | 'en'): string | null {
    const t = T(this.ctx), a = this.pts[0];
    if (!a) return t('Najpierw kliknij punkt bazowy', 'Click the base point first');
    if (this.op === 'rotate') {
      const ang = parseNumber(v.angle ?? ''); if (ang === null) return t('Kąt w stopniach', 'Angle in degrees');
      this.emit({ op: 'rotate', about: a, angleDeg: ang }); this.pts = []; return null;
    }
    if (v.count !== undefined) { const c = parseNumber(v.count); if (c === null || c < 1 || !Number.isInteger(c)) return t('Liczba całkowita ≥ 1', 'Integer ≥ 1'); this.count = c; }
    let dir: Pt = this.cursor && dist(this.cursor, a) > 1 ? norm(sub(this.cursor, a)) : [1, 0];
    if (v.dist !== undefined) dir = axisDir(dir);            // a typed distance along a nearly straight cursor runs on the axis
    if (v.angle !== undefined) { const g = parseNumber(v.angle); if (g === null) return t('Kąt w stopniach', 'Angle in degrees'); dir = fromScreenAngle(g); }
    let len = this.cursor ? dist(this.cursor, a) : 0;
    if (v.dist !== undefined) { const r = parseLengthExpr(v.dist); if (!r.ok) return r.error[l]; len = r.relative ? len + r.mm : r.mm; }
    this.commitMove(mul(dir, len));
    return null;
  }

  overlay(): DItem[] {
    const cur = this.cursor, [a, b] = this.pts;
    if (!a || !cur) return [];
    const map = (p: Pt): Pt => {
      if (this.op === 'rotate') return b ? rotate(p, a, angleBetween(a, b, cur)) : p;
      if (this.op === 'mirror') return dist(a, cur) > 1 ? mirror(p, a, cur) : p;
      return add(p, sub(cur, a));
    };
    const out: DItem[] = [];
    const reps = this.op === 'array' ? this.count : 1;
    for (const id of withRoomWalls(this.ctx.sol(), this.ctx.selection()).ids) {
      const shape = shapeOf(this.ctx, id); if (!shape) continue;
      for (let k = 1; k <= reps; k++) {
        const m = (p: Pt) => this.op === 'array' ? add(p, mul(sub(cur, a), k)) : map(p);
        out.push({ k: 'path', pts: shape.map(m), closed: true, style: { fill: 'rgba(30,78,140,0.18)', stroke: '#1E4E8C', width: 1, dash: [5, 3] } });
      }
    }
    out.push({ k: 'path', pts: this.op === 'rotate' && b ? [b, a, cur] : [a, cur], style: { stroke: '#1E4E8C', width: 1, dash: [6, 3] } });
    return out;
  }
}

const angleBetween = (c: Pt, a: Pt, b: Pt) => { let d = screenAngle(sub(b, c)) - screenAngle(sub(a, c)); if (d > 180) d -= 360; if (d <= -180) d += 360; return d; };
function shapeOf(ctx: PlanToolCtx, id: string): Pt[] | null {
  const s = ctx.sol();
  return wallOf(s, id)?.outline ?? openingOf(s, id)?.gap ?? roomOf(s, id)?.polygon ?? ctx.separator?.(id) ?? null;
}

/** Match properties (eyedropper): pick a source wall/opening, then click targets of the same kind. */
export class MatchTool implements Tool {
  readonly id = 'match';
  private source: string | null = null;
  constructor(private ctx: PlanToolCtx) {}
  hint(l: 'pl' | 'en') { return l === 'pl' ? (this.source ? `Kliknij elementy, które mają przejąć właściwości ${this.source} · Esc kończy` : 'Dopasuj właściwości · kliknij element wzorcowy') : (this.source ? `Click elements to receive ${this.source}'s properties · Esc ends` : 'Match properties · click the source element'); }
  busy() { return !!this.source; }
  up(p: PointerInfo) {
    const s = this.ctx.sol(), id = p.hit;
    if (!id) return;
    if (!this.source) { if (wallOf(s, id) || openingOf(s, id)) { this.source = id; this.ctx.select([id]); } return; }
    if (id === this.source) return;
    const sw = wallOf(s, this.source), tw = wallOf(s, id), so = openingOf(s, this.source), to = openingOf(s, id);
    if (sw && tw) {
      if (sw.type !== tw.type) this.ctx.emit({ type: 'floorplan.setWallType', payload: { wall: id, type: sw.type } });
      if (Math.abs(sw.thickness.v - tw.thickness.v) > 0.05) this.ctx.emit({ type: 'floorplan.setThickness', payload: { wall: id, value: sw.thickness.v } });
    } else if (so && to) {
      for (const k of ['width', 'sill', 'head'] as const) if (Math.abs(so[k].v - to[k].v) > 0.05) this.ctx.emit({ type: 'floorplan.setOpeningParam', payload: { opening: id, param: k, value: so[k].v } });
    } else this.ctx.notify(T(this.ctx)('Element innego rodzaju niż wzorzec.', 'Different kind than the source.'));
  }
  cancel() { if (this.source) { this.source = null; return true; } return false; }
  fields(): ValueField[] { return []; }
  overlay(): DItem[] { return []; }
}

/** A selection with each selected room's own walls added (a room is drawn by its walls: moving it moves them), and
 *  the unselected rooms that share one of those walls (moving the walls would reshape them). */
export function withRoomWalls(sol: PlanSolution, ids: string[]): { ids: string[]; shared: string[] } {
  const sel = new Set(ids), walls = new Set<string>(), shared = new Set<string>();
  for (const s of sol.surfaces) if (s.kind === 'wall' && s.face && sel.has(s.room)) walls.add(s.face.wall);
  for (const s of sol.surfaces) if (s.kind === 'wall' && s.face && walls.has(s.face.wall) && !sel.has(s.room)) shared.add(s.room);
  return { ids: [...new Set([...ids, ...walls])], shared: [...shared] };
}
