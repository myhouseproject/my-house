// Annotation tools (E15-F03-S05): Text (click, type ⏎) and Dimension (click two points, offset) stored as plan
// annotations (floorplan.addAnnotation). Room tags and wall/opening dimensions are generated from element values
// (display.ts / overlay.ts), so they are never out of date.
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { dist, rpt } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import type { PlanToolCtx } from './context';
import type { FaceData } from '../snapsource';
import { T } from './context';

export class TextTool implements Tool {
  readonly id = 'text';
  private at: Pt | null = null;
  constructor(private ctx: PlanToolCtx) {}
  hint(l: 'pl' | 'en') { return l === 'pl' ? (this.at ? 'Wpisz tekst ⏎' : 'Tekst · kliknij miejsce') : (this.at ? 'Type the text ⏎' : 'Text · click the place'); }
  busy() { return !!this.at; }
  up(p: PointerInfo) { this.at = rpt(p.at); }
  cancel() { if (this.at) { this.at = null; return true; } return false; }
  fields(): ValueField[] { return this.at ? [{ id: 'text', kind: 'text', label: { pl: 'Tekst', en: 'Text' } }] : []; }
  submit(v: Record<string, string>): string | null {
    if (!this.at || !v.text?.trim()) return T(this.ctx)('Wpisz tekst', 'Type the text');
    this.ctx.emit({ type: 'floorplan.addAnnotation', payload: { kind: 'text', at: this.at, text: v.text.trim() } });
    this.at = null; return null;
  }
  overlay(): DItem[] { return this.at ? [{ k: 'glyph', at: this.at, shape: 'plus', size: 6, color: '#1E4E8C' }] : []; }
}

export class DimensionTool implements Tool {
  readonly id = 'dimension';
  private pts: Pt[] = [];
  private faces: (FaceData | undefined)[] = [];
  private cursor: Pt | null = null;
  constructor(private ctx: PlanToolCtx) {}
  hint(l: 'pl' | 'en') { return l === 'pl' ? (this.pts.length ? 'Kliknij drugi punkt (przyciąga do lic ścian)' : 'Wymiar · kliknij pierwszy punkt') : (this.pts.length ? 'Click the second point (snaps to wall faces)' : 'Dimension · click the first point'); }
  anchor() { return this.pts[0]; }
  snaps() { return true; }
  busy() { return this.pts.length > 0; }
  move(p: PointerInfo) { this.cursor = p.at; }
  up(p: PointerInfo) {
    this.pts.push(rpt(p.at));
    // C-03: an end snapped onto a wall face is bound to it (associative dimension)
    const fd = p.snap?.seg?.data as FaceData | undefined;
    this.faces.push(fd && fd.face !== 'axis' && ['onFace', 'perpendicular', 'intersection', 'nearest'].includes(p.snap!.kind) ? fd : undefined);
    if (this.pts.length === 2) {
      const [a, b] = this.pts, [fa, fb] = this.faces; this.pts = []; this.faces = [];
      if (dist(a, b) > 1) this.ctx.emit({ type: 'floorplan.addAnnotation', payload: { kind: 'dimension', at: a, to: b, ...(fa ? { a: { wall: fa.wall, side: fa.side, face: fa.face } } : {}), ...(fb ? { b: { wall: fb.wall, side: fb.side, face: fb.face } } : {}) } });
    }
  }
  cancel() { if (this.pts.length) { this.pts = []; this.faces = []; return true; } return false; }
  fields(): ValueField[] { return []; }
  overlay(): DItem[] {
    const a = this.pts[0], c = this.cursor;
    return a && c && dist(a, c) > 1 ? [{ k: 'dim', a, b: c, offset: 0, text: fmtNum(dist(a, c), this.ctx.locale()), color: '#1E4E8C', emphasis: true }] : [];
  }
}
