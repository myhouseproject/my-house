// Drawing sheet set editor (E28-F01-S01..S06): sheet list (reorder), true-scale page preview (the same primitives as
// the PDF), drag views from the inputs onto a sheet (or "Add to sheet" without dragging), viewport inspector (scale
// presets, position, crop, layer visibility), tiler pages, export PDF, issue revision, staleness banner, pre-flight.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EditorProps, Json } from '../../../sdk';
import { frameOf, hostExtras, readPart } from '../../../sdk';
import { pageToSvg, templateOf, VIEW_TEMPLATES, type Drawing } from '../../../sdk/drawing';
import { summarizeSources } from '../compute';
import { nextId } from '../commands';
import { arrangeViews, placeOn, viewSize, viewportFrame, type ArrangeItem } from '../layout';
import { SCALE_PRESETS, SHEETS, STAGES, STAGE_LABEL, SheetSetSchema, sheetNo, stageOf, watermarkOf, type SheetOutput, type Stage, type SheetSetPart, type ViewportPart } from '../model';
import { planSheets, renderSheet, sourcesOf, type RenderCtx } from '../pages';
import { download, fileName, pdfBytes, sha256Hex } from './export';
import './sheet.css';

const today = () => new Date().toISOString().slice(0, 10);

export default function SheetEditor(props: EditorProps) {
  const { component, inputs, outputs, locale, dispatch, project } = props;
  const t = (pl: string, en: string) => (locale === 'en' ? en : pl);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = useMemo(() => SheetSetSchema.parse(readPart<SheetSetPart>(component.parts, SHEETS) ?? {}), [component.parts]);
  const out = outputs.pdf as SheetOutput | undefined;
  const src = useMemo(() => sourcesOf(inputs), [inputs]);
  const planned = useMemo(() => planSheets(part, src, locale), [part, src, locale]);
  const [cur, setCur] = useState(0);
  // a sheet the editor just created (by id): selected as soon as it appears in the planned list
  const [want, setWant] = useState<string | null>(null);
  useEffect(() => { if (!want) return; const i = planned.findIndex(q => q.id === want); if (i >= 0) { setCur(i); setSel(null); setWant(null); } }, [want, planned]);
  const [sel, setSel] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<null | { mode: 'export' | 'issue' }>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [note, setNote] = useState('');
  const idx = Math.min(cur, Math.max(0, planned.length - 1));
  const p = planned[idx];
  const issued = part.revisions[part.revisions.length - 1];
  const nextRev = part.revisions.length < 26 ? String.fromCharCode(65 + part.revisions.length) : `R${part.revisions.length + 1}`;
  const wsName = project?.workspace?.name ?? component.component.workspace;
  const wm = watermarkOf(part, out?.preflight ?? []);
  // the project's design stage (project page "Design stage") drives the title block while the set has none of its own
  const wsStage = project?.workspace?.stage;
  const projectStage: Stage = wsStage === 'concept' || wsStage === 'construction' ? wsStage : wsStage === 'as_built' ? 'survey' : 'permit';
  const shownStage: Stage = part.stage ?? projectStage;
  const ctxFor = (revision: string, provisional: boolean): RenderCtx => ({ locale, project: wsName, projectStage, revision, date: today(), provisional, assumed: provisional && wm.assumed, stamp: `${component.component.id} · ${t('rew.', 'rev.')} ${revision} · ${today()}` });
  const previewCtx = useMemo(() => ctxFor(issued ? issued.id : t('robocza', 'draft'), wm.stamp), [issued, locale, wsName, wm.stamp, wm.assumed, projectStage]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = useMemo(() => (p ? renderSheet(p, idx, planned.length, part, src, previewCtx) : null), [p, idx, planned.length, part, src, previewCtx]);
  const svg = useMemo(() => (page ? pageToSvg(page, { picks: true, idPrefix: `pv${idx}` }) : ''), [page, idx]);
  const viewConns = component.component.connectors.filter(k => k.target.port === 'view');
  const nameOf = (connector: string) => { const k = component.component.connectors.find(x => x.id === connector); const id = String(k?.source.component ?? connector).split('/').pop()!; return project?.components?.[id]?.component.name ?? id; };
  const tpl = templateOf(part.template);

  // ---- ribbon (frame) ----
  useEffect(() => frame?.setRibbon([{ id: 'sheets', label: t('Arkusze', 'Sheets'), groups: [
    { id: 'set', label: t('Zestaw', 'Set'), commands: [
      { id: 'add', label: t('Nowy arkusz', 'New sheet'), icon: 'M12 5v14M5 12h14', onClick: newSheet, disabled: readOnly },
    ] },
    { id: 'arrange', label: t('Rozmieść automatycznie', 'Arrange automatically'), commands: [
      { id: 'per-sheet', label: t('Rysunek na arkusz', 'One per sheet'), icon: 'M4 5h7v14H4zM13 5h7v14h-7z', onClick: () => autoArrange('perSheet'), disabled: readOnly || !viewConns.length },
      { id: 'grid', label: t('Siatka', 'Grid'), icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', onClick: () => autoArrange('grid'), disabled: readOnly || !viewConns.length },
    ] },
    { id: 'out', label: t('Wydanie', 'Issue'), commands: [
      { id: 'pdf', label: t('Eksport PDF', 'Export PDF'), icon: 'M6 3h9l3 3v15H6zM9 13h6M9 17h6', onClick: () => startExport('export') },
      { id: 'issue', label: t(`Wydaj rewizję ${nextRev}`, `Issue revision ${nextRev}`), icon: 'M5 12l4 4 10-10', onClick: () => startExport('issue'), disabled: readOnly },
    ] },
  ] }]), [frame, readOnly, nextRev, part, src, out]); // eslint-disable-line react-hooks/exhaustive-deps

  function newSheet() {
    if (readOnly) return;
    const id = nextId('A', part.sheets.map(s => s.id));
    dispatch('sheet.addSheet', {});
    setWant(id);
  }
  /** "Rozmieść automatycznie": every connected drawing (placed or not) on sheets – one per sheet, or packed. */
  function autoArrange(mode: 'perSheet' | 'grid') {
    if (readOnly) return;
    const seen = new Set<string>();
    const items: ArrangeItem[] = [];
    for (const sh of part.sheets) for (const v of sh.viewports) if (!seen.has(v.connector)) { seen.add(v.connector); items.push({ connector: v.connector, scale: v.scale, ...(v.title ? { title: v.title } : {}), keep: { hidden: v.hidden } }); }
    for (const k of viewConns) if (!seen.has(k.id)) { seen.add(k.id); items.push({ connector: k.id, title: src.views.get(k.id)?.title ?? nameOf(k.id) }); }
    if (!items.length) { frame?.notify(t('Brak rysunków do rozmieszczenia – podłącz wejście „Rysunki”.', 'No drawings to arrange – connect the “Drawings” input.'), 'warning'); return; }
    const plan = arrangeViews(part, items, src.views, mode, tpl.scale);
    dispatch('sheet.arrange', plan as unknown as Json, { label: mode === 'perSheet' ? t('Rozmieść: rysunek na arkusz', 'Arrange: one per sheet') : t('Rozmieść: siatka', 'Arrange: grid') });
    const used = plan.sheets.filter(x => x.viewports.length).length;
    frame?.notify(t(`Rozmieszczono ${items.length} ${items.length === 1 ? 'rysunek' : items.length < 5 ? 'rysunki' : 'rysunków'} na ${used} ${used === 1 ? 'arkuszu' : 'arkuszach'}.`, `Arranged ${items.length} drawing(s) on ${used} sheet(s).`), 'success');
    if (plan.sheets[0]) setWant(plan.sheets[0].id);
  }

  async function doExport(mode: 'export' | 'issue', provisional: boolean) {
    setPreflight(null);
    setBusy(t('Generuję PDF…', 'Generating PDF…'));
    try {
      const rev = mode === 'issue' ? nextRev : issued ? `${issued.id}+` : t('robocza', 'draft');
      const ctx = ctxFor(rev, provisional);
      const pages = planned.map((q, i) => renderSheet(q, i, planned.length, part, src, ctx));
      const bytes = await pdfBytes(pages, { title: part.title, author: part.author || undefined, subject: part.room || undefined, creationDate: new Date().toISOString(), keywords: provisional ? 'provisional' : undefined });
      const name = fileName(part.title, rev);
      download(bytes, name);
      if (mode === 'issue') {
        const host = hostExtras(props);
        let pdf: { blob: string; pages: number; sha256?: string } | undefined;
        if (host.stageFile) {
          const staged = await host.stageFile(new File([bytes as BlobPart], name, { type: 'application/pdf' }));
          pdf = { blob: staged.path, pages: pages.length, sha256: staged.sha256 };
        } else {
          const sha = await sha256Hex(bytes);
          pdf = { blob: `local/${name}`, pages: pages.length, ...(sha ? { sha256: sha } : {}) };
        }
        dispatch('sheet.issue', { note, provisional, sources: summarizeSources(inputs) as unknown as Json, pdf } as Json, { label: t(`Wydanie rewizji ${rev}`, `Issue revision ${rev}`) });
        setNote('');
      }
      frame?.notify(mode === 'issue' ? t(`Wydano rewizję ${rev} (${pages.length} ark.)`, `Issued revision ${rev} (${pages.length} sheets)`) : t(`PDF gotowy: ${pages.length} ark.`, `PDF ready: ${pages.length} sheets`), 'success');
    } catch (e) {
      frame?.notify(`${t('Błąd eksportu', 'Export failed')}: ${(e as Error).message}`, 'danger');
    } finally { setBusy(null); }
  }
  function startExport(mode: 'export' | 'issue') {
    // the watermark is for as-built surveys with assumed values (or a preliminary issue the user asked for)
    if (wm.required) setPreflight({ mode });
    else void doExport(mode, wm.stamp);
  }

  // ---- viewport drag (move) ----
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x0: number; y0: number; vx: number; vy: number; k: number } | null>(null);
  const [ghost, setGhost] = useState<{ id: string; x: number; y: number } | null>(null);
  const sheet = p?.kind === 'views' ? p.sheet : undefined;
  const mmPerPx = () => (page && stageRef.current ? page.w / stageRef.current.getBoundingClientRect().width : 1);
  const onVpDown = (e: React.PointerEvent, v: ViewportPart) => {
    if (readOnly) return;
    setSel(v.id);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { id: v.id, x0: e.clientX, y0: e.clientY, vx: v.x, vy: v.y, k: mmPerPx() };
  };
  const onVpMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    setGhost({ id: d.id, x: Math.round(d.vx + (e.clientX - d.x0) * d.k), y: Math.round(d.vy + (e.clientY - d.y0) * d.k) });
  };
  const onVpUp = () => {
    const d = drag.current; drag.current = null;
    if (d && ghost && sheet && (ghost.x !== d.vx || ghost.y !== d.vy)) dispatch('sheet.updateViewport', { sheet: sheet.id, id: d.id, patch: { x: ghost.x, y: ghost.y } });
    setGhost(null);
  };
  const placeConnector = (connector: string, at?: [number, number]) => {
    if (readOnly) return;
    const d = src.views.get(connector) as Drawing | undefined;
    const title = d?.title ?? nameOf(connector);
    // target: the sheet on screen, else the last drawing sheet; a full sheet continues on a new one
    const target = sheet ?? [...part.sheets].reverse()[0];
    const pl = placeOn(part, target, d, d?.scale ?? tpl.scale);
    if (pl.sheet) {
      const x = at && target === sheet ? at[0] : pl.x, y = at && target === sheet ? at[1] : pl.y;
      dispatch('sheet.placeView', { sheet: pl.sheet, connector, x, y, w: pl.w, h: pl.h, scale: pl.scale, title });
      if (target !== sheet) setWant(target.id);
      return;
    }
    dispatch('sheet.placeView', { newSheet: true, sheetTitle: title, connector, x: pl.x, y: pl.y, w: pl.w, h: pl.h, scale: pl.scale, title });
    if (target) frame?.notify(t(`Arkusz ${sheetNo(target.id)} jest pełny przy skali 1:${pl.scale} – „${title}” umieszczono na nowym arkuszu ${sheetNo(pl.newSheet!)}.`, `Sheet ${sheetNo(target.id)} is full at 1:${pl.scale} – “${title}” was placed on a new sheet ${sheetNo(pl.newSheet!)}.`), 'neutral');
    setWant(pl.newSheet!);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const c = e.dataTransfer.getData('text/x-myhouse-connector');
    if (!c || !stageRef.current || !page) return;
    const r = stageRef.current.getBoundingClientRect(), k = page.w / r.width;
    placeConnector(c, [Math.round((e.clientX - r.left) * k), Math.round((e.clientY - r.top) * k)]);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!sheet || !sel || readOnly) return;
    const v = sheet.viewports.find(x => x.id === sel); if (!v) return;
    const step = e.shiftKey ? 10 : 1;
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (mv[e.key]) { e.preventDefault(); dispatch('sheet.updateViewport', { sheet: sheet.id, id: v.id, patch: { x: v.x + mv[e.key][0], y: v.y + mv[e.key][1] } }); }
    if (e.key === 'Delete') dispatch('sheet.removeViewport', { sheet: sheet.id, id: v.id });
  };
  const vp = sheet?.viewports.find(v => v.id === sel);
  const vpDrawing = vp ? (src.views.get(vp.connector) as Drawing | undefined) : undefined;

  const stale = out?.stale ?? [];
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div className="mh-sheetset">
      {!frame && <div className="sh-bar">
        <button className="btn sm" disabled={readOnly} onClick={newSheet}>{t('Nowy arkusz', 'New sheet')}</button>
        <button className="btn sm" disabled={readOnly || !viewConns.length} onClick={() => autoArrange('perSheet')}>{t('Rozmieść: rysunek na arkusz', 'Arrange: one per sheet')}</button>
        <button className="btn sm" disabled={readOnly || !viewConns.length} onClick={() => autoArrange('grid')}>{t('Rozmieść: siatka', 'Arrange: grid')}</button>
        <button className="btn sm" onClick={() => startExport('export')}>{t('Eksport PDF', 'Export PDF')}</button>
        <button className="btn sm primary" disabled={readOnly} onClick={() => startExport('issue')}>{t(`Wydaj rewizję ${nextRev}`, `Issue revision ${nextRev}`)}</button>
      </div>}
      {stale.length > 0 && issued && (
        <div className="sh-banner warn" role="status">
          <b>📌 {t(`Źródło zmieniło się od wydania ${issued.id}`, `Source changed since issue ${issued.id}`)}:</b>{' '}
          {[...stale.reduce((m, s) => m.set(nameOf(s.connector), (m.get(nameOf(s.connector)) ?? 0) + s.cuts), new Map<string, number>())].map(([n, c]) => `${n}${c ? ` (${c} ${t(c === 1 ? 'docinka' : c < 5 ? 'docinki' : 'docinek', c === 1 ? 'cut' : 'cuts')})` : ''}`).join(', ')}
          <span className="grow" />
          <button className="btn sm" onClick={() => setShowDiff(x => !x)} aria-expanded={showDiff}>{t('Przejrzyj', 'Review')}</button>
          <button className="btn sm primary" disabled={readOnly} onClick={() => startExport('issue')}>{t(`Zaktualizuj (rewizja ${nextRev})`, `Update (revision ${nextRev})`)}</button>
          {showDiff && <ul className="sh-diff">{stale.map(s => <li key={s.connector}><b>{nameOf(s.connector)}</b><ul>{s.changes.map((c, i) => <li key={i}>{c}</li>)}</ul></li>)}</ul>}
        </div>)}
      {busy && <div className="sh-banner" role="status">{busy}</div>}
      <div className="sh-main">
        <aside className="sh-list" aria-label={t('Arkusze', 'Sheets')}>
          <div className="sh-head">{part.title}</div>
          <ol>
            {planned.map((q, i) => {
              const own = q.kind === 'views' ? part.sheets.findIndex(s => s.id === q.id) : -1;
              return <li key={q.id} className={i === idx ? 'on' : ''}>
                <button className="sh-item" onClick={() => { setCur(i); setSel(null); }} aria-current={i === idx}>
                  <span className="no">{q.kind === 'views' && !q.tableCont ? sheetNo(q.id) : i + 1}</span><span className="tt">{q.title}</span><span className="meta">{q.size}{q.kind !== 'views' ? ` · ${t('auto', 'auto')}` : ''}</span>
                </button>
                {own >= 0 && !readOnly && <span className="sh-ord">
                  <button className="mini" aria-label={t('W górę', 'Move up')} disabled={own === 0} onClick={() => dispatch('sheet.moveSheet', { id: q.id, to: own - 1 })}>↑</button>
                  <button className="mini" aria-label={t('W dół', 'Move down')} disabled={own === part.sheets.length - 1} onClick={() => dispatch('sheet.moveSheet', { id: q.id, to: own + 1 })}>↓</button>
                </span>}
              </li>;
            })}
          </ol>
          {!planned.length && <p className="meta">{t('Brak arkuszy. Dodaj arkusz albo podłącz układ okładzin (Okładziny → Układ), aby wygenerować plan dla glazurnika.', 'No sheets. Add a sheet or connect a finish layout (Cladding → Layout) to generate the tiler plan.')}</p>}
          <div className="sh-sec">
            <div className="sh-head">{t('Widoki do umieszczenia', 'Views to place')}</div>
            {viewConns.length > 1 && !readOnly && <div className="sh-arr"><span className="meta">{t('Rozmieść automatycznie', 'Arrange automatically')}:</span>
              <button className="mini" onClick={() => autoArrange('perSheet')}>{t('rysunek na arkusz', 'one per sheet')}</button>
              <button className="mini" onClick={() => autoArrange('grid')}>{t('siatka', 'grid')}</button></div>}
            {viewConns.length ? viewConns.map(k => (
              <div key={k.id} className="sh-src" draggable={!!sheet && !readOnly} onDragStart={e => { e.dataTransfer.setData('text/x-myhouse-connector', k.id); e.dataTransfer.effectAllowed = 'copy'; }}>
                <span>{nameOf(k.id)}{src.views.get(k.id)?.title ? ` · ${src.views.get(k.id)!.title}` : ''}</span>
                <button className="mini" disabled={readOnly} onClick={() => placeConnector(k.id)} title={sheet ? t(`Dodaj na arkusz ${sheetNo(sheet.id)} (pełny → nowy arkusz)`, `Add to sheet ${sheetNo(sheet.id)} (full → new sheet)`) : t('Dodaj na arkusz', 'Add to a sheet')}>{t('Dodaj', 'Add')}</button>
              </div>)) : <p className="meta">{t('Podłącz rysunki (Wejście „Rysunki”): karta pomieszczenia, przekrój, elewacje.', 'Connect drawings (input “Drawings”): room sheet, section, elevations.')}</p>}
          </div>
        </aside>
        <section className="sh-stage-wrap" onKeyDown={onKey} tabIndex={0} aria-label={t('Podgląd arkusza w skali', 'True-scale sheet preview')}>
          {page ? (
            <div className="sh-stage" ref={stageRef} style={{ aspectRatio: `${page.w} / ${page.h}` } as CSSProperties} onDragOver={e => { if (sheet) e.preventDefault(); }} onDrop={onDrop} onPointerMove={onVpMove} onPointerUp={onVpUp}
              onClick={e => { const pick = (e.target as Element).closest?.('[data-pick]')?.getAttribute('data-pick'); if (pick && pick.includes('#') && props.select) props.select([pick]); }}>
              <div className="sh-svg" dangerouslySetInnerHTML={{ __html: svg }} />
              {sheet?.viewports.map(v => {
                const g = ghost?.id === v.id ? ghost : null, fr = viewportFrame(v, src.views.get(v.connector)), x = (g?.x ?? v.x) - fr.w / 2, y = (g?.y ?? v.y) - fr.h / 2;
                return <div key={v.id} className={`sh-vp${sel === v.id ? ' on' : ''}`} style={{ left: pct(x, page.w), top: pct(y, page.h), width: pct(fr.w, page.w), height: pct(fr.h, page.h) }}
                  onPointerDown={e => onVpDown(e, v)} role="button" tabIndex={-1} aria-label={`${t('Widok', 'View')} ${v.title ?? v.id} 1:${v.scale}`} />;
              })}
            </div>) : <div className="sh-empty">{t('Brak arkusza do pokazania.', 'No sheet to show.')}</div>}
        </section>
        <aside className="sh-insp" aria-label={t('Właściwości', 'Properties')}>
          {vp && sheet ? <>
            <div className="sh-head">{t('Widok', 'View')} {vp.title ?? vp.id}</div>
            <label>{t('Skala', 'Scale')} <select value={vp.scale} disabled={readOnly} onChange={e => { const sc = Number(e.target.value); dispatch('sheet.updateViewport', { sheet: sheet.id, id: vp.id, patch: { scale: sc, ...(vp.crop ? {} : viewSize(src.views.get(vp.connector), sc)) } }); }}>
              {[...new Set([...SCALE_PRESETS, vp.scale])].sort((a, b) => a - b).map(s => <option key={s} value={s}>1:{s}</option>)}</select></label>
            <div className="grid2">
              {(['x', 'y', 'w', 'h'] as const).map(k => <label key={k}>{k === 'x' ? t('Środek X [mm]', 'Centre X [mm]') : k === 'y' ? t('Środek Y [mm]', 'Centre Y [mm]') : k === 'w' ? t('Szerokość [mm]', 'Width [mm]') : t('Wysokość [mm]', 'Height [mm]')}
                <input type="number" value={Math.round(vp[k])} disabled={readOnly} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && (k === 'x' || k === 'y' || n > 0)) dispatch('sheet.updateViewport', { sheet: sheet.id, id: vp.id, patch: { [k]: n } }); }} /></label>)}
            </div>
            <label>{t('Tytuł', 'Title')} <input type="text" value={vp.title ?? ''} disabled={readOnly} onChange={e => dispatch('sheet.updateViewport', { sheet: sheet.id, id: vp.id, patch: { title: e.target.value } })} /></label>
            {vpDrawing && <fieldset className="sh-layers"><legend>{t('Widoczność warstw', 'Layer visibility')}</legend>
              {vpDrawing.layers.map(l => <label key={l.id} className="chk"><input type="checkbox" disabled={readOnly} checked={!vp.hidden.includes(l.id)} onChange={e => dispatch('sheet.updateViewport', { sheet: sheet.id, id: vp.id, patch: { hidden: e.target.checked ? vp.hidden.filter(x => x !== l.id) : [...vp.hidden, l.id] } })} />{l.name}</label>)}
            </fieldset>}
            <div className="acts">
              <button className="btn sm" disabled={readOnly || (!vp.crop && !vp.center)} onClick={() => dispatch('sheet.updateViewport', { sheet: sheet.id, id: vp.id, patch: { crop: null, center: null } })}>{t('Pokaż całość', 'Show all')}</button>
              <button className="btn sm danger" disabled={readOnly} onClick={() => { dispatch('sheet.removeViewport', { sheet: sheet.id, id: vp.id }); setSel(null); }}>{t('Usuń z arkusza', 'Remove')}</button>
            </div>
            <p className="meta">{t('Przeciągnij widok albo użyj strzałek (Shift = 10 mm).', 'Drag the view or use the arrow keys (Shift = 10 mm).')}</p>
          </> : <>
            <div className="sh-head">{t('Zestaw arkuszy', 'Sheet set')}</div>
            <label>{t('Tytuł', 'Title')} <input type="text" value={part.title} disabled={readOnly} onChange={e => e.target.value && dispatch('sheet.setProps', { title: e.target.value })} /></label>
            <label>{t('Etap', 'Stage')} <select value={shownStage} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { stage: e.target.value })}>
              {STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s][locale]}</option>)}</select></label>
            <label className="chk"><input type="checkbox" disabled={readOnly} checked={part.preliminary} onChange={e => dispatch('sheet.setProps', { preliminary: e.target.checked })} />{t('Wydanie wstępne (znak „WSTĘPNY”)', 'Preliminary issue (“PROVISIONAL” stamp)')}</label>
            {(out?.preflight.length ?? 0) > 0 && stageOf(part) !== 'survey' && <p className="meta" role="note">{t(`${out!.preflight.length} wartości na arkuszach nie pochodzi z pomiaru. W etapie „${STAGE_LABEL[stageOf(part)].pl}” to wartości projektowe – bez znaku wodnego. Znak „WSTĘPNY – ZAWIERA WARTOŚCI ZAŁOŻONE” dotyczy inwentaryzacji.`, `${out!.preflight.length} values on the sheets are not measured. In the “${STAGE_LABEL[stageOf(part)].en}” stage they are design values – no watermark. The “contains assumed values” stamp is for as-built surveys.`)}</p>}
            {wm.assumed && <p className="meta warn" role="note">{t(`Inwentaryzacja: ${out!.preflight.length} wartości założonych lub do weryfikacji – arkusze dostaną znak „WSTĘPNY – ZAWIERA WARTOŚCI ZAŁOŻONE”.`, `Survey: ${out!.preflight.length} assumed or unverified values – the sheets get the “provisional” stamp.`)}</p>}
            <label>{t('Nazwa projektu (tabelka)', 'Project name (title block)')} <input type="text" value={part.project} placeholder={wsName} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { project: e.target.value })} /></label>
            <label>{t('Pomieszczenie (tabelka)', 'Room (title block)')} <input type="text" value={part.room} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { room: e.target.value })} /></label>
            <label>{t('Autor', 'Author')} <input type="text" value={part.author} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { author: e.target.value })} /></label>
            <div className="grid2">
              <label>{t('Format', 'Size')} <select value={part.size} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { size: e.target.value })}>{['A4', 'A3', 'A2'].map(s => <option key={s}>{s}</option>)}</select></label>
              <label>{t('Orientacja', 'Orientation')} <select value={part.orientation} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { orientation: e.target.value })}><option value="landscape">{t('pozioma', 'landscape')}</option><option value="portrait">{t('pionowa', 'portrait')}</option></select></label>
              <label>{t('Szablon widoku', 'View template')} <select value={part.template} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { template: e.target.value })}>{Object.values(VIEW_TEMPLATES).map(v => <option key={v.id} value={v.id}>{v.name[locale]}</option>)}</select></label>
              <label>{t('Jednostki', 'Units')} <select value={part.units} disabled={readOnly} onChange={e => dispatch('sheet.setProps', { units: e.target.value })}><option value="cm">cm</option><option value="mm">mm</option></select></label>
            </div>
            <fieldset className="sh-layers"><legend>{t('Wykończenia i plan dla glazurnika', 'Finishes and tiler plan')}</legend>
              <label className="chk"><input type="checkbox" disabled={readOnly} checked={part.tiler.enabled} onChange={e => dispatch('sheet.setTiler', { enabled: e.target.checked })} />{t('Generuj arkusze z układu wykończeń', 'Generate sheets from the finish layout')}</label>
              <label className="chk"><input type="checkbox" disabled={readOnly} checked={part.tiler.overview} onChange={e => dispatch('sheet.setTiler', { overview: e.target.checked })} />{t('Arkusz rozwinięcia', 'Unfolding sheet')}</label>
              <label className="chk"><input type="checkbox" disabled={readOnly} checked={part.tiler.finishes} onChange={e => dispatch('sheet.setTiler', { finishes: e.target.checked })} />{t('Zestawienie wykończeń (wszystkie rodzaje)', 'Finishes schedule (all kinds)')}</label>
              <label className="chk"><input type="checkbox" disabled={readOnly} checked={part.tiler.quantities} onChange={e => dispatch('sheet.setTiler', { quantities: e.target.checked })} />{t('Zestawienie materiałów', 'Material quantities')}</label>
              {src.options.length > 1 && <label>{t('Opcja', 'Option')} <select value={part.tiler.option ?? ''} disabled={readOnly} onChange={e => dispatch('sheet.setTiler', { option: e.target.value || null })}>
                <option value="">{t('aktywna', 'active')}</option>{src.options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
            </fieldset>
            {sheet && <div className="acts">
              <button className="btn sm danger" disabled={readOnly} onClick={() => dispatch('sheet.removeSheet', { id: sheet.id })}>{t('Usuń arkusz', 'Delete sheet')}</button>
            </div>}
            <div className="sh-head">{t('Rewizje', 'Revisions')}</div>
            {part.revisions.length ? <table className="sh-revs"><thead><tr><th>{t('Rew.', 'Rev.')}</th><th>{t('Data', 'Date')}</th><th>{t('Uwagi', 'Note')}</th></tr></thead>
              <tbody>{[...part.revisions].reverse().map(r => <tr key={r.id}><td><b>{r.id}</b>{r.provisional ? ` ${t('(wst.)', '(prov.)')}` : ''}</td><td>{r.at.slice(0, 10)}</td><td>{r.note}{r.pdf ? ` · ${r.pdf.pages} ${t('ark.', 'sh.')}` : ''}</td></tr>)}</tbody></table>
              : <p className="meta">{t('Jeszcze nie wydano. Wydanie zapisuje stan źródeł – każda późniejsza zmiana (np. +10 mm) oznaczy arkusze jako nieaktualne.', 'Not issued yet. Issuing records the source state – any later change (e.g. +10 mm) flags the sheets as outdated.')}</p>}
            <label>{t('Uwagi do wydania', 'Issue note')} <input type="text" value={note} disabled={readOnly} onChange={e => setNote(e.target.value)} /></label>
          </>}
        </aside>
      </div>
      {preflight && (
        <div className="sh-modal" role="dialog" aria-modal="true" aria-labelledby="sh-pf-title">
          <div className="sh-card">
            <h2 id="sh-pf-title">{t('Kontrola przed eksportem', 'Pre-flight check')}</h2>
            <p>{t('Inwentaryzacja: na arkuszach są wartości założone lub do weryfikacji (niezmierzone). Wykonawca nie powinien pracować z założeń – zmierz je albo wydaj arkusze jako WSTĘPNE.', 'As-built survey: the sheets contain assumed or unverified (not measured) values. Measure them, or issue the sheets as PROVISIONAL.')}</p>
            <ul className="sh-pf">{out!.preflight.map(x => {
              const at = planned.findIndex(q => q.id === x.sheet);
              return <li key={`${x.urn}|${x.label}`}><span className={`pill ${x.status}`}>{x.status === 'assumed' ? t('założone', 'assumed') : t('do weryfikacji', 'to verify')}</span> {x.label}
                <button className="mini" onClick={() => { if (at >= 0) setCur(at); setPreflight(null); }}>{t('Pokaż', 'Show')}</button></li>;
            })}</ul>
            <div className="acts">
              <button className="btn sm" onClick={() => setPreflight(null)}>{t('Anuluj', 'Cancel')}</button>
              <button className="btn sm primary" onClick={() => void doExport(preflight.mode, true)}>{t('Eksportuj mimo to (WSTĘPNY)', 'Export anyway (PROVISIONAL)')}</button>
            </div>
          </div>
        </div>)}
    </div>
  );
}
