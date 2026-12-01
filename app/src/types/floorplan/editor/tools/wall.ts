// Wall tool (E15-F03-S02): click-chain; after the first click type the length ⏎ (Tab → angle) – the wall goes in
// the cursor direction; Shift = ortho (inference engine); location line and wall type from the tool options;
// ends snapped onto a wall face carry snapA/snapB so the kernel makes the L/T join. After the chain ends the
// last wall's length stays editable (typing corrects it). One command per wall.
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { add, dist, fromScreenAngle, mul, norm, parseLengthExpr, parseNumber, perp, rpt, screenAngle, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import type { FaceData } from '../snapsource';
import { nextId } from '../plan';
import type { PlanToolCtx } from './context';
import { T } from './context';

const OFFSET: Record<string, number> = { axis: 0, 'core:-1': 0.5, 'core:1': -0.5, 'finish:-1': 0.5, 'finish:1': -0.5 };

export class WallTool implements Tool {
  readonly id = 'wall';
  private chain: { p: Pt; snap?: FaceData }[] = [];
  private cursor: { p: Pt; snap?: FaceData } | null = null;
  private last: { id: string; a: Pt; dir: Pt; len: number; snapA?: FaceData } | null = null;
  private created: string[] = [];

  constructor(private ctx: PlanToolCtx) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    return this.chain.length
      ? t('Kliknij koniec ściany albo wpisz długość ⏎ · Tab = kąt · Shift = poziomo/pionowo · Esc kończy', 'Click the wall end or type the length ⏎ · Tab = angle · Shift = ortho · Esc ends')
      : t('Ściana · kliknij początek · linia odniesienia i typ w opcjach narzędzia', 'Wall · click the start · location line and type in the tool options');
  }
  anchor() { return this.chain.at(-1)?.p; }
  snaps() { return true; }
  busy() { return this.chain.length > 0; }

  move(p: PointerInfo) { this.cursor = { p: p.at, snap: faceOf(p) }; }
  up(p: PointerInfo) {
    const pt = rpt(p.at), snap = faceOf(p);
    if (!this.chain.length) { this.chain = [{ p: pt, snap }]; this.last = null; return; }
    const from = this.chain.at(-1)!;
    if (dist(from.p, pt) < 10) { this.finish(); return; }            // click on the last point ends the chain
    this.commit(from, { p: pt, snap });
    if (dist(pt, this.chain[0].p) < 1 && this.chain.length > 2) this.finish();
  }

  private commit(from: { p: Pt; snap?: FaceData }, to: { p: Pt; snap?: FaceData }) {
    const o = this.ctx.options(), id = nextId(this.ctx.sol(), 'W', this.created);
    this.created.push(id);
    const payload: Record<string, unknown> = { id, group: id, kind: o.wallType.kind, type: o.wallType.id, a: rpt(from.p), b: rpt(to.p), reference: o.location };
    if (from.snap && from.snap.face !== 'axis') payload.snapA = from.snap;
    if (to.snap && to.snap.face !== 'axis') payload.snapB = to.snap;
    this.ctx.emit({ type: 'floorplan.addWall', payload });
    this.last = { id, a: from.p, dir: norm(sub(to.p, from.p)), len: dist(from.p, to.p), snapA: from.snap };
    this.chain.push(to);
  }
  private finish() { this.chain = []; this.cursor = null; }

  cancel() { if (this.chain.length) { this.finish(); return true; } this.last = null; return false; }

  private dir(): Pt {
    const from = this.chain.at(-1)?.p;
    if (from && this.cursor && dist(this.cursor.p, from) > 1) return norm(sub(this.cursor.p, from));
    return this.last?.dir ?? [1, 0];
  }

  fields(): ValueField[] {
    const l = this.ctx.locale(), from = this.chain.at(-1)?.p;
    if (from) {
      const len = this.cursor ? dist(this.cursor.p, from) : 0;
      return [
        { id: 'length', kind: 'length', label: { pl: 'Długość', en: 'Length' }, live: fmtNum(len, l) },
        { id: 'angle', kind: 'angle', label: { pl: 'Kąt °', en: 'Angle °' }, live: fmtNum(screenAngle(this.dir()), l) },
      ];
    }
    if (this.last) return [{ id: 'fix', kind: 'length', label: { pl: `Popraw długość ${this.last.id}`, en: `Correct ${this.last.id} length` }, live: fmtNum(this.last.len, l) }];
    return [];
  }

  submit(values: Record<string, string>, l: 'pl' | 'en'): string | null {
    const t = T(this.ctx);
    if (values.fix !== undefined && this.last) {
      const r = parseLengthExpr(values.fix); if (!r.ok) return r.error[l];
      const len = r.relative ? this.last.len + r.mm : r.mm;
      if (len < 10) return t('Za krótka ściana', 'Wall too short');
      const { id, a, dir, snapA } = this.last, o = this.ctx.options();
      this.ctx.emit({ type: 'floorplan.deleteElements', payload: { ids: [id] } });
      const payload: Record<string, unknown> = { id, group: id, kind: o.wallType.kind, type: o.wallType.id, a: rpt(a), b: rpt(add(a, mul(dir, len))), reference: o.location };
      if (snapA && snapA.face !== 'axis') payload.snapA = snapA;
      this.ctx.emit({ type: 'floorplan.addWall', payload });
      this.last = { ...this.last, len };
      return null;
    }
    const from = this.chain.at(-1);
    if (!from) return t('Najpierw kliknij początek ściany', 'Click the wall start first');
    let dir = this.dir();
    if (values.angle !== undefined) { const a = parseNumber(values.angle); if (a === null) return t('Kąt w stopniach, np. 90', 'Angle in degrees, e.g. 90'); dir = fromScreenAngle(a); }
    let len = this.cursor ? dist(this.cursor.p, from.p) : 0;
    if (values.length !== undefined) { const r = parseLengthExpr(values.length); if (!r.ok) return r.error[l]; len = r.relative ? len + r.mm : r.mm; }
    if (len < 10) return t('Za krótka ściana', 'Wall too short');
    this.commit(from, { p: add(from.p, mul(dir, len)) });
    return null;
  }

  overlay(): DItem[] {
    const from = this.chain.at(-1)?.p, out: DItem[] = [];
    for (let i = 0; i + 1 < this.chain.length; i++) out.push({ k: 'path', pts: [this.chain[i].p, this.chain[i + 1].p], style: { stroke: '#1E4E8C', width: 1, dash: [2, 2] } });
    if (!from || !this.cursor) return out;
    const to = this.cursor.p, L = dist(from, to);
    if (L < 1) return out;
    const o = this.ctx.options(), th = o.wallType.thickness, n = perp(norm(sub(to, from))), off = OFFSET[o.location] * th;
    const c0 = add(from, mul(n, off)), c1 = add(to, mul(n, off)), h = th / 2;
    out.push({ k: 'path', pts: [add(c0, mul(n, -h)), add(c1, mul(n, -h)), add(c1, mul(n, h)), add(c0, mul(n, h))], closed: true, style: { fill: 'rgba(30,78,140,0.25)', stroke: '#1E4E8C', width: 1.5 } });
    out.push({ k: 'path', pts: [from, to], style: { stroke: '#1E4E8C', width: 1, dash: [6, 3] } });
    out.push({ k: 'dim', a: from, b: to, offset: th / 2 + 250, text: `${fmtNum(L, this.ctx.locale())} · ${fmtNum(screenAngle(sub(to, from)), this.ctx.locale())}°`, color: '#1E4E8C', emphasis: true });
    return out;
  }
}

function faceOf(p: PointerInfo): FaceData | undefined {
  const d = p.snap?.seg?.data as FaceData | undefined;
  return d && (p.snap!.kind === 'onFace' || p.snap!.kind === 'perpendicular' || p.snap!.kind === 'intersection') ? d : undefined;
}
