// Tile layout editor ("Finishes", E19-F02) on the v2 editor contract (ux-v2 plan S6b): it renders only the canvas –
// the unfolded surface with tiles, joints, cut tint and labels, the start point handle (drag with snaps, arrow keys,
// typed offsets in Properties) – or, through the view bar, the cut list, the quantities and the variants. Ribbon,
// panes (Properties, List, Catalog), status and the variant menu are declared through useEditorChrome
// (./editor/chrome.ts). The surface on the drawing is the selection (props.selection = its URN), so a remark's
// "Show" and a `sel=` link open exactly that surface. Every write is a command.
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, nextOptionId as nextOpt } from '../../sdk';
import { MAX_OPTIONS } from '../../sdk/options';
import { useEditorChrome } from '../../sdk/frame';
import { CanvasView, type CanvasPointer, type CanvasViewApi, type CanvasViewProps } from '../../sdk/ui';
import { zoomAt } from '../../sdk/ui/view';
import { Button, StateView } from '../../sdk/ui/kit';
import type { P, Piece } from '../../kernel/tiles';
import { BUILTIN_PATTERNS, bboxOf, inShape } from '../../kernel/tiles';
import type { SurfaceRec } from './engine';
import { jointsNearFixtures } from './joints';
import { bandSpec, findProduct, fixturesOn, layoutAll, layoutOf, pointsOn, sameSurface, seedOf } from './engine';
import { partsOf } from './compute';
import { toCatalogProduct } from './catalogProduct';
import type { BandDesign } from './model';
import { CLADDING, FINISHES, OPTIONS } from './model';
import { boxFor, buildOverlay, buildScene, fromWFor, surfaceSnaps, wFor } from './scene';
import { optimiseReport, optimiseStart, planOptimiseAll } from './optimise';
import { buildClChrome, type ClView } from './editor/chrome';
import { ClProps, FOCUS_ATTR, propsSubtitle } from './editor/PropsPane';
import { CutsView, ProductCatalog, QuantitiesView, SurfaceList, VariantsView, listGroups } from './editor/views';
import { isPieceKind, surfaceKindWord } from './editor/names';
import './cladding.css';

export { bandKindName, cutKindName, productKindName } from './editor/names';
import './commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them

const r1 = (x: number) => Math.round(x * 10) / 10;
const surfaceHash = (s: Pick<SurfaceRec, 'outline' | 'holes'>) => String(seedOf(JSON.stringify([s.outline, s.holes])));
const BG = '#F6F7F9';
const ROOM_DEFAULT = { name: 'Room', width_mm: 2400, length_mm: 1800, height_mm: 2500 };

/** The drawing: re-renders only when its own props change (display lists, box, cursor) – handlers are stable. */
const ClCanvas = memo(forwardRef<CanvasViewApi, CanvasViewProps>(function ClCanvas(p, ref) { return <CanvasView ref={ref} {...p} />; }));

function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

/** One surface drawn in every variant next to each other: same scale, same fixtures, the joints and cuts of each
 *  variant (owner request 2026-12-10: compare 2–3 tile models and sizes for the floor and the walls at a glance). */
function CompareBoard({ layouts, surface, surfaces, onSurface, products, inputs }: {
  layouts: ReturnType<typeof layoutAll>['layouts']; surface: string; surfaces: { urn: string; name: string }[]; onSurface(urn: string): void;
  products: Parameters<typeof buildScene>[3]['products']; inputs: EditorProps['inputs'];
}) {
  const cards = useMemo(() => layouts.map(l => {
    const s = l.surfaces.find(x => x.rec.urn === surface);
    if (!s) return null;
    const fixtures = fixturesOn(s.rec, inputs), near = jointsNearFixtures(s.layout, fixtures, 40, s.rec.outline);
    const pieces = s.layout?.bands.flatMap(b => b.pieces) ?? [];
    const tile = s.design?.bands.map(b => findProduct(products, b.product)).find(Boolean);
    const list = buildScene(s.rec, s.design, s.layout, { labels: false, products, fixtures, near });
    return { l, s, list, near, pieces, tile, box: boxFor(s.rec, [350, 350, 350, 350]) };
  }).filter(Boolean) as { l: (typeof layouts)[number]; s: (typeof layouts)[number]['surfaces'][number]; list: ReturnType<typeof buildScene>; near: ReturnType<typeof jointsNearFixtures>; pieces: Piece[]; tile?: { name: string }; box: [number, number, number, number] }[], [layouts, surface, products, inputs]);
  const picks = surfaces.some(s => s.urn === surface) ? surfaces : [...surfaces, { urn: surface, name: layouts.flatMap(l => l.surfaces).find(x => x.rec.urn === surface)?.rec.name ?? surface }];
  return <section className="cl-compare" aria-label="Variants side by side" data-testid="cl-compare">
    <div className="cl-compare__head">
      <h3 className="cl-view__title">Side by side</h3>
      <label className="cl-compare__pick">Surface{' '}
        <select value={surface} onChange={e => onSurface(e.target.value)} data-testid="cl-compare-surface">
          {picks.map(s => <option key={s.urn} value={s.urn}>{s.name}</option>)}
        </select>
      </label>
    </div>
    <div className="cl-compare__grid" style={{ gridTemplateColumns: `repeat(${Math.min(cards.length, 3)}, minmax(0, 1fr))` }}>
      {cards.map(c => <figure key={c.l.option.id} className="cl-compare__card" data-variant={c.l.option.id}>
        <figcaption><b>{c.l.option.name !== c.l.option.id ? c.l.option.name : `Variant ${c.l.option.id}`}</b>
          <span className="ds-hint">{c.tile ? `${c.tile.name} · ` : ''}{c.pieces.length} tiles · {c.pieces.filter(p => !p.full).length} cut · {c.pieces.filter(p => p.small).length} too narrow{c.near.length ? ` · ${c.near.length} joints close to fixtures` : ''}</span></figcaption>
        <div className="cl-compare__canvas">
          <CanvasView list={c.list} overlay={EMPTY_LIST} initialBox={c.box} refit="box" label={`Variant ${c.l.option.id}: ${c.s.rec.name}`} background={BG} />
        </div>
      </figure>)}
    </div>
  </section>;
}
const EMPTY_LIST = { layers: [] };

export default function CladdingEditor(props: EditorProps) {
  const { component, inputs, dispatch } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const settings = component.component.settings;
  const { part, options } = partsOf(component.parts, settings);
  const { ctx, layouts } = layoutAll(part, options, inputs, [component.parts[CLADDING], component.parts[FINISHES], component.parts[OPTIONS], options.active]);
  const active = layouts.find(l => l.option.id === options.active) ?? layouts[0];

  // ───────── selection: the surface on the drawing (honours sel= and the host's "Show") ─────────
  const [localUrn, setLocalUrn] = useState<string | undefined>(undefined);
  const selUrn = props.selection.map(u => active.surfaces.find(s => s.rec.urn === u || sameSurface(s.rec.urn, u))?.rec.urn).find(Boolean);
  const sel = active.surfaces.find(s => s.rec.urn === (selUrn ?? localUrn)) ?? active.surfaces[0];
  const selected = !!selUrn;
  const [bandId, setBandId] = useState<string | undefined>(undefined);
  const band = sel?.design?.bands.find(b => b.id === bandId) ?? sel?.design?.bands.find(b => isPieceKind(b.kind)) ?? sel?.design?.bands[0];
  const pieceBand = !!band && isPieceKind(band.kind);
  const [view, setView] = useState<ClView>('drawing');
  const [labels, setLabels] = useState(true);
  const [drag, setDrag] = useState<{ origin: P; guides: { a: P; b: P; label?: string }[] } | null>(null);
  const [hover, setHover] = useState<Piece | undefined>(undefined);
  const [showReview, setShowReview] = useState(false);
  const [zoom, setZoom] = useState(100);
  const api = useRef<CanvasViewApi>(null);
  const root = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const k100 = useRef<number | null>(null);
  const run = (type: string, payload: unknown, label?: string) => { if (!readOnly) dispatch(type, payload as Json, label ? { label } : undefined); };
  /** A new finish goes into the Catalog this item reads (one owner of a product); only with no Catalog, or a kind the
   *  Catalog cannot hold, does it stay in this item. */
  const addProduct = (p: Record<string, unknown>) => {
    if (readOnly) return;
    const label = `New product ${String(p.name)}`;
    const k = component.component.connectors.find(x => x.target.port === 'products' && props.project?.components[x.source.component]?.component.type.id === 'myhouse.library');
    const lib = k?.source.component;
    const cat = lib && props.dispatchTo ? toCatalogProduct(p as never) : undefined;
    if (!lib || !cat) { run('cladding.addProduct', p, label); return; }
    // every product of the Catalog (also furniture and ones a filter hides): putProduct replaces a product of the same id
    const all = (props.outputOf?.(lib, k!.source.port) as { products?: { urn?: string; id?: string }[] } | undefined)?.products ?? [];
    const taken = new Set([...ctx.products.map(x => x.id), ...all.map(x => x.urn ?? x.id ?? '')].map(x => x.split('#').pop()));
    let id = String(cat.id), n = 2; while (taken.has(id)) id = `${cat.id}-${n++}`;
    props.dispatchTo!(lib, 'library.putProduct', { ...cat, id }, { label });
  };
  const report = (text: string, undo = true) => frame?.report?.(text, { undo });
  const selectSurface = useStableFn((urn: string) => { setLocalUrn(urn); setBandId(undefined); props.select([urn]); });

  // live preview while dragging the start point
  const preview = useMemo(() => {
    if (!drag || !sel?.design || !band) return undefined;
    return layoutOf(ctx, sel.rec, { ...sel.design, bands: sel.design.bands.map(b => (b.id === band.id ? { ...b, origin: drag.origin } : b)) });
  }, [drag, sel, band, ctx]);
  const shownLayout = preview ?? sel?.layout;
  const shownDesign = useMemo(() => (drag && sel?.design && band ? { ...sel.design, bands: sel.design.bands.map(b => (b.id === band.id ? { ...b, origin: drag.origin } : b)) } : sel?.design), [drag, sel, band]);

  // service points and fixture axes projected on the surface (start point snaps)
  const surfacePoints = useMemo(() => (sel ? pointsOn(sel.rec, inputs) : []), [sel, inputs]);
  const snaps = useMemo(() => (sel ? surfaceSnaps(sel.rec, inputs) : { u: [], v: [] }), [sel, inputs]);
  const fixtures = useMemo(() => (sel ? fixturesOn(sel.rec, inputs) : []), [sel, inputs]);

  // review: connected surfaces whose geometry changed since it was remembered
  const changed = useMemo(() => ctx.surfaces.filter(s => !s.free).map(s => ({ s, acc: part.accepted.find(a => a.urn === s.urn) })).filter(x => x.acc && x.acc.hash !== surfaceHash(x.s)), [ctx.surfaces, part.accepted]);
  const unsnapped = ctx.surfaces.filter(s => !s.free && !part.accepted.some(a => a.urn === s.urn));
  const ghost = useMemo(() => {
    if (!showReview || !sel?.design) return undefined;
    const acc = part.accepted.find(a => a.urn === sel.rec.urn);
    if (!acc || acc.hash === surfaceHash(sel.rec)) return undefined;
    const old = layoutOf(ctx, { ...sel.rec, outline: acc.outline as SurfaceRec['outline'], holes: acc.holes as SurfaceRec['holes'] }, sel.design);
    return { pieces: old.bands.flatMap(b => b.pieces), outline: acc.outline as SurfaceRec['outline'], label: 'before the change' };
  }, [showReview, sel, part.accepted, ctx]);

  const near = useMemo(() => jointsNearFixtures(shownLayout, fixtures, 40, sel?.rec.outline), [shownLayout, fixtures, sel?.rec.outline]);
  const list = useMemo(() => (sel ? buildScene(sel.rec, shownDesign, shownLayout, { labels, products: ctx.products, points: surfacePoints, fixtures, near, ...(band ? { selectedBand: band.id } : {}), ...(hover ? { hover: hover.id } : {}), ...(ghost ? { ghost } : {}) }) : { layers: [] }), [sel, shownDesign, shownLayout, labels, ctx.products, band, hover, ghost, surfacePoints, fixtures, near]);
  const overlay = useMemo(() => (sel ? buildOverlay(sel.rec, pieceBand ? shownDesign?.bands.find(b => b.id === band?.id) : undefined, { guides: drag?.guides ?? [], dragging: !!drag, locale: 'en' }) : { layers: [] }), [sel, shownDesign, band, pieceBand, drag]);
  const box = useMemo(() => (sel ? boxFor(sel.rec) : null), [sel?.rec.urn, sel?.rec.outline]); // eslint-disable-line react-hooks/exhaustive-deps
  const fit = useStableFn(() => { if (box) { api.current?.fitBox(box); touched.current = false; } });
  useEffect(() => { setHover(undefined); }, [sel?.rec.urn, band?.id, options.active]);
  // arrival fit (architect m6): fit the surface to the VISIBLE canvas whenever the canvas area changes size (pane
  // opened / closed, window resized) until the person zooms or pans themselves
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let last = '';
    const ro = new ResizeObserver(() => { const k = `${el.clientWidth}x${el.clientHeight}`; if (k !== last) { last = k; if (!touched.current) requestAnimationFrame(() => fit()); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view, fit]);
  useEffect(() => { touched.current = false; requestAnimationFrame(() => fit()); }, [sel?.rec.urn, fit]);
  useEffect(() => frame?.onReveal?.(urns => {
    const s = urns.map(u => active.surfaces.find(x => x.rec.urn === u || sameSurface(x.rec.urn, u))).find(Boolean);
    if (s) { setLocalUrn(s.rec.urn); setView('drawing'); requestAnimationFrame(() => fit()); }
  }), [frame, active, fit]);
  const onView = useStableFn((v: { k: number }) => {
    if (k100.current === null || !touched.current) k100.current = v.k;
    const pct = Math.round((v.k / (k100.current || v.k)) * 100);
    if (pct !== zoom) setZoom(pct);
  });
  const zoomBy = (f: number) => { const a = api.current; if (!a) return; touched.current = true; const s = a.size(); a.setView(zoomAt(a.view(), [s.width / 2, s.height / 2], f)); };

  // ───────── actions ─────────
  const editBand = (patch: Partial<BandDesign>) => { if (sel && band) run('cladding.setBand', { surface: sel.rec.urn, band: { ...band, ...patch } }); };
  const setOrigin = (o: P, label?: string) => { if (sel && band) run('cladding.setOrigin', { surface: sel.rec.urn, band: band.id, origin: [r1(o[0]), r1(o[1])] }, label); };
  const tileSize = (length: number, width: number, replace = false) => {
    if (!sel) return;
    const L = Math.round(length), Wd = Math.round(width), named = band?.product ? ctx.products.find(p => p.id === band.product)?.name ?? band.product : undefined;
    run('cladding.setTileSize', { surface: sel.rec.urn, ...(band ? { band: band.id } : {}), length_mm: L, width_mm: Wd, ...(replace ? { replace: true } : {}) }, `Size ${L} × ${Wd} mm`);
    report(replace && named ? `${sel.rec.name}: ${named} replaced with a plain ${L} × ${Wd} mm piece.` : `${sel.rec.name}: ${L} × ${Wd} mm.`);
  };
  const centre = (mode: 'tile' | 'joint') => {
    if (!sel || !band) return;
    const s = bandSpec(band, ctx.products);
    if (!s.tile) return;
    const b = bboxOf(sel.rec.outline), cu = (b[0] + b[2]) / 2, cv = band.from_mm > b[1] ? band.from_mm : b[1];
    const tw = (band.orientation === 'vertical' ? s.tile.width_mm : s.tile.length_mm) + band.joint.width_mm;
    setOrigin([mode === 'joint' ? cu : cu - tw / 2, cv], mode === 'joint' ? 'Joint on the centre line' : 'Tile on the centre line');
  };
  const optimise = () => {
    if (!sel?.layout || !band || !sel.design || readOnly) return;
    const i = sel.design.bands.findIndex(b => b.id === band.id);
    const res = optimiseStart(sel.layout.bands[i].region, bandSpec(band, ctx.products), { minCut: part.minCut, patterns: ctx.patterns, lines: { u: snaps.u.map(x => x.at), v: snaps.v.map(x => x.at) } });
    if (res.changed) {
      run('cladding.setOrigin', { surface: sel.rec.urn, band: band.id, origin: [r1(res.origin[0]), r1(res.origin[1])], source: 'auto' }, 'Optimise start point');
      report(optimiseReport(sel.rec.name, res), true);
    } else report(optimiseReport(sel.rec.name, res), false);
  };
  /** Every tiled band of the active variant in ONE undo step (frame.dispatchGrouped); start points the person placed
   *  are kept unless `includeHand`. Same snap lines as the single command. */
  const optimiseAll = (includeHand: boolean) => {
    if (readOnly) return;
    const plan = planOptimiseAll(active.surfaces.filter(s => s.design && s.layout).map(s => ({
      name: s.rec.name, urn: s.rec.urn, lines: (l => ({ u: l.u.map(x => x.at), v: l.v.map(x => x.at) }))(surfaceSnaps(s.rec, inputs)),
      bands: s.design!.bands.map((bd, i) => ({ id: bd.id, kind: bd.kind, origin: bd.origin, ...(bd.originSet ? { originSet: bd.originSet } : {}), region: s.layout!.bands[i].region, spec: bandSpec(bd, ctx.products) }))
        .filter(b => isPieceKind(b.kind)),
    })), { minCut: part.minCut, patterns: ctx.patterns }, includeHand);
    const group = `optimise-all-${Date.now()}`;
    for (const pl of plan.payloads) {
      if (frame) frame.dispatchGrouped('cladding.setOrigin', pl as unknown as Json, group, { label: 'Optimise all surfaces' }); else dispatch('cladding.setOrigin', pl as unknown as Json);
    }
    report(plan.report, plan.payloads.length > 0);
  };
  const acceptAll = (xs: SurfaceRec[]) => run('cladding.acceptSurfaces', { surfaces: xs.map(s => ({ urn: s.urn, hash: surfaceHash(s), outline: s.outline.map(p => [r1(p[0]), r1(p[1])]), holes: s.holes.map(h => h.map(p => [r1(p[0]), r1(p[1])])) })) }, 'Remember the surface geometry');
  const addRoom = () => { run('cladding.addFreeRoom', ROOM_DEFAULT, 'Add a room by hand'); report(`Added a ${ROOM_DEFAULT.width_mm / 1000} × ${ROOM_DEFAULT.length_mm / 1000} m room: a floor and four walls. To change their sizes use “Edit as text” (Ctrl K).`); };
  const addWall = () => run('cladding.addFreeSurface', { name: 'Free-form wall 2.40 × 2.10 m', kind: 'wall', width_mm: 2400, height_mm: 2100 }, 'Add a free-form wall');
  const nextVariant = nextOpt(options.options.map(o => ({ id: o.id })));
  const activate = (id: string) => { if (id !== options.active) { run('cladding.option.activate', { id }, `Variant ${id}`); report(`Variant ${id} is now active.`); } };
  const duplicate = () => { run('cladding.option.duplicate', { from: options.active, activate: true }, `Duplicate variant ${options.active}`); report(`Variant ${nextVariant} created from ${options.active} and made active.`); };
  const assignProduct = (id: string) => {
    const pr = ctx.products.find(p => p.id === id);
    if (!pr || !sel) return;
    const b = bboxOf(sel.rec.outline), wall = sel.rec.kind === 'wall' || sel.rec.kind === 'reveal';
    run('cladding.assignProduct', { surface: sel.rec.urn, product: pr.id, productKind: pr.kind, height_mm: wall ? r1(b[3]) : 100000, from_mm: wall ? r1(b[1]) : -100000, ...(band ? { band: band.id } : {}) }, `${pr.name} → ${sel.rec.name}`);
    report(`${pr.name} laid on ${sel.rec.name}.`);
  };
  const focusField = useStableFn((f: string) => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLElement>(`[${FOCUS_ATTR}="${f}"]`);
      const target = el && !/^(INPUT|SELECT)$/.test(el.tagName) ? el.querySelector<HTMLElement>('input,select') : el;
      if (target) { target.focus(); (target as HTMLInputElement).select?.(); return; }
      if (++tries < 10) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });

  // ───────── canvas pointer: start point drag with snaps, hover info, band pick ─────────
  const tolMm = () => 12 / (api.current?.view().k ?? 0.1);
  const snapTo = (w: P, shift: boolean): { origin: P; guides: { a: P; b: P; label?: string }[] } => {
    const raw = fromWFor(sel?.rec ?? { kind: 'wall' })(w), tol = tolMm(), b = sel ? bboxOf(sel.rec.outline) : [0, 0, 0, 0];
    if (shift) return { origin: [r1(raw[0]), r1(raw[1])], guides: [] };
    const guides: { a: P; b: P; label?: string }[] = [];
    let u = raw[0], v = raw[1];
    const near = (val: number, lines: { at: number; label: string }[]) => {
      let best: { at: number; label: string; d: number } | undefined;
      for (const l of lines) { const d = Math.abs(val - l.at); if (d < tol && (!best || d < best.d)) best = { at: l.at, label: l.label, d }; }
      return best;
    };
    const su = near(u, snaps.u), sv = near(v, snaps.v);
    if (su) { u = su.at; guides.push({ a: [su.at, b[1] - 200], b: [su.at, b[3] + 200], label: su.label }); }
    if (sv) { v = sv.at; guides.push({ a: [b[0] - 200, sv.at], b: [b[2] + 200, sv.at], label: sv.label }); }
    return { origin: [r1(u), r1(v)], guides };
  };
  const onHandle = (p: CanvasPointer) => { if (!band || !pieceBand || !api.current) return false; const s = api.current.toScreen(wFor(sel?.rec ?? { kind: 'wall' })(band.origin)); return Math.hypot(s[0] - p.screen[0], s[1] - p.screen[1]) <= (p.touch ? 24 : 14); };
  const onPointer = useStableFn((kind: 'down' | 'move' | 'up' | 'cancel' | 'hover', p: CanvasPointer) => {
    if (!sel) return;
    if (kind === 'down') {
      if (!readOnly && onHandle(p)) { frame?.beginInteraction(); setDrag({ origin: band!.origin, guides: [] }); return; }
      const v = fromWFor(sel.rec)(p.world)[1], hit = sel.design?.bands.find(b => b.from_mm <= v && b.to_mm > v);
      if (hit) setBandId(hit.id);
      if (!selected) props.select([sel.rec.urn]);
      return;
    }
    if (kind === 'move' && drag) { setDrag(snapTo(p.world, p.shift)); return; }
    if ((kind === 'up' || kind === 'cancel') && drag) {
      const o = drag.origin; setDrag(null); frame?.endInteraction();
      if (kind === 'up' && (o[0] !== band?.origin[0] || o[1] !== band?.origin[1])) setOrigin(o, 'Move the start point');
      return;
    }
    if (kind === 'hover') {
      if (Number.isNaN(p.world[0])) { setHover(undefined); return; }
      const w = fromWFor(sel?.rec ?? { kind: 'wall' })(p.world);
      const pc = shownLayout?.bands.flatMap(b => b.pieces).find(x => inShape(w, x.shape));
      if (pc?.id !== hover?.id) setHover(pc);
    }
  });
  const panOnDrag = useStableFn((p: CanvasPointer) => { touched.current = true; return !onHandle(p); });
  const onKey = (e: React.KeyboardEvent) => {
    if (!band || !pieceBand || readOnly || !sel) return;
    const step = e.altKey ? 0.1 : e.shiftKey ? 10 : 1;
    const d: Record<string, P> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (!d[e.key]) return;
    e.preventDefault();
    const o: P = [r1(band.origin[0] + d[e.key][0]), r1(band.origin[1] + d[e.key][1])];
    if (frame) frame.dispatchGrouped('cladding.setOrigin', { surface: sel.rec.urn, band: band.id, origin: o }, `nudge-${sel.rec.urn}-${band.id}`, { label: 'Nudge the start point' });
    else setOrigin(o);
  };
  const onWheel = () => { touched.current = true; };

  // on-object toolbar anchor: the surface's screen box
  const lastAnchor = useRef('');
  useLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const area = root.current?.closest('.ev2-canvas') as HTMLElement | null, el = root.current;
    let a: { x: number; y: number; width: number; height: number } | null = null;
    if (area && el && api.current && sel && selected && view === 'drawing' && !drag) {
      const pts = sel.rec.outline.map(p => api.current!.toScreen(wFor(sel.rec)(p)));
      const off = el.getBoundingClientRect(), ar = area.getBoundingClientRect();
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(off.width, Math.max(...xs)), y1 = Math.min(off.height, Math.max(...ys));
      if (x1 > x0 && y1 > y0) a = { x: Math.round(off.left - ar.left + x0), y: Math.round(off.top - ar.top + area.scrollTop + y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
    }
    const k = JSON.stringify(a);
    if (k !== lastAnchor.current) { lastAnchor.current = k; frame.setObjectAnchor(a); }
  });

  // ───────── chrome ─────────
  const q = band?.product ? active.quantities.find(x => x.product === band.product && x.scope.includes(sel!.rec.urn)) ?? active.quantities.find(x => x.product === band.product) : undefined;
  const tot = active.totals;
  const sameKind = sel ? active.surfaces.filter(s => s.rec.kind === sel.rec.kind && s.rec.urn !== sel.rec.urn) : [];
  const hint = drag ? 'Release to place the start point. Hold Shift to place it without snapping.'
    : !sel ? 'Add a room by hand or connect the room surfaces of a building model.'
    : !sel.design ? `${sel.rec.name} has no finish yet. Lay tiles in Properties, or pick a product in the Catalog.`
    : hover ? `${hover.label ?? hover.id}: ${hover.full ? 'full tile' : `cut to ${r1(hover.cutDims[0])} × ${r1(hover.cutDims[1])} mm${hover.small ? ' – too narrow' : ''}`}.`
    : pieceBand ? `${sel.rec.name}: drag the start point or use the arrow keys (1 mm, Shift 10 mm, Alt 0.1 mm).` : `${sel.rec.name}: ${band?.kind ?? ''} finish.`;
  const objectToolbar = sel && selected ? {
    label: `Actions for: ${sel.rec.name}`,
    actions: [
      ...(sel.design ? [] : [{ id: 'cladding.obj.lay', label: 'Lay tiles', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', run: () => tileSize(600, 600), ...(readOnly ? { disabled: { reason: 'This is a past version – it cannot be changed.' } } : {}) }]),
      ...(pieceBand ? [
        { id: 'cladding.obj.size', label: 'Tile size', icon: 'M4 20 20 4M4 14v6h6M20 10V4h-6', run: () => focusField('length') },
        { id: 'cladding.obj.optimise', label: 'Optimise start point', icon: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', run: optimise, ...(readOnly ? { disabled: { reason: 'This is a past version – it cannot be changed.' } } : {}) },
        { id: 'cladding.obj.pattern', label: 'Pattern', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', run: () => focusField('pattern') },
      ] : []),
    ],
    more: sel.design ? [{ id: 'cladding.obj.clear', label: 'Clear the finish', icon: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', run: () => run('cladding.clearFinish', { surface: sel.rec.urn }, 'Clear the finish'), ...(readOnly ? { disabled: { reason: 'This is a past version – it cannot be changed.' } } : {}) }] : [],
  } : null;
  useEditorChrome(props, () => buildClChrome({
    readOnly, view, surface: sel?.rec.name, surfaceUrn: sel?.rec.urn,
    surfaces: active.surfaces.map(s => ({ value: s.rec.urn, label: `${s.rec.name}${s.design ? '' : ' (no finish)'}` })),
    pieceBand, tiled: active.surfaces.filter(s => s.design?.bands.some(b => isPieceKind(b.kind))).length, hasFinish: !!sel?.design, hasSimilar: sameKind.length > 0, canAddRoom: !part.surfaces.some(x => x.kind === 'floor'), labels,
    variants: options.options.map(o => ({ id: o.id, name: o.name })), activeVariant: options.active, nextVariant, canDuplicate: options.options.length < MAX_OPTIONS,
    needsReview: changed.length > 0 || unsnapped.length > 0, zoomPercent: zoom,
    objectToolbar,
    panes: {
      props: {
        subtitle: propsSubtitle(sel?.rec),
        render: c => sel ? <div className="cl-props"><ClProps rec={sel.rec} design={sel.design} band={band} products={ctx.products} patterns={[...BUILTIN_PATTERNS, ...ctx.patterns]} quantity={q} minCut={part.minCut}
          readOnly={readOnly || c.readOnly} mode={c.mode} onBand={setBandId} onEdit={editBand} onTileSize={tileSize} onOrigin={o => setOrigin(o, 'Start point')} onCentre={centre}
          onSplit={at => run('cladding.splitBand', { surface: sel.rec.urn, at_mm: at, kind: 'paint' }, 'Split the band')} onRemoveBand={id => run('cladding.removeBand', { surface: sel.rec.urn, band: id })}
          onSkirting={pid => run('cladding.setSkirting', { surface: sel.rec.urn, product: pid })} onTrims={payload => run('cladding.setTrims', { surface: sel.rec.urn, ...payload })}
          onRules={mc => run('cladding.setRules', { minCut: mc }, 'Narrowest allowed cut')} onCatalog={() => frame?.openPane?.('catalog')} /></div>
          : <StateView kind="empty" compact text="There are no surfaces yet. Add a room by hand, or connect the room surfaces of a building model in Dependencies."
            primary={readOnly || c.readOnly ? undefined : { label: 'Add a room by hand', onClick: addRoom }} />,
      },
      list: { subtitle: 'Every surface of this layout', render: () => <SurfaceList groups={listGroups(active, ctx.products)} selected={sel?.rec.urn} readOnly={readOnly}
        onSelect={urn => { selectSurface(urn); setView('drawing'); }} onAddRoom={addRoom} /> },
      catalog: { subtitle: sel ? `Products to lay on ${sel.rec.name}` : 'Products', render: () => <ProductCatalog products={ctx.products} surface={sel?.rec.name} readOnly={readOnly}
        onPick={assignProduct} onAdd={addProduct} /> },
    },
    status: {
      hint,
      facts: [
        { id: 'variant', text: `Variant ${active.option.id}` },
        ...(tot.pieces ? [{ id: 'tiles', text: `${tot.pieces} tiles · ${tot.cuts} cut · waste ${tot.wastePct}%` }] : []),
        ...(tot.small ? [{ id: 'small', text: `${tot.small} too narrow`, tone: 'warning' as const }] : []),
        ...(changed.length ? [{ id: 'review', text: `${changed.length} ${changed.length === 1 ? 'surface' : 'surfaces'} changed`, tone: 'warning' as const }] : []),
      ],
    },
    summary: sel ? `Tile layout, variant ${active.option.id}: ${active.surfaces.length} surfaces. Shown: ${sel.rec.name} (${surfaceKindWord(sel.rec.kind).toLowerCase()})`
      + (sel.layout ? `, ${sel.layout.bands.flatMap(b => b.pieces).length} tiles of which ${sel.layout.bands.flatMap(b => b.pieces).filter(p => !p.full).length} cut.` : ', no finish.')
      + ` Whole variant: ${tot.pieces} tiles, ${tot.cuts} cut, ${tot.small} too narrow. The cut list is in the Cuts view.`
      : 'Tile layout with no surfaces yet.',
    elementLabel: urn => active.surfaces.find(s => s.rec.urn === urn || sameSurface(s.rec.urn, urn))?.rec.name,
  }, {
    focusField, optimise, optimiseAll, catalog: () => frame?.openPane?.('catalog'), centre, fromCorner: () => { if (sel) { const b = bboxOf(sel.rec.outline); setOrigin([b[0], b[1]], 'Start from the corner'); } },
    copySimilar: () => { if (sel && sameKind.length) { run('cladding.copyFinish', { from: sel.rec.urn, to: sameKind.map(s => s.rec.urn) }, 'Copy the finish'); report(`Finish of ${sel.rec.name} copied to ${sameKind.length} ${sameKind.length === 1 ? 'surface' : 'surfaces'}.`); } },
    clearFinish: () => { if (sel) run('cladding.clearFinish', { surface: sel.rec.urn }, 'Clear the finish'); },
    addRoom, addWall, acceptGeometry: () => acceptAll(changed.length ? changed.map(c => c.s) : unsnapped),
    setView, setSurface: urn => { selectSurface(urn); }, setLabels, activate, duplicate,
    zoomIn: () => zoomBy(1.25), zoomOut: () => zoomBy(0.8), fit,
  }));

  // ───────── canvas ─────────
  const review = (changed.length > 0) && <div className="cl-review" role="status">
    <span><b>Surfaces changed since they were remembered:</b> {changed.map(c => c.s.name).join(', ')}.</span>
    <Button size="sm" aria-pressed={showReview} onClick={() => setShowReview(x => !x)}>{showReview ? 'Hide the difference' : 'Show the difference'}</Button>
    <Button size="sm" variant="primary" disabled={readOnly} onClick={() => { acceptAll(changed.map(c => c.s)); setShowReview(false); }}>Accept the change</Button>
  </div>;
  let body;
  if (view === 'variants') body = <VariantsView layouts={layouts} active={options.active} readOnly={readOnly} maxed={options.options.length >= MAX_OPTIONS} next={nextVariant}
    compare={layouts.length > 1 && sel ? <CompareBoard layouts={layouts} surface={sel.rec.urn} surfaces={active?.surfaces.filter(s => s.design).map(s => ({ urn: s.rec.urn, name: s.rec.name })) ?? []}
      onSurface={urn => selectSurface(urn)} products={ctx.products} inputs={inputs} /> : undefined}
    onActivate={activate} onDuplicate={duplicate} onRename={(id, name) => run('cladding.option.rename', { id, name }, `Rename variant ${id}`)}
    onDelete={id => { run('cladding.option.delete', { id }, `Delete variant ${id}`); report(`Variant ${id} deleted.`); }} />;
  else if (view === 'quantities') body = <QuantitiesView layout={active} />;
  else if (!sel) body = <div className="cl-empty"><StateView kind="empty" text="There are no surfaces yet. Add a room by hand (a floor and four walls you can tile), or connect the room surfaces of a building model."
    primary={readOnly ? undefined : { label: 'Add a room by hand', onClick: addRoom, testId: 'cl-empty-room' }} secondary={readOnly ? undefined : { label: 'Add one wall', onClick: addWall }} /></div>;
  else if (view === 'cuts') body = <CutsView surface={sel.rec.name} pieces={sel.layout?.bands.flatMap(b => b.pieces) ?? []} minCut={part.minCut} />;
  else body = <>
    <ClCanvas ref={api} list={list} overlay={overlay} initialBox={box} refit="box" label={`Surface ${sel.rec.name}`} background={BG} onPointer={onPointer} onView={onView}
      cursor={drag ? 'grabbing' : 'default'} panOnDrag={panOnDrag} />
    <div className="cl-legend" aria-hidden="true">
      <span><i className="full" />full tile</span><span><i className="cut" />cut tile</span><span><i className="hatch" />too narrow</span><span><i className="ring" />start point</span>
      {fixtures.length > 0 && <span><i className="fixture" />fixture</span>}{near.length > 0 && <span><i className="near" />joint close to an edge</span>}
    </div>
    {near.length > 0 && <div className="cl-near" role="note" data-testid="cl-near"><b>Joints close to fixture edges:</b> {near.map(j => `${j.label} ${j.edge} ${j.gap_mm} mm`).join(' · ')}. Move the start point so the joint meets the edge or clears it.</div>}
    {!sel.design && <div className="cl-hint">{sel.rec.name} has no finish yet – lay tiles in Properties or pick a product in the Catalog.</div>}
  </>;
  const counts = sel?.layout ? sel.layout.bands.flatMap(b => b.pieces) : [];
  return (
    <div ref={root} className={'cl-root cl-root--' + view} onWheel={onWheel}
      data-canvas-focus="" tabIndex={view === 'drawing' && sel ? 0 : -1}
      {...(view === 'drawing' && sel ? { role: 'application', 'aria-roledescription': 'drawing', 'aria-label': `Tile layout drawing of ${sel.rec.name}`, onKeyDown: onKey } : { role: 'region', 'aria-label': view === 'drawing' ? 'Tile layout' : `Tile layout – ${view}` })}>
      {review}
      {body}
      <div className="ds-sr" data-cl-counts="">Tiles: <span data-testid="cl-count-tiles">{counts.length}</span>, cut: <span data-testid="cl-count-cuts">{counts.filter(p => !p.full).length}</span>,
        too narrow: <span data-testid="cl-count-small">{counts.filter(p => p.small).length}</span>, start: <span data-testid="cl-origin">{band ? `${r1(band.origin[0])},${r1(band.origin[1])}` : ''}</span>,
        variant: <span data-testid="cl-variant">{options.active}</span>.</div>
    </div>);
}
