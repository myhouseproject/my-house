// Trace tool (R2): click (or tap) an underlay line to turn it into a wall. A single line is traced as one wall face
// using the tool's location line (finish/core side, or axis); with "pair" on and a parallel line at wall thickness
// nearby, the wall goes on the axis between both faces. Enter commits the highlighted line (keyboard alternative;
// the cursor can be moved by the arrow keys of the canvas). One addWall command per click.
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { rpt } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import { nextId } from '../plan';
import { typeDefOf } from '../presets';
import type { PlanToolCtx } from './context';
import { T } from './context';
import { lineAt, wallFromPair, type Seg } from '../trace';
import { wallPlacement } from '../walldraw';

export class TraceTool implements Tool {
  readonly id = 'trace';
  private hover: { line: Seg; pair: ReturnType<typeof wallFromPair> } | null = null;
  private created: string[] = [];
  pair = true;

  constructor(private ctx: PlanToolCtx, private lines: () => Seg[]) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    if (!this.lines().length) return t('Obrys · podkład nie ma linii wektorowych (włącz podkład PDF z wektorami)', 'Trace · the underlay has no vector lines');
    return this.hover?.pair && this.pair
      ? t(`Kliknij, aby utworzyć ścianę w osi między liniami (grubość ${this.hover.pair.thickness} mm) · Enter`, `Click to create a wall on the axis between the lines (${this.hover.pair.thickness} mm) · Enter`)
      : t('Obrys · wskaż linię podkładu i kliknij, aby utworzyć ścianę (strona wg linii odniesienia) · Enter', 'Trace · point at an underlay line and click to create a wall (side by location line) · Enter');
  }
  snaps() { return false; }
  busy() { return false; }

  move(p: PointerInfo) {
    const lines = this.lines();
    const line = lineAt(lines, p.world, Math.max(this.ctx.tol(), 1));
    this.hover = line ? { line, pair: this.pair ? wallFromPair(lines, line) : null } : null;
  }
  up(p: PointerInfo) { this.move(p); this.commit(); }

  /** Create the wall for the highlighted line; returns false when nothing is highlighted. */
  commit(): boolean {
    if (!this.hover || this.ctx.readOnly?.()) return false;
    const o = this.ctx.options(), id = nextId(this.ctx.sol(), 'W', this.created);
    const usePair = this.pair && this.hover.pair;
    const seg = usePair ? this.hover.pair!.axis : this.hover.line;
    if (Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]) < 50) { this.ctx.notify(T(this.ctx)('Linia za krótka na ścianę', 'Line too short for a wall')); return false; }
    this.created.push(id);
    this.ctx.emit({ type: 'floorplan.addWall', payload: { id, group: id, kind: o.wallType.kind, type: o.wallType.id, reference: wallPlacement(usePair ? 'axis' : o.location, seg.a, seg.b, 1, o.wallType).reference, a: rpt(seg.a), b: rpt(seg.b), ...typeDefOf(o.wallType) } });
    if (usePair && Math.abs(this.hover.pair!.thickness - o.wallType.thickness) > 10) {
      this.ctx.notify(T(this.ctx)(`Grubość z podkładu ${this.hover.pair!.thickness} mm, typ ściany ma ${o.wallType.thickness} mm – zmień typ w Inspektorze, jeśli trzeba`,
        `Underlay thickness ${this.hover.pair!.thickness} mm, wall type has ${o.wallType.thickness} mm – change the type in the Inspector if needed`));
    }
    this.ctx.select([id]);
    return true;
  }

  fields(): ValueField[] { return []; }
  submit(): string | null { return this.commit() ? null : T(this.ctx)('Najpierw wskaż linię podkładu', 'Point at an underlay line first'); }
  cancel() { if (this.hover) { this.hover = null; return true; } return false; }

  overlay(): DItem[] {
    if (!this.hover) return [];
    const out: DItem[] = [{ k: 'path', pts: [this.hover.line.a, this.hover.line.b], style: { stroke: '#C2410C', width: 3 } }];
    const pr = this.pair ? this.hover.pair : null;
    if (pr) {
      out.push({ k: 'path', pts: [pr.partner.a, pr.partner.b], style: { stroke: '#C2410C', width: 2, dash: [4, 3] } });
      out.push({ k: 'path', pts: [pr.axis.a, pr.axis.b], style: { stroke: '#1E4E8C', width: 1.5, dash: [8, 4] } });
    }
    const s = pr ? pr.axis : this.hover.line;
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    out.push({ k: 'dim', a: s.a as Pt, b: s.b as Pt, offset: 300, text: `${fmtNum(L, this.ctx.locale())}${pr ? ` · ${pr.thickness}` : ''}`, color: '#C2410C', emphasis: true });
    return out;
  }
}
