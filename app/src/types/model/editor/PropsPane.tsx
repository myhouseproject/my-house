// Properties pane of the building model (ux-v2 spec §5–§6, plan S4a; was the editor's own `me-pane`). Tiers per subject:
//   roof      main: Shape, Pitch, Overhang, Roof area, Ridge height · more: Level · technical: element, eaves, wall plate
//   wall      main: Level, Length, Thickness, Move by · more: Kind, Height, Value source   (saved in the owning plan)
//   opening   main: Kind, Width, Move along the wall · more: Sill, Head, Host wall
//   room      main: Clear height, Applies to, Area · more: Level default, Room override
//   surface   facts of the finish / fixture on the picked surface (the layout is edited in Finishes)
//   nothing   the roof banner + "Add the roof", level heights, facts · more: site context, automatic slabs
// Slab, stair, section box and saved views keep their own panels (./Panels) inside the tiers. Remarks of the selection
// are shown by the host above this content. Every edit goes through the editor's callbacks (commands, undo).
import type { ReactNode } from 'react';
import { fmtNum } from '../../../sdk';
import { DecisionBar, type ResistDecision } from '../../../sdk/ui';
import { Banner, Button, FieldHeader, FieldList, FieldRow, NumberField, PropsSection, Select, StateView } from '../../../sdk/ui/kit';
import type { HeightInfo, HeightScope } from '../scene/heights';
import type { LevelInfo, LevelOpening, LevelRoom, LevelWall } from '../scene/levels';
import { roofFromPayload, type RoofPayload } from '../scene/roof';
import { kindOfEdges } from '../roofedges';
import { FLAT_BUILDUP } from '../../../kernel/building/roof';
import type { RoofEdgeS, RoofWindow } from '../model';
import { ROOF_WINDOW_SIZES } from '../roofwindows';

/** Field marker the editor focuses from the on-object toolbar ("Pitch", "Move", "Clear height" …). */
export const FOCUS_ATTR = 'data-me-focus';
const focus = (f: string) => ({ [FOCUS_ATTR]: f });

export type RoofShape = 'gable-x' | 'gable-y' | 'hip' | 'mono-x' | 'mono-y' | 'flat';
export const SHAPE_OPTIONS: { value: RoofShape; label: string }[] = [
  { value: 'gable-x', label: 'Gable – ridge left to right' },
  { value: 'gable-y', label: 'Gable – ridge top to bottom' },
  { value: 'hip', label: 'Hip' },
  { value: 'mono-x', label: 'Mono-pitch – ridge left to right' },
  { value: 'mono-y', label: 'Mono-pitch – ridge top to bottom' },
  { value: 'flat', label: 'Flat' },
];
/** The shape shown for a roof. Without a stored ridge direction the kernel runs the ridge along the longer side of the
 *  footprint – `fallback` is that direction (defaultRidgeAxis of the level), so the option matches the drawn roof. */
export const shapeOf = (r: Pick<RoofPayload, 'kind' | 'ridgeAxis'>, fallback: 'x' | 'y' = 'x'): RoofShape =>
  r.kind === 'gable' || r.kind === 'mono' ? `${r.kind}-${r.ridgeAxis ?? fallback}` as RoofShape : r.kind;

/** What the roof really is: per-side slopes (`edges`, R2) win over kind / pitch / overhang. `mixed` = the sides differ
 *  (pitch or overhang, or two adjacent slopes) – no single shape / pitch / overhang describes it. */
export function effectiveRoof(r: RoofPayload): RoofPayload & { mixed: boolean } {
  if (!r.edges) return { ...r, mixed: false };
  const k = kindOfEdges(r.edges);
  const { ridgeAxis: _a, ...rest } = r;
  return { ...rest, kind: k.kind, pitchDeg: k.pitchDeg, overhang: k.overhang, ...(k.ridgeAxis ? { ridgeAxis: k.ridgeAxis } : {}), mixed: !k.exact };
}
const edgesOf = (r: RoofPayload): RoofEdgeS[] => roofFromPayload({ ...r, edges: undefined }, '').edges.map(e => ({ side: e.side, slope: e.slope, pitchDeg: e.pitchDeg, overhang_mm: e.overhang }));
/** A roof with a new shape: the pitch comes back (38°) when a flat roof gets slopes; per-side data is rebuilt for the
 *  new shape (same pitch and overhang on every side) – never dropped. */
export function withShape(r: RoofPayload, s: RoofShape): RoofPayload {
  const e = effectiveRoof(r);
  const [kind, axis] = s.split('-') as [RoofPayload['kind'], 'x' | 'y' | undefined];
  const pitchDeg = kind === 'flat' ? 0 : e.pitchDeg > 0 ? e.pitchDeg : 38;
  const { ridgeAxis: _a, mixed: _m, edges: _e, ...rest } = e;
  const next: RoofPayload = { ...rest, kind, pitchDeg, ...(axis ? { ridgeAxis: axis } : {}) };
  return r.edges ? { ...next, edges: edgesOf(next) } : next;
}
/** New pitch on every sloped side (per-side data kept). */
export const withPitch = (r: RoofPayload, v: number): RoofPayload =>
  ({ ...r, pitchDeg: v, ...(r.edges ? { edges: r.edges.map(e => (e.slope ? { ...e, pitchDeg: v } : e)) } : {}) });
/** New overhang on every side (per-side data kept). */
export const withOverhang = (r: RoofPayload, v: number): RoofPayload =>
  ({ ...r, overhang: v, ...(r.edges ? { edges: r.edges.map(e => ({ ...e, overhang_mm: v })) } : {}) });
/** "Make all sides the same": the closest single shape (the kernel's: largest pitch and overhang), without per-side data. */
export function uniformRoof(r: RoofPayload): RoofPayload {
  const { mixed: _m, edges: _e, ...rest } = effectiveRoof(r);
  return rest;
}

const mm = (v: number, l: 'pl' | 'en') => `${fmtNum(v, l)} mm`;
const metres = (v: number, l: 'pl' | 'en') => `${fmtNum(v / 1000, l, 2)} m`;
const STATUS_WORD: Record<string, string> = { measured: 'measured on site', ordered: 'ordered element', project: 'from the design', assumed: 'assumed', derived: 'derived', to_verify: 'to verify' };

export interface Common { locale: 'pl' | 'en'; mode: 'basic' | 'pro'; readOnly: boolean }

// ---------- roof ----------
export interface RoofInput extends Common {
  roof: RoofPayload & { level: string };
  levels: LevelInfo[];
  /** Ridge direction the kernel uses when none is stored (the longer side of the level's footprint). */
  defaultAxis: 'x' | 'y';
  facts: { ridge?: number; eave?: number; base?: number; area?: number };
  put(r: RoofPayload, level: string, label: string): void;
  /** Roof windows on this roof (E12-F02-S02), the slopes they can go on, and the windows that do not fit. */
  windows?: RoofWindow[];
  windowSides?: RoofWindow['side'][];
  misfits?: ReadonlySet<string>;
  nextWindowId?: string;
  putWindow?(w: RoofWindow, label: string): void;
  removeWindow?(id: string): void;
}
const WINDOW_SIDE: Record<RoofWindow['side'], string> = { S: 'Bottom slope', N: 'Top slope', E: 'Right slope', W: 'Left slope', top: 'Flat roof' };
const sizeKey = (w: Pick<RoofWindow, 'width_mm' | 'height_mm'>) => `${w.width_mm}x${w.height_mm}`;
const sizeLabel = (w: number, h: number) => `${w / 10} × ${h / 10} cm`;
/** The roof windows of one roof: add, slope, size, position, remove. Positions are on the slope, from the eave. */
function RoofWindows(p: RoofInput) {
  const ws = p.windows ?? [], sides = p.windowSides ?? [], ro = p.readOnly || !p.putWindow;
  if (!sides.length && !ws.length) return null;
  const put = (w: RoofWindow, label: string) => { if (!ro) p.putWindow!(w, label); };
  const sideOpts = (cur: RoofWindow['side']) => [...new Set([...sides, cur])].map(s => ({ value: s, label: WINDOW_SIDE[s] }));
  const sizeOpts = (w: RoofWindow) => {
    const std = ROOF_WINDOW_SIZES.map(([a, b]) => ({ value: `${a}x${b}`, label: sizeLabel(a, b) }));
    return std.some(o => o.value === sizeKey(w)) ? std : [...std, { value: sizeKey(w), label: sizeLabel(w.width_mm, w.height_mm) }];
  };
  const add = () => {
    const side = sides.includes('S') ? 'S' : sides[0];
    if (!side || !p.nextWindowId) return;
    const [w, h] = ROOF_WINDOW_SIZES[0];
    // next to the last window on that slope (never on top of it)
    const same = ws.filter(x => x.side === side), along = same.length ? Math.max(...same.map(x => x.along_mm + x.width_mm / 2)) + 400 + w / 2 : 0;
    put({ id: p.nextWindowId, side, along_mm: Math.round(along), up_mm: side === 'top' ? 0 : 1000, width_mm: w, height_mm: h }, `Roof window ${p.nextWindowId} added`);
  };
  return <PropsSection tier="more" kind="roof-windows" title={ws.length ? `Roof windows (${ws.length})` : 'Roof windows'} marked={ws.some(w => p.misfits?.has(w.id))}>
    {ws.map(w => {
      const flat = w.side === 'top';
      return <div key={w.id} data-testid={`me-roofwin-${w.id}`}>
        <FieldRow label="Roof window" value={<strong>{w.id}</strong>} />
        {p.misfits?.has(w.id) && <Banner tone="warning">{w.id} does not fit on this slope or overlaps another window, so it is not shown. Move it or pick a smaller size.</Banner>}
        <Select label="Slope" value={w.side} options={sideOpts(w.side)} disabled={ro}
          onChange={v => put({ ...w, side: v as RoofWindow['side'], ...(v === 'top' ? { up_mm: 0 } : flat ? { up_mm: 1000 } : {}) }, `Roof window ${w.id}: ${WINDOW_SIDE[v as RoofWindow['side']].toLowerCase()}`)} />
        <Select label="Size" value={sizeKey(w)} options={sizeOpts(w)} disabled={ro}
          onChange={v => { const [a, b] = v.split('x').map(Number); put({ ...w, width_mm: a, height_mm: b }, `Roof window ${w.id}: ${sizeLabel(a, b)}`); }} />
        <NumberField label={flat ? 'Move down' : 'From the eave'} value={w.up_mm} min={flat ? -20000 : 0} max={20000} step={50} locale={p.locale} readOnly={ro}
          hint={flat ? 'From the middle of the roof; negative moves it up the plan.' : 'Measured up the slope, from the roof edge to the bottom of the window.'}
          onCommit={v => { const d = Math.round(v); if (d !== w.up_mm) put({ ...w, up_mm: d }, `Roof window ${w.id}: ${flat ? 'moved' : `${d} mm from the eave`}`); }} />
        <NumberField label={flat ? 'Move right' : 'Move sideways'} value={w.along_mm} min={-20000} max={20000} step={50} locale={p.locale} readOnly={ro}
          hint={flat ? 'From the middle of the roof; negative moves it left.' : 'From the middle of the slope, to the right seen from outside; negative moves it left.'}
          onCommit={v => { const d = Math.round(v); if (d !== w.along_mm) put({ ...w, along_mm: d }, `Roof window ${w.id}: moved sideways`); }} />
        {!ro && p.removeWindow && <Button size="sm" onClick={() => p.removeWindow!(w.id)} data-testid={`me-roofwin-remove-${w.id}`}>Remove {w.id}</Button>}
      </div>;
    })}
    {!ro && sides.length > 0 && <Button size="sm" onClick={add} data-testid="me-roofwin-add">Add a roof window</Button>}
  </PropsSection>;
}
const SIDE_NAME: Record<RoofEdgeS['side'], string> = { N: 'Top side of the plan', E: 'Right side', S: 'Bottom side', W: 'Left side' };
export function RoofProps(p: RoofInput) {
  const { roof: stored, locale } = p, r = effectiveRoof(stored), flat = r.kind === 'flat';
  const ro = p.readOnly || r.mixed;
  const put = (n: RoofPayload, label: string, level = stored.level) => { if (!p.readOnly) p.put(n, level, label); };
  const shape = shapeOf(r, p.defaultAxis);
  // per-side roofs whose sides differ: the aggregate values below are not the roof – no area / ridge facts either
  const facts = r.mixed ? {} : p.facts;
  return <>
    <FieldHeader title={`Roof ${stored.id}`} kind="Roof" />
    {r.mixed
      ? <Banner tone="warning" action={!p.readOnly && <Button size="sm" onClick={() => put(uniformRoof(stored), `Roof ${stored.id}: all sides ${r.kind === 'flat' ? 'flat' : `${fmtNum(r.pitchDeg, locale, 1)}°`}, overhang ${fmtNum(r.overhang, locale)} mm`)} data-testid="me-roof-uniform">
          Make all sides the same</Button>}>
          This roof has different slopes per side, so its shape, pitch and overhang cannot be changed here as one value. “Make all sides the same” turns it into a {SHAPE_OPTIONS.find(o => o.value === shape)?.label.toLowerCase()} roof{flat ? '' : ` at ${fmtNum(r.pitchDeg, locale, 1)}°`} with a {fmtNum(r.overhang, locale)} mm overhang (Ctrl Z undoes it).
        </Banner>
      : <Banner tone="neutral">The roof is made from the wall outline and follows the walls when they move. Change only what you want to change.</Banner>}
    <PropsSection tier="main">
      <Select label="Shape" value={shape} options={SHAPE_OPTIONS} disabled={ro} {...focus('shape')}
        onChange={v => put(withShape(stored, v as RoofShape), `Roof ${stored.id}: ${SHAPE_OPTIONS.find(o => o.value === v)?.label.toLowerCase() ?? v}`)} />
      {!flat && <NumberField label={r.mixed ? 'Steepest pitch' : 'Pitch'} kind="number" unit="°" value={r.pitchDeg} min={1} max={74} step={1} locale={locale} readOnly={ro} {...focus('pitch')}
        onCommit={v => { const d = Math.round(v * 10) / 10; if (d !== r.pitchDeg) put(withPitch(stored, d), `Roof ${stored.id}: pitch ${fmtNum(d, locale, 1)}°`); }} />}
      {flat && <NumberField label="Roof build-up" value={stored.buildup ?? FLAT_BUILDUP} min={0} max={1500} step={10} locale={locale} readOnly={ro} {...focus('buildup')}
        hint="From the top of the walls or ceiling slab to the finished roof: insulation laid to falls and waterproofing."
        onCommit={v => { const d = Math.round(v); if (d !== (stored.buildup ?? FLAT_BUILDUP)) put({ ...stored, buildup: d }, `Roof ${stored.id}: build-up ${d} mm`); }} />}
      {flat && <NumberField label="Parapet" value={stored.parapet ?? 0} min={0} max={3000} step={50} locale={locale} readOnly={ro} {...focus('parapet')}
        hint="Height of the outer walls above the finished roof; 0 for none." data-testid="me-roof-parapet"
        onCommit={v => { const d = Math.round(v); if (d !== (stored.parapet ?? 0)) put({ ...stored, parapet: d }, d ? `Roof ${stored.id}: parapet ${d} mm` : `Roof ${stored.id}: no parapet`); }} />}
      {!(flat && (stored.parapet ?? 0) > 0) && <NumberField label={r.mixed ? 'Largest overhang' : 'Overhang'} value={r.overhang} min={0} max={2000} step={50} locale={locale} readOnly={ro} {...focus('overhang')}
        hint="Measured from the outer wall face." onCommit={v => { const o = Math.round(v); if (o !== r.overhang) put(withOverhang(stored, o), `Roof ${stored.id}: overhang ${o} mm`); }} />}
      {facts.area !== undefined && <FieldRow label="Roof area" value={<span className="ds-num">{fmtNum(facts.area, locale, 1)} m²</span>} />}
      {facts.ridge !== undefined && <FieldRow label={flat ? 'Top of roof' : 'Ridge height'} value={<span className="ds-num" data-testid="me-ridge">{metres(facts.ridge, locale)}</span>} />}
    </PropsSection>
    <RoofWindows {...p} />
    {stored.edges && <PropsSection tier="more" kind="roof-sides" marked={r.mixed} title="Slopes per side">
      <FieldList className="ds-flist" rows={stored.edges.map(e => [SIDE_NAME[e.side], `${e.slope ? `${fmtNum(e.pitchDeg, locale, 1)}°` : 'gable end'} · overhang ${fmtNum(e.overhang_mm, locale)} mm`] as [string, string])} />
    </PropsSection>}
    <PropsSection tier="more" kind="roof" marked={p.levels.length > 1 && stored.level !== p.levels[p.levels.length - 1]?.id}>
      <Select label="Sits on the walls of" value={stored.level} disabled={p.readOnly} options={p.levels.map(l => ({ value: l.id, label: l.name }))}
        onChange={v => put(stored, `Roof ${stored.id}: on ${p.levels.find(l => l.id === v)?.name ?? v}`, v)} />
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[
        ['Element', stored.id],
        ['Kind', stored.edges ? `${r.kind} (per side)` : r.kind],
        ...(r.kind === 'gable' || r.kind === 'mono' ? [['Ridge direction', (r.ridgeAxis ?? p.defaultAxis) === 'x' ? 'left to right' : 'top to bottom'] as [string, string]] : []),
        ...(facts.eave !== undefined ? [['Eaves height', metres(facts.eave, locale)] as [string, string]] : []),
        ...(facts.base !== undefined ? [['Wall plate height', metres(facts.base, locale)] as [string, string]] : []),
      ]} />
    </PropsSection>
  </>;
}

// ---------- elements owned by a floor plan (edits are routed there) ----------
export interface Routed extends Common {
  ownerLabel: string;
  canEdit: boolean;
  whyNot?: string;
  openOwner?(): void;
  pending: { reason: string } | null;
  decide(c: ResistDecision): void;
}
function OwnerNote(p: Routed) {
  return <>
    <p className="ds-hint">{p.canEdit ? `Changes are saved in ${p.ownerLabel}.` : `${p.ownerLabel}: ${p.whyNot ?? 'cannot be changed here.'}`}</p>
    {p.openOwner && <Button size="sm" variant="ghost" onClick={p.openOwner}>Open the floor plan</Button>}
    {p.pending && <div className="mh-editor"><DecisionBar reason={p.pending.reason} locale={p.locale} onDecide={p.decide} /></div>}
  </>;
}

export function WallProps(p: Routed & { wall: LevelWall; level: LevelInfo; move(v: number, expr: string): void; thickness(v: number): void; drag: number | null }) {
  const { wall: w, locale } = p, ro = p.readOnly || !p.canEdit || !!p.pending, normal = w.axis === 'x' ? 'Y' : 'X';
  const kind = w.kind === 'partition' ? 'Partition' : w.kind === 'column' ? 'Column' : 'Structural wall';
  return <>
    <FieldHeader title={`Wall ${w.id}`} kind={kind} />
    <PropsSection tier="main">
      <FieldRow label="Level" value={p.level.name} />
      <FieldRow label="Length" value={<span className="ds-num">{mm(w.length, locale)}</span>} />
      <NumberField label="Thickness (core)" value={w.thickness} min={20} max={1500} locale={locale} readOnly={ro} {...focus('thickness')}
        onCommit={v => { if (v !== w.thickness) p.thickness(v); }} />
      <NumberField label="Move by" value={0} allowRelative locale={locale} readOnly={ro} {...focus('move')}
        hint={p.drag !== null ? `Moving ${p.drag > 0 ? '+' : ''}${fmtNum(p.drag, locale)} mm` : `+50 moves it towards +${normal}; or drag the orange arrow in 3D.`}
        onCommit={(v, i) => { if (v) p.move(v, i.expression); }} />
    </PropsSection>
    <OwnerNote {...p} />
    <PropsSection tier="more" kind="wall">
      <FieldList className="ds-flist" rows={[['Kind', kind], ['Height', mm(w.zTop - w.zBottom, locale)], ['Value source', STATUS_WORD[w.status] ?? w.status]]} />
    </PropsSection>
  </>;
}

export function OpeningProps(p: Routed & { opening: LevelOpening; move(v: number, expr: string): void }) {
  const { opening: o, locale } = p, ro = p.readOnly || !p.canEdit;
  const kind = o.type === 'window' ? 'Window' : o.type === 'door' ? 'Door' : 'Passage';
  return <>
    <FieldHeader title={`${kind} ${o.id}`} kind={kind} />
    <PropsSection tier="main">
      <FieldRow label="Width" value={<span className="ds-num">{mm(o.width, locale)}</span>} />
      <NumberField label="Move along the wall" value={0} allowRelative locale={locale} readOnly={ro} {...focus('move')}
        hint="+100 moves it 100 mm along its wall." onCommit={(v, i) => { if (v) p.move(v, i.expression); }} />
    </PropsSection>
    <OwnerNote {...p} />
    <PropsSection tier="more" kind="opening">
      <FieldList className="ds-flist" rows={[['Sill', mm(o.sill, locale)], ['Head', mm(o.head, locale)], ['In wall', o.host]]} />
    </PropsSection>
  </>;
}

export function RoomProps(p: Routed & { room: LevelRoom; level: LevelInfo; heights: HeightInfo; scope: HeightScope; onScope(s: HeightScope): void; drag: number | null; setHeight(v: number, scope: HeightScope, expr: string): void; error?: string }) {
  const { room: r, heights: h, locale } = p, ro = p.readOnly || !p.canEdit || !!p.pending;
  return <>
    <FieldHeader title={r.name || r.id} kind={`Room ${r.id}`} />
    <PropsSection tier="main">
      <NumberField label="Clear height" value={p.drag ?? (p.scope === 'room' ? h.effective : h.level)} min={1500} max={6000} step={10} allowRelative locale={locale} readOnly={ro} {...focus('height')}
        error={p.error} hint={h.measured ? 'Measured on site – a change asks how to keep the measurement.' : 'Or drag the arrow above the ceiling in 3D (10 mm steps).'}
        onCommit={(v, i) => p.setHeight(i.relative ? (p.scope === 'room' ? h.effective : h.level) + v : v, p.scope, i.expression)} />
      <Select label="Applies to" value={p.scope} disabled={ro} options={[{ value: 'room', label: 'This room only' }, { value: 'level', label: `The whole level (${p.level.name})` }]} onChange={v => p.onScope(v as HeightScope)} />
      <FieldRow label="Area" value={<span className="ds-num">{fmtNum(r.area, locale, 2)} m²</span>} />
    </PropsSection>
    <OwnerNote {...p} />
    <PropsSection tier="more" kind="room" marked={!!h.override}>
      <FieldList className="ds-flist" rows={[
        [`Level default (${p.level.name})`, mm(h.level, locale)],
        ['Room override', h.override ? `${mm(h.override.value, locale)} · ${STATUS_WORD[h.override.status] ?? h.override.status}` : '—'],
      ]} />
    </PropsSection>
  </>;
}

/** Finish or fixture on the picked surface (the layout itself belongs to Finishes). */
export function SurfaceProps(p: { title: string; rows: [string, string][]; zoom(): void }) {
  return <>
    <FieldHeader title={p.title} />
    <PropsSection tier="main"><FieldList className="ds-flist" rows={p.rows} /></PropsSection>
    <p className="ds-hint">The tile layout is changed in the Finishes part; options A / B / C are compared from the Check tab.</p>
    <Button size="sm" variant="ghost" onClick={p.zoom}>Zoom to it</Button>
  </>;
}

// ---------- nothing selected: the model itself ----------
export interface PartInput extends Common {
  levels: LevelInfo[];
  roof: { id: string; label: string } | null;
  elementCount: number;
  canEditLevel(l: LevelInfo): boolean;
  setCeiling(l: LevelInfo, v: number, expr: string): void;
  addRoof?(): void;
  /** a room's own 3D view: no roof banner */
  roomView?: boolean;
  editRoof?(): void;
  pending: { reason: string } | null;
  decide(c: ResistDecision): void;
  autoSlabs: boolean;
  onAutoSlabs?(on: boolean): void;
  site?: ReactNode;
}
export function PartProps(p: PartInput) {
  const { locale } = p;
  return <>
    <StateView kind="nothing-selected" compact />
    {!p.levels.length
      ? <p className="ds-hint">The model is built from the floor plans. Connect a floor plan in Dependencies to see the building in 3D.</p>
      : p.roof
        ? <Banner tone="neutral" action={p.editRoof && <Button size="sm" onClick={p.editRoof} data-testid="me-edit-roof">Edit the roof</Button>}>{p.roof.label}. The roof is made from the wall outline – change only what you want to change.</Banner>
        : !p.roomView && <Banner tone="neutral" action={p.addRoof && <Button size="sm" variant="primary" onClick={p.addRoof} data-testid="me-add-roof">Add the roof</Button>}>There is no roof yet. It is made from the wall outline and follows the walls.</Banner>}
    {p.pending && <div className="mh-editor"><DecisionBar reason={p.pending.reason} locale={locale} onDecide={p.decide} /></div>}
    {p.levels.length > 0 && <PropsSection tier="main" title="Clear height of the levels">
      {p.levels.slice(0, 6).map(l => (
        <NumberField key={l.id} label={l.name} value={l.ceiling} min={1500} max={6000} step={10} allowRelative locale={locale} readOnly={p.readOnly || !p.canEditLevel(l) || !!p.pending}
          onCommit={(v, i) => p.setCeiling(l, i.relative ? l.ceiling + v : v, i.expression)} />))}
    </PropsSection>}
    <p className="ds-hint">Select a room to change only its height. Orbit with the arrow keys (Shift pans), + and − zoom, T looks from the top, H returns to the home view.</p>
    <PropsSection tier="more" kind="model" marked={!p.autoSlabs}>
      {p.levels.length > 6 && p.levels.slice(6).map(l => (
        <NumberField key={l.id} label={l.name} value={l.ceiling} min={1500} max={6000} step={10} allowRelative locale={locale} readOnly={p.readOnly || !p.canEditLevel(l) || !!p.pending}
          onCommit={(v, i) => p.setCeiling(l, i.relative ? l.ceiling + v : v, i.expression)} />))}
      {p.onAutoSlabs && <label className="ds-check"><input type="checkbox" checked={p.autoSlabs} disabled={p.readOnly} onChange={e => p.onAutoSlabs!(e.target.checked)} /> Automatic slabs under each level and above the top one</label>}
      {p.site}
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[['Levels', p.levels.map(l => l.name).join(', ') || '—'], ['3D elements', String(p.elementCount)]]} />
    </PropsSection>
  </>;
}

/** Wrapper for the tool panels that still use the editor's own field styles (slab, stair, section box, views). */
export function ToolProps({ title, kind, children, actions, tiered }: { title: string; kind: string; children: ReactNode; actions?: ReactNode; tiered?: boolean }) {
  return <>
    <FieldHeader title={title} kind={kind}>{actions}</FieldHeader>
    {tiered ? children : <PropsSection tier="main"><div className="mh-editor me-props">{children}</div></PropsSection>}
  </>;
}
