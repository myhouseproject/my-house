// Section / elevation on the v2 editor contract (ux-v2 plan S6d). The canvas is the drawing the user chose: the section
// (or the chosen elevation), all four elevations, or the plan with the section line (click two points there with the
// Section line tool). Declared chrome:
//   Section   Select V │ Section line L · Line through the building · Flip view direction │ Elevation N/E/S/W (menu)
//   Check     Check the section
//   View bar  Show ▾ (Section / Elevations / Plan with the line) · Scale ▾
//   Panes     Properties (kind, name, template, depth; terrain, foundations, roof build-up and the line's coordinates
//             under More settings; north and scale in Technical data)
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { useEditorChrome } from '../../sdk/frame';
import { Button, FieldList, Input, NumberField, PropsSection, Select, StateView, Checkbox } from '../../sdk/ui/kit';
import { VIEW_TEMPLATES, drawingExtents, drawingPage, pageToSvg, type Drawing, type P } from '../../sdk/drawing';
import { building, DIR_NAME, elevTitle, ownNorthIgnored, projectNorth, type Dir } from './compute';
import { snapCut } from './snap';
import { defaultCut } from './roof';
import { SECTION, SectionPart } from './model';
import { tr, type SeKey } from './editorStrings';
import type { Locale } from '../../sdk/i18n';
import './section.css';

type Show = 'view' | 'section' | 'elevations' | 'plan' | Dir;
const ICON = {
  select: 'M5 3l12 9-6 1-3 6z', line: 'M4 20L20 4M4 20h4M20 4v4', auto: 'M3 12h18M12 3v18M7 7l10 10',
  flip: 'M7 4v16M7 4l-3 3M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3', elev: 'M3 20h18M5 20V9l7-5 7 5v11', check: 'M5 12l5 5 9-10',
};
const DIRS: Dir[] = ['N', 'E', 'S', 'W'];

/** The drawing at true scale (paper mm), scrollable; with `onPoint` a click gives the plan point (project mm). */
const DrawingCanvas = memo(function DrawingCanvas({ d, scale, label, onPoint, testid, empty }: { d: Drawing | undefined; scale: number; label: string; onPoint?: (p: P, free: boolean) => void; testid: string; empty: string }) {
  const page = useMemo(() => (d && d.items.length ? drawingPage(d, scale) : null), [d, scale]);
  const svg = useMemo(() => (page ? pageToSvg(page, { picks: true, idPrefix: testid.replace(/\W/g, '') }) : ''), [page, testid]);
  if (typeof window !== 'undefined') { const w = window as unknown as { __mhCount?: Record<string, number> }; if (w.__mhCount) w.__mhCount.seCanvas = (w.__mhCount.seCanvas ?? 0) + 1; }
  if (!page || !d) return <StateView kind="empty" compact text={empty} />;
  const b = drawingExtents(d, scale), c: P = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  return <div className={`se-draw${onPoint ? ' pick' : ''}`} data-testid={testid} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }}
    onClick={e => {
      if (!onPoint) return;
      const el = (e.currentTarget as HTMLElement).querySelector('svg'); if (!el) return;
      const r = el.getBoundingClientRect();
      const mmX = ((e.clientX - r.left) / r.width) * page.w, mmY = ((e.clientY - r.top) / r.height) * page.h;
      onPoint([Math.round((mmX - page.w / 2) * scale + c[0]), Math.round((mmY - page.h / 2) * scale + c[1])], e.altKey);
    }} />;
});

export default function SectionEditor(props: EditorProps) {
  const { component, outputs, dispatch } = props;
  const L = (props.locale ?? 'en') as Locale;
  const t = (k: SeKey, v?: Record<string, string | number>) => tr(L, k, v);
  const READ_ONLY = { reason: t('e.readOnly') };
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const part = SectionPart.parse(readPart<SectionPart>(component.parts, SECTION) ?? {});
  const B = building(props.inputs);
  const auto = defaultCut(B);
  const [show, setShow] = useState<Show>(part.cut || auto ? 'view' : 'plan');
  const [scale, setScale] = useState(100);
  const [tool, setTool] = useState<'select' | 'line'>('select');
  const [pending, setPending] = useState<P | null>(null);
  const partRef = useRef(part); partRef.current = part;
  const roRef = useRef(ro); roRef.current = ro;
  const pendingRef = useRef<P | null>(null);

  const insertAuto = () => {
    if (!auto || ro) return;
    dispatch('section.setCut', auto);
    setShow(part.viewAs !== 'section' ? 'section' : 'view');
    frame?.report?.(t('e.reportAuto'), { undo: true });
  };
  const onPoint = useCallback((p0: P, free: boolean) => {
    if (roRef.current) return;
    const prev = pendingRef.current;
    if (!prev) { pendingRef.current = p0; setPending(p0); return; }
    const p = snapCut(prev, p0, free);          // within 7° of horizontal/vertical → straight (Alt: free angle)
    pendingRef.current = null; setPending(null);
    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 100) { dispatch('section.setCut', { a: prev, b: p }); setTool('select'); setShow(partRef.current.viewAs !== 'section' ? 'section' : 'view'); frame?.report?.(t('e.reportSet'), { undo: true }); }
  }, [dispatch, frame]);
  useEffect(() => { if (tool === 'select') { pendingRef.current = null; setPending(null); } }, [tool]);

  const isSection = true;   // part v2: the section is never replaced (acceptance-5 B)
  const viewName = t('d.section', { name: part.name });
  // a part from v1 that had become an elevation keeps it as its main drawing (viewAs) – its section is shown beside it
  const kept = part.viewAs !== 'section' ? part.viewAs : null;
  const SHOW_LABEL: Record<Show, string> = { view: kept ? elevTitle(kept) : viewName, section: viewName, elevations: t('e.showElevations'), plan: t('e.showPlan'), N: elevTitle('N'), E: elevTitle('E'), S: elevTitle('S'), W: elevTitle('W') };
  const shows: Show[] = kept ? ['section', 'view', ...part.elevations.filter(x => x !== kept), 'elevations', 'plan'] : ['view', ...part.elevations, 'elevations', 'plan'];
  useEffect(() => { if (DIRS.includes(show as Dir) && !part.elevations.includes(show as Dir)) setShow('view'); }, [part.elevations.join(), show]); // eslint-disable-line react-hooks/exhaustive-deps
  const addElevation = (d: Dir) => {
    if (!part.elevations.includes(d)) {
      dispatch('section.setProps', { elevations: [...part.elevations, d] });
      frame?.report?.(t('e.reportElev', { elev: elevTitle(d), name: viewName }), { undo: true });
    }
    setShow(d);
  };
  const lineWhy = ro ? READ_ONLY.reason : undefined;
  const autoWhy = lineWhy ?? (!auto ? t('e.whyNoBuilding') : undefined);
  const flipWhy = lineWhy ?? (!part.cut && !auto ? t('e.whyNoBuilding') : undefined);

  useEditorChrome(props, () => ({
    tabs: [
      { id: 'section', label: t('e.tabSection'), commands: [
        { id: 'section.select', label: t('e.select'), icon: ICON.select, kind: 'tool', action: 'tool.select', active: tool === 'select', run: () => setTool('select') },
        { id: 'section.line', label: t('e.line'), icon: ICON.line, kind: 'tool', shortcut: 'L', active: tool === 'line', groupStart: true,
          run: () => { setTool('line'); setShow('plan'); }, ...(lineWhy ? { disabled: { reason: lineWhy } } : {}), keywords: ['cut', 'draw'] },
        { id: 'section.auto', label: t('e.auto'), icon: ICON.auto, run: insertAuto, ...(autoWhy ? { disabled: { reason: autoWhy } } : {}), keywords: ['default section line', 'cross section'] },
        { id: 'section.flip', label: t('e.flip'), icon: ICON.flip, run: () => dispatch('section.setProps', { flip: !part.flip }), ...(flipWhy ? { disabled: { reason: flipWhy } } : {}) },
        { id: 'section.elevation', label: t('e.elevation'), icon: ICON.elev, kind: 'menu', groupStart: true, ...(ro ? { disabled: READ_ONLY } : {}),
          items: DIRS.map(d => ({ id: `section.elevation${d}`, label: part.elevations.includes(d) ? t('e.showElev', { elev: elevTitle(d).toLowerCase() }) : t('e.addElev', { elev: elevTitle(d).toLowerCase() }), icon: ICON.elev, run: () => addElevation(d) })) },
      ] },
      { id: 'check', label: t('e.tabCheck'), commands: [{ id: 'section.check', label: t('e.check'), icon: ICON.check, run: () => frame?.openPane?.('check'), keywords: ['remarks'] }] },
    ],
    activeTab: tool === 'line' ? 'section' : undefined,
    viewBar: { items: [
      { type: 'select', id: 'show', label: t('e.show'), value: show, options: shows.map(v => ({ value: v, label: SHOW_LABEL[v] })), onChange: v => setShow(v as Show) },
      { type: 'select', id: 'scale', label: t('e.scale'), value: String(scale), options: [50, 100, 200].map(s => ({ value: String(s), label: `1:${s}` })), onChange: v => setScale(Number(v)) },
    ] },
    panes: {
      props: { subtitle: t(part.cut ? 'e.subStored' : auto ? 'e.subDefault' : 'e.subNone', { name: part.name }),
        render: c => <SectionProps t={t} cut={part.cut ?? auto} part={part} readOnly={ro || c.readOnly} mode={c.mode} dispatch={dispatch} north={projectNorth(B)} scale={scale} /> },
    },
    status: {
      hint: tool === 'line' ? t(pending ? 'e.hintSecond' : 'e.hintFirst')
        : !B ? t('e.hintNoBuilding') : isSection && !part.cut ? t('e.hintDefault') : t('e.hintShown', { view: SHOW_LABEL[show], scale }),
      facts: [{ id: 'tpl', text: t('e.factTemplate', { name: VIEW_TEMPLATES[part.template as keyof typeof VIEW_TEMPLATES]?.name[L] ?? part.template }), pro: true }, ...(ro ? [{ id: 'ro', text: t('e.factRo'), tone: 'warning' as const }] : [])],
    },
    canvasSummary: !B ? t('e.summaryNone') : t('e.summary', { view: SHOW_LABEL[show], levels: B.levels.length, roofs: B.roofs.length }),
  }));

  const d = (show === 'view' ? outputs.view : show === 'section' ? outputs.section : show === 'elevations' ? outputs.elevations : show === 'plan' ? outputs.plan : outputs[`elevation${show}`]) as Drawing | undefined;
  const regionProps = { 'data-canvas-focus': '', tabIndex: -1, role: 'region', 'aria-label': SHOW_LABEL[show] } as const;
  return (
    <div className="se" {...regionProps}>
      {!B ? <StateView kind="empty" text={t('e.emptyBuilding')} />
        : <DrawingCanvas d={d} empty={t('e.nothing')} scale={show === 'plan' ? Math.max(scale, 100) : scale} label={SHOW_LABEL[show]} testid={`se-canvas-${show}`} onPoint={show === 'plan' && tool === 'line' ? onPoint : undefined} />}
    </div>);
}

/** A text field that writes only what was typed, on Enter or leaving it (Esc restores). */
function DraftText({ label, stored, onSave, disabled }: { label: string; stored: string; onSave(v: string): void; disabled: boolean }) {
  const st = useRef({ v: stored, typed: false }), [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { if (!st.current.typed) { st.current.v = stored; redraw(); } }, [stored]);
  return <Input label={label} value={st.current.v} disabled={disabled} maxLength={20}
    onChange={e => { st.current = { v: e.target.value, typed: true }; redraw(); }}
    onBlur={() => { const { v, typed } = st.current; st.current = { v: stored, typed: false }; if (typed && v.trim() && v !== stored) { st.current.v = v; onSave(v.trim()); } redraw(); }}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); st.current = { v: stored, typed: false }; redraw(); } }} />;
}

function SectionProps({ t, part, cut, readOnly, mode, dispatch, north, scale }: { t: (k: SeKey, v?: Record<string, string | number>) => string; part: SectionPart; cut: SectionPart['cut']; readOnly: boolean; mode: 'basic' | 'pro'; dispatch: EditorProps['dispatch']; north: number; scale: number }) {
  const set = (p: Record<string, unknown>) => dispatch('section.setProps', p as never);
  const setCoord = (which: 'a' | 'b', i: 0 | 1, v: number) => {
    if (!cut) return;
    const next = { a: [...cut.a] as P, b: [...cut.b] as P };
    next[which][i] = Math.round(v);
    if (Math.hypot(next.b[0] - next.a[0], next.b[1] - next.a[1]) >= 100) dispatch('section.setCut', next);
  };
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  return <div className="se-props">
    {part.viewAs !== 'section' && <p className="ds-hint" data-testid="se-kept">{t('p.kept', { elev: elevTitle(part.viewAs) })}{' '}
      <Button size="sm" variant="ghost" disabled={readOnly} onClick={() => set({ viewAs: 'section', elevations: [...new Set([...part.elevations, part.viewAs as Dir])] })}>{t('p.keptFix')}</Button></p>}
    <PropsSection tier="main">
      <DraftText label={t('p.name')} stored={part.name} disabled={readOnly} onSave={v => set({ name: v })} />
      <fieldset className="se-elevs" data-testid="se-elevations"><legend>{t('p.elevations')}</legend>
        {DIRS.map(d => <Checkbox key={d} label={cap(DIR_NAME[d])} checked={part.elevations.includes(d)} disabled={readOnly}
          onChange={v => set({ elevations: v ? [...part.elevations, d] : part.elevations.filter(x => x !== d) })} />)}
      </fieldset>
      <Checkbox label={t('p.flip')} checked={part.flip} disabled={readOnly || !cut} onChange={v => set({ flip: v })} />
    </PropsSection>
    <PropsSection tier="more" kind="section-detail" marked={part.terrain_mm !== -300 || part.absolute_m !== null || part.template !== 'permit' || part.depth_mm !== null}>
      <Select label={t('p.template')} value={part.template} disabled={readOnly} onChange={v => set({ template: v })} options={Object.values(VIEW_TEMPLATES).map(v => ({ value: v.id, label: v.name.en }))} />
      <NumberField label={t('p.depth')} value={part.depth_mm} emptyText={t('p.depthAll')} unit="mm" min={100} disabled={readOnly} onCommit={v => set({ depth_mm: Math.max(100, v) })} />
      <NumberField label={t('p.ground')} value={part.terrain_mm} unit="mm" min={-5000} max={5000} disabled={readOnly} onCommit={v => set({ terrain_mm: v })} />
      <NumberField label={t('p.abs')} kind="number" unit="m" value={part.absolute_m} emptyText={t('p.unknown')} disabled={readOnly} onCommit={v => set({ absolute_m: v })} />
      <NumberField label={t('p.fDepth')} value={part.foundation.depth_mm} unit="mm" min={1} disabled={readOnly} onCommit={v => set({ foundation: { depth_mm: v } })} />
      <NumberField label={t('p.fWidth')} value={part.foundation.width_mm} unit="mm" min={1} disabled={readOnly} onCommit={v => set({ foundation: { width_mm: v } })} />
      <NumberField label={t('p.fHeight')} value={part.foundation.footing_mm} unit="mm" min={1} disabled={readOnly} onCommit={v => set({ foundation: { footing_mm: v } })} />
      <NumberField label={t('p.covering')} value={part.roofLayers.covering_mm} unit="mm" min={0} disabled={readOnly} onCommit={v => set({ roofLayers: { covering_mm: v } })} />
      <NumberField label={t('p.rafters')} value={part.roofLayers.rafters_mm} unit="mm" min={0} disabled={readOnly} onCommit={v => set({ roofLayers: { rafters_mm: v } })} />
      <NumberField label={t('p.insulation')} value={part.roofLayers.insulation_mm} unit="mm" min={0} disabled={readOnly} onCommit={v => set({ roofLayers: { insulation_mm: v } })} />
      {cut && <fieldset className="se-coords"><legend>{t('p.line')}</legend>
        <NumberField label={t('p.ax')} value={cut.a[0]} unit="mm" disabled={readOnly} onCommit={v => setCoord('a', 0, v)} />
        <NumberField label={t('p.ay')} value={cut.a[1]} unit="mm" disabled={readOnly} onCommit={v => setCoord('a', 1, v)} />
        <NumberField label={t('p.bx')} value={cut.b[0]} unit="mm" disabled={readOnly} onCommit={v => setCoord('b', 0, v)} />
        <NumberField label={t('p.by')} value={cut.b[1]} unit="mm" disabled={readOnly} onCommit={v => setCoord('b', 1, v)} />
      </fieldset>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[[t('p.north'), t('p.northVal', { deg: Math.round(north * 10) / 10 })], [t('p.shownAt'), `1:${scale}`], [t('p.units'), part.units]]} />
      {/* rebuild bug 10: a north set in the section before B5 was dropped silently – say so where north is shown */}
      {ownNorthIgnored(part.northDeg, north) && <p className="ds-hint" role="note">{t('p.northOwn', { deg: Math.round(part.northDeg * 10) / 10 })}</p>}
    </PropsSection>
  </div>;
}
