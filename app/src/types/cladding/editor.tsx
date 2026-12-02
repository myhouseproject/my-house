// Cladding editor (E19-F02): surface list with finish dots and product drag-and-drop, elevation / plan canvas per
// surface (tiles with joints, cut tint + hatch, C-labels), start point handle with snaps and typed offsets, height
// bands, options A/B/C, cut analysis, 'Optimise start point' with a ghost preview, quantities, review of surface
// changes. Every write is a command; every drag has a non-drag alternative (buttons, value boxes, arrow keys).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, FrameRibbonGroup, FrameRibbonTab, Json } from '../../sdk';
import { fmtFixed, frameOf, nextOptionId as nextOpt, parseDisplayLength } from '../../sdk';
import { BottomSheet, CanvasView, L, ProvenanceGlyph, useIsPhone, type CanvasPointer, type CanvasViewApi } from '../../sdk/ui';
import { toWorld } from '../../sdk/ui/view';
import type { PlacementSet } from '../../contracts/interiors';
import type { P, Piece } from '../../kernel/tiles';
import { BUILTIN_PATTERNS, bboxOf, inShape, optimiseOrigin, scoreBand } from '../../kernel/tiles';
import type { EvalContext, OptionLayout, ProductRec, SurfaceRec } from './engine';
import { bandSpec, findProduct, layoutAll, layoutOf, pointsInPieces, pointsOn, roomsOf, seedOf, surfaceArea_m2 } from './engine';
import { partsOf } from './compute';
import type { BandDesign, ProductKind, SurfaceDesign } from './model';
import { ProductKind as ProductKindSchema } from './model';
const PRODUCT_KINDS = ProductKindSchema.options;
const PRODUCT_KIND_PL: Record<ProductKind, string> = { tile: 'płytka', board: 'deska / parkiet', panel: 'panel ścienny', paint: 'farba', plaster: 'tynk dekoracyjny', skirting: 'listwa przypodłogowa', laminate: 'panele laminowane', vinyl: 'winyl / LVT', carpet: 'wykładzina', stone: 'kamień', veneer: 'okładzina kamienna / cegła', slat: 'lamele', wallpaper: 'tapeta', resin: 'mikrocement / żywica', plasterboard: 'płyta g-k', ceiling: 'sufit podwieszany', acoustic: 'panel akustyczny', cornice: 'listwa sufitowa / gzyms', profile: 'profil (krawędź, próg, narożnik)', primer: 'grunt', layer: 'warstwa podkładu' };
import { CLADDING, FINISHES, OPTIONS } from './model';
const nextOptionId = (ids: string[]) => nextOpt(ids.map(id => ({ id })));
import { W, buildOverlay, buildScene, fromW, projectPoints, snapLines } from './scene';
import './cladding.css';

const IC = {
  dup: 'M8 8h11v11H8zM5 16V5h11', opt: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', centre: 'M12 4v16M4 12h16M8 8h8v8H8z',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', label: 'M4 7h10l6 5-6 5H4z', split: 'M4 12h16M4 6h16v12H4z', accept: 'M5 12l5 5L20 7', del: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
};
const r1 = (x: number) => Math.round(x * 10) / 10;
const KIND_PL: Record<string, string> = { floor: 'Podłoga', wall: 'Ściany', ceiling: 'Sufit', reveal: 'Ościeża' };
const BAND_KINDS = ['tiles', 'boards', 'panel', 'veneer', 'paint', 'plaster', 'resin', 'wallpaper', 'slats', 'carpet', 'ceiling', 'none'] as const;
const BAND_KIND: Record<string, [string, string]> = { tiles: ['płytki', 'tiles'], boards: ['deski / panele podłogowe', 'boards'], panel: ['panele', 'panels'], veneer: ['kamień / cegła', 'stone / brick veneer'], paint: ['farba', 'paint'], plaster: ['tynk dekoracyjny', 'plaster'], resin: ['mikrocement / żywica', 'microcement / resin'], wallpaper: ['tapeta', 'wallpaper'], slats: ['lamele', 'slats'], carpet: ['wykładzina', 'carpet'], ceiling: ['sufit systemowy', 'ceiling system'], none: ['bez wykończenia', 'none'] };
/** Name of a band kind (finish) in the UI language – never the stored code. */
export const bandKindName = (k: string, locale: 'pl' | 'en') => BAND_KIND[k]?.[locale === 'pl' ? 0 : 1] ?? k;
const CUT_KIND: Record<string, [string, string]> = { straight: ['proste', 'straight'], L: ['w kształcie L', 'L-shaped'], notch: ['z wycięciem', 'notched'], diagonal: ['ukośne', 'diagonal'], complex: ['złożone', 'complex'] };
/** Name of a cut kind (cut analysis) in the UI language. */
export const cutKindName = (k: string, locale: 'pl' | 'en') => CUT_KIND[k]?.[locale === 'pl' ? 0 : 1] ?? k;
/** Name of a product kind (palette chip) in the UI language. */
export const productKindName = (k: string, locale: 'pl' | 'en') => (locale === 'pl' ? PRODUCT_KIND_PL[k as ProductKind] : undefined) ?? k;
const surfaceHash = (s: Pick<SurfaceRec, 'outline' | 'holes'>) => String(seedOf(JSON.stringify([s.outline, s.holes])));
const isPieceKind = (k: string) => k === 'tiles' || k === 'boards' || k === 'panel' || k === 'veneer';
type KindTab = 'floor' | 'wall' | 'ceiling';
const TAB_OF = (k: string): KindTab => (k === 'floor' ? 'floor' : k === 'ceiling' ? 'ceiling' : 'wall');

export default function CladdingEditor(props: EditorProps) {
  const { component, inputs, locale, dispatch } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const phone = useIsPhone();
  const settings = component.component.settings;
  const { part, options } = partsOf(component.parts, settings);
  const { ctx, layouts } = layoutAll(part, options, inputs, [component.parts[CLADDING], component.parts[FINISHES], component.parts[OPTIONS], options.active]);
  const active = layouts.find(l => l.option.id === options.active) ?? layouts[0];
  const [surfaceUrn, setSurfaceUrn] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<KindTab>('wall');
  const inTab = active.surfaces.filter(s => TAB_OF(s.rec.kind) === tab);
  const sel = active.surfaces.find(s => s.rec.urn === surfaceUrn && TAB_OF(s.rec.kind) === tab) ?? inTab[0] ?? active.surfaces.find(s => s.rec.urn === surfaceUrn) ?? active.surfaces[0];
  const [bandId, setBandId] = useState<string | undefined>(undefined);
  const band = sel?.design?.bands.find(b => b.id === bandId) ?? sel?.design?.bands.find(b => isPieceKind(b.kind)) ?? sel?.design?.bands[0];
  const [armed, setArmed] = useState<string | undefined>(undefined);
  const [labels, setLabels] = useState(true);
  const [drag, setDrag] = useState<{ origin: P; guides: { a: P; b: P; label?: string }[] } | null>(null);
  const [proposal, setProposal] = useState<{ surface: string; band: string; origin: P; before: ReturnType<typeof scoreBand>; after: ReturnType<typeof scoreBand>; pieces: Piece[] } | null>(null);
  const [hover, setHover] = useState<Piece | undefined>(undefined);
  const [sheet, setSheet] = useState<'none' | 'surfaces' | 'band' | 'cuts' | 'qty'>('none');
  const [showReview, setShowReview] = useState(false);
  const api = useRef<CanvasViewApi>(null);
  const run = (type: string, payload: unknown, label?: string) => { if (!readOnly) dispatch(type, payload as Json, label ? { label } : undefined); };

  // live preview while dragging the start point (layout of the selected surface with the dragged origin)
  const preview = useMemo(() => {
    if (!drag || !sel?.design || !band) return undefined;
    const design: SurfaceDesign = { ...sel.design, bands: sel.design.bands.map(b => (b.id === band.id ? { ...b, origin: drag.origin } : b)) };
    return layoutOf(ctx, sel.rec, design);
  }, [drag, sel, band, ctx]);
  const shownLayout = preview ?? sel?.layout;
  const shownDesign = drag && sel?.design && band ? { ...sel.design, bands: sel.design.bands.map(b => (b.id === band.id ? { ...b, origin: drag.origin } : b)) } : sel?.design;

  // service points projected on the selected surface (start point snaps)
  const surfacePoints = useMemo(() => (sel ? pointsOn(sel.rec, inputs) : []), [sel, inputs]);
  const pointHits = useMemo(() => pointsInPieces(shownLayout, surfacePoints), [shownLayout, surfacePoints]);
  const points = useMemo(() => (sel ? [
    ...surfacePoints.map(q => ({ u: q.u, v: q.v, label: q.label })),
    // fixture axes (washbasin, WC, shower drain…): the placement point projected onto the surface
    ...projectPoints(sel.rec, (inputs.placements ?? []).flatMap(x => (x.payload as PlacementSet | undefined)?.placements ?? [])
      .map(p => ({ urn: p.urn, kind: p.product.split('#').pop() ?? 'armatura', position: [p.transform.x_mm, p.transform.y_mm] as [number, number], height_mm: p.transform.z_mm }))),
  ] : []), [sel, inputs.points, inputs.placements]);
  const snaps = useMemo(() => (sel ? snapLines(sel.rec, points) : { u: [], v: [] }), [sel, points]);

  // review: surfaces whose geometry changed since it was accepted
  const changed = useMemo(() => ctx.surfaces.filter(s => !s.free).map(s => ({ s, acc: part.accepted.find(a => a.urn === s.urn) })).filter(x => x.acc && x.acc.hash !== surfaceHash(x.s)), [ctx.surfaces, part.accepted]);
  const unsnapped = ctx.surfaces.filter(s => !s.free && !part.accepted.some(a => a.urn === s.urn));
  const reviewGhost = useMemo(() => {
    if (!showReview || !sel) return undefined;
    const acc = part.accepted.find(a => a.urn === sel.rec.urn);
    if (!acc || acc.hash === surfaceHash(sel.rec) || !sel.design) return undefined;
    const old = layoutOf(ctx, { ...sel.rec, outline: acc.outline as SurfaceRec['outline'], holes: acc.holes as SurfaceRec['holes'] }, sel.design);
    return { pieces: old.bands.flatMap(b => b.pieces), outline: acc.outline as SurfaceRec['outline'], label: t('przed zmianą', 'before the change') };
  }, [showReview, sel, part.accepted, ctx, t]);

  const ghost = proposal && sel && proposal.surface === sel.rec.urn ? { pieces: proposal.pieces, label: t('propozycja', 'proposal') } : reviewGhost;
  const list = useMemo(() => (sel ? buildScene(sel.rec, shownDesign, shownLayout, { labels, products: ctx.products, points: surfacePoints, ...(band ? { selectedBand: band.id } : {}), ...(hover ? { hover: hover.id } : {}), ...(ghost ? { ghost } : {}) }) : { layers: [] }), [sel, shownDesign, shownLayout, labels, ctx.products, band, hover, ghost, surfacePoints]);
  const overlay = useMemo(() => (sel ? buildOverlay(sel.rec, shownDesign?.bands.find(b => b.id === band?.id), { guides: drag?.guides ?? [], dragging: !!drag, locale }) : { layers: [] }), [sel, shownDesign, band, drag, locale]);
  const box = useMemo(() => { if (!sel) return null; const b = bboxOf(sel.rec.outline); return [b[0] - 450, -b[3] - 300, b[2] + 450, -b[1] + 450] as [number, number, number, number]; }, [sel]);
  useEffect(() => { if (box) api.current?.fitBox(box); }, [sel?.rec.urn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setProposal(null); setHover(undefined); }, [sel?.rec.urn, band?.id, options.active]);

  // ───────── actions ─────────
  const assign = (surface: SurfaceRec, productId: string, atV?: number) => {
    const pr = ctx.products.find(p => p.id === productId);
    if (!pr) return;
    const b = bboxOf(surface.outline), wall = surface.kind === 'wall' || surface.kind === 'reveal';
    const design = active.option.finishes.find(f => f.surface === surface.urn);
    const target = atV !== undefined ? design?.bands.find(x => x.from_mm <= atV && x.to_mm > atV) : undefined;
    run('cladding.assignProduct', { surface: surface.urn, product: pr.id, productKind: pr.kind, height_mm: wall ? r1(b[3]) : 100000, from_mm: wall ? r1(b[1]) : -100000, ...(target ? { band: target.id } : {}) }, `${pr.name} → ${surface.name}`);
    setSurfaceUrn(surface.urn);
  };
  const editBand = (patch: Partial<BandDesign>) => { if (sel && band) run('cladding.setBand', { surface: sel.rec.urn, band: { ...band, ...patch } }); };
  const setOrigin = (o: P, label?: string) => { if (sel && band) run('cladding.setOrigin', { surface: sel.rec.urn, band: band.id, origin: [r1(o[0]), r1(o[1])] }, label); };
  const pitch = (b: BandDesign | undefined): [number, number] | undefined => { const s = b && bandSpec(b, ctx.products); return s?.tile ? [s.tile.length_mm + (b!.joint.width_mm), s.tile.width_mm + b!.joint.width_mm] : undefined; };
  const centre = (mode: 'tile' | 'joint') => {
    if (!sel || !band) return;
    const pt = pitch(band); if (!pt) return;
    const b = bboxOf(sel.rec.outline), cu = (b[0] + b[2]) / 2, cv = band.from_mm > b[1] ? band.from_mm : b[1];
    const tw = band.orientation === 'vertical' ? pt[1] : pt[0];
    setOrigin([mode === 'joint' ? cu : cu - tw / 2, cv], mode === 'joint' ? t('Spoina w osi ściany', 'Joint on the wall axis') : t('Płytka w osi ściany', 'Tile on the wall axis'));
  };
  const optimise = () => {
    if (!sel?.layout || !band || !sel.design) return;
    const i = sel.design.bands.findIndex(b => b.id === band.id);
    const region = sel.layout.bands[i].region, spec = bandSpec(band, ctx.products);
    const r = optimiseOrigin(region, spec, { minCut: part.minCut, patterns: ctx.patterns, lines: { u: snaps.u.map(x => x.at), v: snaps.v.map(x => x.at) } });
    const pv = layoutOf(ctx, sel.rec, { ...sel.design, bands: sel.design.bands.map(b => (b.id === band.id ? { ...b, origin: r.origin } : b)) });
    setProposal({ surface: sel.rec.urn, band: band.id, origin: r.origin, before: r.before, after: r.after, pieces: pv.bands[i].pieces });
  };
  const acceptAll = (list: SurfaceRec[]) => run('cladding.acceptSurfaces', { surfaces: list.map(s => ({ urn: s.urn, hash: surfaceHash(s), outline: s.outline.map(p => [r1(p[0]), r1(p[1])]), holes: s.holes.map(h => h.map(p => [r1(p[0]), r1(p[1])])) })) }, t('Akceptuję zmianę powierzchni', 'Accept surface change'));

  // ───────── canvas pointer: start point drag with snaps, hover info, band pick ─────────
  const tolMm = () => 12 / (api.current?.view().k ?? 0.1);
  const snapTo = (w: P, shift: boolean): { origin: P; guides: { a: P; b: P; label?: string }[] } => {
    const raw = fromW(w), tol = tolMm(), b = sel ? bboxOf(sel.rec.outline) : [0, 0, 0, 0];
    if (shift) return { origin: [r1(raw[0]), r1(raw[1])], guides: [] };
    const guides: { a: P; b: P; label?: string }[] = [];
    let u = raw[0], v = raw[1];
    const pt = pitch(band);
    // a joint or a tile edge on a feature: the lattice repeats, so snap the nearest grid line to the feature
    const near = (val: number, lines: { at: number; label: string }[], per: number | undefined) => {
      let best: { at: number; label: string; d: number } | undefined;
      for (const l of lines) {
        const k = per ? Math.round((val - l.at) / per) : 0, cand = l.at + k * (per ?? 0), d = Math.abs(val - cand);
        if (d < tol && (!best || d < best.d)) best = { at: cand, label: l.label, d };
      }
      return best;
    };
    const su = near(u, snaps.u, undefined), sv = near(v, snaps.v, undefined);
    if (su) { u = su.at; guides.push({ a: [su.at, b[1] - 200], b: [su.at, b[3] + 200], label: su.label }); }
    if (sv) { v = sv.at; guides.push({ a: [b[0] - 200, sv.at], b: [b[2] + 200, sv.at], label: sv.label }); }
    void pt;
    return { origin: [r1(u), r1(v)], guides };
  };
  const onPointer = (kind: 'down' | 'move' | 'up' | 'cancel' | 'hover', p: CanvasPointer) => {
    if (!sel) return;
    if (kind === 'down') {
      if (band && isPieceKind(band.kind) && !readOnly && api.current) {
        const s = api.current.toScreen(W(band.origin)), d = Math.hypot(s[0] - p.screen[0], s[1] - p.screen[1]);
        if (d <= (p.touch ? 24 : 14)) { frame?.beginInteraction(); setDrag({ origin: band.origin, guides: [] }); return; }
      }
      const v = fromW(p.world)[1], hit = sel.design?.bands.find(b => b.from_mm <= v && b.to_mm > v);
      if (hit) setBandId(hit.id);
      return;
    }
    if (kind === 'move' && drag) { setDrag(snapTo(p.world, p.shift)); return; }
    if ((kind === 'up' || kind === 'cancel') && drag) {
      const o = drag.origin; setDrag(null); frame?.endInteraction();
      if (kind === 'up' && (o[0] !== band?.origin[0] || o[1] !== band?.origin[1])) setOrigin(o, t('Przesunięcie punktu startu', 'Move start point'));
      return;
    }
    if (kind === 'hover') {
      if (Number.isNaN(p.world[0])) { setHover(undefined); return; }
      const w = fromW(p.world);
      const pc = shownLayout?.bands.flatMap(b => b.pieces).find(x => inShape(w, x.shape));
      if (pc?.id !== hover?.id) setHover(pc);
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!band || !isPieceKind(band.kind) || readOnly) return;
    const step = e.altKey ? 0.1 : e.shiftKey ? 10 : 1;
    const d: Record<string, P> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (d[e.key]) {
      e.preventDefault();
      const o: P = [r1(band.origin[0] + d[e.key][0]), r1(band.origin[1] + d[e.key][1])];
      if (frame) frame.dispatchGrouped('cladding.setOrigin', { surface: sel!.rec.urn, band: band.id, origin: o }, `nudge-${sel!.rec.urn}-${band.id}`, { label: t('Przesunięcie punktu startu', 'Nudge start point') });
      else setOrigin(o);
    }
    if (e.key === 'f' || e.key === 'F') { if (box) api.current?.fitBox(box); }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/x-cladding-product');
    if (!id || !sel || !api.current) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), w = toWorld(api.current.view(), [e.clientX - r.left, e.clientY - r.top]);
    assign(sel.rec, id, fromW(w)[1]);
  };

  // ───────── ribbon and status ─────────
  useEffect(() => {
    if (!frame) return;
    const C = (id: string, label: string, icon: string, onClick: () => void, o: { size?: 'large' | 'small'; active?: boolean; disabled?: boolean; shortcut?: string } = {}) => ({ id, label, icon, onClick, ...o });
    const optGroup: FrameRibbonGroup = { id: 'cl-options', label: t('Opcje', 'Options'), commands: [
      ...options.options.map(o => C(`cl-opt-${o.id}`, o.id, IC.label, () => run('cladding.option.activate', { id: o.id }), { active: o.id === options.active, size: 'small' as const, disabled: readOnly })),
      C('cl-dup', t(`Duplikuj jako ${nextOptionId(options.options.map(o => o.id))}`, `Duplicate as ${nextOptionId(options.options.map(o => o.id))}`), IC.dup, () => run('cladding.option.duplicate', { from: options.active, activate: true }), { disabled: readOnly || options.options.length >= 8 }),
    ] };
    const startGroup: FrameRibbonGroup = { id: 'cl-start', label: t('Punkt startu', 'Start point'), commands: [
      C('cl-optimise', t('Optymalizuj punkt startu', 'Optimise start point'), IC.opt, optimise, { disabled: readOnly || !band || !isPieceKind(band.kind) }),
      C('cl-centre-tile', t('Płytka w osi', 'Tile on axis'), IC.centre, () => centre('tile'), { size: 'small', disabled: readOnly || !band || !isPieceKind(band.kind) }),
      C('cl-centre-joint', t('Spoina w osi', 'Joint on axis'), IC.centre, () => centre('joint'), { size: 'small', disabled: readOnly || !band || !isPieceKind(band.kind) }),
    ] };
    const viewGroup: FrameRibbonGroup = { id: 'cl-view', label: t('Widok', 'View'), commands: [
      C('cl-fit', t('Pokaż całość', 'Fit'), IC.fit, () => { if (box) api.current?.fitBox(box); }, { shortcut: 'F' }),
      C('cl-labels', t('Etykiety docinek', 'Cut labels'), IC.label, () => setLabels(x => !x), { active: labels, size: 'small' }),
    ] };
    // options A/B/C are the host's option switcher (shell OptionsBar) – not repeated as ribbon commands (wave-2 m-n)
    void optGroup;
    const tabs: FrameRibbonTab[] = [{ id: 'cladding', label: t('Układ', 'Layout'), groups: [startGroup, viewGroup] }];
    frame.setRibbon(tabs, []);
  }, [frame, options, band?.id, band?.kind, readOnly, labels, box, locale, sel?.rec.urn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => frame?.setRibbon([], []), [frame]);
  useEffect(() => {
    if (!frame) return;
    const tot = active.totals;
    frame.setStatus([
      { id: 'cl-opt', text: `${t('Opcja', 'Option')} ${active.option.id}: ${tot.pieces} ${t('płytek', 'tiles')}, ${tot.cuts} ${t('docinek', 'cuts')}` },
      { id: 'cl-small', text: `${tot.small} ${t('poniżej minimum', 'below minimum')}`, tone: tot.small ? 'warning' : 'success' },
      ...(hover ? [{ id: 'cl-hover', text: `${hover.label ?? hover.id}: ${hover.full ? t('cała', 'full') : `${r1(hover.cutDims[0])} × ${r1(hover.cutDims[1])} mm`}` }] : []),
      ...(changed.length ? [{ id: 'cl-review', text: t(`${changed.length} pow. zmienionych – przejrzyj`, `${changed.length} surfaces changed – review`), tone: 'warning' as const }] : []),
    ]);
  }, [frame, active, hover, changed.length, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => frame?.setStatus([]), [frame]);

  // ───────── panels ─────────
  const surfaceList = (
    <SurfaceList t={t} locale={locale} layout={{ ...active, surfaces: inTab.length ? inTab : active.surfaces }} products={ctx.products} selected={sel?.rec.urn} onSelect={u => { setSurfaceUrn(u); if (phone) setSheet('none'); }}
      armed={armed} onDropProduct={(s, id) => assign(s, id)} readOnly={readOnly}
      rooms={roomsOf(inputs)} room={part.room} onRoom={r => run('cladding.setRoom', { room: r })}
      onAddFree={() => run('cladding.addFreeSurface', { name: t('Ściana swobodna 2,40 × 2,10', 'Free-form wall 2.40 × 2.10'), kind: 'wall', width_mm: 2400, height_mm: 2100 })} />);
  const applyRoom = (id: string, which: KindTab | 'room') => {
    const pr = ctx.products.find(p => p.id === id); if (!pr) return;
    const targets = active.surfaces.filter(s => which === 'room' ? true : TAB_OF(s.rec.kind) === which).filter(s => s.rec.kind !== 'reveal' || which === 'wall').map(s => s.rec.urn);
    if (targets.length) run('cladding.applyToSurfaces', { surfaces: targets, product: pr.id, productKind: pr.kind }, `${pr.name} → ${targets.length} ${t('pow.', 'surfaces')}`);
  };
  const tabs = (
    <div className="cl-kindtabs" role="tablist" aria-label={t('Rodzaj powierzchni', 'Surface kind')}>
      {(['floor', 'wall', 'ceiling'] as const).map(k => { const n = active.surfaces.filter(s => TAB_OF(s.rec.kind) === k), done = n.filter(s => s.design).length;
        return <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
          {{ floor: t('Podłoga', 'Floor'), wall: t('Ściany', 'Walls'), ceiling: t('Sufit', 'Ceiling') }[k]} <span className="meta">{done}/{n.length}</span></button>; })}
    </div>);
  const palette = <Palette t={t} products={ctx.products} armed={armed} onArm={setArmed} readOnly={readOnly} onAdd={p => run('cladding.addProduct', p)}
    onAssign={id => sel && assign(sel.rec, id)} selName={sel?.rec.name} tab={tab}
    onApplyAll={id => applyRoom(id, tab)} onApplyRoom={id => applyRoom(id, 'room')} />;
  const legend = <Legend t={t} layout={active} products={ctx.products} />;
  const bandPanel = sel && (
    <BandPanel t={t} locale={locale} rec={sel.rec} design={sel.design} band={band} products={ctx.products} patterns={[...BUILTIN_PATTERNS, ...ctx.patterns]} readOnly={readOnly}
      onBand={setBandId} onEdit={editBand} onOrigin={o => setOrigin(o)} onCentre={centre}
      onSplit={(at, kind) => run('cladding.splitBand', { surface: sel.rec.urn, at_mm: at, kind })} onRemove={id => run('cladding.removeBand', { surface: sel.rec.urn, band: id })}
      onClear={() => run('cladding.clearFinish', { surface: sel.rec.urn })} onSkirting={pid => run('cladding.setSkirting', { surface: sel.rec.urn, product: pid })} onTrims={payload => run('cladding.setTrims', { surface: sel.rec.urn, ...payload })}
      onCopyToWalls={() => { const to = active.surfaces.filter(s => s.rec.kind === sel.rec.kind && s.rec.urn !== sel.rec.urn).map(s => s.rec.urn); if (to.length) run('cladding.copyFinish', { from: sel.rec.urn, to }); }}
      onOptimise={optimise} proposal={proposal && proposal.surface === sel.rec.urn ? proposal : null}
      onAcceptProposal={() => { if (proposal) { setOrigin(proposal.origin, t('Optymalny punkt startu', 'Optimal start point')); setProposal(null); } }} onRejectProposal={() => setProposal(null)} />);
  const cutsPanel = sel && <CutsPanel t={t} layout={sel.layout} hits={pointHits} hover={hover?.id} onHover={id => setHover(sel.layout?.bands.flatMap(b => b.pieces).find(p => p.id === id))} minCut={part.minCut} readOnly={readOnly} onRules={mc => run('cladding.setRules', { minCut: mc })} />;
  const qtyPanel = <QuantityPanel t={t} layouts={layouts} active={active} ctx={ctx} />;
  const reviewBar = (changed.length > 0 || (unsnapped.length > 0 && part.accepted.length === 0 && ctx.surfaces.some(s => !s.free))) && (
    <div className={'cl-review' + (changed.length ? ' warn' : '')} role="status">
      {changed.length ? <>
        <b>{t('Powierzchnie zmieniły się od akceptacji', 'Surfaces changed since acceptance')}:</b> {changed.map(c => c.s.name).join(', ')}.
        <ReviewDiff t={t} ctx={ctx} layout={active} changed={changed.map(c => ({ rec: c.s, outline: c.acc!.outline as SurfaceRec['outline'], holes: c.acc!.holes as SurfaceRec['holes'] }))} />
        <button className="btn sm" aria-pressed={showReview} onClick={() => setShowReview(x => !x)}>{showReview ? t('Ukryj podgląd', 'Hide preview') : t('Pokaż różnicę na rysunku', 'Show the difference')}</button>
        <button className="btn sm primary" disabled={readOnly} onClick={() => { acceptAll(changed.map(c => c.s)); setShowReview(false); }}>{t('Akceptuj zmianę', 'Accept change')}</button>
      </> : <>
        <span>{t('Zapamiętaj obecną geometrię powierzchni – późniejsza zmiana (np. ściana o 10 mm) pokaże wpływ na docinki przed akceptacją.', 'Remember the current surface geometry – a later change (e.g. a wall moved by 10 mm) will show its effect on cuts before you accept it.')}</span>
        <button className="btn sm" disabled={readOnly} onClick={() => acceptAll(unsnapped)}>{t('Zapamiętaj geometrię', 'Remember geometry')}</button>
      </>}
    </div>);

  const options_ = (
    <div className="cl-options" role="tablist" aria-label={t('Opcje', 'Options')}>
      {options.options.map(o => {
        const l = layouts.find(x => x.option.id === o.id)!;
        return <button key={o.id} role="tab" aria-selected={o.id === options.active} className={o.id === options.active ? 'on' : ''} disabled={readOnly && o.id !== options.active}
          onClick={() => run('cladding.option.activate', { id: o.id })} title={o.name}>
          <b>{o.id}</b><span className="meta">{l.totals.pieces} {t('szt.', 'pcs')} · {l.totals.small ? `⚠ ${l.totals.small}` : '✓'}</span></button>;
      })}
      <button className="btn sm" disabled={readOnly || options.options.length >= 8} onClick={() => run('cladding.option.duplicate', { from: options.active, activate: true })}>
        {t(`Duplikuj jako ${nextOptionId(options.options.map(o => o.id))}`, `Duplicate as ${nextOptionId(options.options.map(o => o.id))}`)}</button>
      <OptionName t={t} key={active.option.id} id={active.option.id} name={active.option.name} readOnly={readOnly} onName={n => run('cladding.option.rename', { id: active.option.id, name: n })} />
      {options.options.length > 1 && <button className="btn sm ghost" disabled={readOnly} onClick={() => run('cladding.option.delete', { id: active.option.id })} aria-label={t(`Usuń opcję ${active.option.id}`, `Remove option ${active.option.id}`)}>✕</button>}
    </div>);

  const canvas = sel ? (
    <div className="cl-canvas" onDragOver={e => { if (!readOnly) e.preventDefault(); }} onDrop={onDrop} onKeyDown={onKey} tabIndex={0}
      aria-label={t(`Rozwinięcie ${sel.rec.name}. Strzałki przesuwają punkt startu o 1 mm (Shift 10 mm, Alt 0,1 mm), F – pokaż całość.`, `Unfolding of ${sel.rec.name}. Arrows move the start point by 1 mm (Shift 10 mm, Alt 0.1 mm), F fits.`)}>
      <CanvasView ref={api} list={list} overlay={overlay} initialBox={box} refit="box" label={t(`Widok powierzchni ${sel.rec.name}`, `Surface view ${sel.rec.name}`)} background="#F6F7F9" onPointer={onPointer}
        cursor={drag ? 'grabbing' : 'default'} panOnDrag={pp => { if (!band || !api.current) return true; const s = api.current.toScreen(W(band.origin)); return Math.hypot(s[0] - pp.screen[0], s[1] - pp.screen[1]) > (pp.touch ? 24 : 14); }} />
      <div className="cl-legend" aria-hidden="true">
        <span><i style={{ background: '#F3F0EA' }} />{t('cała', 'full')}</span><span><i style={{ background: '#F5D9A6' }} />{t('docinka', 'cut')}</span>
        <span><i className="hatch" />{t('poniżej minimum', 'below minimum')}</span><span><i className="ring" />{t('punkt startu', 'start point')}</span>
      </div>
      {!sel.design && <div className="cl-empty-hint">{t('Brak wykończenia – przeciągnij produkt z palety na tę powierzchnię albo wybierz produkt i kliknij „Przypisz”.', 'No finish – drag a product from the palette onto this surface, or pick a product and click "Assign".')}</div>}
    </div>) : (
    <div className="cl-canvas empty"><div className="card cl-start">
      <p>{t('Brak powierzchni. Podłącz powierzchnie pomieszczenia (model budynku) albo zacznij od ściany swobodnej.', 'No surfaces. Connect room surfaces (building model) or start from a free-form wall.')}</p>
      <button className="btn primary" disabled={readOnly} onClick={() => run('cladding.addFreeSurface', { name: t('Ściana swobodna 2,40 × 2,10', 'Free-form wall 2.40 × 2.10'), kind: 'wall', width_mm: 2400, height_mm: 2100 })}>{t('Dodaj ścianę 2,40 × 2,10 m', 'Add a 2.40 × 2.10 m wall')}</button>
    </div></div>);

  if (phone) return (
    <div className="cl-root phone">
      {options_}
      <div className="cl-phonebar">
        <select aria-label={t('Powierzchnia', 'Surface')} value={sel?.rec.urn ?? ''} onChange={e => setSurfaceUrn(e.target.value)}>
          {active.surfaces.map(s => <option key={s.rec.urn} value={s.rec.urn}>{s.design ? '● ' : '○ '}{s.rec.name}</option>)}</select>
        <div className="seg2">{(['surfaces', 'band', 'cuts', 'qty'] as const).map(k => <button key={k} className={sheet === k ? 'on' : ''} onClick={() => setSheet(s => (s === k ? 'none' : k))}>
          {{ surfaces: t('Produkty', 'Products'), band: t('Układ', 'Layout'), cuts: t('Docinki', 'Cuts'), qty: t('Ilości', 'Qty') }[k]}</button>)}</div>
      </div>
      {reviewBar}
      {canvas}
      <BottomSheet open={sheet !== 'none'} locale={locale} onClose={() => setSheet('none')} title={{ none: '', surfaces: t('Powierzchnie i produkty', 'Surfaces and products'), band: t('Układ', 'Layout'), cuts: t('Docinki', 'Cuts'), qty: t('Ilości', 'Quantities') }[sheet]}>
        {sheet === 'surfaces' && <>{tabs}{surfaceList}{palette}{legend}</>}{sheet === 'band' && bandPanel}{sheet === 'cuts' && cutsPanel}{sheet === 'qty' && qtyPanel}
      </BottomSheet>
    </div>);

  return (
    <div className="cl-root">
      {/* inside the host the options are its option switcher (ribbon, shell OptionsBar): no second row (wave-2 m-n) */}
      {!frame && options_}
      {reviewBar}
      <div className="cl-body">
        <aside className="cl-left" aria-label={t('Powierzchnie i produkty', 'Surfaces and products')}>{tabs}{surfaceList}{palette}{legend}</aside>
        {canvas}
        <aside className="cl-right" aria-label={t('Właściwości', 'Properties')}>{bandPanel}{cutsPanel}{qtyPanel}</aside>
      </div>
    </div>);
}

type T = (pl: string, en: string) => string;

function OptionName({ t, id, name, readOnly, onName }: { t: T; id: string; name: string; readOnly: boolean; onName(n: string): void }) {
  const [v, setV] = useState(name);
  return <input className="cl-optname" aria-label={t(`Nazwa opcji ${id}`, `Option ${id} name`)} value={v} disabled={readOnly} onChange={e => setV(e.target.value)}
    onBlur={() => { if (v.trim() && v !== name) onName(v.trim()); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

function SurfaceList({ t, locale, layout, products, selected, onSelect, armed, onDropProduct, readOnly, rooms, room, onRoom, onAddFree }: {
  t: T; locale: 'pl' | 'en'; layout: OptionLayout; products: ProductRec[]; selected?: string; onSelect(u: string): void; armed?: string; onDropProduct(s: SurfaceRec, id: string): void; readOnly: boolean;
  rooms: string[]; room?: string; onRoom(r: string | null): void; onAddFree(): void;
}) {
  const groups = ['floor', 'wall', 'ceiling', 'reveal'].map(k => ({ k, items: layout.surfaces.filter(s => s.rec.kind === k) })).filter(g => g.items.length);
  const [over, setOver] = useState<string | undefined>(undefined);
  return (
    <section className="cl-panel" aria-label={t('Powierzchnie', 'Surfaces')}>
      <h3 className="caps">{t('Powierzchnie', 'Surfaces')}</h3>
      {rooms.length > 1 && <select aria-label={t('Pomieszczenie', 'Room')} value={room ?? ''} disabled={readOnly} onChange={e => onRoom(e.target.value || null)}>
        <option value="">{t('Wszystkie pomieszczenia', 'All rooms')}</option>{rooms.map(r => <option key={r} value={r}>{r.split('#').pop()}</option>)}</select>}
      {groups.map(g => <div key={g.k}>
        <div className="meta">{locale === 'pl' ? KIND_PL[g.k] : g.k}</div>
        <ul className="cl-surfaces">{g.items.map(s => {
          const st = !s.design ? 'none' : s.design.bands.every(b => b.product) ? 'full' : 'part';
          const prod = [...new Set(s.design?.bands.map(b => findProduct(products, b.product)?.name ?? b.product).filter(Boolean))].join(', ');
          return <li key={s.rec.urn}>
            <button className={(selected === s.rec.urn ? 'on ' : '') + (over === s.rec.urn ? 'drop ' : '') + st} aria-current={selected === s.rec.urn}
              onClick={() => (armed && !readOnly ? onDropProduct(s.rec, armed) : onSelect(s.rec.urn))}
              onDragOver={e => { if (!readOnly) { e.preventDefault(); setOver(s.rec.urn); } }} onDragLeave={() => setOver(undefined)}
              onDrop={e => { e.preventDefault(); setOver(undefined); const id = e.dataTransfer.getData('text/x-cladding-product'); if (id) onDropProduct(s.rec, id); }}>
              <span className={'cl-dot ' + st} aria-label={st === 'none' ? t('brak wykończenia', 'no finish') : st === 'part' ? t('częściowo', 'partial') : t('wykończona', 'finished')} />
              <span className="cl-sname">{s.rec.name}{st === 'none' && <em> · {t('brak wykończenia', 'no finish')}</em>}</span>
              <span className="meta num">{fmtFixed(surfaceArea_m2(s), 2, locale)} m²</span>
              <ProvenanceGlyph status={s.rec.status === 'derived' ? 'project' : s.rec.status} locale={locale} />
              {prod && <span className="meta cl-prod">{prod}</span>}
            </button></li>;
        })}</ul></div>)}
      <button className="btn sm" disabled={readOnly} onClick={onAddFree}>{t('+ Ściana swobodna', '+ Free-form wall')}</button>
    </section>);
}

function Palette({ t, products, armed, onArm, readOnly, onAdd, onAssign, selName, tab, onApplyAll, onApplyRoom }: { t: T; products: ProductRec[]; armed?: string; onArm(id?: string): void; readOnly: boolean; onAdd(p: unknown): void; onAssign(id: string): void; selName?: string; tab: KindTab; onApplyAll(id: string): void; onApplyRoom(id: string): void }) {
  const [form, setForm] = useState<{ name: string; kind: ProductKind; L: string; W: string; pack: string } | null>(null);
  return (
    <section className="cl-panel" aria-label={t('Paleta produktów', 'Product palette')}>
      <h3 className="caps">{t('Produkty', 'Products')}</h3>
      <p className="hint">{t('Przeciągnij na powierzchnię albo zaznacz i kliknij powierzchnię.', 'Drag onto a surface, or select and click a surface.')}</p>
      <ul className="cl-palette">{products.map(p => (
        <li key={p.id}>
          <button draggable={!readOnly} onDragStart={e => { e.dataTransfer.setData('text/x-cladding-product', p.id); e.dataTransfer.effectAllowed = 'copy'; }}
            className={armed === p.id ? 'on' : ''} aria-pressed={armed === p.id} onClick={() => onArm(armed === p.id ? undefined : p.id)}>
            <i className="cl-swatch" style={{ background: p.color }} />
            <span>{p.name}<span className="meta"> · {p.length_mm && p.width_mm ? `${p.length_mm}×${p.width_mm}` : productKindName(p.kind, t('pl', 'en') as 'pl' | 'en')}{p.source === 'library' ? ` · ${t('biblioteka', 'library')}` : ''}</span></span>
          </button>
          {armed === p.id && <div className="acts left">
            {selName && <button className="btn sm" disabled={readOnly} onClick={() => onAssign(p.id)}>{t(`Przypisz do ${selName}`, `Assign to ${selName}`)}</button>}
            <button className="btn sm" disabled={readOnly} onClick={() => onApplyAll(p.id)}>{{ floor: t('Na całą podłogę', 'Whole floor'), wall: t('Na wszystkie ściany', 'All walls'), ceiling: t('Na cały sufit', 'Whole ceiling') }[tab]}</button>
            <button className="btn sm" disabled={readOnly} onClick={() => onApplyRoom(p.id)}>{t('Na całe pomieszczenie', 'Whole room')}</button>
          </div>}
        </li>))}</ul>
      {form ? (
        <form className="cl-form" onSubmit={e => {
          e.preventDefault();
          const id = form.name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || `p${products.length + 1}`;
          const L = Number(form.L.replace(',', '.')), Wd = Number(form.W.replace(',', '.')), pack = Number(form.pack);
          onAdd({ id, name: form.name.trim() || id, kind: form.kind, ...(L > 0 && Wd > 0 ? { length_mm: L, width_mm: Wd } : {}), ...(pack > 0 ? { pack: form.kind === 'paint' ? { l: pack } : form.kind === 'tile' ? { pcs: Math.round(pack) } : { m2: pack } } : {}) });
          setForm(null);
        }}>
          <label>{t('Nazwa', 'Name')}<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label>{t('Rodzaj', 'Kind')}<select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as ProductKind })}>
            {PRODUCT_KINDS.map(k => <option key={k} value={k}>{PRODUCT_KIND_PL[k]}</option>)}</select></label>
          {['tile', 'board', 'panel', 'skirting', 'laminate', 'vinyl', 'stone', 'veneer', 'slat', 'cornice', 'profile', 'acoustic'].includes(form.kind) && <div className="cl-row2">
            <label>{t('Długość [mm]', 'Length [mm]')}<input inputMode="decimal" value={form.L} onChange={e => setForm({ ...form, L: e.target.value })} /></label>
            <label>{t('Szerokość [mm]', 'Width [mm]')}<input inputMode="decimal" value={form.W} onChange={e => setForm({ ...form, W: e.target.value })} /></label></div>}
          <label>{form.kind === 'paint' ? t('Opakowanie [l]', 'Pack [l]') : form.kind === 'tile' ? t('Sztuk w opakowaniu', 'Pieces per box') : t('Opakowanie [m²]', 'Pack [m²]')}<input inputMode="decimal" value={form.pack} onChange={e => setForm({ ...form, pack: e.target.value })} /></label>
          <div className="acts"><button type="button" className="btn sm" onClick={() => setForm(null)}>{t('Anuluj', 'Cancel')}</button><button className="btn sm primary">{t('Dodaj', 'Add')}</button></div>
        </form>) : <button className="btn sm" disabled={readOnly} onClick={() => setForm({ name: '', kind: 'tile', L: '597', W: '297', pack: '' })}>{t('+ Produkt lokalny', '+ Local product')}</button>}
    </section>);
}

function NumField({ label, value, onCommit, disabled, step }: { label: string; value: number; onCommit(v: number): void; disabled?: boolean; step?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => { const n = parseDisplayLength(v); if (n !== undefined && n !== value) onCommit(n); else setV(String(value)); };
  return <label className="cl-num">{label}<input inputMode="decimal" value={v} disabled={disabled} step={step} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} /></label>;
}

function BandPanel(p: {
  t: T; locale: 'pl' | 'en'; rec: SurfaceRec; design?: SurfaceDesign; band?: BandDesign; products: ProductRec[]; patterns: readonly { id: string; name: { pl: string; en: string } }[]; readOnly: boolean;
  onBand(id: string): void; onEdit(patch: Partial<BandDesign>): void; onOrigin(o: P): void; onCentre(m: 'tile' | 'joint'): void; onSplit(at: number, kind: BandDesign['kind']): void; onRemove(id: string): void;
  onClear(): void; onSkirting(pid: string | null): void; onCopyToWalls(): void; onOptimise(): void; onTrims(payload: Record<string, unknown>): void;
  proposal: { origin: P; before: { small: number; tiles: number; cuts: number }; after: { small: number; tiles: number; cuts: number } } | null; onAcceptProposal(): void; onRejectProposal(): void;
}) {
  const { t, rec, design, band, readOnly } = p;
  const [splitAt, setSplitAt] = useState('2400');
  if (!design) return <section className="cl-panel"><h3 className="caps">{rec.name}</h3><p className="hint">{t('Brak wykończenia. Przeciągnij produkt z palety.', 'No finish. Drag a product from the palette.')}</p></section>;
  const b = bboxOf(rec.outline);
  return (
    <section className="cl-panel" aria-label={t('Pasy i układ', 'Bands and layout')}>
      <h3 className="caps">{rec.name} · {t('pasy', 'bands')}</h3>
      <ul className="cl-bands">{[...design.bands].reverse().map(x => (
        <li key={x.id}><button className={band?.id === x.id ? 'on' : ''} aria-pressed={band?.id === x.id} onClick={() => p.onBand(x.id)}>
          <b>{x.id}</b> {bandKindName(x.kind, p.locale)} · {(findProduct(p.products, x.product)?.name ?? x.product ?? t('bez produktu', 'no product'))}
          <span className="meta num"> {Math.max(r1(x.from_mm), r1(b[1]))}–{Math.min(r1(x.to_mm), r1(b[3]))}</span></button></li>))}</ul>
      {rec.kind !== 'floor' && rec.kind !== 'ceiling' && <form className="cl-inline" onSubmit={e => { e.preventDefault(); const n = parseDisplayLength(splitAt); if (n !== undefined) p.onSplit(n, 'paint'); }}>
        <label>{t('Podziel na wysokości', 'Split at height')}<input inputMode="decimal" value={splitAt} onChange={e => setSplitAt(e.target.value)} /></label>
        <button className="btn sm" disabled={readOnly}>{t('Płytki do…, farba powyżej', 'Tiles to…, paint above')}</button></form>}
      {band && <>
        <div className="cl-grid">
          <label>{t('Rodzaj', 'Kind')}<select value={band.kind} disabled={readOnly} onChange={e => p.onEdit({ kind: e.target.value as BandDesign['kind'] })}>
            {BAND_KINDS.map(k => <option key={k} value={k}>{bandKindName(k, p.locale)}</option>)}</select></label>
          <label>{t('Produkt', 'Product')}<select value={band.product ?? ''} disabled={readOnly} onChange={e => p.onEdit({ product: e.target.value || undefined })}>
            <option value="">—</option>{p.products.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>
          {isPieceKind(band.kind) && <>
            <label>{t('Wzór', 'Pattern')}<select value={band.pattern} disabled={readOnly} onChange={e => p.onEdit({ pattern: e.target.value })}>
              {p.patterns.map(q => <option key={q.id} value={q.id}>{q.name[p.locale]}</option>)}</select></label>
            <label>{t('Orientacja', 'Orientation')}<select value={band.orientation} disabled={readOnly} onChange={e => p.onEdit({ orientation: e.target.value as 'horizontal' | 'vertical' })}>
              <option value="horizontal">{t('poziomo', 'horizontal')}</option><option value="vertical">{t('pionowo', 'vertical')}</option></select></label>
            <NumField label={t('Obrót [°]', 'Rotation [°]')} value={band.rotationDeg} disabled={readOnly} onCommit={v => p.onEdit({ rotationDeg: Math.max(-360, Math.min(360, v)) })} />
            <NumField label={t('Fuga [mm]', 'Joint [mm]')} value={band.joint.width_mm} disabled={readOnly} onCommit={v => p.onEdit({ joint: { ...band.joint, width_mm: Math.max(0, Math.min(30, v)) } })} />
            <label>{t('Kolor fugi', 'Joint colour')}<input type="color" value={band.joint.color} disabled={readOnly} onChange={e => p.onEdit({ joint: { ...band.joint, color: e.target.value } })} /></label>
            {band.kind === 'boards' && <label>{t('Kierunek desek', 'Board direction')}<select value={band.direction ?? 'u'} disabled={readOnly} onChange={e => p.onEdit({ direction: e.target.value as 'u' | 'v' })}>
              <option value="u">{t('wzdłuż u (poziomo)', 'along u')}</option><option value="v">{t('wzdłuż v (pionowo)', 'along v')}</option></select></label>}
          </>}
          {band.kind === 'paint' && <NumField label={t('Warstwy', 'Coats')} value={band.coats ?? 2} disabled={readOnly} onCommit={v => p.onEdit({ coats: Math.max(1, Math.min(5, Math.round(v))) })} />}
          <KindFields t={t} band={band} readOnly={readOnly} onEdit={p.onEdit} floor={rec.kind === 'floor'} />
          {rec.kind !== 'floor' && rec.kind !== 'ceiling' && <>
            <NumField label={t('Od [mm]', 'From [mm]')} value={Math.max(r1(band.from_mm), r1(b[1]))} disabled={readOnly} onCommit={v => p.onEdit({ from_mm: v })} />
            <NumField label={t('Do [mm]', 'To [mm]')} value={Math.min(r1(band.to_mm), r1(b[3]))} disabled={readOnly} onCommit={v => p.onEdit({ to_mm: v })} /></>}
        </div>
        {isPieceKind(band.kind) && <fieldset className="cl-origin"><legend>{t('Punkt startu od narożnika N1', 'Start point from corner N1')}</legend>
          <div className="cl-grid">
            <NumField label="u [mm]" value={r1(band.origin[0] - b[0])} disabled={readOnly} onCommit={v => p.onOrigin([b[0] + v, band.origin[1]])} />
            <NumField label="v [mm]" value={r1(band.origin[1] - b[1])} disabled={readOnly} onCommit={v => p.onOrigin([band.origin[0], b[1] + v])} />
          </div>
          <div className="acts left">
            <button className="btn sm" disabled={readOnly} onClick={() => p.onCentre('tile')}>{t('Płytka w osi', 'Tile on axis')}</button>
            <button className="btn sm" disabled={readOnly} onClick={() => p.onCentre('joint')}>{t('Spoina w osi', 'Joint on axis')}</button>
            <button className="btn sm" disabled={readOnly} onClick={() => p.onOrigin([b[0], b[1]])}>{t('Od narożnika', 'From corner')}</button>
          </div>
          <p className="hint">{t('Na rysunku przeciągnij uchwyt ● (przyciąga do krawędzi otworów, osi i środka; Shift – bez przyciągania) lub użyj strzałek.', 'On the drawing drag the ● handle (snaps to opening edges, axes and centre; Shift – no snapping) or use the arrow keys.')}</p>
          <button className="btn sm primary" disabled={readOnly} onClick={p.onOptimise}>{t('Optymalizuj punkt startu', 'Optimise start point')}</button>
          {p.proposal && <div className="cl-proposal" role="status">
            {t('Propozycja', 'Proposal')}: u {r1(p.proposal.origin[0] - b[0])}, v {r1(p.proposal.origin[1] - b[1])} mm ·
            {' '}{t('docinki poniżej minimum', 'cuts below minimum')} <b>{p.proposal.before.small} → {p.proposal.after.small}</b>, {t('płytki', 'tiles')} {p.proposal.before.tiles} → {p.proposal.after.tiles}, {t('docinki', 'cuts')} {p.proposal.before.cuts} → {p.proposal.after.cuts}
            <div className="acts left"><button className="btn sm primary" disabled={readOnly} onClick={p.onAcceptProposal}>{t('Zastosuj', 'Apply')}</button><button className="btn sm" onClick={p.onRejectProposal}>{t('Odrzuć', 'Discard')}</button></div>
          </div>}
        </fieldset>}
        <div className="acts left">
          {design.bands.length > 1 && <button className="btn sm" disabled={readOnly} onClick={() => p.onRemove(band.id)}>{t(`Usuń pas ${band.id}`, `Remove band ${band.id}`)}</button>}
          <button className="btn sm" disabled={readOnly} onClick={p.onCopyToWalls}>{rec.kind === 'wall' ? t('Kopiuj na pozostałe ściany', 'Copy to other walls') : t('Kopiuj na podobne', 'Copy to similar')}</button>
          <button className="btn sm" disabled={readOnly} onClick={p.onClear}>{t('Usuń wykończenie', 'Clear finish')}</button>
        </div>
      </>}
      {rec.kind === 'floor' && <label className="cl-num">{t('Listwa przypodłogowa', 'Skirting')}<select value={design.skirting?.product ?? ''} disabled={readOnly} onChange={e => p.onSkirting(e.target.value || null)}>
        <option value="">{t('brak', 'none')}</option>{p.products.filter(q => q.kind === 'skirting').map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>}
      <TrimsFields t={t} rec={rec} design={design} products={p.products} readOnly={readOnly} onTrims={p.onTrims} />
    </section>);
}

function CutsPanel({ t, layout, hits, hover, onHover, minCut, readOnly, onRules }: { t: T; hits: Map<string, { label: string }[]>; layout?: { bands: { band: { id: string }; pieces: Piece[] }[] }; hover?: string; onHover(id?: string): void; minCut: { fraction?: number; mm?: number }; readOnly: boolean; onRules(mc: { fraction?: number; mm?: number }): void }) {
  const cuts = (layout?.bands ?? []).flatMap(b => b.pieces.filter(p => !p.full || hits.has(`${p.band}|${p.id}`)));
  const small = cuts.filter(p => p.small);
  const holes = cuts.filter(p => hits.has(`${p.band}|${p.id}`)).length;
  return (
    <section className="cl-panel" aria-label={t('Analiza docinek', 'Cut analysis')}>
      <h3 className="caps">{t('Docinki', 'Cuts')} {cuts.length ? `(${cuts.length}, ${small.length} ${t('poniżej minimum', 'below minimum')}${holes ? `, ${holes} ${t('z otworem na punkt', 'with a hole for a point')}` : ''})` : ''}</h3>
      <div className="cl-grid">
        <NumField label={t('Minimum [mm]', 'Minimum [mm]')} value={minCut.mm ?? 0} disabled={readOnly} onCommit={v => onRules({ ...minCut, mm: Math.max(0, v) })} />
        <label className="cl-num">{t('Minimum [część płytki]', 'Minimum [tile fraction]')}<select value={String(minCut.fraction ?? 0)} disabled={readOnly} onChange={e => onRules({ ...minCut, fraction: Number(e.target.value) })}>
          {[[0, '—'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½']].map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select></label>
      </div>
      {cuts.length > 0 && <table className="cl-table"><thead><tr><th>{t('Nr', 'No.')}</th><th className="r">{t('Wymiar [mm]', 'Size [mm]')}</th><th>{t('Cięcie', 'Cut')}</th><th>{t('Odpad', 'Offcut')}</th></tr></thead>
        <tbody>{cuts.map(p => <tr key={p.band + p.id} className={(p.small ? 'small ' : '') + (hover === p.id ? 'hover' : '')} onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(undefined)}>
          <td>{p.small && <span aria-label={t('poniżej minimum', 'below minimum')}>⚠ </span>}{p.label ?? p.id}</td><td className="r num">{p.full ? t('cała', 'full') : `${r1(p.cutDims[0])} × ${r1(p.cutDims[1])}`}</td><td>{p.full ? t('otwór', 'hole') : cutKindName(p.kind, t('pl', 'en') as 'pl' | 'en')}{hits.get(`${p.band}|${p.id}`) ? ` · ${hits.get(`${p.band}|${p.id}`)!.map(q => q.label).join(', ')}` : ''}</td><td className="meta">{p.reuseOf ? `← ${p.reuseOf}` : ''}</td></tr>)}</tbody></table>}
    </section>);
}

function QuantityPanel({ t, layouts, active, ctx }: { t: T; layouts: OptionLayout[]; active: OptionLayout; ctx: EvalContext }) {
  void ctx;
  return (
    <section className="cl-panel" aria-label={t('Ilości', 'Quantities')}>
      <h3 className="caps">{t(`Ilości – opcja ${active.option.id}`, `Quantities – option ${active.option.id}`)}</h3>
      <table className="cl-table"><thead><tr><th>{t('Produkt', 'Product')}</th><th className="r">m²</th><th className="r">{t('Ilość', 'Qty')}</th><th className="r">{t('Opak.', 'Packs')}</th><th className="r">{t('Koszt', 'Cost')}</th></tr></thead>
        <tbody>{active.quantities.map(q => <tr key={q.kind + q.product} title={q.derivation}>
          <td>{q.name}<div className="meta">{q.tiles ? `${q.tiles.fullPieces} ${t('całych', 'full')} · ${q.tiles.cutPieces} ${t('dociętych', 'cut')}${q.tiles.reused ? ` · ${q.tiles.reused} ${t('z odpadu', 'from offcuts')}` : ''} · ${t('zapas', 'waste')} ${q.wastePct}%` : q.derivation}</div>
            {q.tiles && (q.tiles.adhesive_kg !== undefined || q.tiles.grout_kg !== undefined) && <div className="meta">{t('klej', 'adhesive')} {q.tiles.adhesive_kg ?? '–'} kg · {t('fuga', 'grout')} {q.tiles.grout_kg ?? '–'} kg</div>}</td>
          <td className="r num">{q.area_m2.toFixed(2)}</td><td className="r num">{q.qty} {q.unit === 'pcs' ? t('szt.', 'pcs') : q.unit}</td><td className="r num">{q.boxes ?? '–'}</td><td className="r num">{q.cost !== undefined ? `${q.cost.toFixed(0)} zł` : '–'}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={4}><b>{t('Razem (z cenami)', 'Total (priced)')}</b></td><td className="r num"><b>{active.quantities.reduce((a, q) => a + (q.cost ?? 0), 0).toFixed(0)} zł</b></td></tr></tfoot></table>
      {active.quantities.some(q => q.extra?.length) && <ul className="cl-extra">{active.quantities.flatMap(q => (q.extra ?? []).map((x, i) => <li key={q.product + i} title={x.derivation}>{q.name}: {x.qty} {x.unit} {x.item}</li>))}</ul>}
      {layouts.length > 1 && <>
        <h3 className="caps">{t('Porównanie opcji', 'Options compared')}</h3>
        <table className="cl-table"><thead><tr><th>{t('Opcja', 'Option')}</th><th className="r">{t('Płytki', 'Tiles')}</th><th className="r">{t('Docinki', 'Cuts')}</th><th className="r">{t('< min', '< min')}</th><th className="r">{t('Opak.', 'Packs')}</th></tr></thead>
          <tbody>{layouts.map(l => <tr key={l.option.id} className={l === active ? 'hover' : ''}><td>{l.option.id} <span className="meta">{l.option.name}</span></td><td className="r num">{l.totals.pieces}</td><td className="r num">{l.totals.cuts}</td><td className="r num">{l.totals.small}</td><td className="r num">{l.totals.boxes}</td></tr>)}</tbody></table>
      </>}
    </section>);
}

/** Layout consequence of accepting changed surfaces: cut counts and changed cuts per surface (shadow, never stored). */
function ReviewDiff({ t, ctx, layout, changed }: { t: T; ctx: EvalContext; layout: OptionLayout; changed: { rec: SurfaceRec; outline: SurfaceRec['outline']; holes: SurfaceRec['holes'] }[] }) {
  const rows = changed.map(c => {
    const s = layout.surfaces.find(x => x.rec.urn === c.rec.urn);
    if (!s?.design || !s.layout) return { name: c.rec.name, text: t('bez wykończenia – brak wpływu na docinki', 'no finish – no effect on cuts') };
    const old = layoutOf(ctx, { ...c.rec, outline: c.outline, holes: c.holes }, s.design);
    const key = (p: Piece) => `${p.band}|${p.id}`;
    const before = new Map(old.bands.flatMap(b => b.pieces).filter(p => !p.full).map(p => [key(p), p]));
    const after = new Map(s.layout.bands.flatMap(b => b.pieces).filter(p => !p.full).map(p => [key(p), p]));
    let resized = 0, added = 0, removed = 0;
    for (const [k, p] of after) { const q = before.get(k); if (!q) added++; else if (Math.abs(q.cutDims[0] - p.cutDims[0]) > 0.5 || Math.abs(q.cutDims[1] - p.cutDims[1]) > 0.5) resized++; }
    for (const k of before.keys()) if (!after.has(k)) removed++;
    const sb = [...before.values()].filter(p => p.small).length, sa = [...after.values()].filter(p => p.small).length;
    return { name: c.rec.name, text: t(`docinki ${before.size} → ${after.size} (zmienione ${resized}, nowe ${added}, znikają ${removed}); poniżej minimum ${sb} → ${sa}`, `cuts ${before.size} → ${after.size} (resized ${resized}, new ${added}, gone ${removed}); below minimum ${sb} → ${sa}`) };
  });
  return <ul className="cl-diff">{rows.map(r => <li key={r.name}><b>{r.name}</b>: {r.text}</li>)}</ul>;
}

function KindFields({ t, band, readOnly, onEdit, floor }: { t: T; band: BandDesign; readOnly: boolean; onEdit(p: Partial<BandDesign>): void; floor: boolean }) {
  const m = band.module, c = band.ceiling;
  return <>
    {(band.kind === 'paint' || band.kind === 'plaster' || band.kind === 'resin') && <>
      <label>{t('System koloru', 'Colour system')}<select value={band.colour?.system ?? ''} disabled={readOnly} onChange={e => onEdit({ colour: e.target.value ? { system: e.target.value as 'NCS', code: band.colour?.code ?? '-', ...(band.colour?.hex ? { hex: band.colour.hex } : {}) } : undefined })}>
        <option value="">—</option>{['NCS', 'RAL', 'manufacturer', 'hex'].map(x => <option key={x} value={x}>{x === 'manufacturer' ? t('kod producenta', 'manufacturer code') : x}</option>)}</select></label>
      {band.colour && <label>{t('Kod koloru', 'Colour code')}<input defaultValue={band.colour.code} disabled={readOnly} onBlur={e => e.target.value && onEdit({ colour: { ...band.colour!, code: e.target.value } })} /></label>}
      {band.colour && <label>{t('Podgląd koloru', 'Colour preview')}<input type="color" value={band.colour.hex ?? '#F4F1EA'} disabled={readOnly} onChange={e => onEdit({ colour: { ...band.colour!, hex: e.target.value } })} /></label>}
      <label className="cl-check"><input type="checkbox" checked={!!band.primer} disabled={readOnly} onChange={e => onEdit({ primer: e.target.checked })} />{t('Grunt pod spodem', 'Primer first')}</label>
      {band.kind === 'resin' && <label>{t('Rodzaj', 'Type')}<select value={band.finish ?? 'microcement'} disabled={readOnly} onChange={e => onEdit({ finish: e.target.value })}><option value="microcement">{t('mikrocement', 'microcement')}</option><option value="epoxy">{t('żywica epoksydowa', 'epoxy')}</option></select></label>}
    </>}
    {band.kind === 'wallpaper' && <>
      <NumField label={t('Szerokość rolki [mm]', 'Roll width [mm]')} value={m?.width_mm ?? 530} disabled={readOnly} onCommit={v => onEdit({ module: { ...m, width_mm: Math.max(100, v) } })} />
      <NumField label={t('Raport wzoru [mm]', 'Pattern repeat [mm]')} value={m?.repeat_mm ?? 0} disabled={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 530, ...m, repeat_mm: Math.max(0, v) } })} />
      <label>{t('Dopasowanie', 'Match')}<select value={m?.match ?? 'straight'} disabled={readOnly} onChange={e => onEdit({ module: { width_mm: m?.width_mm ?? 530, ...m, match: e.target.value as 'straight' } })}>
        <option value="straight">{t('proste', 'straight')}</option><option value="offset">{t('z przesunięciem', 'offset')}</option><option value="random">{t('dowolne', 'random')}</option></select></label>
      <label className="cl-check"><input type="checkbox" checked={!!band.primer} disabled={readOnly} onChange={e => onEdit({ primer: e.target.checked })} />{t('Grunt pod spodem', 'Primer first')}</label>
    </>}
    {band.kind === 'slats' && <>
      <NumField label={t('Szerokość lameli [mm]', 'Slat width [mm]')} value={m?.width_mm ?? 30} disabled={readOnly} onCommit={v => onEdit({ module: { ...m, width_mm: Math.max(5, v) } })} />
      <NumField label={t('Odstęp [mm]', 'Gap [mm]')} value={m?.gap_mm ?? 15} disabled={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 30, ...m, gap_mm: Math.max(0, v) } })} />
      <NumField label={t('Długość [mm]', 'Length [mm]')} value={m?.length_mm ?? 2700} disabled={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 30, ...m, length_mm: Math.max(100, v) } })} />
      <NumField label={t('Rozstaw łat [mm]', 'Batten spacing [mm]')} value={m?.battens_mm ?? 600} disabled={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 30, ...m, battens_mm: Math.max(100, v) } })} />
      <label>{t('Układ', 'Orientation')}<select value={band.direction ?? 'v'} disabled={readOnly} onChange={e => onEdit({ direction: e.target.value as 'u' | 'v' })}><option value="v">{t('pionowo', 'vertical')}</option><option value="u">{t('poziomo', 'horizontal')}</option></select></label>
    </>}
    {band.kind === 'ceiling' && <>
      <label>{t('System sufitu', 'Ceiling system')}<select value={c?.system ?? 'plasterboard'} disabled={readOnly} onChange={e => onEdit({ ceiling: { ...c, system: e.target.value as 'plasterboard' } })}>
        <option value="plasterboard">{t('płyta g-k', 'plasterboard')}</option><option value="suspended">{t('podwieszany kasetonowy', 'suspended grid')}</option><option value="stretch">{t('napinany', 'stretch')}</option><option value="slats">{t('lamelowy', 'slats')}</option><option value="acoustic">{t('akustyczny', 'acoustic')}</option></select></label>
      <NumField label={t('Obniżenie [mm]', 'Drop [mm]')} value={c?.drop_mm ?? 0} disabled={readOnly} onCommit={v => onEdit({ ceiling: { system: c?.system ?? 'plasterboard', ...c, drop_mm: Math.max(0, v) } })} />
      <NumField label={t('Poziomy', 'Levels')} value={c?.levels ?? 1} disabled={readOnly} onCommit={v => onEdit({ ceiling: { system: c?.system ?? 'plasterboard', ...c, levels: Math.max(1, Math.min(5, Math.round(v))) } })} />
      <NumField label={t('Klapy rewizyjne', 'Access hatches')} value={c?.hatches ?? 0} disabled={readOnly} onCommit={v => onEdit({ ceiling: { system: c?.system ?? 'plasterboard', ...c, hatches: Math.max(0, Math.round(v)) } })} />
      <label className="cl-check"><input type="checkbox" checked={!!c?.cove} disabled={readOnly} onChange={e => onEdit({ ceiling: { system: c?.system ?? 'plasterboard', ...c, cove: e.target.checked ? { width_mm: 150, led: true } : undefined } })} />{t('Faseta z LED', 'LED cove')}</label>
    </>}
    {floor && <fieldset className="cl-layers"><legend>{t('Warstwy podłogi (od dołu)', 'Floor build-up (bottom up)')}</legend>
      {(band.layers ?? []).map((l, i) => <div key={i} className="cl-row2">
        <input aria-label={t('Materiał', 'Material')} defaultValue={l.material} disabled={readOnly} onBlur={e => e.target.value && onEdit({ layers: (band.layers ?? []).map((x, j) => (j === i ? { ...x, material: e.target.value } : x)) })} />
        <span className="cl-inline"><NumField label="mm" value={l.thickness_mm} disabled={readOnly} onCommit={v => onEdit({ layers: (band.layers ?? []).map((x, j) => (j === i ? { ...x, thickness_mm: Math.max(0, v) } : x)) })} />
          <button className="btn sm ghost" disabled={readOnly} aria-label={t('Usuń warstwę', 'Remove layer')} onClick={() => onEdit({ layers: (band.layers ?? []).filter((_, j) => j !== i) })}>✕</button></span></div>)}
      <div className="acts left">{[['Wylewka', 50], ['Styropian', 50], ['Ogrzewanie podłogowe', 0], ['Folia', 0], ['Hydroizolacja', 2], ['Klej', 5]].map(([m, th]) =>
        <button key={m as string} className="btn sm" disabled={readOnly} onClick={() => onEdit({ layers: [...(band.layers ?? []), { material: m as string, thickness_mm: th as number }] })}>+ {m}</button>)}</div>
      <p className="meta">{t('Poziom wykończonej podłogi', 'Finished floor level')}: +{(band.layers ?? []).reduce((a, l) => a + l.thickness_mm, 0)} mm {t('nad stropem (bez okładziny)', 'above the slab (finish excluded)')}</p>
    </fieldset>}
  </>;
}

function TrimsFields({ t, rec, design, products, readOnly, onTrims }: { t: T; rec: SurfaceRec; design: SurfaceDesign; products: ProductRec[]; readOnly: boolean; onTrims(p: Record<string, unknown>): void }) {
  const offered = rec.kind === 'floor' ? (['transition'] as const) : rec.kind === 'ceiling' ? (['cornice'] as const) : (['corner_bead', 'edge'] as const);
  const label = { cornice: t('Listwa sufitowa / gzyms', 'Cornice'), transition: t('Listwy progowe przy drzwiach', 'Door transitions'), corner_bead: t('Narożniki ochronne otworów', 'Opening corner beads'), edge: t('Profil krawędzi płytek', 'Tile edge profile') };
  const cur = design.trims ?? [];
  const set = (kind: typeof offered[number], product: string) => onTrims({ trims: [...cur.filter(x => x.kind !== kind), ...(product ? [{ kind, product }] : [])] });
  const pool = products.filter(q => ['cornice', 'profile', 'skirting'].includes(q.kind));
  return <fieldset className="cl-layers"><legend>{t('Listwy i profile', 'Trims')}</legend>
    {offered.map(k => <label key={k} className="cl-num">{label[k]}<select value={cur.find(x => x.kind === k)?.product ?? ''} disabled={readOnly} onChange={e => set(k, e.target.value)}>
      <option value="">{t('brak', 'none')}</option>{pool.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>)}
    {rec.kind === 'floor' && design.skirting && <div className="cl-row2">
      <NumField label={t('Wysokość listwy [mm]', 'Skirting height [mm]')} value={design.skirting.height_mm} disabled={readOnly} onCommit={v => onTrims({ skirtingHeight_mm: Math.max(10, Math.min(300, v)) })} />
      <label className="cl-num">{t('Profil', 'Profile')}<input defaultValue={design.skirting.profile ?? ''} disabled={readOnly} onBlur={e => onTrims({ skirtingProfile: e.target.value })} /></label></div>}
    {rec.kind === 'floor' && <NumField label={t('Dylatacja obwodowa [mm]', 'Expansion gap [mm]')} value={design.expansionGap_mm ?? 0} disabled={readOnly} onCommit={v => onTrims({ expansionGap_mm: Math.max(0, Math.min(50, v)) })} />}
  </fieldset>;
}

/** Finish legend: every product used in the option with its swatch and the surfaces it covers. */
function Legend({ t, layout, products }: { t: T; layout: OptionLayout; products: ProductRec[] }) {
  const used = new Map<string, string[]>();
  for (const s of layout.surfaces) for (const b of s.design?.bands ?? []) if (b.product) { const l = used.get(b.product) ?? []; if (!l.includes(s.rec.name)) l.push(s.rec.name); used.set(b.product, l); }
  if (!used.size) return null;
  return <section className="cl-panel" aria-label={t('Legenda wykończeń', 'Finish legend')}>
    <h3 className="caps">{t('Legenda wykończeń', 'Finish legend')}</h3>
    <ul className="cl-palette">{[...used].map(([id, names]) => { const p = findProduct(products, id);
      return <li key={id} className="cl-legend-row"><i className="cl-swatch" style={{ background: p?.color ?? '#E5E7EB' }} /><span>{p?.name ?? id}<span className="meta"> · {names.join(', ')}</span></span></li>; })}</ul>
  </section>;
}
