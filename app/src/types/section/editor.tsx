// Section / elevation on the v2 editor contract (ux-v2 plan S6d). The canvas is the drawing the user chose: the section
// (or the chosen elevation), all four elevations, or the plan with the section line (click two points there with the
// Section line tool). Declared chrome:
//   Section   Select V │ Section line L · Line through the building · Flip view direction │ Elevation N/E/S/W (menu)
//   Check     Check the section
//   View bar  Show ▾ (Section / Elevations / Plan with the line) · Scale ▾
//   Panes     Properties (kind, name, template, depth; terrain, foundations, roof build-up and the line's coordinates
//             under More settings; north and scale in Technical data)
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { useEditorChrome } from '../../sdk/frame';
import { FieldList, Input, NumberField, PropsSection, Select, StateView, Checkbox } from '../../sdk/ui/kit';
import { VIEW_TEMPLATES, drawingExtents, drawingPage, pageToSvg, type Drawing, type P } from '../../sdk/drawing';
import { building, DIR_NAME, elevTitle, projectNorth, snapCut, type Dir } from './compute';
import { defaultCut } from './roof';
import { SECTION, SectionPart } from './model';
import './section.css';

type Show = 'view' | 'elevations' | 'plan';
const ICON = {
  select: 'M5 3l12 9-6 1-3 6z', line: 'M4 20L20 4M4 20h4M20 4v4', auto: 'M3 12h18M12 3v18M7 7l10 10',
  flip: 'M7 4v16M7 4l-3 3M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3', elev: 'M3 20h18M5 20V9l7-5 7 5v11', check: 'M5 12l5 5 9-10',
};
const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;
const DIRS: Dir[] = ['N', 'E', 'S', 'W'];

/** The drawing at true scale (paper mm), scrollable; with `onPoint` a click gives the plan point (project mm). */
const DrawingCanvas = memo(function DrawingCanvas({ d, scale, label, onPoint, testid }: { d: Drawing | undefined; scale: number; label: string; onPoint?: (p: P, free: boolean) => void; testid: string }) {
  const page = useMemo(() => (d && d.items.length ? drawingPage(d, scale) : null), [d, scale]);
  const svg = useMemo(() => (page ? pageToSvg(page, { picks: true, idPrefix: testid.replace(/\W/g, '') }) : ''), [page, testid]);
  if (typeof window !== 'undefined') { const w = window as unknown as { __mhCount?: Record<string, number> }; if (w.__mhCount) w.__mhCount.seCanvas = (w.__mhCount.seCanvas ?? 0) + 1; }
  if (!page || !d) return <StateView kind="empty" compact text="Nothing to draw yet." />;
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
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const part = SectionPart.parse(readPart<SectionPart>(component.parts, SECTION) ?? {});
  const B = building(props.inputs);
  const auto = defaultCut(B);
  const [show, setShow] = useState<Show>(part.cut || part.mode === 'elevation' ? 'view' : 'plan');
  const [scale, setScale] = useState(100);
  const [tool, setTool] = useState<'select' | 'line'>('select');
  const [pending, setPending] = useState<P | null>(null);
  const partRef = useRef(part); partRef.current = part;
  const roRef = useRef(ro); roRef.current = ro;
  const pendingRef = useRef<P | null>(null);

  const insertAuto = () => {
    if (!auto || ro) return;
    dispatch('section.setCut', auto);
    setShow('view');
    frame?.report?.('Section line drawn across the building.', { undo: true });
  };
  const onPoint = useCallback((p0: P, free: boolean) => {
    if (roRef.current || partRef.current.mode !== 'section') return;
    const prev = pendingRef.current;
    if (!prev) { pendingRef.current = p0; setPending(p0); return; }
    const p = snapCut(prev, p0, free);          // within 7° of horizontal/vertical → straight (Alt: free angle)
    pendingRef.current = null; setPending(null);
    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 100) { dispatch('section.setCut', { a: prev, b: p }); setTool('select'); setShow('view'); frame?.report?.('Section line set.', { undo: true }); }
  }, [dispatch, frame]);
  useEffect(() => { if (tool === 'select') { pendingRef.current = null; setPending(null); } }, [tool]);

  const isSection = part.mode === 'section';
  const viewName = isSection ? `Section ${part.name}` : elevTitle(part.direction);
  const SHOW_LABEL: Record<Show, string> = { view: viewName, elevations: 'Elevations N, E, S, W', plan: 'Plan with the section line' };
  const lineWhy = ro ? READ_ONLY.reason : !isSection ? 'Section lines belong to sections – set Kind to Section in Properties.' : undefined;
  const autoWhy = lineWhy ?? (!auto ? 'There is no building to cut yet – connect the building model in Dependencies.' : undefined);
  const flipWhy = lineWhy ?? (!part.cut ? 'Draw the section line first.' : undefined);

  useEditorChrome(props, () => ({
    tabs: [
      { id: 'section', label: 'Section', commands: [
        { id: 'section.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: tool === 'select', run: () => setTool('select') },
        { id: 'section.line', label: 'Section line', icon: ICON.line, kind: 'tool', shortcut: 'L', active: tool === 'line', groupStart: true,
          run: () => { setTool('line'); setShow('plan'); }, ...(lineWhy ? { disabled: { reason: lineWhy } } : {}), keywords: ['cut', 'draw'] },
        { id: 'section.auto', label: 'Line through the building', icon: ICON.auto, run: insertAuto, ...(autoWhy ? { disabled: { reason: autoWhy } } : {}), keywords: ['default section line', 'cross section'] },
        { id: 'section.flip', label: 'Flip view direction', icon: ICON.flip, run: () => dispatch('section.setProps', { flip: !part.flip }), ...(flipWhy ? { disabled: { reason: flipWhy } } : {}) },
        { id: 'section.elevation', label: 'Elevation', icon: ICON.elev, kind: 'menu', groupStart: true, ...(ro ? { disabled: READ_ONLY } : {}),
          items: DIRS.map(d => ({ id: `section.elevation${d}`, label: elevTitle(d), icon: ICON.elev, run: () => { dispatch('section.setProps', { mode: 'elevation', direction: d }); setShow('view'); } })) },
      ] },
      { id: 'check', label: 'Check', commands: [{ id: 'section.check', label: 'Check the section', icon: ICON.check, run: () => frame?.openPane?.('check'), keywords: ['remarks'] }] },
    ],
    activeTab: tool === 'line' ? 'section' : undefined,
    viewBar: { items: [
      { type: 'select', id: 'show', label: 'Show', value: show, options: (['view', 'elevations', 'plan'] as Show[]).map(v => ({ value: v, label: SHOW_LABEL[v] })), onChange: v => setShow(v as Show) },
      { type: 'select', id: 'scale', label: 'Scale', value: String(scale), options: [50, 100, 200].map(s => ({ value: String(s), label: `1:${s}` })), onChange: v => setScale(Number(v)) },
    ] },
    panes: {
      props: { subtitle: isSection ? (part.cut ? `Section ${part.name} through the building` : 'No section line yet') : elevTitle(part.direction),
        render: c => <SectionProps part={part} readOnly={ro || c.readOnly} mode={c.mode} dispatch={dispatch} north={projectNorth(B)} scale={scale} /> },
    },
    status: {
      hint: tool === 'line' ? (pending ? 'Click the second point of the section line. Nearly straight lines (within 7°) are straightened – hold Alt for any angle.' : 'Click the first point of the section line on the plan.')
        : !B ? 'Connect the building model to draw the section.' : isSection && !part.cut ? 'Draw the section line: Section line (L) on the plan, or "Line through the building".' : `${SHOW_LABEL[show]} at 1:${scale}.`,
      facts: [{ id: 'tpl', text: `Template: ${VIEW_TEMPLATES[part.template as keyof typeof VIEW_TEMPLATES]?.name.en ?? part.template}`, pro: true }, ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : [])],
    },
    canvasSummary: !B ? 'Section without a building model.' : `${SHOW_LABEL[show]}${isSection && !part.cut ? ' – no section line yet' : ''}. ${B.levels.length} storeys, ${B.roofs.length} roof${B.roofs.length === 1 ? '' : 's'}.`,
  }));

  const d = (show === 'view' ? outputs.view : show === 'elevations' ? outputs.elevations : outputs.plan) as Drawing | undefined;
  const regionProps = { 'data-canvas-focus': '', tabIndex: -1, role: 'region', 'aria-label': SHOW_LABEL[show] } as const;
  return (
    <div className="se" {...regionProps}>
      {!B ? <StateView kind="empty" text="There is no building to cut yet. Connect the building model to this part in Dependencies." />
        : show !== 'plan' && isSection && !part.cut && show === 'view'
          ? <StateView kind="empty" text="There is no section line yet." primary={auto && !ro ? { label: 'Line through the building', onClick: insertAuto, testId: 'se-auto-line' } : undefined} />
          : <DrawingCanvas d={d} scale={show === 'plan' ? Math.max(scale, 100) : scale} label={SHOW_LABEL[show]} testid={`se-canvas-${show}`} onPoint={show === 'plan' && tool === 'line' ? onPoint : undefined} />}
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

function SectionProps({ part, readOnly, mode, dispatch, north, scale }: { part: SectionPart; readOnly: boolean; mode: 'basic' | 'pro'; dispatch: EditorProps['dispatch']; north: number; scale: number }) {
  const set = (p: Record<string, unknown>) => dispatch('section.setProps', p as never);
  const cut = part.cut;
  const setCoord = (which: 'a' | 'b', i: 0 | 1, v: number) => {
    if (!cut) return;
    const next = { a: [...cut.a] as P, b: [...cut.b] as P };
    next[which][i] = Math.round(v);
    if (Math.hypot(next.b[0] - next.a[0], next.b[1] - next.a[1]) >= 100) dispatch('section.setCut', next);
  };
  return <div className="se-props">
    <PropsSection tier="main">
      <Select label="Kind" value={part.mode} disabled={readOnly} onChange={v => set({ mode: v })} options={[{ value: 'section', label: 'Section' }, { value: 'elevation', label: 'Elevation' }]} />
      {part.mode === 'section'
        ? <DraftText label="Name" stored={part.name} disabled={readOnly} onSave={v => set({ name: v })} />
        : <Select label="Elevation" value={part.direction} disabled={readOnly} onChange={v => set({ direction: v })} options={DIRS.map(d => ({ value: d, label: `${DIR_NAME[d][0].toUpperCase()}${DIR_NAME[d].slice(1)}` }))} />}
      <Select label="View template" value={part.template} disabled={readOnly} onChange={v => set({ template: v })} options={Object.values(VIEW_TEMPLATES).map(v => ({ value: v.id, label: v.name.en }))} />
      {part.mode === 'section' && <NumberField label="View depth" value={part.depth_mm} emptyText="whole building" unit="mm" min={100} disabled={readOnly} onCommit={v => set({ depth_mm: Math.max(100, v) })} />}
      {part.mode === 'section' && <Checkbox label="Flip view direction" checked={part.flip} disabled={readOnly || !cut} onChange={v => set({ flip: v })} />}
    </PropsSection>
    <PropsSection tier="more" kind="section-detail" marked={part.terrain_mm !== -300 || part.absolute_m !== null}>
      <NumberField label="Ground relative to ±0.00" value={part.terrain_mm} unit="mm" min={-5000} max={5000} disabled={readOnly} onCommit={v => set({ terrain_mm: v })} />
      <NumberField label="±0.00 above sea level" kind="number" unit="m" value={part.absolute_m} emptyText="unknown" disabled={readOnly} onCommit={v => set({ absolute_m: v })} />
      <NumberField label="Footing depth below ground" value={part.foundation.depth_mm} unit="mm" min={1} disabled={readOnly} onCommit={v => set({ foundation: { depth_mm: v } })} />
      <NumberField label="Footing width" value={part.foundation.width_mm} unit="mm" min={1} disabled={readOnly} onCommit={v => set({ foundation: { width_mm: v } })} />
      <NumberField label="Footing height" value={part.foundation.footing_mm} unit="mm" min={1} disabled={readOnly} onCommit={v => set({ foundation: { footing_mm: v } })} />
      <NumberField label="Roof covering with battens" value={part.roofLayers.covering_mm} unit="mm" min={0} disabled={readOnly} onCommit={v => set({ roofLayers: { covering_mm: v } })} />
      <NumberField label="Rafters" value={part.roofLayers.rafters_mm} unit="mm" min={0} disabled={readOnly} onCommit={v => set({ roofLayers: { rafters_mm: v } })} />
      <NumberField label="Insulation under the rafters" value={part.roofLayers.insulation_mm} unit="mm" min={0} disabled={readOnly} onCommit={v => set({ roofLayers: { insulation_mm: v } })} />
      {part.mode === 'section' && cut && <fieldset className="se-coords"><legend>Section line (plan coordinates)</legend>
        <NumberField label="Start X" value={cut.a[0]} unit="mm" disabled={readOnly} onCommit={v => setCoord('a', 0, v)} />
        <NumberField label="Start Y" value={cut.a[1]} unit="mm" disabled={readOnly} onCommit={v => setCoord('a', 1, v)} />
        <NumberField label="End X" value={cut.b[0]} unit="mm" disabled={readOnly} onCommit={v => setCoord('b', 0, v)} />
        <NumberField label="End Y" value={cut.b[1]} unit="mm" disabled={readOnly} onCommit={v => setCoord('b', 1, v)} />
      </fieldset>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[['Project north', `${Math.round(north * 10) / 10}° (set in the floor plan)`], ['Shown at', `1:${scale}`], ['Drawing units', part.units]]} />
    </PropsSection>
  </div>;
}
