// Room interior – the room card (E18-F01-S01..S04) on the v2 editor contract (ux-v2 plan S6b). The canvas is the
// chosen view: the sheet (areas, surfaces with corners, openings, finishes, services, fixtures, photos, readings) or a
// true-scale drawing (plan, wall unfolding, floor finishes, reflected ceiling). Declared chrome:
//   Room     Select V │ Wall finish · Floor finish · Ceiling │ Room sheets for all rooms
//   Check    Check the room
//   View bar Show ▾ (Sheet, Plan, Wall unfolding, Floor finishes, Reflected ceiling) · Scale ▾
//   Panes    Properties (room, use, required finishes, notes, units; checklist and unfolding under More settings),
//            List (surfaces, openings, points)
// "Wall finish / Floor finish / Ceiling" open the connected tile layout with exactly that surface selected.
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { fmtMm, frameOf, hostExtras, inputPayloads, readPart } from '../../sdk';
import { useEditorChrome } from '../../sdk/frame';
import { roomTitle } from '../../sdk/roomCode';
import type { ChromeCommand } from '../../sdk/chrome';
import { ProvenanceGlyph } from '../../sdk/ui';
import { Button, Checkbox, FieldHeader, FieldList, Input, ListRows, PropsSection, Select, StateView, TextArea } from '../../sdk/ui/kit';
import { TextDraft } from './draft';
import { drawingPage, pageToSvg, type Drawing } from '../../sdk/drawing';
import { planRoomSheets, type TransactHost } from './bulk';
import { ROOM, type RoomPart, type RoomSet, type RoomSheet } from './model';
import './room.css';

type View = 'sheet' | 'plan' | 'unfold' | 'floor' | 'ceiling';
const VIEW_LABEL: Record<View, string> = { sheet: 'Sheet', plan: 'Plan', unfold: 'Wall unfolding', floor: 'Floor finishes', ceiling: 'Reflected ceiling' };
const ICON = {
  select: 'M5 3l12 9-6 1-3 6z', wall: 'M3 7h18v10H3zM9 7v10M15 7v10', floor: 'M3 17l6-10h12l-6 10zM9 7l-3 10', ceiling: 'M3 7l6 10h12L15 7zM12 3v4',
  sheets: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6', check: 'M5 12l5 5 9-10',
};
const READ_ONLY = { reason: 'This is a past version – it cannot be changed.' } as const;
const n = (v: number, d = 2) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
const frag = (u: string) => u.split('#').pop() ?? u;

function Preview({ d, scale, label, onPick }: { d: Drawing | undefined; scale: number; label: string; onPick?: (urn: string) => void }) {
  const svg = useMemo(() => (d && d.items.length ? pageToSvg(drawingPage(d, scale), { picks: true, idPrefix: label.replace(/\W/g, '') }) : ''), [d, scale, label]);
  if (!svg) return <p className="ds-hint">Nothing to draw yet.</p>;
  return <div className="rm-draw" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }}
    onClick={e => { const p = (e.target as Element).closest?.('[data-pick]')?.getAttribute('data-pick'); if (p && onPick) onPick(p); }} />;
}

export default function RoomEditor(props: EditorProps) {
  const { component, outputs, inputs, dispatch, project } = props;
  const frame = frameOf(props);
  const pro = frame?.mode === 'pro';   // acceptance-5: "assumed" badges only in Pro
  const ro = !!frame?.readOnly;
  const part = readPart<RoomPart>(component.parts, ROOM);
  const sheet = outputs.room as RoomSheet | undefined;
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(r => r.rooms);
  const [view, setView] = useState<View>('sheet');
  const [scale, setScale] = useState(50);
  const [check, setCheck] = useState('');
  const [bulk, setBulk] = useState<ReturnType<typeof planRoomSheets> | null>(null);
  const x = sheet?.room;
  const host = hostExtras(props) as ReturnType<typeof hostExtras> & TransactHost;
  const finishSource = component.component.connectors.find(k => k.target.port === 'finishes')?.source.component;
  const surfaces = sheet?.surfaces ?? [];
  const walls = surfaces.filter(s => s.kind === 'wall');
  const selected = new Set(props.selection.map(frag));
  const isSel = (urn: string) => selected.has(frag(urn));
  const openFinish = (urn: string) => {
    const surface = urn.includes('#') ? urn.split('#').slice(0, 2).join('#') : urn;
    if (finishSource && props.openComponent) props.openComponent(String(finishSource), [surface]);
    else props.select([surface]);
  };
  const startBulk = () => {
    if (!project) return;
    const k = component.component.connectors.find(c => c.target.port === 'rooms');
    const all = (k && host.sourcePayload ? (host.sourcePayload(k.id) as RoomSet | undefined)?.rooms : undefined) ?? rooms;
    setBulk(planRoomSheets(project, component.component, 'en', all));
  };
  const applyBulk = () => {
    if (!bulk || !host.transact) return;
    host.transact(`Room sheets: ${bulk.create.length}`, bulk.commands);
    frame?.report?.(`Created ${bulk.create.length} room ${bulk.create.length === 1 ? 'sheet' : 'sheets'}.`, { undo: true });
    setBulk(null);
  };

  // ───────── chrome ─────────
  const first = (kind: string) => surfaces.find(s => s.kind === kind);
  const finishCmd = (id: string, label: string, icon: string, kind: string): ChromeCommand => {
    const s = first(kind);
    const why = !x ? 'Choose the room first.' : !s ? `This room has no ${kind} surface yet – connect the room surfaces of a building model.` : !finishSource ? 'No tile layout uses this room yet – add a Finishes part and connect it to the room.' : undefined;
    return { id: `room.${id}`, label, icon, run: () => s && openFinish(s.urn), ...(why ? { disabled: { reason: why } } : {}), keywords: ['finishes', 'tiles'] };
  };
  const bulkWhy = ro ? READ_ONLY.reason : !project ? 'The project is not loaded.' : rooms.length < 2 ? 'There is only one room to make a sheet for.' : undefined;
  useEditorChrome(props, () => ({
    tabs: [
      { id: 'room', label: 'Room', commands: [
        { id: 'room.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: true, run: () => props.select([]) },
        { ...finishCmd('wallFinish', 'Wall finish', ICON.wall, 'wall'), groupStart: true },
        finishCmd('floorFinish', 'Floor finish', ICON.floor, 'floor'),
        finishCmd('ceilingFinish', 'Ceiling', ICON.ceiling, 'ceiling'),
        { id: 'room.sheetsAll', label: 'Room sheets for all rooms', icon: ICON.sheets, groupStart: true, run: startBulk, ...(bulkWhy ? { disabled: { reason: bulkWhy } } : {}) },
      ] },
      { id: 'check', label: 'Check', commands: [{ id: 'room.check', label: 'Check the room', icon: ICON.check, run: () => frame?.openPane?.('check'), keywords: ['remarks'] }] },
    ],
    viewBar: { items: [
      { type: 'select', id: 'view', label: 'Show', value: view, options: (Object.keys(VIEW_LABEL) as View[]).map(v => ({ value: v, label: VIEW_LABEL[v] })), onChange: v => setView(v as View) },
      ...(view !== 'sheet' ? [{ type: 'select' as const, id: 'scale', label: 'Scale', value: String(scale), options: [20, 25, 50, 100].map(s => ({ value: String(s), label: `1:${s}` })), onChange: (v: string) => setScale(Number(v)) }] : []),
    ] },
    panes: {
      props: { subtitle: x ? `Room ${roomTitle(x)}` : 'Choose the room this sheet is for', render: c => <RoomProps part={part} sheet={sheet} rooms={rooms} readOnly={ro || c.readOnly} mode={c.mode} dispatch={dispatch} check={check} setCheck={setCheck} walls={walls} /> },
      list: { subtitle: 'Surfaces, openings and points of the room', render: () => <ListRows label="Room elements" selected={props.selection[0] ?? null} onSelect={u => props.select([u])}
        empty={<p className="ds-hint">Nothing listed yet – choose the room first.</p>}
        groups={[
          { id: 'surfaces', label: 'Surfaces', rows: surfaces.filter(s => s.kind !== 'reveal').map(s => ({ id: s.urn, label: s.label, value: `${n(s.net_m2)} m²` })) },
          { id: 'openings', label: 'Openings', rows: (sheet?.openings ?? []).map(o => ({ id: o.urn, label: `${o.id} · ${o.type}`, value: `${Math.round(o.width_mm)} × ${Math.round(o.height_mm)}` })) },
          { id: 'points', label: 'Service points', rows: (sheet?.services ?? []).map(s => ({ id: s.urn, label: `${frag(s.urn)} · ${s.kind}`, value: fmtMm(s.height_mm, 'en') })) },
        ]} /> },
    },
    status: { hint: !x ? 'Choose the room this sheet is for.' : view === 'sheet' ? `${roomTitle(x)}: ${n(x.area_m2)} m² floor, ${n(x.netWall_m2, 1)} m² of walls (net).` : `Click a wall or tile to open the tile layout with that surface.`,
      facts: [{ id: 'dunits', text: `Drawings in ${part.units ?? 'cm'}`, pro: true }, ...(ro ? [{ id: 'ro', text: 'Read-only', tone: 'warning' as const }] : [])] },
    canvasSummary: x ? `Room sheet ${roomTitle(x)}: floor ${n(x.area_m2)} m², walls ${n(x.grossWall_m2, 1)} m² gross / ${n(x.netWall_m2, 1)} m² net, perimeter ${n(x.perimeter_m)} m, ${surfaces.length} surfaces, ${sheet?.openings.length ?? 0} openings. Showing: ${VIEW_LABEL[view]}.` : 'Room sheet without a room yet.',
    elementLabel: urn => surfaces.find(s => frag(s.urn) === frag(urn))?.label ?? sheet?.openings.find(o => frag(o.urn) === frag(urn))?.id,
  }));

  // ───────── canvas ─────────
  const regionProps = { 'data-canvas-focus': '', tabIndex: -1, role: 'region', 'aria-label': `Room sheet – ${VIEW_LABEL[view]}` } as const;
  if (!sheet || !x) return <div className="rm" {...regionProps}><div className="rm-empty">{rooms.length
    ? <div className="rm-choose"><StateView kind="empty" compact text="Which room is this sheet for? Choose one." />
      <div className="rm-pick" role="group" aria-label="Rooms">{rooms.map(r => { const id = r.id ?? frag(r.urn); return <Button key={r.urn} size="sm" disabled={ro} data-testid={`rm-pick-${id}`} onClick={() => dispatch('room.selectRoom', { room: id })}>{roomTitle({ ...r, id })}</Button>; })}</div></div>
    : <StateView kind="empty" text="There is no room yet. Draw a room on the floor plan, or connect a floor plan or building model to this part in Dependencies." />}</div></div>;
  return (
    <div className="rm" {...regionProps}>
      {bulk && <div className="rm-bulk" role="group" aria-label="Room sheets for all rooms">
        <p><b>Create {bulk.create.length} room {bulk.create.length === 1 ? 'sheet' : 'sheets'}?</b> {bulk.skipped.length ? `Skipped (they already have a sheet): ${bulk.skipped.join(', ')}.` : ''}</p>
        <p className="ds-hint">{bulk.create.map(c => c.name).join(' · ') || 'Nothing to create.'}</p>
        {!host.transact && <p className="ds-hint">Parts cannot be created from here in this version – use "New part" on the project page.</p>}
        <div className="rm-acts"><Button size="sm" onClick={() => setBulk(null)}>Cancel</Button>
          <Button size="sm" variant="primary" disabled={!bulk.create.length || !host.transact} onClick={applyBulk}>Create (one change)</Button></div>
      </div>}
      <div className="rm-kpis">
        <div className="rm-kpi"><span>Floor</span><b>{n(x.area_m2)} m²</b></div>
        <div className="rm-kpi"><span>Walls gross / net</span><b>{n(x.grossWall_m2, 1)} / {n(x.netWall_m2, 1)} m²</b></div>
        <div className="rm-kpi"><span>Perimeter</span><b>{n(x.perimeter_m)} m</b></div>
        <div className="rm-kpi"><span>Height</span><b>{fmtMm(x.clearHeight_mm, 'en')}</b></div>
      </div>
      {view === 'plan' && <section className="rm-view"><h2>{roomTitle(x)} – plan <span className="ds-hint">1:{scale} · dimensions from finished faces</span></h2>
        <Preview d={outputs.view as Drawing | undefined} scale={scale} label="Room plan" onPick={urn => props.select([urn])} /></section>}
      {(view === 'floor' || view === 'ceiling') && <section className="rm-view"><h2>{roomTitle(x)} – {view === 'floor' ? 'floor finishes, laying direction, transitions' : 'reflected ceiling: zones, heights, lights'}</h2>
        <Preview d={outputs[view] as Drawing | undefined} scale={scale} label={view === 'floor' ? 'Floor finishes plan' : 'Reflected ceiling plan'} onPick={openFinish} /></section>}
      {view === 'unfold' && <section className="rm-view"><h2>{roomTitle(x)} – wall unfolding</h2>
        <p className="ds-hint">Click a tile or a wall to open the tile layout with that surface. The layout of the unfolding is in Properties › More settings.</p>
        <Preview d={outputs.unfolding as Drawing | undefined} scale={scale} label="Wall unfolding" onPick={openFinish} /></section>}
      {view === 'sheet' && <div className="rm-grid">
        <section className="rm-card">
          <h2>{roomTitle(x)} {pro && sheet.status && <ProvenanceGlyph status={sheet.status} locale="en" />}</h2>
          <Preview d={outputs.view as Drawing | undefined} scale={100} label="Room plan" onPick={urn => props.select([urn])} />
        </section>
        <section className="rm-card rm-tables">
          {((outputs.finishes as { rows?: { id: string; cells: Record<string, string | number> }[] } | undefined)?.rows ?? []).length > 0 && <table className="rm-table"><caption>Finishes schedule</caption>
            <thead><tr><th scope="col">Element</th><th scope="col">Finish</th><th scope="col">Product</th><th scope="col">Colour</th><th scope="col" className="r">Quantity</th></tr></thead>
            <tbody>{(outputs.finishes as { rows: { id: string; cells: Record<string, string | number> }[] }).rows.map(r => <tr key={r.id}><td>{r.cells.group}</td><td>{r.cells.kind}</td><td>{r.cells.product}</td><td>{r.cells.colour}</td><td className="r">{n(Number(r.cells.area))}{String(r.cells.kind).endsWith('[m]') ? ' m' : ' m²'}</td></tr>)}</tbody></table>}
          {walls.length > 0 ? <table className="rm-table"><caption>Surfaces</caption><thead><tr><th scope="col">Surface</th><th scope="col">Corners</th><th scope="col" className="r">W × H (mm)</th><th scope="col" className="r">Net</th><th scope="col">Finish</th></tr></thead>
            <tbody>{surfaces.filter(s => s.kind !== 'reveal').map(s => <tr key={s.urn} className={isSel(s.urn) ? 'is-selected' : ''}><td><button type="button" className="rm-link" onClick={() => openFinish(s.urn)}>{s.label}</button> {pro && <ProvenanceGlyph status={s.status} locale="en" />}</td><td>{s.corners ? `${s.corners[0]}–${s.corners[1]}` : s.kind}</td>
              <td className="r">{Math.round(s.width_mm)} × {Math.round(s.height_mm)}</td><td className="r">{n(s.net_m2)} m²</td><td>{s.finish ?? '—'}</td></tr>)}</tbody></table>
            : <table className="rm-table"><caption>Walls</caption><thead><tr><th scope="col">Wall</th><th scope="col" className="r">Length</th><th scope="col" className="r">Gross area</th></tr></thead>
              <tbody>{sheet.walls.map(w => <tr key={w.index}><td>Wall {w.index}</td><td className="r">{fmtMm(Math.round(w.length_mm), 'en')}</td><td className="r">{n(w.gross_m2)} m²</td></tr>)}</tbody></table>}
          {sheet.openings.length > 0 && <table className="rm-table"><caption>Openings</caption><thead><tr><th scope="col">Opening</th><th scope="col">Type</th><th scope="col" className="r">W × H (mm)</th><th scope="col" className="r">Sill (mm)</th></tr></thead>
            <tbody>{sheet.openings.map(o => <tr key={o.urn} className={isSel(o.urn) ? 'is-selected' : ''}><td>{o.id}</td><td>{o.type}</td><td className="r">{Math.round(o.width_mm)} × {Math.round(o.height_mm)}</td><td className="r">{Math.round(o.sill_mm)}</td></tr>)}</tbody></table>}
          {(sheet.services ?? []).length > 0 && <table className="rm-table"><caption>Service points</caption><thead><tr><th scope="col">Point</th><th scope="col">Kind</th><th scope="col" className="r">Height</th></tr></thead>
            <tbody>{sheet.services!.map(s => <tr key={s.urn}><td>{frag(s.urn)}</td><td>{s.kind}</td><td className="r">{fmtMm(s.height_mm, 'en')} {pro && <ProvenanceGlyph status={s.status} locale="en" />}</td></tr>)}</tbody></table>}
          {(sheet.fixtures ?? []).length > 0 && <table className="rm-table"><caption>Fixtures</caption><thead><tr><th scope="col">Fixture</th><th scope="col">Product</th></tr></thead>
            <tbody>{sheet.fixtures!.map(f => <tr key={f.urn}><td>{frag(f.urn)}</td><td>{frag(f.product)}</td></tr>)}</tbody></table>}
          {(sheet.photos ?? []).length > 0 && <div className="rm-photos"><h3>Photos</h3>
            <ul>{sheet.photos!.map(p => <li key={p.urn}><img src={props.blobUrl(p.blob)} alt={p.caption ?? p.name} loading="lazy" />
              <span>{p.caption ?? p.name}</span><span className="ds-hint">{p.takenAt?.slice(0, 10) ?? ''}{p.status === 'measured' ? ' · measured' : ''}</span></li>)}</ul></div>}
          {sheet.readings.length > 0 && <table className="rm-table"><caption>Measurements</caption><thead><tr><th scope="col">Reading</th><th scope="col" className="r">Value</th><th scope="col">Status</th></tr></thead>
            <tbody>{sheet.readings.map(m => <tr key={m.key}><td>{m.label}<div className="ds-hint">{m.expression ? `“${m.expression}”` : m.key}</div></td><td className="r">{fmtMm(m.value_mm, 'en')}</td><td>{pro && <ProvenanceGlyph status={m.status} locale="en" />}</td></tr>)}</tbody></table>}
        </section>
      </div>}
    </div>);
}

/** A text field that writes only what the user typed (TextDraft); `multiline` keeps line breaks (notes). */
function DraftField({ label, stored, onSave, disabled, placeholder, multiline }: { label: string; stored: string; onSave(v: string): void; disabled: boolean; placeholder?: string; multiline?: boolean }) {
  const d = useRef(new TextDraft(stored)), [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { d.current.sync(stored); redraw(); }, [stored]);
  const common = {
    label, disabled, placeholder, value: d.current.value,
    onFocus: () => d.current.focus(),
    onBlur: () => { const v = d.current.commit(stored); redraw(); if (v !== null) onSave(v); },
  };
  return multiline
    ? <TextArea {...common} rows={4} onChange={e => { d.current.change(e.target.value); redraw(); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); d.current.revert(stored); redraw(); } }} />
    : <Input {...common} onChange={e => { d.current.change(e.target.value); redraw(); }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); d.current.revert(stored); redraw(); } }} />;
}

/** Properties: the room this sheet is for, its use and owned notes; checklist and unfolding under More settings. Text
 *  fields write only what the user typed (DraftField). */
function RoomProps({ part, sheet, rooms, readOnly, mode, dispatch, check, setCheck, walls }: {
  part: RoomPart; sheet?: RoomSheet; rooms: RoomSet['rooms']; readOnly: boolean; mode: 'basic' | 'pro'; dispatch: EditorProps['dispatch'];
  check: string; setCheck(v: string): void; walls: NonNullable<RoomSheet['surfaces']>;
}) {
  const x = sheet?.room;
  const u = part.unfolding ?? { layout: 'cross', start: 0, direction: 'cw' };
  const req = (part.requiredFinishes ?? []).join(', ');
  return <div className="rm-props">
    {x && <FieldHeader title={roomTitle(x)} kind="Room" />}
    <PropsSection tier="main">
      {rooms.length > 0 && <Select label="Room" value={x ? (rooms.find(r => r.urn === x.urn || (r.id ?? frag(r.urn)) === x.id)?.id ?? frag(x.urn)) : ''} disabled={readOnly} placeholder={x ? undefined : '— choose —'}
        onChange={v => v && dispatch('room.selectRoom', { room: v })} options={rooms.map(r => ({ value: r.id ?? frag(r.urn), label: roomTitle({ ...r, id: r.id ?? frag(r.urn) }) }))} />}
      <DraftField label="Room use" stored={part.function ?? ''} disabled={readOnly} placeholder="e.g. bathroom" onSave={v => dispatch('room.setMeta', { function: v })} />
      <DraftField label="Required finishes (comma separated)" stored={req} disabled={readOnly} placeholder="e.g. tiles to 210 cm, paint above"
        onSave={v => dispatch('room.setMeta', { requiredFinishes: v.split(',').map(t => t.trim()).filter(Boolean) })} />
      <DraftField multiline label="Notes" stored={part.notes ?? ''} disabled={readOnly} onSave={v => dispatch('room.setMeta', { notes: v })} />
      <Select label="Drawing units" value={part.units ?? 'cm'} disabled={readOnly} onChange={v => dispatch('room.setUnits', { units: v })} options={[{ value: 'cm', label: 'cm' }, { value: 'mm', label: 'mm' }]} />
    </PropsSection>
    <PropsSection tier="more" kind="room-sheet" marked={(part.checklist ?? []).some(c => !c.done) || !!part.unfolding}>
      <div className="rm-check" role="group" aria-label="Checklist">
        <span className="ds-label">Checklist</span>
        {(part.checklist ?? []).map(c => <div key={c.id} className="rm-row">
          <Checkbox label={c.text} checked={c.done} disabled={readOnly} onChange={v => dispatch('room.toggleCheck', { id: c.id, done: v })} />
          <Button size="sm" variant="ghost" disabled={readOnly} aria-label={`Remove “${c.text}”`} onClick={() => dispatch('room.removeCheck', { id: c.id })}>Remove</Button></div>)}
        <form className="rm-row" onSubmit={e => { e.preventDefault(); if (check.trim()) { dispatch('room.addCheck', { text: check.trim() }); setCheck(''); } }}>
          <Input label="New checklist item" hideLabel value={check} disabled={readOnly} placeholder="New item…" onChange={e => setCheck(e.target.value)} />
          <Button size="sm" type="submit" disabled={readOnly || !check.trim()}>Add</Button></form>
      </div>
      <Select label="Wall unfolding layout" value={u.layout} disabled={readOnly} onChange={v => dispatch('room.setUnfolding', { layout: v })}
        options={[{ value: 'cross', label: 'Cross (floor in the middle)' }, { value: 'strip', label: 'Strip' }]} />
      {u.layout === 'strip' && <>
        <Select label="Start wall" value={String(u.start)} disabled={readOnly} onChange={v => dispatch('room.setUnfolding', { start: Number(v) })}
          options={walls.map((w, i) => ({ value: String(i), label: `${w.label}${w.corners ? ` (${w.corners[0]}–${w.corners[1]})` : ''}` }))} />
        <Select label="Direction" value={u.direction} disabled={readOnly} onChange={v => dispatch('room.setUnfolding', { direction: v })}
          options={[{ value: 'cw', label: 'Clockwise' }, { value: 'ccw', label: 'Counter-clockwise' }]} />
      </>}
    </PropsSection>
    {x && <PropsSection tier="technical" mode={mode}>
      <FieldList className="ds-flist" rows={[['Element', x.urn], ['Level', x.level], ['Perimeter', `${n(x.perimeter_m)} m`], ['Walls gross', `${n(x.grossWall_m2)} m²`], ['Walls net', `${n(x.netWall_m2)} m²`]]} />
    </PropsSection>}
  </div>;
}
