// Properties pane of the sheet set (ux-v2 spec §6, mockup Sheets.dc.html "Właściwości"): rendered by the host from the
// editor's declaration. Three subjects:
//   a view on a sheet   main: Title, Scale · More settings: position and size, layers · Technical: source
//   a sheet             main: Title, Format, Scale; "Drawings on this sheet"; "Add drawing" (every drawing of the
//                       project – connected or not) · More settings: the title block and the set · Technical: number,
//                       revisions
//   nothing / generated the set's own properties (title block) and the tiler pages
// Paper positions are shown in the user's length unit (status bar "Units", finding m-p). Text fields keep a local draft
// that follows the stored value until the user types (no stale value re-sent after an undo).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Checkbox, FieldList, FieldRow, Input, NumberField, PropsSection, Select, StateView, type LengthUnit } from '../../../sdk/ui/kit';
import { VIEW_TEMPLATES, type Drawing } from '../../../sdk/drawing';
import { SCALE_PRESETS, SIZES, STAGES, sheetNo, stageOf, type SheetOutput, type SheetPart, type SheetSetPart, type Stage, type ViewportPart } from '../model';
import { STAGE_LABEL } from '../labels';
import type { PlannedSheet } from '../pages';
import type { ProjectDrawing } from './drawings';

export const FOCUS_ATTR = 'data-sh-focus';
const STAGE_EN: Record<Stage, string> = { concept: 'Concept design', permit: 'Building permit design', construction: 'Construction design', survey: 'As-built survey' };

export interface SheetPropsInput {
  part: SheetSetPart;
  page: PlannedSheet | undefined;
  sheet: SheetPart | undefined;
  vp: ViewportPart | undefined;
  vpDrawing: Drawing | undefined;
  drawings: ProjectDrawing[];
  out: SheetOutput | undefined;
  readOnly: boolean;
  canWire: boolean;
  mode: 'basic' | 'pro';
  units: LengthUnit;
  shownStage: Stage;
  wsName: string;
  note: string;
  setNote(v: string): void;
  /** sheet ids in the "To review" state. */
  toReview: string[];
  hasFinishes: boolean;
  options: { id: string; name: string }[];
  sourceName(connector: string): string;
  dispatch(type: string, payload: Record<string, unknown>, label?: string): void;
  setSheetScale(scale: number): void;
  place(d: ProjectDrawing): void;
  selectView(id: string | null): void;
  resetView(): void;
  removeView(): void;
  deleteSheet(): void;
  moveSheet(dir: -1 | 1): void;
}

/** Text input with a local draft: follows the stored value until the user types; Enter / leaving saves, Esc reverts. */
function DraftInput({ label, value, onCommit, readOnly, focus, allowEmpty, placeholder, testId }: {
  label: string; value: string; onCommit(v: string): void; readOnly: boolean; focus?: string; allowEmpty?: boolean; placeholder?: string; testId?: string;
}) {
  const [text, setText] = useState(value);
  const typed = useRef(false);
  useEffect(() => { if (!typed.current) setText(value); }, [value]);
  const commit = () => {
    const v = text.trim();
    if (typed.current && v !== value && (v || allowEmpty)) onCommit(v);
    else setText(value);
    typed.current = false;
  };
  return <Input label={label} value={text} readOnly={readOnly} placeholder={placeholder} {...(focus ? { [FOCUS_ATTR]: focus } : {})} {...(testId ? { 'data-testid': testId } : {})}
    onChange={e => { typed.current = true; setText(e.target.value); }} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape' && typed.current) { e.stopPropagation(); typed.current = false; setText(value); } }} />;
}

const scaleOptions = (cur?: number) => [...new Set([...SCALE_PRESETS, ...(cur ? [cur] : [])])].sort((a, b) => a - b).map(s => ({ value: String(s), label: `1:${s}${SCALE_PRESETS.includes(s as never) ? '' : ' (not standard)'}` }));
const FORMATS = SIZES.flatMap(s => (['landscape', 'portrait'] as const).map(o => ({ value: `${s}|${o}`, label: `${s} ${o}` })));

export function SheetProps(p: SheetPropsInput): ReactNode {
  if (p.vp && p.sheet) return <ViewProps {...p} vp={p.vp} sheet={p.sheet} />;
  if (p.sheet) return <SheetOwnProps {...p} sheet={p.sheet} />;
  return <>
    {p.page && <PropsSection tier="main" title={p.page.title}>
      <p className="ds-hint">Made automatically from the finish layout. Change it in the Finishes part, or switch these sheets off under More settings.</p>
    </PropsSection>}
    {!p.page && <StateView kind="nothing-selected" compact text="No sheet yet. Use New sheet or Add drawing to start the set." />}
    <SetProps {...p} />
  </>;
}

function ViewProps(p: SheetPropsInput & { vp: ViewportPart; sheet: SheetPart }) {
  const { vp, sheet, readOnly } = p;
  const patch = (x: Partial<ViewportPart>, label?: string) => p.dispatch('sheet.updateViewport', { sheet: sheet.id, id: vp.id, patch: x }, label);
  const len = (k: 'x' | 'y' | 'w' | 'h', label: string) => <NumberField label={label} value={Math.round(vp[k])} unit={p.units} readOnly={readOnly} min={k === 'w' || k === 'h' ? 10 : -2000} max={2000}
    onCommit={v => { if (k === 'x' || k === 'y' || v > 0) patch({ [k]: Math.round(v) }); }} />;
  return <>
    <PropsSection tier="main">
      <DraftInput label="Title on the sheet" value={vp.title ?? p.vpDrawing?.title ?? ''} readOnly={readOnly} focus="title" allowEmpty onCommit={v => patch({ title: v }, 'Rename view')} />
      <div {...{ [FOCUS_ATTR]: 'scale' }}>
        <Select label="Scale" value={String(vp.scale)} disabled={readOnly} options={scaleOptions(vp.scale)} onChange={v => p.setSheetScale(Number(v))} />
      </div>
      <FieldRow label="On sheet" value={`${sheetNo(sheet.id)} ${sheet.title}`} />
      <div className="sh2-acts">
        <Button size="sm" disabled={readOnly || (!vp.crop && !vp.center)} onClick={p.resetView}>Show all</Button>
        <Button size="sm" variant="danger" disabled={readOnly} onClick={p.removeView} data-testid="sh-remove-view">Remove from sheet</Button>
      </div>
      <p className="ds-hint">Drag the drawing on the sheet, or use the arrow keys (Shift moves 10 mm).</p>
    </PropsSection>
    <PropsSection tier="more" kind="sheet-view" marked={!!vp.crop || vp.hidden.length > 0}>
      {len('x', 'Centre from the left')}{len('y', 'Centre from the top')}{len('w', 'Width')}{len('h', 'Height')}
      {p.vpDrawing && p.vpDrawing.layers.length > 0 && <fieldset className="sh2-layers"><legend>Shown on the sheet</legend>
        {p.vpDrawing.layers.map(l => <Checkbox key={l.id} label={layerName(l.name)} disabled={readOnly} checked={!vp.hidden.includes(l.id)}
          onChange={on => patch({ hidden: on ? vp.hidden.filter(x => x !== l.id) : [...vp.hidden, l.id] })} />)}
      </fieldset>}
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList rows={[['View', vp.id], ['Drawing from', p.sourceName(vp.connector)], ['Paper size', `${Math.round(vp.w)} × ${Math.round(vp.h)} mm`]]} />
    </PropsSection>
  </>;
}

const LAYER_EN: Record<string, string> = { walls: 'Walls', openings: 'Doors and windows', rooms: 'Rooms', dims: 'Dimensions', levels: 'Levels', title: 'Titles', scale: 'Scale captions', notes: 'Notes', symbols: 'Symbols', roof: 'Roof', ground: 'Ground', cut: 'Section line', grid: 'Grid', tags: 'Labels', furniture: 'Furniture', roofLayers: 'Roof build-up' };
const layerName = (n: string) => LAYER_EN[n] ?? n.charAt(0).toUpperCase() + n.slice(1);

function SheetOwnProps(p: SheetPropsInput & { sheet: SheetPart }) {
  const { sheet, part, readOnly } = p;
  const size = sheet.size ?? part.size, orientation = sheet.orientation ?? part.orientation;
  const scales = [...new Set(sheet.viewports.map(v => v.scale))];
  const here = p.drawings.filter(d => d.connector && d.placedOn.includes(sheet.id));
  const others = p.drawings.filter(d => !(d.connector && d.placedOn.includes(sheet.id)));
  const review = p.toReview.includes(sheet.id);
  return <>
    <PropsSection tier="main" title={`Sheet ${sheetNo(sheet.id)}`}>
      {review && <p className="sh2-review" role="note">This sheet changed together with its drawings. Check the labels before printing.</p>}
      <DraftInput label="Sheet title" value={sheet.title} readOnly={readOnly} focus="sheetTitle" onCommit={v => p.dispatch('sheet.updateSheet', { id: sheet.id, title: v }, 'Rename sheet')} />
      <Select label="Format" value={`${size}|${orientation}`} disabled={readOnly} options={FORMATS}
        onChange={v => { const [s, o] = v.split('|'); p.dispatch('sheet.updateSheet', { id: sheet.id, size: s === part.size ? null : s, orientation: o === part.orientation ? null : o }, 'Sheet format'); }} />
      {scales.length > 0 && <div {...{ [FOCUS_ATTR]: 'scale' }}>
        <Select label="Scale" value={scales.length === 1 ? String(scales[0]) : ''} placeholder={scales.length > 1 ? `Mixed (${scales.map(s => `1:${s}`).join(', ')})` : undefined} disabled={readOnly} options={scaleOptions(scales.length === 1 ? scales[0] : undefined)} onChange={v => v && p.setSheetScale(Number(v))} />
      </div>}
    </PropsSection>
    <section className="sh2-block" aria-label="Drawings on this sheet">
      <h3 className="ds-props__title">Drawings on this sheet</h3>
      {here.length || sheet.tables.length ? <ul className="sh2-list">
        {sheet.viewports.map(v => <li key={v.id}><button type="button" className="sh2-row" onClick={() => p.selectView(v.id)}><span>{v.title ?? p.sourceName(v.connector)}</span><span className="ds-muted">1:{v.scale}</span></button></li>)}
        {sheet.tables.map(t => <li key={t.id}><span className="sh2-row is-static"><span>{p.sourceName(t.connector)}</span><span className="ds-muted">schedule</span></span></li>)}
      </ul> : <p className="ds-hint">Nothing on this sheet yet.</p>}
    </section>
    <section className="sh2-block" aria-label="Add drawing">
      <h3 className="ds-props__title">Add drawing</h3>
      {others.length ? <ul className="sh2-list">{others.map(d => <li key={d.key}>
        <span className="sh2-row is-static"><span>{d.name}{d.placedOn.length ? <span className="ds-muted"> · on {d.placedOn.map(sheetNo).join(', ')}</span> : null}</span>
          <Button size="sm" disabled={readOnly || (!d.connector && !p.canWire)} title={!d.connector && !p.canWire ? 'Connect it in Dependencies first.' : undefined} data-testid={`sh-add-${d.cmd}`} onClick={() => p.place(d)}>Add</Button></span>
      </li>)}</ul> : <p className="ds-hint">Every drawing of the project is on this sheet.</p>}
      <p className="ds-hint">A drawing fits itself to the sheet with its labels and dimensions. One that is too big goes on a new sheet.</p>
    </section>
    <SetProps {...p} />
    <div className="sh2-acts sh2-acts--foot">
      <Button size="sm" disabled={readOnly} onClick={() => p.moveSheet(-1)} aria-label={`Move sheet ${sheetNo(sheet.id)} up`}>Move up</Button>
      <Button size="sm" disabled={readOnly} onClick={() => p.moveSheet(1)} aria-label={`Move sheet ${sheetNo(sheet.id)} down`}>Move down</Button>
      <Button size="sm" variant="danger" disabled={readOnly} onClick={p.deleteSheet}>Delete sheet</Button>
    </div>
  </>;
}

/** The set and its title block (More settings) and the issue data (Technical). */
function SetProps(p: SheetPropsInput) {
  const { part, readOnly } = p;
  const set = (x: Record<string, unknown>, label = 'Sheet set settings') => p.dispatch('sheet.setProps', x, label);
  const issued = part.revisions[part.revisions.length - 1];
  const preNote = (p.out?.preflight.length ?? 0) > 0 && stageOf(part) === 'survey';
  return <>
    <PropsSection tier="more" kind="sheet-set" title="Title block and set" marked={part.preliminary || !!part.stage}>
      <DraftInput label="Set title" value={part.title} readOnly={readOnly} onCommit={v => set({ title: v })} />
      <Select label="Stage on the title block" value={p.shownStage} disabled={readOnly} options={STAGES.map(s => ({ value: s, label: STAGE_EN[s] ?? STAGE_LABEL[s].en }))} onChange={v => set({ stage: v })} />
      <div {...{ [FOCUS_ATTR]: 'project' }}><DraftInput label="Project name" value={part.project} placeholder={p.wsName} readOnly={readOnly} allowEmpty onCommit={v => set({ project: v })} /></div>
      <DraftInput label="Address" value={part.address} readOnly={readOnly} allowEmpty onCommit={v => set({ address: v })} />
      <DraftInput label="Client (investor)" value={part.client} readOnly={readOnly} allowEmpty onCommit={v => set({ client: v })} />
      <DraftInput label="Designer" value={part.author} readOnly={readOnly} allowEmpty onCommit={v => set({ author: v })} />
      <DraftInput label="Room (title block)" value={part.room} readOnly={readOnly} allowEmpty onCommit={v => set({ room: v })} />
      <Checkbox label="Mark as a preliminary drawing (stamp)" checked={part.preliminary} disabled={readOnly} onChange={v => set({ preliminary: v })} />
      {preNote && <p className="sh2-review" role="note">As-built survey: {p.out!.preflight.length} values are assumed or not checked on site – the sheets get the “provisional” stamp.</p>}
      <Select label="Format of new sheets" value={`${part.size}|${part.orientation}`} disabled={readOnly} options={FORMATS} onChange={v => { const [s, o] = v.split('|'); set({ size: s, orientation: o }); }} />
      <Select label="Drawing style" value={part.template} disabled={readOnly} options={Object.values(VIEW_TEMPLATES).map(v => ({ value: v.id, label: v.name.en }))} onChange={v => set({ template: v })} />
      <Select label="Dimensions written in (title block)" value={part.units} disabled={readOnly} options={[{ value: 'cm', label: 'Centimetres' }, { value: 'mm', label: 'Millimetres' }]} onChange={v => set({ units: v })} />
      {p.hasFinishes && <fieldset className="sh2-layers"><legend>Sheets for the tiler</legend>
        <Checkbox label="Make sheets from the finish layout" checked={part.tiler.enabled} disabled={readOnly} onChange={v => p.dispatch('sheet.setTiler', { enabled: v }, 'Tiler sheets')} />
        <Checkbox label="Unfolding sheet" checked={part.tiler.overview} disabled={readOnly} onChange={v => p.dispatch('sheet.setTiler', { overview: v }, 'Tiler sheets')} />
        <Checkbox label="Finishes schedule" checked={part.tiler.finishes} disabled={readOnly} onChange={v => p.dispatch('sheet.setTiler', { finishes: v }, 'Tiler sheets')} />
        <Checkbox label="Material quantities" checked={part.tiler.quantities} disabled={readOnly} onChange={v => p.dispatch('sheet.setTiler', { quantities: v }, 'Tiler sheets')} />
        {p.options.length > 1 && <Select label="Option" value={part.tiler.option ?? ''} placeholder="The active option" disabled={readOnly} options={p.options.map(o => ({ value: o.id, label: o.name }))} onChange={v => p.dispatch('sheet.setTiler', { option: v || null }, 'Tiler sheets')} />}
      </fieldset>}
      <Input label="Note for the next issue" value={p.note} readOnly={readOnly} onChange={e => p.setNote(e.target.value)} />
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList rows={[
        ...(p.sheet ? [['Drawing number', sheetNo(p.sheet.id)] as [ReactNode, ReactNode]] : []),
        ['Revision', issued ? `${issued.id}, ${issued.at.slice(0, 10)}` : 'Not issued yet'],
        ['Sheets in the set', String(p.out?.sheets.length ?? part.sheets.length)],
      ]} />
      {part.revisions.length > 0 && <table className="sh2-revs"><caption className="ds-sr">Revisions</caption><thead><tr><th scope="col">Rev.</th><th scope="col">Date</th><th scope="col">Note</th></tr></thead>
        <tbody>{[...part.revisions].reverse().map(r => <tr key={r.id}><td>{r.id}{r.provisional ? ' (prov.)' : ''}</td><td>{r.at.slice(0, 10)}</td><td>{r.note}{r.pdf ? ` · ${r.pdf.pages} sheets` : ''}</td></tr>)}</tbody></table>}
    </PropsSection>
  </>;
}

export function propsSubtitle(p: Pick<SheetPropsInput, 'vp' | 'sheet' | 'page'>): string {
  if (p.vp && p.sheet) return `Drawing on sheet ${sheetNo(p.sheet.id)}`;
  if (p.sheet) return `Sheet ${sheetNo(p.sheet.id)}`;
  if (p.page) return 'Made automatically';
  return 'This sheet set';
}
