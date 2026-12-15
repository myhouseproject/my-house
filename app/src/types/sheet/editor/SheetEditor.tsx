// Sheets for print (E28-F01-S01..S06; ux-v2 S4c – mockup Sheets.dc.html). The editor renders ONLY its canvas: the page
// strip (sheet thumbnails, left) and the true-scale sheet (the same primitives as the PDF) with the placed drawings as
// selectable, draggable boxes. Everything else is declared through useEditorChrome (./chrome.ts): ribbon tabs Sheet /
// Check, Export ▾, the on-object toolbar of a placed drawing, zoom, the Properties pane (./PropsPane.tsx), status hint
// and canvas summary. Results of the user's actions go to the status bar (frame.report); "this sheet changed together
// with its drawings" is a decision (Notifications + part banner) through the host's `decide`.
//
// Wiring (architect finding N2): every drawing and schedule of the project is listed (./drawings.ts) – connected or
// not. Placing one that is not connected connects it in the same changeset (props.transact), so a new "Sheets for print"
// part needs no Dependencies / Inputs dialog: "Place all drawings" lays out the plans, sections and elevations at
// standard scales (1:100 for a permit set, a larger sheet before a smaller scale).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { EditorProps, Json } from '../../../sdk';
import { hostExtras, parseUrn, readPart, urnOf } from '../../../sdk';
import { frameOf, useEditorChrome } from '../../../sdk/frame';
import { Dialog, Button, PageStrip, StateView, useElementSize, type LengthUnit } from '../../../sdk/ui/kit';
import { revealInPane } from '../../../sdk/ui/reveal';
import { pageToSvg, templateOf, type Drawing } from '../../../sdk/drawing';
import type { Text } from '../../../sdk/i18n';
import type { Urn } from '../../../core/model';
import { summarizeSources } from '../compute';
import { nextId } from '../commands';
import { viewSize, viewportFrame } from '../layout';
import { arrangeViews, placeOn, placeTable, type ArrangeItem } from '../arrange';
import { SHEETS, SheetSetSchema, drawingsOn, sheetNo, watermarkOf, type SheetOutput, type SheetSetPart, type Stage, type ViewportPart } from '../model';
import { planSheets, sourcesOf } from '../pages';
import { renderSheet, type RenderCtx } from '../render';
import { download, fileName, pdfBytes, sha256Hex } from './export';
import { buildSheetChrome, viewActions, type FocusField } from './chrome';
import { connectAll, englishTitle, placedMap, projectDrawings, seenOf, type EditorCommand, type ProjectDrawing } from './drawings';
import { FOCUS_ATTR, SheetProps, propsSubtitle } from './PropsPane';
import { ViewDrag, type DragGhost } from './drag';
import './sheet.css';
import '../commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them

const today = () => new Date().toISOString().slice(0, 10);
/** px per paper mm at 100 % (true size on a 96 dpi screen). */
const PX_MM = 96 / 25.4;
const READ_ONLY_TEXT = 'This is a past version – it cannot be changed.';
type HostDecide = (d: { id: string; title: Text; body: Text; actions: { label: Text; run(): void; primary?: boolean }[] } | { id: string; dismiss: true }) => void;

/** Render counter of the sheet canvas (tests read it through globalThis.__mhCount). */
const counter = () => (globalThis as { __mhCount?: Record<string, number> }).__mhCount;
function useStableFn<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const r = useRef(fn); r.current = fn;
  return useCallback((...a: A) => r.current(...a), []);
}

interface Box { id: string; x: number; y: number; w: number; h: number; label: string; scale: number }
interface StageProps {
  svg: string; pageW: number; pageH: number; k: number;
  boxes: Box[]; sel: string | null; ghost: { id: string; x: number; y: number } | null; readOnly: boolean;
  onDown(e: ReactPointerEvent, id: string): void; onMove(e: ReactPointerEvent): void; onUp(): void; onCancel(): void;
  onSelect(id: string | null): void; onBoxKey(e: ReactKeyboardEvent, id: string): void;
}
/** The sheet itself: re-renders only when its own props change (svg, boxes, selection, drag, zoom) – never for a pane,
 *  tab, mode or status change. */
const SheetStage = memo(function SheetStage(p: StageProps) {
  const c = counter(); if (c) c.shCanvas = (c.shCanvas ?? 0) + 1;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="sh2-stage" style={{ width: Math.round(p.pageW * p.k), height: Math.round(p.pageH * p.k) } as CSSProperties}
      onPointerMove={p.onMove} onPointerUp={p.onUp} onClick={e => { if (e.target === e.currentTarget || (e.target as Element).closest('.sh2-svg')) p.onSelect(null); }}>
      <div className="sh2-svg" aria-hidden="true" dangerouslySetInnerHTML={{ __html: p.svg }} />
      {p.boxes.map(b => {
        const g = p.ghost?.id === b.id ? p.ghost : null, x = (g?.x ?? b.x) - b.w / 2, y = (g?.y ?? b.y) - b.h / 2;
        return <button key={b.id} type="button" className={'sh2-vp' + (p.sel === b.id ? ' is-on' : '')} data-vp={b.id} data-scale={b.scale}
          style={{ left: pct(x, p.pageW), top: pct(y, p.pageH), width: pct(b.w, p.pageW), height: pct(b.h, p.pageH) }}
          aria-pressed={p.sel === b.id} aria-label={`${b.label}, 1:${b.scale}`}
          onPointerDown={e => p.onDown(e, b.id)} onPointerCancel={p.onCancel} onLostPointerCapture={p.onCancel} onClick={e => { e.stopPropagation(); p.onSelect(b.id); }} onKeyDown={e => p.onBoxKey(e, b.id)} />;
      })}
    </div>
  );
});

export default function SheetEditor(props: EditorProps) {
  const { component, inputs, outputs, dispatch, project } = props;
  const contentLocale = props.locale;
  const frame = frameOf(props);
  const host = hostExtras(props) as ReturnType<typeof hostExtras> & { decide?: HostDecide };
  const readOnly = !!frame?.readOnly;
  const mode = frame?.mode ?? 'basic';
  const prefUnit = frame?.prefs?.units ?? 'mm';
  const units: LengthUnit = prefUnit === 'm' ? 'cm' : prefUnit;
  const ws = component.component.workspace, compId = component.component.id;
  const part = useMemo(() => SheetSetSchema.parse(readPart<SheetSetPart>(component.parts, SHEETS) ?? {}), [component.parts]);
  const out = outputs.pdf as SheetOutput | undefined;
  const src = useMemo(() => sourcesOf(inputs), [inputs]);
  const planned = useMemo(() => planSheets(part, src, contentLocale), [part, src, contentLocale]);
  const tpl = templateOf(part.template);
  const placed = useMemo(() => placedMap(part.sheets), [part.sheets]);
  const drawings = useMemo(() => projectDrawings(project, component, inputs, placed, props.outputOf), [project, component, inputs, placed, props.outputOf]);
  const canWire = !!props.transact && !readOnly;
  const review = out?.review ?? [];
  const reviewSheets = useMemo(() => [...new Set(review.flatMap(r => r.sheets))], [review]);
  const wsName = project?.workspace?.name ?? ws;
  const wsStage = project?.workspace?.stage;
  const projectStage: Stage = wsStage === 'concept' || wsStage === 'construction' ? wsStage : wsStage === 'as_built' ? 'survey' : 'permit';
  const shownStage: Stage = part.stage ?? projectStage;
  const issued = part.revisions[part.revisions.length - 1];
  const nextRev = part.revisions.length < 26 ? String.fromCharCode(65 + part.revisions.length) : `R${part.revisions.length + 1}`;
  const wm = watermarkOf(part, out?.preflight ?? []);
  const sourceName = useStableFn((connector: string) => drawings.find(d => d.connector === connector)?.name ?? (() => {
    const k = component.component.connectors.find(x => x.id === connector);
    const id = String(k?.source.component ?? connector).split('/').pop()!;
    return project?.components?.[id]?.component.name ?? id;
  })());

  // ───────── which sheet is on screen, which view is selected (host selection: ws/comp#A01.V01, honours ?sel=) ─────────
  const selParsed = useMemo(() => {
    for (const u of props.selection) {
      const q = parseUrn(u);
      if (q.component && q.component !== compId) continue;
      const [sh, vp] = q.element.split('.');
      if (sh) return { sheet: sh, vp: vp ?? null };
    }
    return null;
  }, [props.selection, compId]);
  const [curId, setCurId] = useState<string | null>(() => selParsed?.sheet ?? (frame?.restored as { sheet?: string } | undefined)?.sheet ?? null);
  useEffect(() => { if (selParsed?.sheet && selParsed.sheet !== curId) setCurId(selParsed.sheet); }, [selParsed?.sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  const idx = Math.max(0, planned.findIndex(q => q.id === curId));
  const p = planned[idx];
  const sheet = p?.kind === 'views' && !p.tableCont ? part.sheets.find(s => s.id === p.id) : undefined;
  const selId = sheet && selParsed?.sheet === sheet.id ? selParsed.vp : null;
  const vp = sheet?.viewports.find(v => v.id === selId);
  const vpDrawing = vp ? src.views.get(vp.connector) : undefined;
  const select = useStableFn((sheetId: string, vpId: string | null) => props.select(vpId ? [urnOf(ws, compId, `${sheetId}.${vpId}`)] : []));
  const goTo = useStableFn((id: string) => { setCurId(id); if (selParsed) props.select([]); });
  useEffect(() => frame?.registerLifecycle?.({ onDeactivate: () => ({ sheet: planned[idx]?.id ?? null }) as Json }), [frame, planned, idx]);

  // ───────── preview ─────────
  const ctxFor = (revision: string, provisional: boolean): RenderCtx => ({ locale: contentLocale, project: wsName, projectStage, revision, date: today(), provisional, assumed: provisional && wm.assumed, stamp: `${component.component.name} · ${contentLocale === 'pl' ? 'rew.' : 'rev.'} ${revision} · ${today()}` });
  const draftLabel = contentLocale === 'pl' ? 'robocza' : 'draft';
  const previewCtx = useMemo(() => ctxFor(issued ? issued.id : draftLabel, wm.stamp), [issued, contentLocale, wsName, wm.stamp, wm.assumed, projectStage, component.component.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = useMemo(() => (p ? renderSheet(p, idx, planned.length, part, src, previewCtx) : null), [p, idx, planned.length, part, src, previewCtx]);
  const svg = useMemo(() => (page ? pageToSvg(page, { idPrefix: `pv${idx}` }) : ''), [page, idx]);

  // ───────── zoom (100 % = true paper size) ─────────
  const [wrapRef, wrapSize] = useElementSize<HTMLDivElement>();
  const [zoomK, setZoomK] = useState<number | null>(null);
  const fitK = page && wrapSize.width > 0 ? Math.max(0.2, Math.min((wrapSize.width - 32) / page.w, (wrapSize.height - 32) / page.h)) : 2;
  const k = zoomK ?? fitK;
  const zoomPercent = Math.round((k / PX_MM) * 100);
  const zoomBy = (f: number) => setZoomK(Math.min(PX_MM * 8, Math.max(PX_MM * 0.1, k * f)));

  // ───────── messages ─────────
  const [busy, setBusy] = useState<string | null>(null);
  const report = useStableFn((t: string, undo?: boolean) => { if (frame?.report) frame.report(t, { undo: !!undo }); else frame?.notify(t, 'success'); });
  const warn = useStableFn((t: string) => frame?.notify(t, 'warning'));
  const run = useStableFn((label: string, cmds: EditorCommand[], done?: () => void) => {
    if (readOnly) { warn(READ_ONLY_TEXT); return false; }
    if (!cmds.length) return false;
    const needsTransact = cmds.length > 1 || cmds[0].type.startsWith('core.');
    if (needsTransact) {
      if (!props.transact) { warn('This drawing is not connected to the sheets yet. Connect it in Dependencies first.'); return false; }
      if (!props.transact(label, cmds)) return false;
    } else dispatch(cmds[0].type, cmds[0].payload, { label });
    done?.();
    return true;
  });

  // ───────── placing drawings ─────────
  /** Place one drawing (connecting it first when needed): the free slot on the sheet on screen at the set's standard
   *  scale, else a new sheet of its own (a larger paper size before a smaller scale). */
  const place = useStableFn((d: ProjectDrawing) => {
    const { commands, ids } = connectAll([d], component);
    const connector = ids.get(d.key)!;
    // the "To review" baseline only for a source that has none yet: placing it again never clears another sheet's state
    // (an elevation added to its section part in the same step has no payload yet: no baseline, never flagged)
    const seen = (d.connector && part.seen[d.connector]) || d.prepare ? undefined : seenOf(d.payload);
    const target = sheet ?? [...part.sheets].reverse()[0];
    if (d.kind === 'table') {
      const rows = (d.payload as { rows?: unknown[] } | undefined)?.rows?.length ?? 6, h = 14 + rows * 5, w = 170;
      // OUT-SHEET-013: the sheet on screen takes the schedule whenever a column is free (long tables continue on
      // "table (cont.)" pages), grows to a larger paper next, and only then does the schedule get a sheet of its own
      const pl = placeTable(part, target, w, h, { canGrow: !!sheet && !!props.transact });
      const sheetId = pl.sheet ?? pl.newSheet!;
      const grow: EditorCommand[] = pl.resize ? [{ type: 'sheet.updateSheet', payload: { id: sheetId, size: pl.resize === part.size ? null : pl.resize } }] : [];
      const cmds: EditorCommand[] = [...commands, ...(pl.newSheet ? [{ type: 'sheet.addSheet', payload: { title: d.name } }] : []), ...grow, { type: 'sheet.placeTable', payload: { sheet: sheetId, connector, x: pl.x, y: pl.y, w: pl.w } }];
      if (seen) cmds.push({ type: 'sheet.markReviewed', payload: { seen: { [connector]: seen } } });
      if (run(`Add ${d.name}`, cmds)) { setCurId(sheetId); report(pl.newSheet ? `${d.name} placed on a new sheet ${sheetNo(sheetId)}.` : `${d.name} placed on sheet ${sheetNo(sheetId)}${pl.resize ? ` (now ${pl.resize})` : ''}.`, true); }
      return;
    }
    const dr = d.payload as Drawing | undefined;
    const title = d.name;
    const pl = placeOn(part, target, dr, d.scale ?? tpl.scale, { canGrow: !!sheet && !!props.transact });
    const payload = pl.sheet
      ? { sheet: pl.sheet, connector, x: pl.x, y: pl.y, w: pl.w, h: pl.h, scale: pl.scale, title, ...(seen ? { seen: { [connector]: seen } } : {}) }
      : { newSheet: true, sheetTitle: title, ...(pl.size ? { sheetSize: pl.size } : {}), connector, x: pl.x, y: pl.y, w: pl.w, h: pl.h, scale: pl.scale, title, ...(seen ? { seen: { [connector]: seen } } : {}) };
    const where = pl.sheet ?? pl.newSheet!;
    const grow: EditorCommand[] = pl.sheet && pl.resize ? [{ type: 'sheet.updateSheet', payload: { id: pl.sheet, size: pl.resize === part.size ? null : pl.resize } }] : [];
    if (run(`Add ${title}`, [...(d.prepare ?? []), ...commands, ...grow, { type: 'sheet.placeView', payload: payload as Json }])) {
      setCurId(where);
      report(pl.sheet ? `${title} placed on sheet ${sheetNo(where)} at 1:${pl.scale}${pl.resize ? ` (now ${pl.resize})` : ''}.` : `${title} placed on a new sheet ${sheetNo(where)} at 1:${pl.scale}${pl.size ? ` (${pl.size})` : ''}.`, true);
    }
  });
  const placeByCmd = useStableFn((cmd: string) => { const d = drawings.find(x => x.cmd === cmd); if (d) place(d); });

  /** "Place all drawings" / "Arrange": every placed drawing plus the project's plans, sections and elevations that are
   *  not on a sheet yet – one per sheet or packed in a grid, connected and laid out in ONE changeset. */
  const arrange = useStableFn((m: 'perSheet' | 'grid') => {
    const views = drawings.filter(d => d.kind === 'view');
    const seenC = new Set<string>(), items: ArrangeItem[] = [], fresh: ProjectDrawing[] = [];
    for (const sh of part.sheets) for (const v of sh.viewports) if (!seenC.has(v.connector)) { seenC.add(v.connector); items.push({ connector: v.connector, scale: v.scale, ...(v.title ? { title: v.title } : {}), keep: { hidden: v.hidden } }); }
    // drawings placed before the "To review" baseline existed get one now (never overwrite an existing one)
    const missing: Record<string, string> = {};
    for (const c of seenC) if (!part.seen[c]) { const s = seenOf(inputs.view?.find(x => x.connectorId === c)?.payload); if (s) missing[c] = s; }
    for (const d of views) if ((d.connector ? !seenC.has(d.connector) : true) && (d.primary || d.connector)) fresh.push(d);
    const { commands, ids } = connectAll(fresh, component);
    const pay = new Map<string, Drawing>(src.views);
    const seen: Record<string, string> = { ...missing };
    for (const d of fresh) {
      const c = ids.get(d.key)!;
      seenC.add(c);
      items.push({ connector: c, title: d.name, ...(d.scale ? { preferred: d.scale } : {}) });
      if (d.payload) { pay.set(c, d.payload as Drawing); const s = seenOf(d.payload); if (s) seen[c] = s; }
    }
    if (!items.length) { warn('There are no drawings to arrange yet. Draw a floor plan or add sections and elevations first.'); return; }
    const plan = arrangeViews(part, items, pay, m, tpl.scale);
    const used = plan.sheets.filter(x => x.viewports.length).length;
    const label = m === 'perSheet' ? 'Arrange one per sheet' : 'Arrange in a grid';
    if (run(label, [...commands, { type: 'sheet.arrange', payload: { ...plan, ...(Object.keys(seen).length ? { seen } : {}) } as unknown as Json }])) {
      if (plan.sheets[0]) setCurId(plan.sheets[0].id);
      report(`Arranged ${items.length} drawing${items.length === 1 ? '' : 's'} on ${used} sheet${used === 1 ? '' : 's'}.`, true);
    }
  });

  const newSheet = useStableFn(() => {
    const id = nextId('A', part.sheets.map(s => s.id));
    if (run('New sheet', [{ type: 'sheet.addSheet', payload: {} }])) { setCurId(id); report(`Sheet ${sheetNo(id)} added.`, true); }
  });
  const reviewed = useStableFn(() => {
    if (!review.length) return;
    const seen = Object.fromEntries(review.map(r => [r.connector, r.digest]));
    if (run('Mark the sheets as reviewed', [{ type: 'sheet.markReviewed', payload: { seen } }])) report(`${reviewSheets.map(sheetNo).join(', ')} marked as reviewed.`, true);
  });
  const moveSheet = useStableFn((dir: -1 | 1) => {
    if (!sheet) return;
    const at = part.sheets.findIndex(s => s.id === sheet.id), to = at + dir;
    if (to < 0 || to >= part.sheets.length) return;
    run(`Move sheet ${sheetNo(sheet.id)}`, [{ type: 'sheet.moveSheet', payload: { id: sheet.id, to } }]);
  });
  const deleteSheet = useStableFn(() => {
    if (!sheet) return;
    if (run(`Delete sheet ${sheetNo(sheet.id)}`, [{ type: 'sheet.removeSheet', payload: { id: sheet.id } }])) { select(sheet.id, null); report(`Sheet ${sheetNo(sheet.id)} deleted.`, true); }
  });
  const removeView = useStableFn(() => {
    if (!sheet || !vp) return;
    if (run('Remove from sheet', [{ type: 'sheet.removeViewport', payload: { sheet: sheet.id, id: vp.id } }])) { select(sheet.id, null); report(`${vp.title ?? 'Drawing'} removed from sheet ${sheetNo(sheet.id)}.`, true); }
  });
  const resetView = useStableFn(() => { if (sheet && vp) run('Show all', [{ type: 'sheet.updateViewport', payload: { sheet: sheet.id, id: vp.id, patch: { crop: null, center: null } } }]); });
  /** Scale of the selected view, or of every view on the sheet (Properties "Scale"): its size follows the drawing. */
  const setSheetScale = useStableFn((scale: number) => {
    if (!sheet) return;
    const list = vp ? [vp] : sheet.viewports;
    const cmds = list.filter(v => v.scale !== scale).map(v => ({ type: 'sheet.updateViewport', payload: { sheet: sheet.id, id: v.id, patch: { scale, ...(v.crop ? {} : viewSize(src.views.get(v.connector), scale)) } } as Json }));
    if (!cmds.length) return;
    if (cmds.length === 1) { if (run(`Scale 1:${scale}`, cmds)) report(`Scale 1:${scale}.`, true); return; }
    if (props.transact ? run(`Scale 1:${scale}`, cmds) : (cmds.forEach(c => dispatch(c.type, c.payload, { label: `Scale 1:${scale}` })), true)) report(`Sheet ${sheetNo(sheet.id)} at 1:${scale}.`, true);
  });

  // ───────── export / issue ─────────
  const [preflight, setPreflight] = useState<null | { mode: 'export' | 'issue' }>(null);
  const [note, setNote] = useState('');
  async function doExport(m: 'export' | 'issue', provisional: boolean) {
    setPreflight(null);
    setBusy('Making the PDF…');
    try {
      const rev = m === 'issue' ? nextRev : issued ? `${issued.id}+` : draftLabel;
      const ctx = ctxFor(rev, provisional);
      // round 7: an empty sheet (no drawing, no table) went into the PDF as a blank page – it is left out and named
      const blank = (q: typeof planned[number]) => q.kind === 'views' && !!q.sheet && !q.tableCont && !q.sheet.viewports.length && !q.sheet.tables.length;
      const printed = planned.some(q => !blank(q)) ? planned.filter(q => !blank(q)) : planned;
      const skipped = planned.filter(q => !printed.includes(q)).map(q => sheetNo(q.sheet!.id));
      const pages = printed.map((q, i) => renderSheet(q, i, printed.length, part, src, ctx));
      const bytes = await pdfBytes(pages, { title: part.title, author: part.author || undefined, subject: part.room || undefined, creationDate: new Date().toISOString(), keywords: provisional ? 'provisional' : undefined });
      const name = fileName(part.project || wsName, part.title, rev);
      download(bytes, name);
      if (m === 'issue') {
        let pdf: { blob: string; pages: number; sha256?: string };
        if (host.stageFile) {
          const staged = await host.stageFile(new File([bytes as BlobPart], name, { type: 'application/pdf' }));
          pdf = { blob: staged.path, pages: pages.length, sha256: staged.sha256 };
        } else {
          const sha = await sha256Hex(bytes);
          pdf = { blob: `local/${name}`, pages: pages.length, ...(sha ? { sha256: sha } : {}) };
        }
        dispatch('sheet.issue', { note, provisional, sources: summarizeSources(inputs) as unknown as Json, pdf } as Json, { label: `Issue revision ${rev}` });
        setNote('');
        report(`Revision ${rev} issued: ${pages.length} sheet${pages.length === 1 ? '' : 's'} in ${name}.${skipped.length ? ` Left out the empty sheet${skipped.length === 1 ? '' : 's'} ${skipped.join(', ')}.` : ''}`, true);
      } else report(`PDF ready: ${pages.length} sheet${pages.length === 1 ? '' : 's'} in ${name}.${skipped.length ? ` Left out the empty sheet${skipped.length === 1 ? '' : 's'} ${skipped.join(', ')}.` : ''}`);
    } catch (e) {
      console.error('sheet export', e);   // technical details stay in the console (spec §8: no raw error on the surface)
      frame?.notify('The PDF could not be made. Your sheets are safe – try again.', 'danger');
    } finally { setBusy(null); }
  }
  const startExport = useStableFn((m: 'export' | 'issue') => {
    if (!planned.length) { warn('There are no sheets to print yet.'); return; }
    if (wm.required) setPreflight({ mode: m });
    else void doExport(m, wm.stamp);
  });

  // ───────── "To review" decision (Notifications + banner on this part) ─────────
  const reviewSig = review.map(r => `${r.connector}:${r.digest}`).join('|');
  const raised = useRef('');
  useEffect(() => {
    if (!host.decide) return;
    if (readOnly) { if (raised.current) { host.decide({ id: 'review', dismiss: true }); raised.current = ''; } return; }
    if (!reviewSig) { if (raised.current) { host.decide({ id: 'review', dismiss: true }); raised.current = ''; } return; }
    if (raised.current === reviewSig) return;
    raised.current = reviewSig;
    const names = [...new Set(review.map(r => sourceName(r.connector)))];
    const nos = reviewSheets.map(sheetNo).join(', ');
    host.decide({
      id: 'review',
      title: `${reviewSheets.length === 1 ? 'This sheet' : 'These sheets'} changed together with ${names.join(', ')}.`,
      body: `${nos} show${reviewSheets.length === 1 ? 's' : ''} a drawing that changed after it was placed. Check the labels before printing.`,
      actions: [
        { label: 'Show what changed', run: () => { if (reviewSheets[0]) goTo(reviewSheets[0]); frame?.openPane?.('check'); } },
        { label: 'Reviewed', primary: true, run: () => reviewed() },
      ],
    });
  }, [reviewSig, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  // the decision belongs to the open editor: dismissed when it closes
  useEffect(() => () => { if (raised.current) host.decide?.({ id: 'review', dismiss: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ───────── drag / keyboard on the sheet ─────────
  const drag = useRef(new ViewDrag());
  const [ghost, setGhost] = useState<DragGhost | null>(null);
  const live = useRef({ sheet, k, readOnly }); live.current = { sheet, k, readOnly };
  const onDown = useStableFn((e: ReactPointerEvent, id: string) => {
    const sh = live.current.sheet; if (!sh) return;
    select(sh.id, id);
    if (live.current.readOnly || e.button !== 0) return;
    const v = sh.viewports.find(x => x.id === id); if (!v) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current.start(id, e.clientX, e.clientY, v.x, v.y);
    frame?.beginInteraction?.();
  });
  const onMove = useStableFn((e: ReactPointerEvent) => { const g = drag.current.move(e.clientX, e.clientY, live.current.k); if (g) setGhost(g); });
  const onUp = useStableFn(() => {
    if (!drag.current.active) return;
    const m = drag.current.end(), sh = live.current.sheet;
    frame?.endInteraction?.();
    if (m && sh) dispatch('sheet.updateViewport', { sheet: sh.id, id: m.id, patch: { x: m.x, y: m.y } }, { label: 'Move drawing' });
    setGhost(null);
  });
  /** pointercancel / lostpointercapture: the gesture is dropped, nothing is written. */
  const onCancel = useStableFn(() => { if (drag.current.cancel()) frame?.endInteraction?.(); setGhost(null); });
  const nudge = (v: ViewportPart, dx: number, dy: number) => {
    if (!sheet) return;
    if (readOnly) { warn(READ_ONLY_TEXT); return; }
    const payload = { sheet: sheet.id, id: v.id, patch: { x: v.x + dx, y: v.y + dy } } as Json;
    if (frame?.dispatchGrouped) frame.dispatchGrouped('sheet.updateViewport', payload, `nudge:${sheet.id}.${v.id}`, { label: 'Move drawing' });
    else dispatch('sheet.updateViewport', payload);
  };
  const onBoxKey = useStableFn((e: ReactKeyboardEvent, id: string) => {
    const sh = live.current.sheet; if (!sh) return;
    const v = sh.viewports.find(x => x.id === id); if (!v) return;
    const step = e.shiftKey ? 10 : 1;
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (mv[e.key]) { e.preventDefault(); e.stopPropagation(); if (selId !== id) select(sh.id, id); nudge(v, ...mv[e.key]); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (selId === id) removeView(); return; }
    if (e.key === 'Enter') { e.preventDefault(); select(sh.id, id); focusField('scale'); return; }
    if (e.key === 'Escape' && selId) { e.preventDefault(); select(sh.id, null); }
  });
  const onSelect = useStableFn((id: string | null) => { if (live.current.sheet) select(live.current.sheet.id, id); });
  const onStageKey = (e: ReactKeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      const n = Math.min(planned.length - 1, Math.max(0, idx + (e.key === 'PageDown' ? 1 : -1)));
      if (planned[n]) goTo(planned[n].id);
    } else if (e.key === 'Escape' && selId && sheet) { e.preventDefault(); select(sheet.id, null); }
  };

  const boxes: Box[] = useMemo(() => (sheet?.viewports ?? []).map(v => { const fr = viewportFrame(v, src.views.get(v.connector)); return { id: v.id, x: v.x, y: v.y, w: fr.w, h: fr.h, scale: v.scale, label: v.title ?? englishTitle(src.views.get(v.connector)?.title) ?? v.id }; }), [sheet, src]);

  // ───────── Properties field focus (on-object "Scale" / "Rename", ribbon "Title block") ─────────
  const root = useRef<HTMLDivElement>(null);
  const focusField = useStableFn((f: FocusField) => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLElement>(`[${FOCUS_ATTR}="${f}"]`);
      const target = el && (el.matches('input,select,textarea') ? el : el.querySelector<HTMLElement>('input,select,textarea'));
      // round 7: "Title block" did nothing visible – its fields sit under the closed "Title block and set" disclosure
      const closed = target?.closest<HTMLElement>('.ds-disclosure__body[hidden]');
      if (closed) { closed.parentElement?.querySelector<HTMLButtonElement>('.ds-disclosure__btn')?.click(); if (++tries < 12) requestAnimationFrame(go); return; }
      if (target) { revealInPane(target, { block: 'center' }); (target as HTMLInputElement).select?.(); return; }
      if (++tries < 12) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });

  /** The "Add drawing" list of the Properties pane (empty sheet hint). */
  const focusAdd = useStableFn(() => {
    frame?.openPane?.('props');
    let tries = 0;
    const go = () => {
      const scope: ParentNode = root.current?.closest('.sh-editor') ?? document;
      const el = scope.querySelector<HTMLElement>('[data-testid^="sh-add-"]:not([disabled])');
      if (el) { revealInPane(el, { block: 'nearest' }); return; }
      if (++tries < 12) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });

  // "Show on the sheet" from the host's Check / Comments panes
  useEffect(() => frame?.onReveal?.(urns => {
    for (const u of urns) {
      const q = parseUrn(u);
      if (q.component && q.component !== compId) continue;
      const [sh, v] = q.element.split('.');
      if (sh) { setCurId(sh); if (v) props.select([u]); return; }
    }
  }), [frame]); // eslint-disable-line react-hooks/exhaustive-deps

  // on-object toolbar position: the selected drawing's box on screen, relative to the host's canvas area
  const lastAnchor = useRef('');
  useLayoutEffect(() => {
    if (!frame?.setObjectAnchor) return;
    const area = root.current?.closest('.ev2-canvas') as HTMLElement | null;
    const el = selId ? root.current?.querySelector<HTMLElement>(`[data-vp="${selId}"]`) : null;
    let a: { x: number; y: number; width: number; height: number } | null = null;
    if (area && el && !ghost) {
      const r = el.getBoundingClientRect(), ar = area.getBoundingClientRect(), wr = wrapRef.current?.getBoundingClientRect();
      const x0 = Math.max(r.left, wr?.left ?? r.left), y0 = Math.max(r.top, wr?.top ?? r.top), x1 = Math.min(r.right, wr?.right ?? r.right), y1 = Math.min(r.bottom, wr?.bottom ?? r.bottom);
      if (x1 > x0 && y1 > y0) a = { x: Math.round(x0 - ar.left), y: Math.round(y0 - ar.top + area.scrollTop), width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
    }
    const key = JSON.stringify(a);
    if (key !== lastAnchor.current) { lastAnchor.current = key; frame.setObjectAnchor(a); }
  });

  // ───────── chrome ─────────
  const views = drawings.filter(d => d.kind === 'view'), tables = drawings.filter(d => d.kind === 'table');
  const arrangeable = new Set([...part.sheets.flatMap(s => s.viewports.map(v => v.connector)), ...views.filter(d => d.primary || d.connector).map(d => d.key)]).size;
  const scalesHere = sheet ? [...new Set(sheet.viewports.map(v => v.scale))] : [];
  const vpTitle = vp ? vp.title ?? englishTitle(vpDrawing?.title) ?? vp.id : '';
  const propsInput = {
    part, page: p, sheet, vp, vpDrawing, drawings, out, readOnly, canWire, mode, units, shownStage, wsName, note, setNote,
    toReview: reviewSheets, hasFinishes: src.finishes.length > 0, options: src.options, sourceName,
    dispatch: (type: string, payload: Record<string, unknown>, label?: string) => { if (readOnly) { warn(READ_ONLY_TEXT); return; } dispatch(type, payload as Json, label ? { label } : undefined); },
    setSheetScale, place, selectView: (id: string | null) => { if (sheet) select(sheet.id, id); }, resetView, removeView, deleteSheet, moveSheet,
  };
  const summary = planned.length
    ? `Sheets: ${planned.length}. Sheet ${p ? (p.kind === 'views' ? sheetNo(p.id) : idx + 1) : ''} “${p?.title ?? ''}”, ${p?.size ?? ''} ${p?.orientation ?? ''}${sheet ? `, ${drawingsOn(sheet)} drawing${drawingsOn(sheet) === 1 ? '' : 's'}${scalesHere.length ? ` at ${scalesHere.map(s => `1:${s}`).join(', ')}` : ''}` : ''}.${reviewSheets.length ? ` To review: ${reviewSheets.map(sheetNo).join(', ')}.` : ''}`
    : `No sheets yet. The project has ${views.length} drawing${views.length === 1 ? '' : 's'} to place.`;
  const hint = busy ?? (vp ? `Selected: ${vpTitle} at 1:${vp.scale}. Drag it, or use the arrow keys (Shift moves 10 mm).`
    : sheet ? `Sheet ${sheetNo(sheet.id)} of ${planned.length}. Click a drawing on the sheet to move it or change its scale.`
    : p ? `Sheet ${idx + 1} of ${planned.length}, made automatically.`
    : 'Place the project’s drawings on sheets, then export a PDF for print.');
  useEditorChrome(props, () => buildSheetChrome({
    readOnly, canWire,
    drawings: views.map(d => ({ cmd: d.cmd, name: d.name, placed: d.placedOn.length > 0 })),
    tables: tables.map(d => ({ cmd: d.cmd, name: d.name, placed: d.placedOn.length > 0 })),
    arrangeable,
    sheet: sheet ? { no: sheetNo(sheet.id), canUp: part.sheets[0]?.id !== sheet.id, canDown: part.sheets.at(-1)?.id !== sheet.id } : null,
    hasPages: planned.length > 0, nextRev, busy: !!busy, toReview: reviewSheets.length, zoomPercent,
    objectToolbar: vp && sheet && !ghost ? viewActions({ title: vpTitle, scale: vp.scale, readOnly, canReset: !!(vp.crop || vp.center), focusField, reset: resetView, remove: removeView }) : null,
    status: { hint, facts: [
      ...(scalesHere.length ? [{ id: 'scale', text: `Scale ${scalesHere.sort((a, b) => a - b).map(s => `1:${s}`).join(', ')}` }] : []),
      ...(p ? [{ id: 'paper', text: `${p.size} ${p.orientation}`, pro: true }] : []),
    ] },
    summary,
    panes: {
      props: { subtitle: propsSubtitle({ vp, sheet, page: p }), render: () => <div className="mh-sheet2-pane"><SheetProps {...propsInput} /></div> },
      check: { actions: reviewSheets.length && !readOnly ? [{ id: 'sheet.check.reviewed', label: 'Mark as reviewed', icon: 'M3 12l4 4 8-8M13 16l2 2 6-8', run: reviewed }] : [] },
    },
    elementLabel: (urn: Urn) => {
      const q = parseUrn(urn); if (q.component && q.component !== compId) return undefined;
      const [sh, v] = q.element.split('.'); const s = part.sheets.find(x => x.id === sh);
      if (!s) return undefined;
      const x = v ? s.viewports.find(y => y.id === v) : undefined;
      return x ? `${x.title ?? sourceName(x.connector)} on ${sheetNo(s.id)}` : `Sheet ${sheetNo(s.id)}`;
    },
  }, {
    deselect: () => { if (sheet) select(sheet.id, null); },
    newSheet, addDrawing: placeByCmd, titleBlock: () => focusField('project'),
    arrange, issue: () => startExport('issue'), exportPdf: () => startExport('export'),
    check: () => frame?.openPane?.('check'), reviewed, moveSheet, deleteSheet,
    zoomIn: () => zoomBy(1.25), zoomOut: () => zoomBy(1 / 1.25), fit: () => setZoomK(null),
  }));

  // ───────── canvas ─────────
  const pages = useMemo(() => planned.map((q, i) => ({
    id: q.id,
    label: `${q.title}${reviewSheets.includes(q.id) ? ' · To review' : q.kind !== 'views' ? ' · made automatically' : ''}`,
    thumb: <span className={'sh2-thumb' + (reviewSheets.includes(q.id) ? ' is-review' : '')}>{q.kind === 'views' && !q.tableCont ? sheetNo(q.id) : i + 1}</span>,
  })), [planned, reviewSheets]);
  const primary = views.filter(d => d.primary);
  const emptySheet = sheet && !sheet.viewports.length && !sheet.tables.length;

  return (
    <div ref={root} className="mh-sheet2">
      {planned.length > 0 && <PageStrip className="sh2-strip" pages={pages} value={p?.id ?? ''} onChange={goTo} label="Sheets" />}
      <div ref={wrapRef} className="sh2-wrap" tabIndex={0} data-canvas-focus="" role="application" aria-roledescription="sheet"
        aria-label={p ? `Sheet ${p.kind === 'views' ? sheetNo(p.id) : idx + 1}: ${p.title}` : 'Sheets'} onKeyDown={onStageKey}>
        {page ? <SheetStage svg={svg} pageW={page.w} pageH={page.h} k={k} boxes={boxes} sel={selId} ghost={ghost} readOnly={readOnly}
          onDown={onDown} onMove={onMove} onUp={onUp} onCancel={onCancel} onSelect={onSelect} onBoxKey={onBoxKey} />
          : <div className="sh2-empty">
            <StateView kind="empty" title="No sheets yet"
              text={primary.length
                ? `Your project has ${primary.length} drawing${primary.length === 1 ? '' : 's'} ready to place: ${primary.map(d => d.name).join(', ')}.`
                : views.length ? `Your project has ${views.length} drawing${views.length === 1 ? '' : 's'} to place. Use Add drawing.`
                : 'There are no drawings in this project yet. Draw a floor plan, or add sections and elevations, then place them here.'}
              primary={readOnly ? undefined : primary.length && canWire ? { label: 'Place all drawings', onClick: () => arrange('perSheet'), testId: 'sh-place-all' } : { label: 'New sheet', onClick: newSheet, testId: 'sh-new-sheet' }}
              secondary={readOnly || !(primary.length && canWire) ? undefined : { label: 'New sheet', onClick: newSheet, testId: 'sh-new-sheet' }} />
          </div>}
        {emptySheet && !readOnly && <div className="sh2-hint" role="note">
          <span>This sheet is empty.</span>
          <Button size="sm" variant="primary" onClick={focusAdd} data-testid="sh-empty-add">Add drawing</Button>
        </div>}
      </div>
      <div className="ds-sr" data-testid="sh-counts">Sheets: <span data-testid="sh-count-sheets">{part.sheets.length}</span>, drawings in the project: <span data-testid="sh-count-drawings">{views.length}</span>.</div>
      {preflight && (
        <Dialog open title="Before printing" onClose={() => setPreflight(null)} footer={<>
          <Button onClick={() => setPreflight(null)}>Cancel</Button>
          <Button variant="primary" onClick={() => void doExport(preflight.mode, true)}>{preflight.mode === 'issue' ? `Issue ${nextRev} as provisional` : 'Export as provisional'}</Button>
        </>}>
          <p>As-built survey: these values on the sheets are assumed or not checked on site. Measure them, or print the sheets with the “provisional” stamp.</p>
          <ul className="sh2-pf">{(out?.preflight ?? []).map(x => {
            const at = planned.findIndex(q => q.id === x.sheet);
            return <li key={`${x.urn}|${x.label}`}><span className={`sh2-pill ${x.status}`}>{x.status === 'assumed' ? 'assumed' : 'to check'}</span> {x.label}
              {at >= 0 && <Button size="sm" variant="ghost" onClick={() => { goTo(planned[at].id); setPreflight(null); }}>Show</Button>}</li>;
          })}</ul>
        </Dialog>)}
    </div>
  );
}
