// The ONE editor shell of the five interiors types (ux-v2 S6a): furnishing, kitchen, bathroom, lighting and plumbing
// render this component with a per-type ADAPTER (their data, their commands); everything a person touches – canvas,
// ribbon, on-object toolbar, Catalog / List / Properties panes, keys, status – is the same code, so the five editors
// behave identically. Declares its chrome with useEditorChrome (./chrome.ts) and renders only the canvas.
//
// Interaction model (spec §4–§6, WCAG 2.5.7 – every drag has a keyboard / click alternative):
//   Catalog: pick a card ("Click a product, then a place on the drawing") → the canvas is focused with a cross at
//            the room centre; click a place, or move the cross with the arrows (100 mm, Shift 10 mm) and press Enter.
//   Select:  click an element (or a List row). Drag moves it; arrows nudge it 10 mm (Shift 100 mm) – consecutive
//            nudges are ONE undo step (frame.dispatchGrouped through the adapter); R rotates 90° (Shift R back);
//            M = Move: click the new place or arrows + Enter (snaps to the nearest wall face); Delete removes;
//            Enter opens Properties; Esc clears the selection / cancels placing or moving.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EditorProps } from '../../plugin';
import { useEditorChrome, frameOf } from '../../frame';
import type { PaneContext } from '../../chrome';
import { CatalogGrid, ListRows, SearchBox, StateView, type ListGroup } from '../kit';
import { type Pt, type RoomContext, type RoomGeo, bbox, centroid, rectPoly } from '../../../kernel/interiors/kit';
import { buildIkChrome, type IkCaps, type IkChromeDef } from './chrome';
import { RoomsPlan, planBounds, pts } from './KitView';
import { NudgeBuffer } from './nudges';

export interface IkObject {
  /** Unique within the adapter: the element id of the owning part ('F1'), or the URN when elements of several parts
   *  are shown (the bathroom). `urn` is what the selection holds. */
  id: string; urn: string;
  /** "WC F1" – toolbar, list and remarks. */
  label: string;
  /** List group label ("Sanitary", "Sockets"). */
  group: string;
  /** Rectangle footprint (items, units); points have none and draw a glyph at `at`. */
  footprint?: Pt[];
  at: Pt;
  front?: Pt;
  wall?: boolean;
  tone?: 'err' | 'warn';
  zone?: Pt[]; zoneBad?: boolean;
  glyph?(at: Pt, px: (n: number) => number): ReactNode;
  value?: string;
  caps: IkCaps;
}
export interface IkEntry { id: string; title: string; subtitle?: string; chip: string; size?: { w: number; d: number }; testId?: string }
export interface IkRequest { id: string; at: Pt; label: string }
export type IkResult = { ok: true; text?: string; select?: string } | { ok: false; text: string };

export interface IkAdapter {
  def: IkChromeDef;
  ctx: RoomContext;
  /** The room the editor is about (view bar Room ▾); undefined = all rooms. */
  room?: RoomGeo;
  rooms: { value: string; label: string }[];
  setRoom?(id: string): void;
  objects: IkObject[];
  /** Read-only footprints of other parts (furniture under the sockets). */
  background?: { id: string; footprint: Pt[] }[];
  catalog: { chips: { value: string; label: string }[]; entries: IkEntry[] };
  canPlace: true | string;
  requests?: IkRequest[];
  resolve?(id: string): IkResult;
  /** Shown instead of the drawing (no rooms yet, choose the room, missing parts of a set). */
  notice?: ReactNode;
  place(entry: string, at: Pt): IkResult;
  move(id: string, to: Pt): IkResult;
  /** Nudge by `d` (mm, plan axes). `group` merges consecutive nudges into one undo step. */
  nudge?(id: string, d: Pt, group: string): IkResult;
  /** Adapters that cannot group (another part's commands – the bathroom set) give `nudgeBy` instead: the shell sends
   *  ONE call with the summed delta after the person stops nudging (./nudges.ts). It must keep how the element is
   *  placed (wall offset, gap, free position, rotation) and send nothing when the delta changes nothing. */
  nudgeBy?(id: string, d: Pt): IkResult;
  rotate(id: string, by: number): IkResult;
  mirror(id: string): IkResult;
  replace(id: string, entry: string): IkResult;
  replaceChip?(id: string): string | undefined;
  remove(id: string): IkResult;
  duplicate(id: string): IkResult;
  props(sel: IkObject | undefined, ctx: PaneContext): ReactNode;
  partSubtitle?: string;
  views?: { value: string; label: string }[];
  view?: string;
  setView?(v: string): void;
  renderView?(sel?: IkObject): ReactNode;
  /** Views (besides the first) that still show the plan canvas; with `aside`, the plan shares the drawing area with
   *  a second, read-only view below it (furnishing: Plan + wall). */
  planViews?: string[];
  aside?(sel: IkObject | undefined): ReactNode;
  overlay?(px: (n: number) => number): ReactNode;
  facts?: { id: string; text: string; pro?: boolean }[];
  summary: string;
  idleHint?: string;
}

interface Box { x: number; y: number; w: number; h: number }
/** Test id from an element id (URN ids contain '/' and '#'). */
const tid = (id: string) => id.replace(/[^A-Za-z0-9_-]+/g, '-');
const fitBox = (b: [number, number, number, number], pad = 0.08): Box => {
  const w = Math.max(b[2] - b[0], 1), h = Math.max(b[3] - b[1], 1), p = Math.max(w, h) * pad;
  return { x: b[0] - p, y: b[1] - p, w: w + 2 * p, h: h + 2 * p };
};
/** Views remembered per project and room set: switching between the interiors parts of one room keeps the zoom
 *  (backlog E02-F06-S06). Module scope = this browser tab. */
const viewMemory = new Map<string, Box>();
/** Layout effect in the browser, plain effect on the server (conformance renders editors without a DOM). */
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

type Mode = { kind: 'idle' } | { kind: 'place'; entry: string } | { kind: 'move'; id: string };

interface CanvasProps {
  ctx: RoomContext; room?: RoomGeo; objects: IkObject[]; background?: IkAdapter['background']; requests?: IkRequest[];
  selected?: string; zones: boolean; view: Box; cross: Pt | null; ghost: { size?: { w: number; d: number }; obj?: IkObject } | null;
  drag: { id: string; d: Pt } | null; overlay?: IkAdapter['overlay'];
  svgRef: React.RefObject<SVGSVGElement>; label: string;
  onPointer(kind: 'down' | 'move' | 'up' | 'cancel', e: React.PointerEvent): void;
}

/** Fixture name inside its footprint, never cut or under a request bubble (acceptance-5 minor 10, like the floor plan's
 *  room tags): one line if it fits, else name / mark on two lines, the font shrinks to fit (not below 7 px), and the
 *  first of centre / upper / lower third that keeps clear of the "?" bubbles is used. */
export function labelLayout(label: string, fp: Pt[], px: (n: number) => number, bubbles: Pt[] = []): { lines: string[]; size: number; at: Pt } {
  const xs = fp.map(q => q[0]), ys = fp.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const maxW = Math.max(px(10), x1 - x0 - px(8)), cw = 0.58;
  const fits = (ls: string[], f: number) => Math.max(...ls.map(l => l.length)) * f * cw <= maxW;
  const sp = label.lastIndexOf(' ');
  let lines = [label], size = px(11);
  if (!fits(lines, size) && sp > 0) lines = [label.slice(0, sp), label.slice(sp + 1)];
  if (!fits(lines, size)) size = Math.max(px(7), maxW / (Math.max(...lines.map(l => l.length)) * cw));
  const h = lines.length * size * 1.15, w = Math.min(maxW, Math.max(...lines.map(l => l.length)) * size * cw);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = px(11);
  const clear = (c: Pt) => bubbles.every(b => b[0] < c[0] - w / 2 - r || b[0] > c[0] + w / 2 + r || b[1] < c[1] - h / 2 - r || b[1] > c[1] + h / 2 + r);
  const cands: Pt[] = [[cx, cy], [cx, y0 + (y1 - y0) / 4], [cx, y1 - (y1 - y0) / 4], [x0 + (x1 - x0) / 3, cy], [x1 - (x1 - x0) / 3, cy]];
  return { lines, size, at: cands.find(clear) ?? cands[0] };
}

function FootprintLabel({ o, px, requests }: { o: IkObject; px: (n: number) => number; requests?: IkRequest[] }) {
  const L = labelLayout(o.label, o.footprint!, px, requests?.map(r => r.at));
  const top = L.at[1] - ((L.lines.length - 1) * L.size * 1.15) / 2;
  return <text x={L.at[0]} y={top} fontSize={L.size} textAnchor="middle" dominantBaseline="middle">
    {L.lines.map((l, i) => <tspan key={i} x={L.at[0]} dy={i ? L.size * 1.15 : 0}>{l}</tspan>)}
  </text>;
}

/** The drawing (memoised: chrome updates – tabs, panes, Basic | Pro – do not re-render it). */
const IkCanvas = memo(function IkCanvas(p: CanvasProps) {
  const rect = p.svgRef.current?.getBoundingClientRect();
  const k = rect && rect.width ? Math.max(p.view.w / rect.width, p.view.h / rect.height) : p.view.w / 800;
  const px = (n: number) => n * k;
  const shown = p.room ? { ...p.ctx, rooms: p.ctx.rooms.filter(r => r.id === p.room!.id) } : p.ctx;
  const others = p.room ? { ...p.ctx, rooms: p.ctx.rooms.filter(r => r.id !== p.room!.id) } : undefined;
  const obj = (o: IkObject, ghost = false) => {
    const cls = 'ik-obj' + (o.wall ? ' wall' : '') + (o.tone ? ' ' + o.tone : '') + (o.id === p.selected && !ghost ? ' sel' : '');
    const d = p.drag?.id === o.id ? p.drag.d : null;
    return (
      <g key={(ghost ? 'g-' : '') + o.id} data-id={ghost ? undefined : o.id} data-testid={ghost ? undefined : `ik-obj-${tid(o.id)}`} className={cls} transform={d ? `translate(${d[0]} ${d[1]})` : undefined} opacity={ghost ? 0.55 : undefined}>
        {o.footprint ? <>
          <polygon points={pts(o.footprint)} strokeWidth={px(o.id === p.selected ? 2.5 : 1.4)} />
          {o.front && <line className="ik-front" x1={o.at[0]} y1={o.at[1]} x2={o.at[0] + o.front[0] * px(14)} y2={o.at[1] + o.front[1] * px(14)} strokeWidth={px(1.2)} />}
          <FootprintLabel o={o} px={px} requests={p.requests} />
        </> : <>
          <circle className="ik-hit" cx={o.at[0]} cy={o.at[1]} r={px(14)} />
          {o.id === p.selected && !ghost && <circle className="ik-halo" cx={o.at[0]} cy={o.at[1]} r={px(16)} strokeWidth={px(1.5)} />}
          {o.glyph ? o.glyph(o.at, px) : <circle cx={o.at[0]} cy={o.at[1]} r={px(6)} fill="#fff" stroke="#111827" strokeWidth={px(1.5)} />}
          <text x={o.at[0] + px(12)} y={o.at[1] - px(12)} fontSize={px(10)}>{o.label}</text>
        </>}
      </g>);
  };
  return (
    <svg ref={p.svgRef} className="ik-svg" viewBox={`${p.view.x} ${p.view.y} ${p.view.w} ${p.view.h}`} aria-hidden="true"
      onPointerDown={e => p.onPointer('down', e)} onPointerMove={e => p.onPointer('move', e)} onPointerUp={e => p.onPointer('up', e)} onPointerCancel={e => p.onPointer('cancel', e)}>
      {others && others.rooms.length > 0 && <g opacity={0.45}><RoomsPlan ctx={others} px={px} showWalls={false} /></g>}
      <RoomsPlan ctx={shown} px={px} activeRoom={p.room?.id} />
      {p.background?.map(b => <polygon key={b.id} className="ik-bg-item" points={pts(b.footprint)} strokeWidth={px(1)} />)}
      {p.zones && p.objects.map(o => o.zone ? <polygon key={'z' + o.id} className={'ik-zone' + (o.zoneBad ? ' bad' : '')} points={pts(o.zone)} strokeWidth={px(1)} transform={p.drag?.id === o.id ? `translate(${p.drag.d[0]} ${p.drag.d[1]})` : undefined} /> : null)}
      {p.overlay?.(px)}
      {p.objects.map(o => obj(o))}
      {p.requests?.map(r => (
        <g key={r.id} className="ik-req" data-req={r.id}>
          <circle cx={r.at[0]} cy={r.at[1]} r={px(10)} strokeWidth={px(1.5)} />
          <text x={r.at[0]} y={r.at[1]} fontSize={px(12)} textAnchor="middle" dominantBaseline="central">?</text>
          <title>{r.label}</title>
        </g>))}
      {p.cross && p.ghost?.obj && <g transform={`translate(${p.cross[0] - p.ghost.obj.at[0]} ${p.cross[1] - p.ghost.obj.at[1]})`}>{obj(p.ghost.obj, true)}</g>}
      {p.cross && p.ghost?.size && <polygon className="ik-ghost" points={pts(rectPoly(p.cross, p.ghost.size.w, p.ghost.size.d, 0))} strokeWidth={px(1.5)} />}
      {p.cross && <g className="ik-cross" data-testid="ik-cross"><line x1={p.cross[0] - px(14)} y1={p.cross[1]} x2={p.cross[0] + px(14)} y2={p.cross[1]} strokeWidth={px(1.5)} /><line x1={p.cross[0]} y1={p.cross[1] - px(14)} x2={p.cross[0]} y2={p.cross[1] + px(14)} strokeWidth={px(1.5)} /><circle cx={p.cross[0]} cy={p.cross[1]} r={px(6)} strokeWidth={px(1.2)} /></g>}
    </svg>);
});

export function InteriorsEditor({ props, adapter: A }: { props: EditorProps; adapter: IkAdapter }) {
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const root = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [cross, setCross] = useState<Pt | null>(null);
  const [drag, setDrag] = useState<{ id: string; d: Pt } | null>(null);
  const [zones, setZones] = useState(true);
  const [chip, setChip] = useState('');
  const [query, setQuery] = useState('');
  const [listQ, setListQ] = useState('');
  const [replacing, setReplacing] = useState<string | null>(null);
  const [, setPendingTick] = useState(0);
  const sendNudge = useStableFn((id: string, d: Pt) => { if (A.nudgeBy) report(A.nudgeBy(id, d)); });
  const buffer = useMemo(() => new NudgeBuffer((id, d) => sendNudge(id, d), () => setPendingTick(x => x + 1)), [sendNudge]);
  const pending = buffer.current;
  const nudgeGroup = useRef('');

  // ───────── selection (props.selection = URNs; honours sel= and the host's "Show") ─────────
  // ids are unique within the adapter (the bathroom uses member URNs); the selection holds URNs
  const sel = A.objects.find(o => props.selection.includes(o.urn));
  const select = useStableFn((id: string | null) => {
    const o = id ? A.objects.find(x => x.id === id) : undefined;
    props.select(o ? [o.urn] : []);
  });
  const report = (r: IkResult, undo = true) => {
    if (r.ok) { if (r.text) frame?.report?.(r.text, { undo }); if (r.select) toSelect.current = { id: r.select, until: Date.now() + 5000 }; }
    else frame?.report?.(r.text, { undo: false });
  };
  // a new element is selected as soon as it appears (outputs of another part arrive a moment later)
  const toSelect = useRef<{ id: string; until: number } | null>(null);
  useEffect(() => {
    const t = toSelect.current; if (!t) return;
    if (Date.now() > t.until) { toSelect.current = null; return; }
    const o = A.objects.find(x => x.id === t.id);
    if (o) { toSelect.current = null; if (!props.selection.includes(o.urn)) props.select([o.urn]); }
  });
  const refocus = () => requestAnimationFrame(() => root.current?.focus());

  // ───────── view ─────────
  const roomsKey = `${props.component.component.workspace}:${A.ctx.rooms.map(r => r.id + ':' + bbox(r.polygon).map(Math.round).join(',')).join('|')}:${A.room?.id ?? '*'}`;
  const bounds = useMemo((): [number, number, number, number] => (A.room ? bbox(A.room.polygon) : planBounds(A.ctx)), [roomsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useMemo(() => fitBox(bounds, A.room ? 0.18 : 0.08), [bounds, A.room]);
  const [view, setViewState] = useState<Box>(() => viewMemory.get(roomsKey) ?? fitted);
  const setView = (v: Box) => { viewMemory.set(roomsKey, v); setViewState(v); };
  const lastKey = useRef(roomsKey);
  useEffect(() => { if (lastKey.current !== roomsKey) { lastKey.current = roomsKey; setViewState(viewMemory.get(roomsKey) ?? fitted); } }, [roomsKey, fitted]);
  const zoomBy = (f: number, at?: Pt) => { const c = at ?? [view.x + view.w / 2, view.y + view.h / 2]; setView({ x: c[0] - (c[0] - view.x) / f, y: c[1] - (c[1] - view.y) / f, w: view.w / f, h: view.h / f }); };
  const fit = () => setView(fitted);
  const zoomTo = (o: IkObject) => { const b = bbox(o.footprint ?? [o.at]); setView(fitBox([b[0] - 600, b[1] - 600, b[2] + 600, b[3] + 600], 0.1)); };
  const percent = Math.round((fitted.w / view.w) * 100);
  const toPlan = (clientX: number, clientY: number): Pt | undefined => {
    const svg = svgRef.current, m = svg?.getScreenCTM?.(); if (!svg || !m) return undefined;
    const q = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return [Math.round(q.x), Math.round(q.y)];
  };
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = toPlanRef.current(e.clientX, e.clientY);
      zoomRef.current(Math.exp(-e.deltaY * 0.0015), at);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });
  const toPlanRef = useRef(toPlan); toPlanRef.current = toPlan;
  const zoomRef = useRef(zoomBy); zoomRef.current = zoomBy;

  // ───────── actions ─────────
  const entryOf = (id: string) => A.catalog.entries.find(e => e.id === id);
  const startCross = (): Pt => cross ?? (A.room ? centroid(A.room.polygon) : [view.x + view.w / 2, view.y + view.h / 2]);
  const arm = (entry: string) => {
    if (readOnly) return;
    setReplacing(null); setMode({ kind: 'place', entry }); setCross(A.room ? centroid(A.room.polygon).map(Math.round) as Pt : startCross());
    refocus();
  };
  const cancel = () => { setMode({ kind: 'idle' }); setCross(null); };
  const commitPlace = (at: Pt) => {
    if (mode.kind !== 'place') return;
    const r = A.place(mode.entry, at); report(r);
    if (r.ok) cancel();
  };
  const startMove = (o: IkObject | undefined = sel) => {
    if (!o || readOnly) return;
    if (o.caps.move !== true) { report({ ok: false, text: o.caps.move }); return; }
    setMode({ kind: 'move', id: o.id }); setCross([Math.round(o.at[0]), Math.round(o.at[1])]); refocus();
  };
  const commitMove = (at: Pt) => {
    if (mode.kind !== 'move') return;
    const r = A.move(mode.id, at); report(r); cancel();
  };
  const flushPending = () => buffer.flush();
  const nudge = (o: IkObject, d: Pt) => {
    if (readOnly) return;
    if (o.caps.move !== true) { report({ ok: false, text: o.caps.move }); return; }
    if (A.nudge) {
      const g = `nudge:${o.id}`;
      if (nudgeGroup.current !== g) nudgeGroup.current = g;
      const r = A.nudge(o.id, d, g); if (!r.ok) report(r);
      return;
    }
    if (A.nudgeBy) buffer.add(o.id, d);
  };
  // a pending nudge is sent before the selection changes and when the editor closes
  useEffect(() => { if (buffer.current && buffer.current.id !== sel?.id) buffer.flush(); });
  useEffect(() => () => buffer.flush(), [buffer]);
  const capRun = (k: keyof IkCaps, fn: () => IkResult) => {
    if (!sel || readOnly) return;
    if (sel.caps[k] !== true) { report({ ok: false, text: sel.caps[k] as string }); return; }
    nudgeGroup.current = ''; report(fn());
  };
  const rotate = (by = 90) => capRun('rotate', () => A.rotate(sel!.id, by));
  const mirror = () => capRun('mirror', () => A.mirror(sel!.id));
  const duplicate = () => capRun('duplicate', () => A.duplicate(sel!.id));
  const replace = () => {
    if (!sel || readOnly) return;
    if (sel.caps.replace !== true) { report({ ok: false, text: sel.caps.replace }); return; }
    setReplacing(sel.id); const c = A.replaceChip?.(sel.id); if (c) setChip(c);
    frame?.openPane?.('catalog');
  };
  const remove = () => { if (!sel || readOnly) return; nudgeGroup.current = ''; const r = A.remove(sel.id); report(r); if (r.ok) props.select([]); };
  const openCatalog = (c?: string) => { setReplacing(null); setChip(c ?? ''); frame?.openPane?.('catalog'); };
  const pick = (id: string) => {
    if (readOnly) return;
    if (replacing) { const r = A.replace(replacing, id); report(r); setReplacing(null); refocus(); return; }
    arm(id);
  };
  const focusProps = () => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLElement>('[data-ik-focus] input, [data-ik-focus] select, [data-ik-focus]');
      if (el && el.tagName !== 'DIV') { el.focus(); return; }
      if (++tries < 10) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  };

  // reveal ("Show on the plan" in Check / Comments)
  useEffect(() => frame?.onReveal?.(urns => {
    const o = A.objects.find(x => urns.includes(x.urn));
    if (o) { props.select([o.urn]); zoomToRef.current(o); }
  }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoomToRef = useRef(zoomTo); zoomToRef.current = zoomTo;
  // a selection that disappeared (undo, delete elsewhere) cancels a move
  useEffect(() => { if (mode.kind === 'move' && !A.objects.some(o => o.id === mode.id)) cancel(); });

  // ───────── pointer ─────────
  const ptr = useRef<{ x: number; y: number; id: string | null; req: string | null; moved: boolean; drag: boolean; pan: Box | null } | null>(null);
  const onPointer = useStableFn((kind: 'down' | 'move' | 'up' | 'cancel', e: React.PointerEvent) => {
    if (kind === 'down') {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      const t = e.target as Element;
      const id = t.closest?.('[data-id]')?.getAttribute('data-id') ?? null, req = t.closest?.('[data-req]')?.getAttribute('data-req') ?? null;
      ptr.current = { x: e.clientX, y: e.clientY, id, req, moved: false, drag: false, pan: view };
      return;
    }
    const p = ptr.current; if (!p) return;
    const rect = svgRef.current?.getBoundingClientRect();
    const k = rect && rect.width ? Math.max(view.w / rect.width, view.h / rect.height) : 1;
    if (kind === 'move') {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 4) {
        p.moved = true;
        const o = p.id ? A.objects.find(x => x.id === p.id) : undefined;
        if (o && mode.kind === 'idle' && !readOnly && o.caps.move === true) { p.drag = true; select(o.id); frame?.beginInteraction(); }
      }
      if (!p.moved) return;
      if (p.drag) setDrag({ id: p.id!, d: [dx * k, dy * k] });
      else if (p.pan) setView({ ...p.pan, x: p.pan.x - dx * k, y: p.pan.y - dy * k });
      return;
    }
    ptr.current = null;
    if (kind === 'cancel') { if (p.drag) { setDrag(null); frame?.endInteraction(); } return; }
    if (p.drag) {
      const o = A.objects.find(x => x.id === p.id); const d = drag?.d ?? [(e.clientX - p.x) * k, (e.clientY - p.y) * k];
      setDrag(null); frame?.endInteraction();
      if (o) { nudgeGroup.current = ''; report(A.move(o.id, [o.at[0] + d[0], o.at[1] + d[1]])); }
      return;
    }
    if (p.moved) return;
    const at = toPlan(e.clientX, e.clientY);
    if (mode.kind === 'place') { if (at) commitPlace(at); return; }
    if (mode.kind === 'move') { if (at) commitMove(at); return; }
    if (p.req && A.resolve && !readOnly) { report(A.resolve(p.req)); return; }
    select(p.id);
    root.current?.focus();
  });

  // ───────── keyboard ─────────
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement) !== root.current) return;
    const k = e.key;
    const arrows: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (mode.kind !== 'idle') {
      if (arrows[k]) { e.preventDefault(); const s = e.shiftKey ? 10 : 100, c = cross ?? startCross(); setCross([c[0] + arrows[k][0] * s, c[1] + arrows[k][1] * s]); return; }
      if (k === 'Enter') { e.preventDefault(); const c = cross ?? startCross(); if (mode.kind === 'place') commitPlace(c); else commitMove(c); return; }
      if (k === 'Escape') { e.preventDefault(); cancel(); return; }
      return;
    }
    if (!sel) return;
    if (arrows[k]) { e.preventDefault(); const s = e.shiftKey ? 100 : 10; nudge(sel, [arrows[k][0] * s, arrows[k][1] * s]); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'r' || k === 'R') { e.preventDefault(); rotate(e.shiftKey ? -90 : 90); return; }
    if (k === 'm' || k === 'M') { e.preventDefault(); startMove(); return; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); remove(); return; }
    if (k === 'Enter') { e.preventDefault(); focusProps(); return; }
    if (k === 'Escape') { e.preventDefault(); flushPending(); props.select([]); return; }
  };

  // ───────── on-object toolbar anchor ─────────
  const lastAnchor = useRef('');
  useIsoLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const area = root.current?.closest('.ev2-canvas') as HTMLElement | null, svg = svgRef.current, m = svg?.getScreenCTM?.();
    let a: { x: number; y: number; width: number; height: number } | null = null;
    if (area && svg && m && sel && mode.kind === 'idle' && !drag) {
      const ps = (sel.footprint ?? [sel.at]).map(p => new DOMPoint(p[0], p[1]).matrixTransform(m));
      const ar = area.getBoundingClientRect();
      const xs = ps.map(p => p.x - ar.left), ys = ps.map(p => p.y - ar.top + area.scrollTop);
      const x0 = Math.min(...xs) - 8, y0 = Math.min(...ys) - 8;
      a = { x: Math.round(x0), y: Math.round(y0), width: Math.round(Math.max(...xs) + 8 - x0), height: Math.round(Math.max(...ys) + 8 - y0) };
    }
    const key = JSON.stringify(a);
    if (key !== lastAnchor.current) { lastAnchor.current = key; frame.setObjectAnchor(a); }
  });

  // ───────── panes ─────────
  const shownObjects = pending ? A.objects.map(o => (o.id === pending.id ? { ...o, at: [o.at[0] + pending.d[0], o.at[1] + pending.d[1]] as Pt, footprint: o.footprint?.map(p => [p[0] + pending.d[0], p[1] + pending.d[1]] as Pt), zone: o.zone?.map(p => [p[0] + pending.d[0], p[1] + pending.d[1]] as Pt) } : o)) : A.objects;
  const groups = (): ListGroup[] => {
    const q = listQ.trim().toLowerCase(), hit = (s: string) => !q || s.toLowerCase().includes(q);
    const by = new Map<string, ListGroup>();
    for (const o of A.objects) if (hit(`${o.label} ${o.group}`)) {
      const g = by.get(o.group) ?? by.set(o.group, { id: o.group, label: o.group, rows: [] }).get(o.group)!;
      g.rows.push({ id: o.id, label: o.label, value: o.value, testId: `ik-row-${tid(o.id)}` });
    }
    const out = [...by.values()];
    const reqs = (A.requests ?? []).filter(r => hit(r.label));
    if (reqs.length) out.push({ id: 'requests', label: 'Open requests (select to place)', rows: reqs.map(r => ({ id: 'req:' + r.id, label: r.label, testId: `ik-req-${r.id}` })) });
    return out;
  };
  const catalogItems = () => {
    const q = query.trim().toLowerCase();
    return A.catalog.entries.filter(e => (!chip || e.chip === chip) && (!q || `${e.title} ${e.subtitle ?? ''}`.toLowerCase().includes(q)))
      .map(e => ({ id: e.id, title: e.title, subtitle: e.subtitle, testId: e.testId ?? `ik-cat-${e.id.replace(/[^A-Za-z0-9_-]+/g, '-')}` }));
  };
  const armedEntry = mode.kind === 'place' ? entryOf(mode.entry) : undefined;
  const moving = mode.kind === 'move' ? A.objects.find(o => o.id === mode.id) : undefined;
  const hint = readOnly ? 'This is a past version – it can be viewed, not changed.'
    : armedEntry ? `Placing ${armedEntry.title}: click a place on the drawing, or move the cross with the arrow keys and press Enter. Esc cancels.`
      : moving ? `Moving ${moving.label}: click the new place, or use the arrow keys and Enter – it snaps to the nearest wall face. Esc cancels.`
        : sel ? `${sel.label} selected. Arrow keys nudge it 10 mm (Shift 100 mm), R rotates, M moves, Delete removes.`
          : A.idleHint ?? 'Pick a product in the Catalog, then a place on the drawing.';
  const caps0: IkCaps = { move: true, rotate: true, mirror: true, replace: true, duplicate: true };
  const isPlan = !A.views || !A.view || A.view === A.views[0].value || !!A.planViews?.includes(A.view);
  const aside = isPlan && !A.notice && A.aside ? A.aside(sel) : null;

  useEditorChrome(props, () => buildIkChrome(A.def, {
    readOnly, canPlace: A.canPlace, ...(mode.kind === 'place' ? { armed: mode.entry } : {}), moving: mode.kind === 'move',
    ...(sel ? { selection: { label: sel.label, caps: readOnly ? caps0 : sel.caps } } : {}),
    zones, rooms: A.rooms, ...(A.room ? { room: A.room.id } : {}), ...(A.views ? { views: A.views, view: A.view } : {}),
    zoomPercent: percent, showZoom: isPlan && !A.notice,
    panes: {
      props: { subtitle: sel ? `${sel.label} selected on the plan` : A.partSubtitle, render: ctx => <div className="ik-pane">{A.props(sel, ctx)}</div> },
      list: { subtitle: 'Everything in this part', render: () => (
        <div className="ik-pane">
          <SearchBox label="Search the list" placeholder="Search…" value={listQ} onChange={setListQ} />
          <ListRows label={`${A.def.tab}: elements`} groups={groups()} selected={sel?.id ?? null}
            onSelect={id => { if (id.startsWith('req:')) { if (A.resolve && !readOnly) report(A.resolve(id.slice(4))); return; } select(id); const o = A.objects.find(x => x.id === id); if (o) zoomTo(o); }}
            empty={<StateView kind="empty" compact text={listQ ? `Nothing matches "${listQ}".` : 'Nothing placed yet. Pick a product in the Catalog, then a place on the drawing.'} />} />
        </div>) },
      catalog: { subtitle: replacing ? `Replace ${A.objects.find(o => o.id === replacing)?.label ?? ''}` : 'Click a product, then a place on the drawing', render: () => (
        <CatalogGrid label="Catalog" query={query} onQuery={setQuery} chip={chip} onChip={v => setChip(v === chip ? '' : v)}
          chips={A.catalog.chips}
          hint={readOnly ? 'This is a past version – products cannot be placed.' : A.canPlace !== true ? A.canPlace : replacing ? 'Pick the product that replaces the selected one.' : 'Click a product, then a place on the drawing. Keyboard: Enter on a card, then the arrow keys and Enter.'}
          items={catalogItems()} selected={mode.kind === 'place' ? mode.entry : null} onPick={id => { if (A.canPlace === true || replacing) pick(id); }} />) },
    },
    status: { hint, facts: A.facts ?? [] },
    summary: A.summary,
    elementLabel: urn => A.objects.find(o => o.urn === urn)?.label,
  }, {
    select: () => { cancel(); setReplacing(null); },
    catalog: openCatalog,
    move: () => startMove(), rotate: () => rotate(90), mirror, replace, duplicate, remove, zoomTo: () => { if (sel) zoomTo(sel); },
    remarks: () => frame?.openPane?.('check'), list: () => frame?.openPane?.('list'), toggleZones: () => setZones(z => !z),
    setRoom: id => A.setRoom?.(id), setView: v => A.setView?.(v),
    zoomIn: () => zoomBy(1.25), zoomOut: () => zoomBy(0.8), fit,
  }));

  const ghost = armedEntry ? { ...(armedEntry.size ? { size: armedEntry.size } : {}) } : moving ? { obj: moving } : null;
  return (
    <div ref={root} className={`ik-root ik-${A.def.key}` + (mode.kind !== 'idle' ? ' is-placing' : '')} tabIndex={0} onKeyDown={onKey} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) flushPending(); }}
      data-canvas-focus="" role="application" aria-roledescription="drawing" aria-label={`${A.def.tab} drawing`} data-testid="ik-canvas" data-mode={mode.kind}>
      {A.notice ? <div className="ik-notice">{A.notice}</div>
        : !isPlan && A.renderView ? <div className="ik-view">{A.renderView(sel)}</div>
          : aside ? <div className="ik-split"><div className="ik-split__plan"><IkCanvas ctx={A.ctx} room={A.room} objects={shownObjects} background={A.background} requests={A.requests} selected={sel?.id} zones={zones} view={view}
            cross={mode.kind !== 'idle' ? cross : null} ghost={ghost} drag={drag} overlay={A.overlay} svgRef={svgRef} label={A.def.tab} onPointer={onPointer} /></div><div className="ik-aside">{aside}</div></div>
            : <IkCanvas ctx={A.ctx} room={A.room} objects={shownObjects} background={A.background} requests={A.requests} selected={sel?.id} zones={zones} view={view}
            cross={mode.kind !== 'idle' ? cross : null} ghost={ghost} drag={drag} overlay={A.overlay} svgRef={svgRef} label={A.def.tab} onPointer={onPointer} />}
      {/* acceptance-5 minor 10: what the "?" bubbles are */}
      {!A.notice && isPlan && (A.requests?.length ?? 0) > 0 && <div className="ik-legend" data-testid="ik-req-legend"><span className="ik-legend__q" aria-hidden="true">?</span> Open request: another part needs a point here – select it, or pick it in the List, to place it</div>}
      {(armedEntry || moving) && !A.notice && isPlan && <div className="ik-hint" aria-hidden="true">{armedEntry ? `Placing ${armedEntry.title} – click a place or use the arrow keys and Enter` : `Moving ${moving!.label} – click the new place or use the arrow keys and Enter`}</div>}
      <div className="ik-sr" data-testid="ik-count">{A.objects.length}</div>
    </div>);
}
