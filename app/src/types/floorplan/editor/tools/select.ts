// Select tool (E15-F01-S02, E15-F02-S02, E15-F02-S06): click / Shift / Ctrl, window vs crossing band, drag a
// wall perpendicular to its axis or an opening along its host with face-alignment snaps (10 mm grid, Shift 1 mm),
// typed delta during and after the gesture (last value stays editable), and editing of clicked dimensions with
// a choice of the moving end. Commits exactly one command on pointer-up.
import type { PlanSolution, SolvedWall } from '../../../../kernel/api';
import type { DItem, Emitted, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { add, boxModeOf, boxSelect, clickSelect, dist, dot, mul, parseLengthExpr, sub } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import { alongDelta, faceOffset, frame, KIND_PRIORITY, neighbours, openingOf, roomOf, wallOf, LEGACY_ALONG, legacyAlong, cornersOnWall, alongUnit } from '../plan';
import type { FaceData } from '../snapsource';
import { wallHits } from '../walldraw';
import type { PlanToolCtx } from './context';
import { T } from './context';
import { withRoomWalls } from './transform';

type Drag = { kind: 'wall' | 'opening'; id: string; start: Pt; delta: number; moved: boolean };
type Band = { start: Pt; cur: Pt };
/** Dragging an end-point handle of the selected wall: the end moves along the wall (Ctrl = free), snapping onto
 *  wall faces crossed along the direction, else to the 10 mm grid (Shift 1 mm). */
type EndDrag = { id: string; end: 'start' | 'end'; fixed: Pt; dir: Pt; at: Pt; snap?: FaceData; moved: boolean; start: Pt };
export interface DimTarget { id: string; value: number; moving: 'a' | 'b'; canMoveB: boolean; label: string; driving?: { a: string; b: string; drives?: string; changed?: boolean } }

const sign = (v: number, l: 'pl' | 'en') => (v > 0 ? '+' : '') + fmtNum(v, l);

export class SelectTool implements Tool {
  readonly id = 'select';
  private press: { at: Pt; hit: string | null; shift: boolean; ctrl: boolean } | null = null;
  private drag: Drag | null = null;
  private roDrag: { start: Pt } | null = null;
  /** Dragging a room: its walls go with it (round 8: a kitchen could not be put next to the bathroom). */
  private roomDrag: { id: string; start: Pt; v: Pt; moved: boolean; ids: string[] } | null = null;
  private band: Band | null = null;
  private endDrag: EndDrag | null = null;
  private last: { kind: 'wall' | 'opening'; id: string; delta: number } | null = null;
  dim: DimTarget | null = null;

  constructor(private ctx: PlanToolCtx) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    if (this.dim) return t('Wpisz nowy wymiar ⏎ · wybierz, która strona się przesuwa', 'Type the new dimension ⏎ · choose which end moves');
    if (this.endDrag) return t('Przeciągnij koniec ściany · przyciąga do ścian · Shift = 1 mm · Ctrl = dowolnie · Esc anuluje', 'Drag the wall end · snaps to walls · Shift = 1 mm · Ctrl = free · Esc cancels');
    if (this.drag) return t('Przeciągnij · wpisz przesunięcie ⏎ · Shift = 1 mm · Esc anuluje', 'Drag · type the offset ⏎ · Shift = 1 mm · Esc cancels');
    return t('Kliknij element · Shift/Ctrl dodaje · przeciągnij w prawo = okno, w lewo = przecięcie · Tab – następny pod kursorem', 'Click an element · Shift/Ctrl adds · drag right = window, left = crossing · Tab – next under cursor');
  }
  busy() { return !!(this.drag?.moved || this.roomDrag?.moved || this.band || this.dim || this.endDrag?.moved); }
  snaps() { return !!this.endDrag; }
  anchor() { return this.endDrag?.fixed; }

  /** End-point handles of the single selected wall. */
  handles(): { id: string; end: 'start' | 'end'; at: Pt }[] {
    const sel = this.ctx.selection();
    if (sel.length !== 1 || this.ctx.readOnly?.()) return [];
    const w = wallOf(this.ctx.sol(), sel[0]);
    return w ? [{ id: w.id, end: 'start', at: w.a }, { id: w.id, end: 'end', at: w.b }] : [];
  }

  down(p: PointerInfo) {
    this.press = { at: p.world, hit: p.hit ?? null, shift: !!p.shift, ctrl: !!p.ctrl };
    const h = this.handles().filter(x => dist(x.at, p.world) <= this.ctx.tol()).sort((a, b) => dist(a.at, p.world) - dist(b.at, p.world))[0];
    if (h && !p.shift) {
      const w = wallOf(this.ctx.sol(), h.id)!, f = frame(w);
      this.endDrag = h.end === 'end' ? { id: h.id, end: 'end', fixed: w.a, dir: f.dir, at: w.b, moved: false, start: p.world } : { id: h.id, end: 'start', fixed: w.b, dir: [-f.dir[0], -f.dir[1]], at: w.a, moved: false, start: p.world };
      return;
    }
    const k = p.hit ? this.kindOf(p.hit) : null;
    // read-only: dragging an element is refused, and the move says why once (#845)
    this.roDrag = p.hit && (k !== null || roomOf(this.ctx.sol(), p.hit)) && !p.shift && !p.ctrl && this.ctx.readOnly?.() ? { start: p.world } : null;
    if (p.hit && (k === 'wall' || k === 'opening') && !p.shift && !p.ctrl && !this.ctx.readOnly?.()) this.drag = { kind: k, id: p.hit, start: p.world, delta: 0, moved: false };
    else if (p.hit && roomOf(this.ctx.sol(), p.hit) && !p.shift && !p.ctrl && !p.touch && !this.ctx.readOnly?.()) this.roomDrag = { id: p.hit, start: p.world, v: [0, 0], moved: false, ids: [] };
    else if (!p.hit && !p.touch) this.band = { start: p.world, cur: p.world };
  }

  move(p: PointerInfo) {
    const tol = this.ctx.tol();
    if (this.roDrag) {
      if (dist(p.world, this.roDrag.start) >= tol) { this.roDrag = null; this.ctx.blocked?.(); }
      return;
    }
    if (this.endDrag) {
      const d = this.endDrag;
      if (!d.moved && dist(p.world, d.start) < tol * 0.5) return;
      d.moved = true;
      Object.assign(d, endTarget(this.ctx.sol(), d, p, tol));
      this.ctx.preview(this.endCmd(d));
      return;
    }
    if (this.roomDrag) {
      const d = this.roomDrag, v = sub(p.world, d.start);
      if (!d.moved && Math.hypot(v[0], v[1]) < tol) return;
      if (!d.moved) {
        const sel = this.ctx.selection().includes(d.id) ? this.ctx.selection() : [d.id], w = withRoomWalls(this.ctx.sol(), sel);
        if (w.shared.length) { this.roomDrag = null; this.ctx.notify(T(this.ctx)(`Pomieszczenie ma wspólną ścianę z ${w.shared.join(', ')} – zaznacz oba pomieszczenia (Shift) i użyj Przesuń`, `The room shares a wall with ${w.shared.join(', ')} – select both rooms (Shift) and use Move`)); return; }
        d.moved = true; d.ids = w.ids; this.ctx.select(sel);
      }
      d.v = snapGroupDelta(this.ctx.sol(), d.ids, v, !!p.shift, tol);
      this.ctx.preview(this.roomCmd(d));
      return;
    }
    if (this.drag) {
      const d = this.drag, v = sub(p.world, d.start);
      if (!d.moved && Math.hypot(v[0], v[1]) < tol * 0.5) return;
      if (!d.moved) { d.moved = true; this.dim = null; if (!this.ctx.selection().includes(d.id)) this.ctx.select([d.id]); }
      d.delta = d.kind === 'wall' ? snapWallDelta(this.ctx.sol(), d.id, rawWallDelta(this.ctx.sol(), d.id, v), !!p.shift, tol) : snapOpeningDelta(this.ctx.sol(), d.id, v, !!p.shift);
      this.ctx.preview(d.delta ? this.cmd(d.kind, d.id, d.delta) : null);
    } else if (this.band) this.band.cur = p.world;
  }

  up(p: PointerInfo) {
    const press = this.press; this.press = null; this.roDrag = null;
    if (this.endDrag) {
      const d = this.endDrag; this.endDrag = null;
      this.ctx.preview(null);
      if (d.moved && dist(d.at, d.fixed) >= 10) this.ctx.emit(this.endCmd(d));
      return;
    }
    if (this.roomDrag?.moved) {
      const d = this.roomDrag; this.roomDrag = null;
      this.ctx.preview(null);
      if (d.v[0] || d.v[1]) this.ctx.emit(this.roomCmd(d));
      return;
    }
    this.roomDrag = null;
    if (this.drag?.moved) {
      const d = this.drag; this.drag = null;
      this.ctx.preview(null);
      if (d.delta) { this.ctx.emit(this.cmd(d.kind, d.id, d.delta)); this.last = { kind: d.kind, id: d.id, delta: d.delta }; }
      return;
    }
    this.drag = null;
    if (this.band) {
      const b = this.band; this.band = null;
      if (Math.hypot(b.cur[0] - b.start[0], b.cur[1] - b.start[1]) > this.ctx.tol() * 0.5) {
        const box: [number, number, number, number] = [Math.min(b.start[0], b.cur[0]), Math.min(b.start[1], b.cur[1]), Math.max(b.start[0], b.cur[0]), Math.max(b.start[1], b.cur[1])];
        this.ctx.select(boxSelect(this.ctx.selection(), this.ctx.pickBox(box, boxModeOf(b.start, b.cur)), { shift: press?.shift, ctrl: press?.ctrl }));
        return;
      }
    }
    const hit = press?.hit ?? p.hit ?? null;
    if (hit && (hit.startsWith('dim:') || hit.startsWith('ddim:') || hit.startsWith('odim:'))) { if (this.ctx.readOnly?.()) this.ctx.blocked?.(); else this.openDim(hit); return; }
    this.dim = null; this.last = null;
    this.ctx.select(clickSelect(this.ctx.selection(), hit, { shift: press?.shift ?? p.shift, ctrl: press?.ctrl ?? p.ctrl }));
  }

  private roomCmd(d: { ids: string[]; v: Pt }): Emitted {
    return { type: 'floorplan.transform', payload: { ids: d.ids, op: 'move', dx: r1(d.v[0]), dy: r1(d.v[1]) } };
  }

  private endCmd(d: EndDrag): Emitted {
    return { type: 'floorplan.setWallEnd', payload: { wall: d.id, end: d.end, at: [r1(d.at[0]), r1(d.at[1])], ...(d.snap ? { snap: d.snap } : {}) } };
  }

  cancel() {
    if (this.endDrag) { const moved = this.endDrag.moved; this.endDrag = null; this.ctx.preview(null); if (moved) return true; }
    if (this.drag?.moved) { this.drag = null; this.ctx.preview(null); return true; }
    if (this.roomDrag) { const m = this.roomDrag.moved; this.roomDrag = null; this.ctx.preview(null); if (m) return true; }
    if (this.band) { this.band = null; return true; }
    if (this.dim) { this.dim = null; return true; }
    this.drag = null; this.last = null;
    return false;
  }

  private kindOf(id: string): 'wall' | 'opening' | null {
    const s = this.ctx.sol();
    return wallOf(s, id) ? 'wall' : openingOf(s, id) ? 'opening' : null;
  }
  private cmd(kind: 'wall' | 'opening', id: string, delta: number): Emitted {
    const r = Math.round(delta * 10) / 10;
    return kind === 'wall' ? { type: 'floorplan.moveWall', payload: { wall: id, delta: r } } : { type: 'floorplan.moveOpening', payload: { opening: id, delta: (r * (this.ctx.alongSign?.(id) ?? 1)) + 0 } };
  }

  fields(): ValueField[] {
    if (this.endDrag?.moved) return [{ id: 'endlen', kind: 'length', label: { pl: `Długość ${this.endDrag.id}`, en: `${this.endDrag.id} length` }, live: fmtNum(dist(this.endDrag.fixed, this.endDrag.at), this.ctx.locale()) }];
    if (this.dim) return [{ id: 'dim', kind: 'length', label: { pl: 'Wymiar', en: 'Dimension' }, live: fmtNum(this.dim.value, this.ctx.locale()) }];
    if (this.drag?.moved) return [{ id: 'delta', kind: 'length', relative: true, label: { pl: 'Przesunięcie', en: 'Offset' }, live: sign(this.drag.delta, this.ctx.locale()) }];
    if (this.last) return [{ id: 'redo', kind: 'length', relative: true, label: { pl: 'Popraw ostatnie przesunięcie', en: 'Correct last offset' }, live: sign(this.last.delta, this.ctx.locale()) }];
    const sel = this.ctx.selection(), s = this.ctx.sol();
    if (sel.length === 1 && (wallOf(s, sel[0]) || openingOf(s, sel[0])))
      return [{ id: 'move', kind: 'length', relative: true, label: { pl: 'Przesuń o (+/−) lub ustaw', en: 'Move by (+/−) or set' } }];
    return [];
  }

  submit(values: Record<string, string>, l: 'pl' | 'en'): string | null {
    const key = Object.keys(values)[0], r = parseLengthExpr(values[key]);
    if (!r.ok) return r.error[l];
    if (key === 'endlen' && this.endDrag) {
      const d = this.endDrag, w = wallOf(this.ctx.sol(), d.id), len = r.relative ? (w?.length.v ?? 0) + r.mm : r.mm;
      this.endDrag = null; this.ctx.preview(null);
      if (len < 10) return T(this.ctx)('Za krótka ściana', 'Wall too short');
      this.ctx.emit({ type: 'floorplan.setWallEnd', payload: { wall: d.id, end: d.end, length: r1(len), expression: r.expression } });
      return null;
    }
    if (key === 'dim' && this.dim) { const e = this.applyDim(this.dim, r.relative ? this.dim.value + r.mm : r.mm, r.expression); if (!e) this.dim = null; return e; }
    if (key === 'delta' && this.drag?.moved) {
      const d = this.drag, delta = r.relative ? r.mm : Math.sign(d.delta || 1) * r.mm;
      this.drag = null; this.ctx.preview(null);
      this.ctx.emit(withExpr(this.cmd(d.kind, d.id, delta), r.expression));
      this.last = { kind: d.kind, id: d.id, delta };
      return null;
    }
    if (key === 'redo' && this.last) {
      const want = r.relative ? r.mm : Math.sign(this.last.delta || 1) * r.mm, corr = want - this.last.delta;
      if (corr) this.ctx.emit(withExpr(this.cmd(this.last.kind, this.last.id, corr), r.expression));
      this.last = { ...this.last, delta: want };
      return null;
    }
    if (key === 'move') {
      const id = this.ctx.selection()[0], s = this.ctx.sol(), w = wallOf(s, id), o = openingOf(s, id);
      if (w) this.ctx.emit(r.relative ? { type: 'floorplan.moveWall', payload: { wall: id, delta: r.mm, expression: r.expression } } : { type: 'floorplan.setWallLine', payload: { wall: id, value: r.mm, expression: r.expression } });
      else if (o) this.ctx.emit(r.relative ? { type: 'floorplan.moveOpening', payload: { opening: id, delta: r.mm, expression: r.expression } } : { type: 'floorplan.setOpeningParam', payload: { opening: id, param: 'along', value: r.mm, expression: r.expression } });
      if (r.relative) this.last = { kind: w ? 'wall' : 'opening', id, delta: r.mm };
      return null;
    }
    return null;
  }

  // ───────── driving dimensions (S06) ─────────
  openDim(dimId: string) {
    const s = this.ctx.sol(), parts = dimId.split(':');
    if (parts[0] === 'ddim') {
      const d = this.ctx.dimensions?.().find(x => x.id === parts.slice(1).join(':'));
      if (!d) return;
      const drivesB = d.drives === `walls/${d.b.wall}/line`;
      this.dim = { id: dimId, value: d.target.value, moving: drivesB ? 'b' : 'a', canMoveB: true, label: `${d.a.wall} ↔ ${d.b.wall}`, driving: { a: d.a.wall, b: d.b.wall, drives: d.drives } };
      return;
    }
    if (parts[0] === 'dim') {
      const w = wallOf(s, parts[1]), side = Number(parts[2]) as -1 | 1;
      const nb = w && neighbours(s, w).find(n => n.side === side);
      if (!w || !nb) return;
      const moving = KIND_PRIORITY[nb.wall.kind] < KIND_PRIORITY[w.kind] ? 'b' : 'a';
      this.dim = { id: dimId, value: nb.distance, moving, canMoveB: true, label: `${w.id} ↔ ${nb.wall.id}` };
    } else {
      const o = openingOf(s, parts[1]); if (!o) return;
      const v = opDims(s, o.id).find(d => d.end === parts[2]);
      if (!v) return;
      this.dim = { id: dimId, value: v.value, moving: 'a', canMoveB: false, label: `${o.id} ↔ ${v.corner ?? ''}` };
    }
  }
  toggleMoving() { if (this.dim?.canMoveB) this.dim = { ...this.dim, moving: this.dim.moving === 'a' ? 'b' : 'a' }; }
  setMoving(m: 'a' | 'b') { if (this.dim && (m === 'a' || this.dim.canMoveB)) this.dim = { ...this.dim, moving: m, ...(this.dim.driving ? { driving: { ...this.dim.driving, changed: true } } : {}) }; }

  /** Store the clicked wall↔wall dimension as a driving dimension (kernel keeps it satisfied, drives the moving wall). */
  saveDriving(): boolean {
    const d = this.dim, s = this.ctx.sol();
    if (!d || !d.id.startsWith('dim:')) return false;
    const [, wid, sd] = d.id.split(':'), w = wallOf(s, wid), side = Number(sd) as -1 | 1, nb = w && neighbours(s, w).find(n => n.side === side);
    if (!w || !nb) return false;
    const n = frame(w).n, axis = Math.abs(n[0]) > Math.abs(n[1]) ? 'x' : 'y';
    const mover = d.moving === 'a' ? w.id : nb.wall.id;
    this.ctx.emit({ type: 'floorplan.addDimension', payload: { a: { wall: w.id, side, face: nb.face }, b: { wall: nb.wall.id, side: nb.otherSide, face: nb.face }, axis, target: r1(nb.distance), drives: `walls/${mover}/line` } });
    this.dim = null;
    return true;
  }

  private applyDim(d: DimTarget, target: number, expression: string): string | null {
    const s = this.ctx.sol(), parts = d.id.split(':'), diff = target - d.value;
    if (target < 0) return T(this.ctx)('Wymiar nie może być ujemny', 'A dimension cannot be negative');
    if (parts[0] === 'ddim' && d.driving) {
      const drives = d.driving.changed ? `walls/${d.moving === 'a' ? d.driving.a : d.driving.b}/line` : undefined;
      this.ctx.emit({ type: 'floorplan.setDimension', payload: { dimension: parts.slice(1).join(':'), target: r1(target), expression, ...(drives ? { drives } : {}) } });
      return null;
    }
    if (Math.abs(diff) < 0.05) return null;
    if (parts[0] === 'dim') {
      const w = wallOf(s, parts[1])!, side = Number(parts[2]) as -1 | 1, nb = neighbours(s, w).find(n => n.side === side)!;
      if (d.moving === 'a') this.ctx.emit({ type: 'floorplan.moveWall', payload: { wall: w.id, delta: r1(-side * diff), expression } });
      else { const same = dot(frame(nb.wall).n, frame(w).n) > 0 ? 1 : -1; this.ctx.emit({ type: 'floorplan.moveWall', payload: { wall: nb.wall.id, delta: r1(same * side * diff), expression } }); }
      return null;
    }
    const o = openingOf(s, parts[1])!, v = opDims(s, o.id).find(x => x.end === parts[2])!;
    const host = wallOf(s, o.host)!, dt = v.end === 'start' ? diff : -diff;     // move along the wall direction
    if (!LEGACY_ALONG && v.corner) {
      this.ctx.emit({ type: 'floorplan.setOpeningFromCorner', payload: { opening: o.id, corner: v.corner, offset: target, expression } });
      return null;
    }
    const delta = dt * dot(frame(host).dir, alongUnit(host)) * (this.ctx.alongSign?.(o.id) ?? 1);
    this.ctx.emit({ type: 'floorplan.moveOpening', payload: { opening: o.id, delta: r1(delta), expression } });
    return null;
  }

  overlay(mmPerPx: number): DItem[] {
    const out: DItem[] = [];
    if (this.band) {
      const b = this.band, win = boxModeOf(b.start, b.cur) === 'window';
      out.push({ k: 'path', pts: [b.start, [b.cur[0], b.start[1]], b.cur, [b.start[0], b.cur[1]]], closed: true, style: { fill: win ? 'rgba(30,78,140,0.08)' : 'rgba(21,128,61,0.08)', stroke: win ? '#1E4E8C' : '#15803D', width: 1, dash: win ? undefined : [6, 4] } });
    }
    for (const h of this.handles()) {
      const active = this.endDrag?.moved && this.endDrag.end === h.end;
      out.push({ k: 'glyph', at: active ? this.endDrag!.at : h.at, shape: 'square', size: 9, color: '#1E4E8C', fill: !active });
    }
    if (this.endDrag?.moved) {
      const d = this.endDrag, w = wallOf(this.ctx.sol(), d.id), th = w?.thickness.v ?? 200;
      out.push({ k: 'path', pts: [d.fixed, d.at], style: { stroke: '#1E4E8C', width: 1, dash: [6, 3] } });
      out.push({ k: 'dim', a: d.fixed, b: d.at, offset: th / 2 + 250, text: fmtNum(dist(d.fixed, d.at), this.ctx.locale()) + (d.snap ? ` · ${this.ctx.locale() === 'pl' ? 'do ściany' : 'to wall'} ${d.snap.wall}` : ''), color: '#1E4E8C', emphasis: true });
    }
    void mmPerPx;
    return out;
  }
}

const r1 = (v: number) => (Math.round(v * 10) / 10) + 0;
/** The typed expression travels with the command; the editor moves it into the claim where the payload has no slot. */
export const withExpr = (c: Emitted, expression: string): Emitted => ({ ...c, payload: { ...c.payload, expression } });

/** Offset of a dragged group of walls: 10 mm grid (Shift 1 mm), and its outer faces snap onto the faces of the
 *  other walls within the pick tolerance, so a room can be set right against another one. */
export function snapGroupDelta(sol: PlanSolution, ids: string[], v: Pt, fine: boolean, tol: number): Pt {
  const own = new Set(ids), box = (ws: SolvedWall[]) => ws.flatMap(w => w.outline);
  const mine = box(sol.walls.filter(w => own.has(w.id))), rest = sol.walls.filter(w => !own.has(w.id)).flatMap(w => [w.outline.map(p => p[0]), w.outline.map(p => p[1])]);
  if (!mine.length) return [round(v[0], fine), round(v[1], fine)];
  return [0, 1].map(k => {
    const lo = Math.min(...mine.map(p => p[k])) + v[k], hi = Math.max(...mine.map(p => p[k])) + v[k];
    let best = tol, d = round(v[k], fine) - v[k];
    for (const xs of rest.filter((_, i) => i % 2 === k)) for (const x of [Math.min(...xs), Math.max(...xs)]) for (const e of [lo, hi]) if (Math.abs(x - e) < best) best = Math.abs(x - e), d = x - e;
    return r1(v[k] + d);
  }) as Pt;
}
const round = (v: number, fine: boolean) => (fine ? Math.round(v) : Math.round(v / 10) * 10);

export function rawWallDelta(sol: PlanSolution, id: string, v: Pt): number { const w = wallOf(sol, id); return w ? dot(v, frame(w).n) : 0; }

/** Snap a wall offset to align its faces with parallel faces nearby (within tol), else 10 mm (Shift 1 mm). */
export function snapWallDelta(sol: PlanSolution, id: string, raw: number, fine: boolean, tol: number): number {
  const w = wallOf(sol, id), step = fine ? 1 : 10;
  if (!w) return Math.round(raw / step) * step;
  const f = frame(w);
  let best: number | null = null;
  for (const o of sol.walls) {
    if (o.id === id || o.group === w.group && Math.abs(dot(sub(o.a, w.a), f.n)) < 0.5) continue;
    const g = frame(o);
    if (Math.abs(Math.abs(dot(f.dir, g.dir)) - 1) > 1e-6) continue;
    const off = dot(sub(o.a, w.a), f.n), same = dot(g.n, f.n) > 0 ? 1 : -1;
    for (const os of [-1, 1] as const) for (const ws of [-1, 1] as const) {
      const cand = off + same * faceOffset(o, os) - faceOffset(w, ws);
      if (Math.abs(cand - raw) < tol && (best === null || Math.abs(cand - raw) < Math.abs(best - raw))) best = cand;
    }
  }
  return best !== null ? r1(best) : Math.round(raw / step) * step;
}

export function snapOpeningDelta(sol: PlanSolution, id: string, v: Pt, fine: boolean): number {
  const o = openingOf(sol, id), host = o && wallOf(sol, o.host), step = fine ? 1 : 10;
  return host ? Math.round(alongDelta(host, v) / step) * step : 0;
}

/** Offsets of an opening to the nearest room corners on its host (live, clickable dims). */
export function opDims(sol: PlanSolution, id: string): { end: 'start' | 'end'; value: number; corner?: string; from: number; to: number; host: SolvedWall }[] {
  const o = openingOf(sol, id), host = o && wallOf(sol, o.host);
  if (!o || !host) return [];
  const t0 = legacyAlong(host, o.along.v), t1 = legacyAlong(host, o.along.v + o.width.v), lo = Math.min(t0, t1), hi = Math.max(t0, t1);
  const cs = cornersOnWall(sol, host);
  const before = cs.filter(c => c.t <= lo + 0.5).at(-1), after = cs.find(c => c.t >= hi - 0.5);
  const out: { end: 'start' | 'end'; value: number; corner?: string; from: number; to: number; host: SolvedWall }[] = [];
  out.push(before ? { end: 'start', value: lo - before.t, corner: before.name, from: before.t, to: lo, host } : { end: 'start', value: lo, from: 0, to: lo, host });
  out.push(after ? { end: 'end', value: after.t - hi, corner: after.name, from: hi, to: after.t, host } : { end: 'end', value: frame(host).L - hi, from: hi, to: frame(host).L, host });
  return out.filter(x => x.value >= 0);
}

/** Target of an end-handle drag: along the wall direction, snapped to faces crossed along it (pick tolerance), else
 *  to the grid; Ctrl = free point (snapped by the inference engine; a wall face under it attaches). */
export function endTarget(sol: PlanSolution, d: Pick<EndDrag, 'id' | 'fixed' | 'dir'>, p: Pick<PointerInfo, 'at' | 'ctrl' | 'shift' | 'snap'>, tol: number): { at: Pt; snap?: FaceData } {
  if (p.ctrl) {
    const f = p.snap?.seg?.data as FaceData | undefined;
    return { at: p.at, ...(f && f.face !== 'axis' && f.wall !== d.id && p.snap!.kind === 'onFace' ? { snap: f } : {}) };
  }
  let t = dot(sub(p.at, d.fixed), d.dir);
  const h = wallHits(sol, d.fixed, d.dir, new Set([d.id])).find(x => Math.abs(x.tNear - t) <= tol);
  if (h) return { at: add(d.fixed, mul(d.dir, h.tNear)), snap: { wall: h.wall, side: h.side, face: 'core' } };
  const step = p.shift ? 1 : 10;
  t = Math.round(t / step) * step;
  return { at: add(d.fixed, mul(d.dir, t)), snap: undefined };
}
