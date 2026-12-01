// Opening tool (E15-F03-S03): hover a wall to preview the door/window (type from the tool options, swing shown),
// live offsets to the nearest room corners on both sides; click places it, or type the offset from the left
// corner / width ⏎. A typed corner offset is stored as measured-from-corner (setOpeningFromCorner).
import type { SolvedWall } from '../../../../kernel/api';
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { add, dot, mul, parseLengthExpr, projectOnSegment, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import { alongToLegacy, cornersOnWall, faceOffset, frame, LEGACY_ALONG, nextId, wallOf } from '../plan';
import type { PlanToolCtx } from './context';
import { T } from './context';

interface Hover { host: SolvedWall; t0: number; side: -1 | 1; before?: { name: string; t: number }; after?: { name: string; t: number } }

export class OpeningTool implements Tool {
  readonly id = 'opening';
  private hover: Hover | null = null;
  private created: string[] = [];
  constructor(private ctx: PlanToolCtx) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    return this.hover ? t('Kliknij, aby wstawić · albo wpisz odległość od narożnika ⏎ (Tab – szerokość)', 'Click to place · or type the offset from the corner ⏎ (Tab – width)')
      : t('Otwór · najedź na ścianę', 'Opening · hover a wall');
  }
  busy() { return false; }

  private locate(at: Pt, hit?: string | null): Hover | null {
    const s = this.ctx.sol(), w = this.ctx.options().opening.width;
    let host = hit ? wallOf(s, hit) : undefined;
    if (!host) {
      let best: { w: SolvedWall; d: number } | null = null;
      for (const x of s.walls) { const d = projectOnSegment(at, x.a, x.b).d - x.thickness.v / 2; if (d < this.ctx.tol() && (!best || d < best.d)) best = { w: x, d }; }
      host = best?.w;
    }
    if (!host) return null;
    const f = frame(host);
    if (f.L < w + 1) return null;
    const t = dot(sub(at, host.a), f.dir), side = dot(sub(at, host.a), f.n) >= 0 ? 1 : -1;
    let t0 = Math.round((t - w / 2) / 10) * 10;
    const cs = cornersOnWall(s, host);
    // snap the free edge to 0 mm from a corner when near (≤ 60 mm) – the common "door in the corner" case
    for (const c of cs) { if (Math.abs(t0 - c.t) < 60) t0 = c.t; if (Math.abs(t0 + w - c.t) < 60) t0 = c.t - w; }
    t0 = Math.max(0, Math.min(f.L - w, t0));
    const before = cs.filter(c => c.t <= t0 + 0.5 && c.side === side).at(-1) ?? cs.filter(c => c.t <= t0 + 0.5).at(-1);
    const after = cs.find(c => c.t >= t0 + w - 0.5 && c.side === side) ?? cs.find(c => c.t >= t0 + w - 0.5);
    return { host, t0, side: side as -1 | 1, before, after };
  }

  move(p: PointerInfo) { this.hover = this.locate(p.world, p.hit); }
  up(p: PointerInfo) {
    const h = this.locate(p.world, p.hit) ?? this.hover;
    if (!h) { this.ctx.notify(T(this.ctx)('Kliknij na ścianie.', 'Click on a wall.')); return; }
    this.place(h, h.t0, this.ctx.options().opening.width);
  }

  private place(h: Hover, t0: number, width: number, fromCorner?: { corner: string; offset: number; expression: string }) {
    const o = this.ctx.options().opening, id = nextId(this.ctx.sol(), o.kind === 'door' ? 'D' : o.kind === 'window' ? 'O' : o.kind === 'niche' ? 'N' : 'P', this.created);
    this.created.push(id);
    const host = h.host, along = LEGACY_ALONG ? Math.min(alongToLegacy(host, t0), alongToLegacy(host, t0 + width)) : t0;
    this.ctx.emit({ type: 'floorplan.addOpening', payload: { id, host: host.id, kind: o.kind, along: Math.round(along * 10) / 10, width, sill: o.sill, head: o.head, ...(o.swing ? { swing: o.swing } : {}), side: h.side, label: o.name.pl } });
    if (fromCorner && !LEGACY_ALONG) this.ctx.emit({ type: 'floorplan.setOpeningFromCorner', payload: { opening: id, corner: fromCorner.corner, offset: fromCorner.offset, expression: fromCorner.expression } });
  }

  cancel() { if (this.hover) { this.hover = null; return true; } return false; }

  fields(): ValueField[] {
    if (!this.hover) return [];
    const l = this.ctx.locale(), h = this.hover, w = this.ctx.options().opening.width;
    return [
      { id: 'offset', kind: 'length', label: { pl: `Od narożnika ${h.before?.name ?? 'początku'}`, en: `From corner ${h.before?.name ?? 'start'}` }, live: fmtNum(h.t0 - (h.before?.t ?? 0), l) },
      { id: 'width', kind: 'length', label: { pl: 'Szerokość', en: 'Width' }, live: fmtNum(w, l) },
    ];
  }
  submit(v: Record<string, string>, l: 'pl' | 'en'): string | null {
    const h = this.hover; if (!h) return T(this.ctx)('Najedź na ścianę', 'Hover a wall');
    let width = this.ctx.options().opening.width, t0 = h.t0, fc: { corner: string; offset: number; expression: string } | undefined;
    if (v.width !== undefined) { const r = parseLengthExpr(v.width); if (!r.ok) return r.error[l]; width = r.relative ? width + r.mm : r.mm; }
    if (v.offset !== undefined) {
      const r = parseLengthExpr(v.offset); if (!r.ok) return r.error[l];
      const base = h.before?.t ?? 0; t0 = base + (r.relative ? h.t0 - base + r.mm : r.mm);
      if (h.before) fc = { corner: h.before.name, offset: t0 - base, expression: r.expression };
    }
    if (width < 100) return T(this.ctx)('Za wąski otwór', 'Opening too narrow');
    if (t0 < 0 || t0 + width > frame(h.host).L + 0.5) return T(this.ctx)('Otwór wychodzi poza ścianę', 'The opening leaves the wall');
    this.place(h, t0, width, fc);
    return null;
  }

  overlay(): DItem[] {
    const h = this.hover; if (!h) return [];
    const o = this.ctx.options().opening, f = frame(h.host), w = o.width, l = this.ctx.locale();
    const s = add(h.host.a, mul(f.dir, h.t0)), e = add(h.host.a, mul(f.dir, h.t0 + w));
    const lo = faceOffset(h.host, -1), hi = faceOffset(h.host, 1);
    const out: DItem[] = [{ k: 'path', pts: [add(s, mul(f.n, lo)), add(e, mul(f.n, lo)), add(e, mul(f.n, hi)), add(s, mul(f.n, hi))], closed: true, style: { fill: 'rgba(255,255,255,0.9)', stroke: '#1E4E8C', width: 1.5 } }];
    if (o.kind === 'door') {
      const hinge = add(o.swing === 'R' ? e : s, mul(f.n, h.side * Math.abs(h.side === 1 ? hi : lo))), arc: Pt[] = [];
      const along = o.swing === 'R' ? mul(f.dir, -1) : f.dir, nn = mul(f.n, h.side);
      for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; arc.push(add(hinge, add(mul(nn, w * Math.cos(a)), mul(along, w * Math.sin(a))))); }
      out.push({ k: 'path', pts: [hinge, add(hinge, mul(nn, w))], style: { stroke: '#1E4E8C', width: 1.5 } }, { k: 'path', pts: arc, style: { stroke: '#1E4E8C', width: 1, dash: [3, 3] } });
    }
    const face = (t: number): Pt => add(add(h.host.a, mul(f.dir, t)), mul(f.n, h.side === 1 ? hi : lo));
    const startT = h.before?.t ?? 0, endT = h.after?.t ?? f.L;
    out.push({ k: 'dim', a: face(startT), b: face(h.t0), offset: -h.side * 350, text: fmtNum(h.t0 - startT, l), color: '#1E4E8C', emphasis: true });
    out.push({ k: 'dim', a: face(h.t0 + w), b: face(endT), offset: -h.side * 350, text: fmtNum(endT - h.t0 - w, l), color: '#1E4E8C', emphasis: true });
    return out;
  }
}
