// Scaled underlay editor (E14-F01) on the v2 editor contract (ux-v2 S6c). The canvas is the page viewer
// (view.tsx); everything else is declared:
//   Underlay  Select V · Set scale S · Crop C · Rotate (R O) │ Add page · Trace walls · More tools (Read lines from
//             the PDF, Check pair, Lock / Unlock, Remove page)
//   Check     Check calibration
//   View bar  Page ▾ · Lines from the PDF (toggle) · zoom (host)
//   Panes     Properties (page: name, real distance A→B, stated scale, rotation, opacity, lock; method, typed points,
//             check pair, crop and the PDF line layer under More settings; numbers in Technical data), List (pages
//             + "Add page" from the connected files)
// Calibration by keyboard: S (Set scale) → arrows move a crosshair, Enter places A, arrows, Enter places B → the
// "Real distance A→B" field gets the focus → type 9450 / 9.45 m → Enter saves the scale (one undo step).
// Results go to the status bar (frame.report); failures are shown inline in the pane (never a toast).
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EditorProps, Urn } from '../../sdk';
import { fmtNum, frameOf, hostExtras, inputPayloads, readPart, useEditorChrome } from '../../sdk';
import type { ChromeCommand, EditorChrome } from '../../sdk/chrome';
import { Button, Checkbox, FieldList, Input, ListRows, NumberField, PropsSection, Select, StateView, detailsText } from '../../sdk/ui/kit';
import { MM_PER_PT, paperOf, payloadOf, solve } from './calibrate';

/** Scales drawings are printed at (a measured scale near one of them is probably that one). */
const USUAL_SCALES = [10, 20, 25, 50, 75, 100, 200, 250, 500, 1000];
import { pagesOf } from './compute';
import { UNDERLAY, type Calibration, type FileSet, type PdfPageSet, type Pt, type ScaledUnderlayOut, type UnderlayPage, type UnderlayPart } from './model';
import { tileClient } from './render/client';
import { cleanSegments, decodeSegments, encodeSegments } from './vectors';
import { UnderlayView, type Mark, type Seg, type UnderlayViewApi } from './view';
import './underlay.css';
import './commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them

export type Tool = 'select' | 'scale' | 'check' | 'crop' | 'rotate';
type Draft = { a?: Pt; b?: Pt; c?: Pt; d?: Pt; align?: Pt; crop?: Pt };
type Offer = { kind: 'pdf' | 'image'; blob: string; page: number; size: Pt; name: string };
type Cmd = { type: string; payload: Record<string, unknown> };

export const FOCUS_ATTR = 'data-ul-focus';
const ICON = {
  select: 'M5 3l12 9-6 1-3 6z', scale: 'M3 17h18M5 14v6M19 14v6M8 9l4-5 4 5M12 4v10', crop: 'M7 3v14h14M3 7h14v14',
  rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7', add: 'M12 5v14M5 12h14', lines: 'M4 20 20 4M4 12l8-8M12 20l8-8',
  trace: 'M3 7h18v10H3zM9 7v10', check: 'M5 12l5 5 9-10', pair: 'M4 18 18 4M4 18h5M4 18v-5M18 4h-5M18 4v5',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
const TOOL_LABEL: Record<Tool, string> = { select: 'Select', scale: 'Set scale', check: 'Check pair', crop: 'Crop', rotate: 'Rotate' };
/** The point the next click / Enter places, per tool and step. */
export const PICKS: Record<Exclude<Tool, 'select'>, [keyof Draft, keyof Draft | null]> = { scale: ['a', 'b'], check: ['c', 'd'], crop: ['crop', null], rotate: ['align', null] };
export const PICK_HINT: Record<string, string> = {
  a: 'Set scale: place point A at the start of a known dimension.', b: 'Set scale: place point B at the end of the dimension.',
  c: 'Check pair: place point C.', d: 'Check pair: place point D.',
  crop: 'Crop: place the first corner, then the opposite corner.', crop2: 'Crop: place the opposite corner.',
  align: 'Rotate: place the first point of a line that should be horizontal.', align2: 'Rotate: place the second point of the line.',
};
const KEYS_HINT = ' Click, or move the crosshair with the arrow keys and press Enter. Esc cancels.';
const READ_ONLY = 'This is a past version or a view-only screen – it cannot be changed.';
const LOCKED = 'The page is locked after calibration. Unlock it in Properties to change it.';
const isImage = (f: { mime: string; name: string }) => f.mime.startsWith('image/') && !/svg/i.test(f.mime) && /\.(jpe?g|png|webp)$/i.test(f.name);
const n1 = (v: number, d = 1) => fmtNum(v, 'en', d);
const unitOf = (p: UnderlayPage) => (p.source.kind === 'pdf' ? 'pt' : 'px');

function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

/** Human sentence for a rejected command (the technical text stays in Details). */
export function humanError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/locked/i.test(m)) return LOCKED;
  if (/points must differ/i.test(m)) return 'Points A and B are the same point. Place B somewhere else on the dimension.';
  if (/Declared scale needs a PDF/i.test(m)) return 'An image has no paper size – set its scale with two points.';
  if (/pages/i.test(m) && /PDF has/i.test(m)) return m;
  return 'This change could not be made. Your project is safe.';
}

/** Pages offered by the connected inputs that are not in the underlay yet. */
export function offeredPages(inputs: EditorProps['inputs'], part: UnderlayPart): Offer[] {
  const have = new Set(part.pages.map(p => `${p.source.blob}#${p.source.page}`));
  const pdf = inputPayloads<PdfPageSet>(inputs, 'source').flatMap(s => s.pages).map(p => ({ kind: 'pdf' as const, blob: p.blob, page: p.page, size: p.sizePt, name: p.blob.split('/').pop() ?? p.blob }));
  const files = inputPayloads<FileSet>(inputs, 'files').flatMap(s => s.files);
  const img = files.filter(isImage).map(f => ({ kind: 'image' as const, blob: f.blob, page: 1, size: [0, 0] as Pt, name: f.name }));
  const listed = new Set(pdf.map(x => x.blob));     // PDFs the Documents part could not list are read by pdf.js on add
  const pdfFiles = files.filter(f => (f.mime === 'application/pdf' || /\.pdf$/i.test(f.name)) && !listed.has(f.blob)).map(f => ({ kind: 'pdf' as const, blob: f.blob, page: 0, size: [0, 0] as Pt, name: f.name }));
  return [...pdf, ...pdfFiles, ...img].filter(x => !have.has(`${x.blob}#${x.page}`));
}

export function scaleText(p: UnderlayPage): string {
  const s = solve(p);
  if (!s.calibrated) return 'Not calibrated';
  return s.measuredScale !== undefined ? `1:${n1(s.measuredScale)}` : `${n1(s.mmPerPx, 3)} mm/px`;
}

export default function UnderlayEditor(props: EditorProps) {
  const { component, dispatch, inputs, outputs, blobUrl, project } = props;
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const part = readPart<UnderlayPart>(component.parts, UNDERLAY);
  const pages = useMemo(() => pagesOf(component.parts, inputs), [component.parts, inputs]);
  const { workspace, id } = component.component;
  const urnOf = (pid: string) => `${workspace}/${id}#${pid}` as Urn;
  const fromSel = (sel: readonly string[]) => sel.map(u => u.split('#')[1]).find(x => x && pages.some(p => p.id === x));
  const [sel, setSel] = useState<string | undefined>(() => fromSel(props.selection) ?? pages[0]?.id);
  useEffect(() => { const s = fromSel(props.selection); if (s) setSel(s); }, [props.selection]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = pages.find(p => p.id === sel) ?? pages[0];
  const virtual = !!page && !part.pages.some(p => p.id === page.id);      // first connected page, not added yet
  const locked = !!page?.locked && !virtual;
  const [tool, setTool] = useState<Tool>('select');
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>({});
  const [cross, setCross] = useState<Pt | null>(null);
  const [err, setErr] = useState<{ text: string; details?: unknown } | null>(null);
  const [showVec, setShowVec] = useState(false);
  const [vecBusy, setVecBusy] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [rasters, setRasters] = useState<Record<string, { blob: string; size: Pt } | 'busy' | 'failed'>>({});
  const view = useRef<UnderlayViewApi>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { setDraft({}); setTool('select'); setStep(0); }, [page?.id, page?.calibration]); // eslint-disable-line react-hooks/exhaustive-deps

  const offered = useMemo(() => offeredPages(inputs, part), [inputs, part]);
  const out = outputs.underlay as ScaledUnderlayOut | undefined;
  const pub = out?.pages?.find(p => p.id === page?.id);
  const blobReady = useBlobUrl(blobUrl, page?.source.blob);
  const source = useMemo(() => (!page || !blobReady || (page.source.kind === 'image' && !page.source.size[0]) ? null
    : { key: page.source.blob, url: blobReady, kind: page.source.kind, page: page.source.page }), [page?.source.blob, page?.source.kind, page?.source.page, page?.source.size[0], blobReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // S6c: a PDF page gets a PNG raster (store path) – the floor plan draws it, since a PDF cannot be drawn as an image.
  // Stored with the page when it is added (same change as the first edit), or by itself for a page added elsewhere.
  const host = hostExtras(props);
  const rasterKey = page ? `${page.source.blob}#${page.source.page}` : '';
  const rasterState = page?.raster ? 'ready' : rasters[rasterKey] === undefined ? 'none' : typeof rasters[rasterKey] === 'object' ? 'staged' : String(rasters[rasterKey]);
  useEffect(() => {
    if (!page || page.source.kind !== 'pdf' || page.raster || !source || !host.stageFile || ro || rasters[rasterKey] !== undefined) return;
    setRasters(m => ({ ...m, [rasterKey]: 'busy' }));
    (async () => {
      const { renderRaster } = await import('./render/raster');
      const r = await renderRaster(tileClient(), source, page.source.size);
      const name = `${(page.source.name ?? 'page').replace(/\.pdf$/i, '')}-p${page.source.page}.png`;
      const staged = await host.stageFile!(new File([r.blob], name, { type: 'image/png' }));
      const raster = { blob: staged.path, size: r.size };
      setRasters(m => ({ ...m, [rasterKey]: raster }));
    })().catch(() => setRasters(m => ({ ...m, [rasterKey]: 'failed' })));
  }, [rasterKey, !!page?.raster, !!source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const r = rasters[rasterKey];
    if (!page || virtual || page.raster || ro || !r || typeof r !== 'object') return;
    run([{ type: 'underlay.setRaster', payload: { page: page.id, raster: r } }], 'Page image for the floor plan');
  }, [rasterKey, rasters[rasterKey], virtual, !!page?.raster]); // eslint-disable-line react-hooks/exhaustive-deps

  // ───────── commands ─────────
  const run = (cmds: Cmd[], label?: string): boolean => {
    if (ro || !page || !cmds.length) return false;
    setErr(null);
    const r = rasters[`${page.source.blob}#${page.source.page}`];
    const all: Cmd[] = virtual ? [{ type: 'underlay.addPage', payload: { id: page.id, name: page.name, source: page.source, ...(page.declaredScale ? { declaredScale: page.declaredScale } : {}), ...(r && typeof r === 'object' ? { raster: r } : {}) } }, ...cmds] : cmds;
    try {
      if (all.length === 1) dispatch(all[0].type, all[0].payload as never);
      else if (props.transact) props.transact(label ?? 'Underlay', all.map(c => ({ type: c.type, payload: c.payload as never })));
      else for (const c of all) dispatch(c.type, c.payload as never);
      return true;
    } catch (e) { setErr({ text: humanError(e), details: e }); return false; }
  };
  const report = (text: string) => frame?.report?.(text, { undo: true });
  const pickKey = tool === 'select' ? null : PICKS[tool][step];
  const startTool = (t: Tool) => {
    setErr(null); setCross(null);
    if (t === tool && t !== 'select') { setTool('select'); setStep(0); return; }
    setTool(t); setStep(0);
    if (t === 'scale') setDraft(d => ({ ...d, a: undefined, b: undefined }));
    if (t === 'check') setDraft(d => ({ ...d, c: undefined, d: undefined }));
    if (t !== 'select') root.current?.querySelector<HTMLElement>('[data-canvas-focus]')?.focus();
  };
  const focusField = useStableFn((f: string) => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLInputElement>(`[${FOCUS_ATTR}="${f}"]`);
      if (el) { el.focus(); el.select?.(); return; }
      if (++tries < 12) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });
  const distance = (): number | undefined => page?.calibration?.pair?.distance_mm;
  const saveScale = (a: Pt, b: Pt, mm: number, expression?: string) => {
    if (!page) return;
    if (a[0] === b[0] && a[1] === b[1]) { setErr({ text: humanError(new Error('the two points must differ')) }); return; }
    const mode: Calibration['mode'] = page.calibration?.mode === 'scale-bar' ? 'scale-bar' : 'two-point';
    const cal: Calibration = { mode, pair: { a, b, distance_mm: mm, ...(expression ? { expression } : {}) }, ...(page.calibration?.check ? { check: page.calibration.check } : {}) };
    if (run([{ type: 'underlay.calibrate', payload: { page: page.id, calibration: cal } }], `Set the scale of ${page.name}`)) {
      const s = solve({ ...page, calibration: cal });
      // round 8: two clicks a little off the dimension line gave 1:51.5 on a 1:50 drawing – walls traced on it came out
      // 3 % too big and nothing said so until later. A measured scale near a usual one is pointed out at once.
      const m = s.measuredScale, usual = m !== undefined ? USUAL_SCALES.reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) ? b : a)) : undefined;
      const off = m !== undefined && usual !== undefined ? Math.abs(m - usual) / usual * 100 : 0;
      const hint = usual !== undefined && off >= 0.5 && off <= 8 && page.declaredScale === undefined
        ? ` ${n1(off)} % off 1:${usual}: if the drawing says 1:${usual}, pick the two points again before tracing.`
        : '';
      report(`Scale set: ${m !== undefined ? `1:${n1(m)}` : `${n1(s.mmPerPx, 3)} mm/px`}.${hint} The page is locked; unlock it in Properties to change it.`);
      setDraft(d => ({ ...d, a: undefined, b: undefined }));
    }
  };
  const onDistance = (mm: number, expression: string) => {
    if (!page) return;
    const a = draft.a ?? page.calibration?.pair?.a, b = draft.b ?? page.calibration?.pair?.b;
    if (!a || !b) { setErr({ text: 'Place points A and B first: Set scale (S), then click the two ends of a known dimension or use the arrow keys and Enter.' }); return; }
    saveScale(a, b, mm, expression);
  };
  const onPoint = useStableFn((p: Pt) => {
    if (!page || !pickKey) return;
    setErr(null);
    if (pickKey === 'a') { setDraft(d => ({ ...d, a: p, b: undefined })); setStep(1); return; }
    if (pickKey === 'b') { setDraft(d => ({ ...d, b: p })); setTool('select'); setStep(0); focusField('distance'); return; }
    if (pickKey === 'c') { setDraft(d => ({ ...d, c: p, d: undefined })); setStep(1); return; }
    if (pickKey === 'd') { setDraft(d => ({ ...d, d: p })); setTool('select'); setStep(0); focusField('checkDistance'); return; }
    if (pickKey === 'crop' && step === 0) { setDraft(d => ({ ...d, crop: p })); setStep(1); return; }
    if (pickKey === 'crop' && draft.crop) {
      const a = draft.crop;
      if (run([{ type: 'underlay.setCrop', payload: { page: page.id, crop: [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.abs(p[0] - a[0]) || 1, Math.abs(p[1] - a[1]) || 1] } }], 'Crop the underlay')) report('Underlay cropped.');
      setDraft(d => ({ ...d, crop: undefined })); setTool('select'); setStep(0); return;
    }
    if (pickKey === 'align' && step === 0) { setDraft(d => ({ ...d, align: p })); setStep(1); return; }
    if (pickKey === 'align' && draft.align) {
      const a = draft.align;
      if (run([{ type: 'underlay.setRotation', payload: { page: page.id, align: { a, b: p } } }], 'Rotate the underlay')) report('The line is now horizontal.');
      setDraft(d => ({ ...d, align: undefined })); setTool('select'); setStep(0);
    }
  });
  const onCancel = useStableFn(() => { setTool('select'); setStep(0); setCross(null); });
  const onCross = useStableFn((p: Pt | null) => setCross(p));
  const onZoom = useStableFn((z: number) => setZoom(z));
  const onError = useStableFn((m: string) => setErr({ text: 'This page could not be shown. Your project is safe.', details: m }));
  useEffect(() => frame?.onReveal?.(urns => { const s = fromSel(urns); if (s) setSel(s); }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectPage = (pid: string) => { setSel(pid); props.select([urnOf(pid)]); };
  const extractVectors = async () => {
    if (!source || !page || page.source.kind !== 'pdf') return;
    setVecBusy(true); setErr(null);
    try {
      const v = await tileClient().vectors(source);
      const c = cleanSegments(v.segments, 1);
      if (run([{ type: 'underlay.setVectors', payload: { page: page.id, vectors: { data: encodeSegments(c.segments), count: c.segments.length / 4, truncated: c.truncated || v.truncated, minLength_pt: 1 } } }], 'Lines from the PDF')) {
        setShowVec(true); report(`${c.segments.length / 4} lines read from the PDF – walls on the floor plan snap to them.`);
      }
    } catch (e) { setErr({ text: 'The lines of this PDF page could not be read. The page itself is unchanged.', details: e }); } finally { setVecBusy(false); }
  };
  const consumer = useMemo(() => Object.values(project?.components ?? {}).find(c => c.component.type.id === 'myhouse.floorplan' && c.component.connectors.some(k => String(k.source.component).split('/').pop() === id)), [project, id]);

  // ───────── canvas data ─────────
  const shownA = draft.a ?? page?.calibration?.pair?.a, shownB = draft.b ?? (draft.a ? undefined : page?.calibration?.pair?.b);
  const shownC = draft.c ?? page?.calibration?.check?.a, shownD = draft.d ?? (draft.c ? undefined : page?.calibration?.check?.b);
  const marks = useMemo<Mark[]>(() => [
    ...(shownA ? [{ id: 'A', at: shownA, label: 'A', tone: 'a' as const }] : []), ...(shownB ? [{ id: 'B', at: shownB, label: 'B', tone: 'a' as const }] : []),
    ...(shownC ? [{ id: 'C', at: shownC, label: 'C', tone: 'check' as const }] : []), ...(shownD ? [{ id: 'D', at: shownD, label: 'D', tone: 'check' as const }] : []),
    ...(draft.align ? [{ id: 'R', at: draft.align, label: 'R', tone: 'align' as const }] : []), ...(draft.crop ? [{ id: 'K', at: draft.crop, label: 'K', tone: 'crop' as const }] : []),
  ], [shownA?.join(), shownB?.join(), shownC?.join(), shownD?.join(), draft.align?.join(), draft.crop?.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const segs = useMemo<Seg[]>(() => [
    ...(shownA && shownB ? [{ a: shownA, b: shownB, tone: 'a' as const, label: !draft.a && page?.calibration?.pair ? `${n1(page.calibration.pair.distance_mm, 0)} mm` : undefined }] : []),
    ...(shownC && shownD ? [{ a: shownC, b: shownD, tone: 'check' as const }] : []),
    ...(page?.align ? [{ a: page.align.a, b: page.align.b, tone: 'align' as const }] : []),
    ...(showVec && page?.vectors ? vecSegs(page.vectors.data) : []),
  ], [shownA?.join(), shownB?.join(), shownC?.join(), shownD?.join(), page?.align, page?.vectors, page?.calibration, showVec, draft.a]); // eslint-disable-line react-hooks/exhaustive-deps
  const crossFrom = pickKey === 'b' ? draft.a : pickKey === 'd' ? draft.c : (pickKey === 'crop' && step === 1) ? draft.crop : (pickKey === 'align' && step === 1) ? draft.align : undefined;

  // ───────── chrome ─────────
  const sv = page ? solve(page) : null;
  const summary = !page ? 'Scaled underlay without a page yet.'
    : `Underlay page “${page.name}”, ${page.source.kind === 'pdf' ? `PDF page ${page.source.page}${paperOf(page.source.size) ? `, ${paperOf(page.source.size)}` : ''}` : 'image'}: ${sv?.calibrated ? `scale ${scaleText(page)}` : 'not calibrated yet'}${page.rotationDeg ? `, rotated ${n1(page.rotationDeg, 2)}°` : ''}, opacity ${Math.round((page.opacity ?? 0.4) * 100)} %.${shownA ? ` Point A at ${n1(shownA[0])}, ${n1(shownA[1])} ${unitOf(page)}.` : ''}${shownB ? ` Point B at ${n1(shownB[0])}, ${n1(shownB[1])} ${unitOf(page)}.` : ''}`;
  const hintKey = pickKey === 'crop' && step === 1 ? 'crop2' : pickKey === 'align' && step === 1 ? 'align2' : pickKey;
  const hint = !page ? 'Add a page from a connected PDF or image to start.'
    : hintKey ? `${PICK_HINT[hintKey]}${cross ? ` Crosshair at ${n1(cross[0])}, ${n1(cross[1])} ${unitOf(page)}.` : KEYS_HINT}`
      : draft.a && draft.b ? 'Type the real distance between A and B in Properties and press Enter.'
        : sv?.calibrated ? `Scale ${scaleText(page)}. Drag to pan, wheel to zoom. Press S to set the scale again.` : 'Not calibrated yet. Press S (Set scale) and place two points on a known dimension.';
  const why = ro ? READ_ONLY : !page ? 'Add a page first.' : locked ? LOCKED : undefined;
  const dis = (reason?: string): Pick<ChromeCommand, 'disabled'> => (reason ? { disabled: { reason } } : {});
  const toolCmd = (t: Exclude<Tool, 'select'>, icon: string, key: Pick<ChromeCommand, 'action' | 'shortcut'>, extra?: string): ChromeCommand =>
    ({ id: `underlay.${t}`, label: TOOL_LABEL[t], icon, kind: 'tool', ...key, active: tool === t, run: () => startTool(t), ...dis(why ?? extra) });
  const pdfWhy = !page ? 'Add a page first.' : page.source.kind !== 'pdf' ? 'Only PDF pages have lines to read – this page is an image.' : !source ? 'The page is still loading.' : ro ? READ_ONLY : vecBusy ? 'Reading the lines…' : undefined;
  const removeWhy = ro ? READ_ONLY : !page ? 'Add a page first.' : virtual ? 'This page is only shown from the connected file – it is not part of the underlay yet.' : undefined;
  const lockCmd: ChromeCommand = locked
    ? { id: 'underlay.unlock', label: 'Unlock page', icon: ICON.unlock, run: () => { if (run([{ type: 'underlay.setLocked', payload: { page: page!.id, locked: false } }])) report('Page unlocked.'); }, ...dis(ro ? READ_ONLY : undefined) }
    : { id: 'underlay.lock', label: 'Lock page', icon: ICON.lock, run: () => { if (run([{ type: 'underlay.setLocked', payload: { page: page!.id, locked: true } }])) report('Page locked.'); }, ...dis(ro ? READ_ONLY : !page ? 'Add a page first.' : virtual || !page.calibration ? 'Set the scale first – a page is locked once it is calibrated.' : undefined) };
  const chrome = (): EditorChrome => ({
    tabs: [
      { id: 'underlay', label: 'Underlay', commands: [
        { id: 'underlay.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: tool === 'select', run: () => startTool('select') },
        toolCmd('scale', ICON.scale, { shortcut: 'S' }),
        toolCmd('crop', ICON.crop, { shortcut: 'C' }),
        toolCmd('rotate', ICON.rotate, { action: 'tool.rotate' }),
        { id: 'underlay.addPage', label: 'Add page', icon: ICON.add, groupStart: true, run: () => { frame?.openPane?.('list'); }, ...dis(ro ? READ_ONLY : !offered.length ? 'Every page of the connected files is already in the underlay. Upload a PDF or an image in Documents to add more.' : undefined) },
        { id: 'underlay.trace', label: 'Trace walls', icon: ICON.trace, keywords: ['floor plan', 'walls'], run: () => { if (!consumer) return; void (async () => { if (!ro && page?.source.kind === 'pdf' && !page.vectors && source) await extractVectors(); props.openComponent?.(consumer.component.id, []); })(); }, ...dis(!consumer ? 'No floor plan uses this underlay yet – connect it to a floor plan in Dependencies.' : !sv?.calibrated ? 'Set the scale first (S), so the traced walls get their real lengths.' : !props.openComponent ? 'Open the floor plan from the project page.' : undefined) },
        { id: 'underlay.moreTools', label: 'More tools', icon: ICON.more, kind: 'menu', items: [
          { id: 'underlay.lines', label: 'Read lines from the PDF', icon: ICON.lines, run: () => void extractVectors(), ...dis(pdfWhy) },
          toolCmd('check', ICON.pair, {}, page && !page.calibration && !draft.a ? 'Set the scale first; the check pair verifies it.' : undefined),
          lockCmd,
          { id: 'underlay.removePage', label: 'Remove page', icon: ICON.trash, run: () => { if (run([{ type: 'underlay.removePage', payload: { page: page!.id } }])) report(`Page “${page!.name}” removed.`); }, ...dis(removeWhy) },
        ] },
      ] },
      { id: 'check', label: 'Check', commands: [{ id: 'underlay.checkCalibration', label: 'Check calibration', icon: ICON.check, keywords: ['remarks', 'scale'], run: () => frame?.openPane?.('check') }] },
    ],
    activeTab: tool !== 'select' ? 'underlay' : undefined,
    objectToolbar: null,
    viewBar: {
      items: [
        ...(pages.length > 1 ? [{ type: 'select' as const, id: 'page', label: 'Page', value: page?.id ?? '', options: pages.map(p => ({ value: p.id, label: p.name })), onChange: (v: string) => selectPage(v) }] : []),
        ...(page?.vectors ? [{ type: 'toggle' as const, id: 'vectors', label: 'Lines from the PDF', on: showVec, onChange: (v: boolean) => setShowVec(v) }] : []),
      ],
      ...(page ? { zoom: { percent: zoom, zoomIn: () => view.current?.zoomIn(), zoomOut: () => view.current?.zoomOut(), fit: () => view.current?.fit() } } : {}),
    },
    panes: {
      props: { subtitle: page ? `Page “${page.name}”` : 'No page yet', render: c => <PageProps {...{ page, virtual, locked, readOnly: ro || c.readOnly, mode: c.mode, draft, setDraft, err, run, report, onDistance, distance: distance(), pub, source, showVec, setShowVec, vecBusy, extractVectors, startTool }} /> },
      list: { subtitle: 'Pages of this underlay', render: c => <PagesList {...{ pages, selected: page?.id, onSelect: selectPage, offered, readOnly: ro || c.readOnly, blobUrl, report, onAdd: (payload: Record<string, unknown>) => { try { dispatch('underlay.addPage', payload as never); return null; } catch (e) { return humanError(e); } } }} /> },
    },
    status: { hint, tone: err ? 'danger' : undefined,
      facts: page ? [{ id: 'scale', text: scaleText(page) }, ...(sv?.calibrated ? [{ id: 'mmpx', text: `${n1(sv.mmPerPx, 3)} mm/${unitOf(page)}`, pro: true }] : []), ...(locked ? [{ id: 'locked', text: 'Locked' }] : []), ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : [])] : [] },
    canvasSummary: summary,
    more: page && !virtual ? [{ id: 'underlay.clearCrop', label: 'Remove crop', icon: ICON.crop, run: () => { if (run([{ type: 'underlay.setCrop', payload: { page: page.id, crop: null } }])) report('Crop removed.'); }, ...dis(why ?? (!page.crop ? 'The page is not cropped.' : undefined)) }] : [],
    elementLabel: urn => pages.find(p => p.id === String(urn).split('#')[1])?.name,
  });
  useEditorChrome(props, chrome);

  // ───────── canvas ─────────
  if (!page) return (
    <div className="ul-root" ref={root} data-canvas-focus="" tabIndex={-1} role="region" aria-label="Scaled underlay">
      <div className="ul-empty">
        <StateView kind="empty" title="No page yet" text={offered.length
          ? 'A connected file has pages for the underlay. Add one, then set its scale with two points on a known dimension.'
          : 'An underlay is a PDF page or an image set to scale – the floor plan draws over it. Upload a plan in a Documents part and use it as an underlay.'}
          primary={offered.length && !ro ? { label: 'Add page', onClick: () => frame?.openPane?.('list'), testId: 'ul-empty-add' } : undefined} />
      </div>
    </div>);
  return (
    <div className="ul-root" ref={root} data-raster={rasterState}>
      {source ? <UnderlayView ref={view} source={source} size={page.source.size} picking={!!pickKey} crossFrom={crossFrom} marks={marks} segs={segs} crop={page.crop as [number, number, number, number] | undefined}
        label={summary} onPoint={onPoint} onCross={onCross} onCancel={onCancel} onZoom={onZoom} onError={onError} />
        : <div className="ul-empty" data-canvas-focus="" tabIndex={-1} role="region" aria-label={summary}>
          {page.source.kind === 'image' && !page.source.size[0]
            ? <StateView kind="error" text="This image was added without its size, so it cannot be shown to scale." kept="Your project is safe." primary={!ro && !virtual ? { label: 'Remove page', onClick: () => run([{ type: 'underlay.removePage', payload: { page: page.id } }]) } : undefined} />
            : <StateView kind="loading" text={`Opening ${page.source.name ?? 'the file'}…`} />}
        </div>}
    </div>);
}

// ───────── panes ─────────

/** Text field that writes only what the user typed: follows the stored value until typing (no stale re-send after undo). */
function DraftInput({ label, stored, onSave, disabled, testId }: { label: string; stored: string; onSave(v: string): void; disabled?: boolean; testId?: string }) {
  const [text, setText] = useState(stored);
  const typed = useRef(false), [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { if (!typed.current) setText(stored); }, [stored]);
  const commit = () => { const v = text.trim(); const was = typed.current; typed.current = false; if (was && v && v !== stored) onSave(v); else setText(stored); redraw(); };
  return <Input label={label} value={text} disabled={disabled} data-testid={testId}
    onChange={e => { typed.current = true; setText(e.target.value); }} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { e.stopPropagation(); typed.current = false; setText(stored); } }} />;
}

/** A point typed as "x; y" (page units) – the non-pointer alternative of every pick. */
function PointInput({ label, p, unit, onSet, disabled }: { label: string; p?: Pt; unit: string; onSet(p: Pt): void; disabled?: boolean }) {
  const shown = p ? `${p[0]}; ${p[1]}` : '';
  const [txt, setTxt] = useState(shown);
  const [bad, setBad] = useState(false);
  useEffect(() => { setTxt(shown); setBad(false); }, [shown]);
  const commit = () => {
    if (txt.trim() === shown || !txt.trim()) return;
    const m = txt.replace(/,/g, '.').match(/^\s*(-?\d+(?:\.\d+)?)\s*[; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!m) { setBad(true); return; }
    setBad(false); onSet([Number(m[1]), Number(m[2])]);
  };
  return <Input label={`${label} (x; y in ${unit})`} value={txt} disabled={disabled} placeholder="120; 80" error={bad ? `Type two numbers separated by a semicolon, e.g. 120; 80.` : undefined}
    onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}

export interface PagePropsP {
  page?: UnderlayPage; virtual: boolean; locked: boolean; readOnly: boolean; mode: 'basic' | 'pro';
  draft: Draft; setDraft(f: (d: Draft) => Draft): void; err: { text: string; details?: unknown } | null;
  run(cmds: Cmd[], label?: string): boolean; report(t: string): void; onDistance(mm: number, expr: string): void; distance?: number;
  pub?: ScaledUnderlayOut['pages'][number]; source: unknown; showVec: boolean; setShowVec(v: boolean): void; vecBusy: boolean; extractVectors(): Promise<void>; startTool(t: Tool): void;
}

export function PageProps(p: PagePropsP) {
  const { page, virtual, locked, readOnly, draft } = p;
  if (!page) return <StateView kind="nothing-selected" compact text="No page yet. Add a page from the List pane." />;
  const sv = solve(page);
  const unit = unitOf(page), pdf = page.source.kind === 'pdf';
  const edit = readOnly || locked;
  const cal = page.calibration;
  const shownA = draft.a ?? cal?.pair?.a, shownB = draft.b ?? (draft.a ? undefined : cal?.pair?.b);
  const pending = !!(draft.a && draft.b);
  const checkPending = !!(draft.c && draft.d) && !!cal;   // the C→D field moves to the main tier until it is typed (keyboard path)
  const setNum = (type: string, payload: Record<string, unknown>, msg: string) => { if (p.run([{ type, payload: { page: page.id, ...payload } }])) p.report(msg); };
  return <div className="ul-props">
    {p.err && <StateView kind="error" compact text={p.err.text} kept={false} details={p.err.details !== undefined ? detailsText(p.err.details) : undefined} />}
    {locked && <p className="ds-hint ul-note">This page is locked after calibration. <Button size="sm" variant="ghost" disabled={readOnly} onClick={() => setNum('underlay.setLocked', { locked: false }, 'Page unlocked.')}>Unlock</Button></p>}
    <PropsSection tier="main">
      <DraftInput label="Page name" stored={page.name} disabled={readOnly} testId="ul-name" onSave={v => setNum('underlay.renamePage', { name: v }, `Page renamed to “${v}”.`)} />
      {checkPending ? <NumberField label="Real distance C→D" value={null} unit="mm" locale="en" min={1} readOnly={edit} emptyText="type it, e.g. 7000 or 7 m" {...{ [FOCUS_ATTR]: 'checkDistance', 'data-testid': 'ul-check-distance' }}
        hint="Check points C and D are placed – type the real distance between them and press Enter."
        onCommit={(mm, info) => setNum('underlay.setCheck', { check: { a: draft.c!, b: draft.d!, distance_mm: mm, expression: info.expression } }, 'Check pair saved.')} />
      : <NumberField label="Real distance A→B" value={pending ? null : p.distance ?? null} unit="mm" locale="en" min={1} readOnly={edit} emptyText={pending ? 'type it, e.g. 9450 or 9.45 m' : undefined}
        hint={pending ? 'Points A and B are placed – type the real distance and press Enter.' : shownA && shownB ? undefined : 'Set scale (S) first: place A and B on a known dimension.'}
        onCommit={(mm, info) => p.onDistance(mm, info.expression)} {...{ [FOCUS_ATTR]: 'distance', 'data-testid': 'ul-distance' }} />}
      {pdf && <NumberField label="Scale stated on the drawing (1:n)" kind="number" value={page.declaredScale ?? null} min={1} max={100000} readOnly={readOnly} unit="" emptyText="e.g. 100"
        onCommit={v => {
          // a PDF page has a known paper size: with no measured calibration the stated scale calibrates it (acceptance-5 A)
          if (!edit && (!cal || cal.mode === 'declared')) {
            if (p.run([{ type: 'underlay.setDeclaredScale', payload: { page: page.id, scale: v } }, { type: 'underlay.calibrate', payload: { page: page.id, calibration: { mode: 'declared', scale: v } } }], `Scale 1:${v} from the drawing`))
              p.report(`Scale set from the drawing: 1:${v}. Check it with two points on a known dimension if the PDF may have been resized.`);
          } else setNum('underlay.setDeclaredScale', { scale: v }, `Stated scale 1:${v}.`);
        }} />}
      <NumberField label="Rotation" kind="number" unit="°" value={page.rotationDeg ?? 0} min={-360} max={360} step={1} readOnly={edit}
        onCommit={v => setNum('underlay.setRotation', { deg: v }, `Underlay rotated to ${v}°.`)} />
      <NumberField label="Opacity" kind="number" unit="%" value={Math.round((page.opacity ?? 0.4) * 100)} min={0} max={100} step={5} readOnly={readOnly}
        onCommit={v => setNum('underlay.setOpacity', { opacity: v / 100 }, `Opacity ${v} %.`)} {...{ 'data-testid': 'ul-opacity' }} />
      {!virtual && cal && <Checkbox label="Locked (protects the calibration)" checked={!!page.locked} disabled={readOnly}
        onChange={v => setNum('underlay.setLocked', { locked: v }, v ? 'Page locked.' : 'Page unlocked.')} />}
    </PropsSection>
    <div className="ul-result" role="status" data-testid="ul-result">
      <b>{sv.calibrated ? `Scale ${scaleText(page)}` : 'Not calibrated'}</b>
      {!sv.calibrated && <span className="ds-hint">{pdf ? `Shown at 1:${page.declaredScale ?? 100} until the scale is set.` : 'Shown at 1 mm per pixel until the scale is set.'}</span>}
      {sv.deviationPct !== undefined && <span className={Math.abs(sv.deviationPct) > 0.5 ? 'ul-warn' : 'ul-ok'}>{Math.abs(sv.deviationPct) > 0.5 ? `Differs from the stated 1:${sv.declared} by ${n1(Math.abs(sv.deviationPct), 2)} %` : `Agrees with the stated 1:${sv.declared}`}</span>}
      {sv.residual_mm !== undefined && <span className={sv.residualPct! > 0.05 ? 'ul-warn' : 'ul-ok'}>Check pair off by {n1(sv.residual_mm)} mm ({n1(sv.residualPct!, 3)} %)</span>}
    </div>
    <PropsSection tier="more" kind="underlay-page" marked={!!cal?.check || !!page.crop || cal?.mode === 'declared' || cal?.mode === 'scale-bar'}>
      <Select label="Method" value={cal?.mode ?? 'two-point'} disabled={edit}
        options={[{ value: 'two-point', label: 'Two points on a dimension' }, { value: 'scale-bar', label: 'Scale bar on the drawing' }, ...(pdf ? [{ value: 'declared', label: 'Stated scale only' }] : [])]}
        onChange={v => {
          if (v === 'declared') { if (page.declaredScale) setNum('underlay.calibrate', { calibration: { mode: 'declared', scale: page.declaredScale } }, `Scale set from the drawing: 1:${page.declaredScale}.`); else p.startTool('select'); return; }
          if (cal?.pair) setNum('underlay.calibrate', { calibration: { ...cal, mode: v } }, v === 'scale-bar' ? 'Calibrated on the scale bar.' : 'Calibrated with two points.');
        }} />
      {cal?.mode === 'declared' || (pdf && !page.declaredScale) ? <p className="ds-hint">Stated scale only: type the scale in “Scale stated on the drawing”, then choose this method.</p> : null}
      <PointInput label="Point A" p={shownA} unit={unit} disabled={edit} onSet={pt => p.setDraft(d => ({ ...d, a: pt, b: d.b ?? cal?.pair?.b }))} />
      <PointInput label="Point B" p={shownB} unit={unit} disabled={edit} onSet={pt => p.setDraft(d => ({ ...d, a: d.a ?? cal?.pair?.a, b: pt }))} />
      <PointInput label="Check point C" p={draft.c ?? cal?.check?.a} unit={unit} disabled={edit || !cal} onSet={pt => p.setDraft(d => ({ ...d, c: pt }))} />
      <PointInput label="Check point D" p={draft.d ?? cal?.check?.b} unit={unit} disabled={edit || !cal} onSet={pt => p.setDraft(d => ({ ...d, d: pt }))} />
      {!checkPending && <NumberField label="Real distance C→D" value={cal?.check?.distance_mm ?? null} unit="mm" locale="en" min={1} readOnly={edit || !cal}
        hint={cal ? 'A second known dimension that verifies the scale.' : 'Set the scale first.'}
        onCommit={(mm, info) => { const c = draft.c ?? cal?.check?.a, d = draft.d ?? cal?.check?.b; if (c && d) setNum('underlay.setCheck', { check: { a: c, b: d, distance_mm: mm, expression: info.expression } }, 'Check pair saved.'); }} />}
      {page.crop && <Button size="sm" disabled={edit} onClick={() => setNum('underlay.setCrop', { crop: null }, 'Crop removed.')}>Remove crop</Button>}
      {pdf && <div className="ul-vec">
        <span className="ds-label">Lines from the PDF</span>
        <span className="ds-hint">{page.vectors ? `${page.vectors.count} lines${page.vectors.truncated ? ' (capped)' : ''} – walls on the floor plan snap to them and can trace them.` : 'Read the lines of the drawing so walls on the floor plan snap to the architect’s lines.'}</span>
        <div className="ul-row">
          <Button size="sm" disabled={readOnly || p.vecBusy || !p.source} onClick={() => void p.extractVectors()}>{p.vecBusy ? 'Reading…' : page.vectors ? 'Read again' : 'Read lines'}</Button>
          {page.vectors && <Checkbox label="Show" checked={p.showVec} onChange={p.setShowVec} />}
          {page.vectors && <Button size="sm" variant="ghost" disabled={readOnly} onClick={() => setNum('underlay.setVectors', { vectors: null }, 'Lines removed.')}>Remove lines</Button>}
        </div>
      </div>}
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[
        ['Source', pdf ? `PDF page ${page.source.page}${page.source.name ? ` · ${page.source.name}` : ''}` : page.source.name ?? 'image'],
        ['Page size', `${paperOf(page.source.size) ?? ''} ${n1(page.source.size[0], 0)} × ${n1(page.source.size[1], 0)} ${unit}`.trim()],
        ['mm per ' + unit, n1(sv.mmPerPx, 4)],
        ...(pdf ? [['On paper A→B', shownA && shownB ? `${n1(Math.hypot(shownB[0] - shownA[0], shownB[1] - shownA[1]) * MM_PER_PT)} mm` : '–'] as [string, string]] : []),
        ['Provenance', (p.pub ?? payloadOf(page, page.id)).provenance.label.en],
        ...(p.pub?.rotationResidualDeg !== undefined ? [['Check line off axis', `${n1(p.pub.rotationResidualDeg, 2)}°`] as [string, string]] : []),
      ]} />
    </PropsSection>
  </div>;
}

function PagesList({ pages, selected, onSelect, offered, readOnly, blobUrl, onAdd, report }: {
  pages: UnderlayPage[]; selected?: string; onSelect(id: string): void; offered: Offer[]; readOnly: boolean; blobUrl(p: string): string;
  onAdd(payload: Record<string, unknown>): string | null; report(t: string): void;
}) {
  return <div className="ul-list">
    <ListRows label="Underlay pages" selected={selected ?? null} onSelect={onSelect}
      groups={[{ id: 'pages', label: 'Pages', rows: pages.map(p => ({ id: p.id, label: p.name, value: scaleText(p), testId: `ul-page-${p.id}` })) }]}
      empty={<StateView kind="empty" compact text="No pages yet." />} />
    {offered.length > 0 && !readOnly && <AddPage offered={offered} blobUrl={blobUrl} onAdd={onAdd} report={report} />}
    {!offered.length && <p className="ds-hint">To add more pages, upload a PDF or an image in a Documents part connected to this underlay.</p>}
  </div>;
}

function AddPage({ offered, onAdd, blobUrl, report }: { offered: Offer[]; onAdd(a: Record<string, unknown>): string | null; blobUrl(p: string): string; report(t: string): void }) {
  const [i, setI] = useState('0');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageNo, setPageNo] = useState('1');
  const [err, setErr] = useState<{ text: string; details?: unknown } | null>(null);
  const o = offered[Math.min(Number(i), offered.length - 1)];
  const add = async () => {
    if (!o) return;
    let size = o.size;
    const page = o.page || Math.max(1, Math.round(Number(pageNo)) || 1);
    if (!size[0]) {
      setBusy(true);
      try {
        const info = await tileClient().open({ key: o.blob, url: await waitBlobUrl(blobUrl, o.blob), kind: o.kind, page });
        if (o.kind === 'pdf' && page > info.pages) { setBusy(false); setErr({ text: `The PDF has ${info.pages} ${info.pages === 1 ? 'page' : 'pages'}. Choose a page between 1 and ${info.pages}.` }); return; }
        size = [Math.round(info.size[0] * 100) / 100, Math.round(info.size[1] * 100) / 100];
      } catch (e) { setBusy(false); setErr({ text: 'This file could not be opened. Check that it is a PDF or a JPEG / PNG image, then upload it again in Documents.', details: e }); return; }
      setBusy(false);
    }
    const label = name.trim() || (o.kind === 'pdf' ? `Page ${page}` : o.name);
    const bad = onAdd({ name: label, source: { kind: o.kind, blob: o.blob, page, size, name: o.name } });
    if (bad) { setErr({ text: bad }); return; }
    setErr(null); setName(''); report(`Page “${label}” added. Set its scale next (S).`);
  };
  return (
    <section className="ul-add" aria-label="Add page">
      <h3 className="ds-props__title">Add page</h3>
      <Select label="From file" value={i} onChange={setI} options={offered.map((x, k) => ({ value: String(k), label: x.kind === 'pdf' ? (x.page ? `${x.name} – page ${x.page}` : `${x.name} (PDF)`) : x.name }))} />
      {o?.kind === 'pdf' && !o.page && <Input label="PDF page number" inputMode="numeric" value={pageNo} onChange={e => setPageNo(e.target.value)} />}
      <Input label="Name" value={name} placeholder="e.g. Ground floor" onChange={e => setName(e.target.value)} data-testid="ul-add-name" />
      {err && <StateView kind="error" compact text={err.text} kept={false} details={err.details !== undefined ? detailsText(err.details) : undefined} />}
      <Button size="sm" variant="primary" loading={busy} disabled={busy} onClick={() => void add()} data-testid="ul-add">{busy ? 'Reading the file…' : 'Add page'}</Button>
    </section>);
}

/** blobUrl() may return '' while the store loads the bytes (BrowserBlobStore.url) – poll briefly until it resolves. */
export function useBlobUrl(blobUrl: (p: string) => string, path: string | undefined): string {
  const [url, setUrl] = useState(() => (path ? blobUrl(path) : ''));
  useEffect(() => {
    if (!path) { setUrl(''); return; }
    let n = 0, h: ReturnType<typeof setTimeout> | undefined;
    const tryIt = () => { const u = blobUrl(path); if (u) setUrl(u); else if (n++ < 100) h = setTimeout(tryIt, 200); };
    tryIt();
    return () => { if (h) clearTimeout(h); };
  }, [path, blobUrl]);
  return url;
}

export async function waitBlobUrl(blobUrl: (p: string) => string, path: string, ms = 20000): Promise<string> {
  for (let t = 0; t < ms; t += 200) { const u = blobUrl(path); if (u) return u; await new Promise(r => setTimeout(r, 200)); }
  throw new Error('file not available: ' + path);
}

/** At most 4000 segments drawn in the preview (the full layer is published). */
function vecSegs(data: string): Seg[] {
  const v = decodeSegments(data), out: Seg[] = [];
  for (let i = 0; i + 3 < v.length && out.length < 4000; i += 4) out.push({ a: [v[i], v[i + 1]], b: [v[i + 2], v[i + 3]], tone: 'check' });
  return out;
}
