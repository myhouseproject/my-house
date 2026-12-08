// Room separator tool (L1): splits an open space into two rooms without a wall (kitchen / living, hall / stairs).
// Click the start on a wall face, then the end – or type the length ⏎ (Tab = angle); Enter starts at the keyboard
// crosshair. The separator is invisible in the building (no wall, no layers); the plan shows it dashed. The part cut
// off gets its own room in the same command (floorplan.addSeparator), so one undo removes both.
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { add, dist, fromScreenAngle, mul, norm, parseLengthExpr, parseNumber, rpt, screenAngle, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import type { PlanToolCtx } from './context';
import { T } from './context';

export const SEPARATOR_STYLE = { stroke: '#8A6D3B', width: 1.5, dash: [8, 4] };

export class SeparatorTool implements Tool {
  readonly id = 'separator';
  private a: Pt | null = null;
  private cursor: Pt | null = null;
  private typed: { length?: string; angle?: string } = {};
  constructor(private ctx: PlanToolCtx) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    return this.a
      ? t('Kliknij koniec linii podziału albo wpisz długość ⏎ · Tab = kąt · Esc anuluje', 'Click the end of the separator, or type its length ⏎ · Tab = angle · Esc cancels')
      : t('Linia podziału pomieszczeń · kliknij początek na ścianie albo ⏎, aby zacząć w krzyżyku', 'Room separator · click the start on a wall, or press Enter to start at the crosshair');
  }
  anchor() { return this.a ?? undefined; }
  snaps() { return true; }
  busy() { return !!this.a; }

  move(p: PointerInfo) { this.cursor = p.at; }
  up(p: PointerInfo) {
    const pt = rpt(p.at);
    if (!this.a) { this.a = pt; this.typed = {}; return; }
    if (dist(this.a, pt) < 10) { this.cancel(); return; }
    this.commit(pt);
  }
  private commit(b: Pt) {
    if (this.ctx.readOnly?.() || !this.a) return;
    this.ctx.emit({ type: 'floorplan.addSeparator', payload: { a: this.a, b: rpt(b) } });
    this.a = null; this.typed = {};
  }
  cancel() { if (this.a) { this.a = null; this.typed = {}; return true; } return false; }

  private dir(): Pt { return this.a && this.cursor && dist(this.cursor, this.a) > 1 ? norm(sub(this.cursor, this.a)) : [1, 0]; }
  typing(values: Record<string, string>) { this.typed = { ...(values.length?.trim() ? { length: values.length } : {}), ...(values.angle?.trim() ? { angle: values.angle } : {}) }; }

  /** End point of the current input (typed length / angle win over the cursor), or an error. */
  private end(v: { length?: string; angle?: string } = this.typed): Pt | string | null {
    if (!this.a) return null;
    let dir = this.dir();
    if (v.angle !== undefined) { const a = parseNumber(v.angle); if (a === null) return T(this.ctx)('Kąt w stopniach, np. 90', 'Angle in degrees, e.g. 90'); dir = fromScreenAngle(a); }
    const cur = this.cursor ? dist(this.cursor, this.a) : 0;
    let len = cur;
    if (v.length !== undefined) { const r = parseLengthExpr(v.length); if (!r.ok) return r.error[this.ctx.locale()]; len = r.relative ? cur + r.mm : r.mm; }
    else if (v.angle === undefined) return this.cursor;
    return add(this.a, mul(dir, len));
  }

  fields(): ValueField[] {
    if (!this.a) return [];
    const l = this.ctx.locale();
    return [
      { id: 'length', kind: 'length', label: { pl: 'Długość', en: 'Length' }, live: fmtNum(this.cursor ? dist(this.cursor, this.a) : 0, l) },
      { id: 'angle', kind: 'angle', label: { pl: 'Kąt °', en: 'Angle °' }, live: fmtNum(screenAngle(this.dir()), l) },
    ];
  }
  submit(values: Record<string, string>, _l?: 'pl' | 'en'): string | null {
    const t = T(this.ctx);
    if (!this.a) return t('Najpierw kliknij początek linii podziału', 'Click the start of the separator first');
    const b = this.end(values);
    if (typeof b === 'string') return b;
    if (!b || dist(this.a, b) < 10) return t('Za krótka linia podziału', 'Separator too short');
    this.commit(b);
    return null;
  }

  overlay(): DItem[] {
    const b = this.end();
    if (!this.a || !b || typeof b === 'string' || dist(this.a, b) < 1) return [];
    return [
      { k: 'path', pts: [this.a, b], style: SEPARATOR_STYLE },
      { k: 'dim', a: this.a, b, offset: 250, text: fmtNum(dist(this.a, b), this.ctx.locale()), color: '#1E4E8C', emphasis: true },
    ];
  }
}
