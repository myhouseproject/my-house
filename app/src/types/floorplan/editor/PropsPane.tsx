// Properties pane of the floor plan (ux-v2 spec §5–§6, plan S3; was the editor's own `fp-inspector`). Three tiers per
// selection kind – main (≤ 6 fields, Basic), "More settings" (remembered per element kind) and "Technical data" (Pro):
//   room     main: Name, Room use, Area, Height · more: Number, Ventilation, Clear height (status, reset, reading)
//            technical: Dimension source, Perimeter, Volume, Corners, Openings, claim stack
//   wall     main: Wall type, Length, Core thickness, Axis position · more: Total thickness, Direction, Heights, Openings
//   opening  main: Width, Sill, Head, Start along the wall · more: Wall, Rooms, Opening height
//   several  main: shared fields (or "— mixed —") · more: clear height of the selected rooms
//   nothing  the part's own properties (level heights, plan north), "Place a room" remarks and the facts
//   a tool   its settings (wall type and location line, opening type, room name)
// Edits go through the editor's `emit` (status rules: measured / ordered values resist through the decision bar).
// Remarks of the selection are shown by the host above this content (Check pane data).
import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { NameDraft } from './drafts';
import type { Cell, PlanSolution, Status } from '../../../kernel/api';
import type { ClaimInput, Param } from '../../../sdk';
import { fmtNum } from '../../../sdk';
import { ParamRow, ProvenanceGlyph, WhyButton, type Emitted } from '../../../sdk/ui';
import { Button, FieldHeader, FieldList, FieldRow, Input, NumberField, PropsSection, RemarkCard, Select, StateView, type LengthUnit } from '../../../sdk/ui/kit';
import { frame, kindIndex, nextRoomNumber, openingOf, roomOf, wallOf } from './plan';
import { OPENING_PRESETS, WALL_TYPES, typeDefOf } from './presets';
import { U_MAX_EXTERIOR_WALL, wallU } from '../../../kernel/thermal';
import { RoomHeightPanel, setHeightCommand } from './RoomHeight';
import { heightWhy } from '../heights';
import type { RoomHeight } from '../roomHeights';
import { classifyRoom, ROOM_USE_LABEL, ROOM_USES } from '../../../kernel/rules/classify';
import { OpeningStage, SelectionStage, WallStages } from './StageProps';
import type { LocationLine, OpeningPreset, ToolOptions, WallTypePreset } from './tools/context';

export interface PlanPropsInput {
  /** Several commands as one undo step. */
  group?(label: string, cmds: Emitted[]): void;
  sol: PlanSolution;
  params: Map<string, Record<string, Param>>;
  selection: string[];
  locale: 'pl' | 'en';
  mode: 'basic' | 'pro';
  units: LengthUnit;
  readOnly: boolean;
  emit(cmd: Emitted, status?: Status): void;
  send(cmd: Emitted, claim: ClaimInput): void;
  select(ids: string[]): void;
  heights: RoomHeight[];
  roomMeta(id: string): { use: string; ventilation?: 'gravity' | 'mechanical' | 'none' };
  /** INT-FIN-009: the room's floor finish from a connected Finishes item, and how to open it on that floor. */
  floorFinish?(id: string): { text?: string; open?(): void };
  sourceOf?(id: string, param: string): { label: string; onJump?(): void } | undefined;
  explain?(id: string, field?: string): void;
  north: { deg: number; set?(deg: number): void };
  /** Active drawing tool and its options (the pane shows the tool's settings instead of the selection). */
  tool?: { id: 'wall' | 'opening' | 'room'; opts: ToolOptions; wallTypes: WallTypePreset[]; set(o: Partial<ToolOptions>): void; chooseType(): void };
  /** Wall types the plan can use: its own, a connected Catalog's and the default library (default: the default library). */
  wallTypes?: WallTypePreset[];
  underlay?: { opacity: number; set(v: number): void };
}

/** Subtitle of the pane (one line naming its subject). */
export function propsSubtitle(p: Pick<PlanPropsInput, 'sol' | 'selection' | 'tool'>): string | undefined {
  if (p.tool) return { wall: 'Wall tool settings', opening: 'Door and window tool settings', room: 'Room tool settings' }[p.tool.id];
  if (p.selection.length > 1) return `${p.selection.length} elements selected on the plan`;
  const id = p.selection[0];
  if (!id) return 'The floor plan itself – nothing selected';
  if (roomOf(p.sol, id)) return 'Room selected on the plan';
  if (wallOf(p.sol, id)) return 'Wall selected on the plan';
  const o = openingOf(p.sol, id);
  if (o) return `${o.kind === 'window' ? 'Window' : o.kind === 'door' ? 'Door' : 'Opening'} selected on the plan`;
  if (/^X\d+$/.test(id)) return 'Room separator selected on the plan';
  return 'Element selected on the plan';
}

const KIND_LABEL: Record<string, string> = {
  exterior: 'Exterior wall', structural: 'Structural wall', partition: 'Partition', column: 'Column',
  window: 'Window', door: 'Door', passage: 'Passage', niche: 'Niche',
};
const USE_OPTIONS: { code: string; label: { pl: string; en: string } }[] = [
  ...ROOM_USES.map(u => ({ code: u as string, label: ROOM_USE_LABEL[u] })),
  { code: 'habitable,kitchen', label: { pl: 'pokój z aneksem kuchennym', en: 'room with kitchenette' } },
];
const VENT_OPTIONS = [
  { value: 'auto', label: 'Not stated (from the name / window)' },
  { value: 'gravity', label: 'Gravity (extract duct)' },
  { value: 'mechanical', label: 'Mechanical (fan, MVHR)' },
  { value: 'none', label: 'None' },
];
const LOCATION_OPTIONS: { value: LocationLine; label: string }[] = [
  { value: 'axis', label: 'Wall centre' },
  { value: 'finish:out', label: 'Finish face – exterior (outline)' }, { value: 'core:out', label: 'Core face – exterior' },
  { value: 'finish:in', label: 'Finish face – interior' }, { value: 'core:in', label: 'Core face – interior' },
  { value: 'core:-1', label: 'Core face (left)' }, { value: 'core:1', label: 'Core face (right)' },
  { value: 'finish:-1', label: 'Finish face (left)' }, { value: 'finish:1', label: 'Finish face (right)' },
];
const STATUS_WORD: Record<string, string> = { measured: 'measured on site', ordered: 'ordered element', project: 'from the design', assumed: 'assumed', derived: 'derived from the walls', to_verify: 'to verify' };

const asParam = (c: Cell): Param => ({ value: c.v, status: c.status === 'derived' ? 'assumed' : c.status, claims: [{ value: c.v, status: c.status === 'derived' ? 'assumed' : c.status }] });
/** Status of a typed value: keeps "measured" when the value was measured (as the claim chips did), else assumed. */
const typedStatus = (p?: Pick<Param, 'status'>): Status => (p?.status === 'measured' ? 'measured' : 'assumed');
const m2 = (v: number, l: 'pl' | 'en') => `${fmtNum(v, l, 2)} m²`;

/** Field marker the editor focuses from the on-object toolbar ("Rename", "Clear height…", "Width…"). */
export const FOCUS_ATTR = 'data-fp-focus';

export function PlanProps(p: PlanPropsInput) {
  const { sol, selection } = p;
  if (p.tool) return <ToolSettings {...p} tool={p.tool} />;
  if (!selection.length) return <PartProps {...p} />;
  if (selection.length > 1) return <MultiProps {...p} />;
  const id = selection[0];
  if (roomOf(sol, id)) return <RoomProps key={id} {...p} id={id} />;   // key: fresh name / number fields per room (stale-field fix)
  if (wallOf(sol, id)) return <WallProps key={id} {...p} id={id} />;
  if (openingOf(sol, id)) return <OpeningProps key={id} {...p} id={id} />;
  const fz = sol.frozen.find(x => x.id === id);
  if (fz) return <PropsSection tier="main"><FieldHeader title={fz.id} kind="Frozen (from evidence)" /><p className="ds-hint">{fz.reason || 'Geometry taken as-is from evidence.'}</p></PropsSection>;
  return <PropsSection tier="main"><FieldHeader title={id} /></PropsSection>;
}

// ---------- room ----------
function RoomProps(p: PlanPropsInput & { id: string }) {
  const { locale } = p, r = roomOf(p.sol, p.id)!;
  // the name follows the stored value until the user types; only typed text is saved (never a stale name on blur)
  const draft = useRef(new NameDraft(r.name)), [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { draft.current.sync(r.name); redraw(); }, [r.name]);
  const meta = p.roomMeta(r.id), fromName = classifyRoom(r.name).uses;
  const auto = fromName.length ? fromName.map(u => ROOM_USE_LABEL[u].en).join(' + ') : 'unknown';
  const h = p.heights.find(x => x.room === r.id);
  const param = p.params.get(r.id)?.clearHeight;
  const why = h ? heightWhy(param, p.sol.level.ceiling.v, h.value, 'en') : undefined;
  const fin = p.floorFinish?.(r.id);
  const commitName = (blur: boolean) => { const n = draft.current.commit(r.name, blur); redraw(); if (n && !p.readOnly) p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, name: n } }); };
  return <>
    <FieldHeader title={r.name || r.id} kind={r.id}><ProvenanceGlyph status={r.status} locale={locale} variant="glyph" /><WhyButton explain={p.explain && (() => p.explain!(r.id, 'area_m2'))} urn={r.id} locale={locale} /></FieldHeader>
    <PropsSection tier="main">
      <Input label="Name" value={draft.current.value} readOnly={p.readOnly} {...{ [FOCUS_ATTR]: 'name' }}
        onFocus={() => draft.current.focus()} onChange={e => { draft.current.change(e.target.value); redraw(); }} onBlur={() => commitName(true)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitName(false); } if (e.key === 'Escape' && draft.current.value !== r.name) { e.stopPropagation(); draft.current.revert(r.name); redraw(); } }} />
      <Select label="Room use" value={meta.use} disabled={p.readOnly} placeholder={`From the name: ${auto}`}
        options={[...USE_OPTIONS.map(o => ({ value: o.code, label: o.label.en })), ...(meta.use && !USE_OPTIONS.some(o => o.code === meta.use) ? [{ value: meta.use, label: meta.use }] : [])]}
        onChange={v => p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, use: v } })} />
      <FieldRow label="Area" value={<span className="ds-num">{m2(r.area_m2.v, locale)} <ProvenanceGlyph status={r.area_m2.status} locale={locale} variant="glyph" /></span>} />
      {h && <NumberField label="Height" value={h.value} unit={p.units} locale={locale} min={1} max={20000} allowRelative readOnly={p.readOnly} {...{ [FOCUS_ATTR]: 'height' }}
        hint={why && <span className="fp-height-why" data-testid="fp-height-why" data-basis={why.source === 'level/ceiling' ? 'level' : 'room'}>{why.derivation.charAt(0).toUpperCase() + why.derivation.slice(1)}.</span>}
        onCommit={(v, i) => p.emit(setHeightCommand([r.id], i.relative ? h.value + v : v, i.expression), typedStatus(param))} />}
      {fin && <FieldRow label="Floor finish" value={<span className="fp-floor-finish" data-testid="fp-floor-finish">{fin.text ?? (fin.open ? 'Not chosen yet' : 'Not chosen yet – add a Finishes item for this room')}
        {fin.open && <> <Button size="sm" variant="ghost" onClick={fin.open} data-testid="fp-floor-finish-open">{fin.text ? 'Change' : 'Choose'}</Button></>}</span>} />}
    </PropsSection>
    <p className="ds-hint">Outline and area follow the walls – move a wall and the area updates.</p>
    <PropsSection tier="more" kind="room" marked={!!meta.ventilation || !!h?.override}>
      <NumberField label="Room number" kind="number" value={r.number} locale={locale} min={1} readOnly={p.readOnly}
        onCommit={v => { if (Number.isInteger(v) && v > 0 && v !== r.number) p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, number: v } }); }} />
      <Select label="Ventilation" value={meta.ventilation ?? 'auto'} disabled={p.readOnly} options={VENT_OPTIONS}
        onChange={v => p.emit({ type: 'floorplan.setRoom', payload: { room: r.id, ventilation: v } })} />
      <RoomHeightPanel sol={p.sol} rooms={[r.id]} heights={p.heights} params={p.params} locale={p.locale} readOnly={p.readOnly} emit={p.emit} send={p.send} explain={p.explain} hideWhy />
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[
        ['Element', r.id],
        ['Dimension source', STATUS_WORD[r.status] ?? r.status],
        ['Perimeter', `${fmtNum(r.perimeter_m.v, locale, 2)} m`],
        ['Volume', `${fmtNum(r.volume_m3.v, locale, 2)} m³`],
        ['Corners', r.corners.map(c => c.name).join(' ') || '—'],
        ['Openings', r.openings.length ? <Links ids={r.openings} select={p.select} /> : '—'],
      ]} />
    </PropsSection>
  </>;
}

// ---------- wall ----------
/** A mirrored type ('<id>~', the same layers turned round) is the same choice as its base type in the lists (rebuild
 *  bug 13): the list shows the base type's name, never the raw id. */
export const baseTypeId = (id: string) => (id.endsWith('~') ? id.slice(0, -1) : id);
export function wallTypeOptions(types: readonly { id: string; name: { en: string } }[], current: string): { value: string; label: string }[] {
  const opts = types.filter(x => !x.id.endsWith('~')).map(x => ({ value: x.id, label: x.name.en }));
  const cur = baseTypeId(current);
  if (cur && !opts.some(o => o.value === cur)) opts.push({ value: cur, label: types.find(x => x.id === current)?.name.en ?? cur });
  return opts;
}
function WallProps(p: PlanPropsInput & { id: string }) {
  const { locale } = p, w = wallOf(p.sol, p.id)!, ps = p.params.get(w.id) ?? {}, f = frame(w);
  const openings = p.sol.openings.filter(x => x.host === w.id);
  const types = p.wallTypes ?? WALL_TYPES;
  const typeOptions = wallTypeOptions(types, w.type);
  const layerRows = layerFields(w.layers);
  const th = wallU(w.layers.map(l => ({ material: l.material, fn: l.fn, thickness_mm: l.thickness.v })));
  const axisAligned = Math.abs(f.dir[0]) < 1e-9 || Math.abs(f.dir[1]) < 1e-9;
  const line = ps.line ?? (axisAligned ? asParam({ v: Math.abs(f.dir[1]) < 1e-9 ? w.a[1] : w.a[0], status: w.status }) : undefined);
  const core = ps.thickness ?? asParam({ v: w.layers.filter(l => l.fn === 'core').reduce((a, l) => a + l.thickness.v, 0) || w.thickness.v, status: w.thickness.status });
  const ro = p.readOnly || !!p.sourceOf?.(w.id, 'line');
  return <>
    <FieldHeader title={`Wall ${w.id}`} kind={KIND_LABEL[w.kind]}><ProvenanceGlyph status={w.status} locale={locale} variant="glyph" /><WhyButton explain={p.explain && (() => p.explain!(w.id))} urn={w.id} locale={locale} /></FieldHeader>
    <PropsSection tier="main">
      <Select label="Wall type" value={baseTypeId(w.type)} disabled={p.readOnly} options={typeOptions} onChange={v => v !== baseTypeId(w.type) && p.emit({ type: 'floorplan.setWallType', payload: { wall: w.id, type: v, ...typeDefOf(types.find(x => x.id === v)) } })} />
      <NumberField label="Length" value={w.length.v} unit={p.units} locale={locale} min={10} allowRelative readOnly={p.readOnly} {...{ [FOCUS_ATTR]: 'main' }}
        onCommit={(v, i) => { const len = i.relative ? w.length.v + v : v; if (len >= 10) p.emit({ type: 'floorplan.setWallEnd', payload: { wall: w.id, end: 'end', length: Math.round(len * 10) / 10, expression: i.expression } }, typedStatus(w)); }} />
      <NumberField label="Core thickness" value={core.value} unit={p.units} locale={locale} min={1} readOnly={p.readOnly}
        onCommit={(v, i) => p.emit({ type: 'floorplan.setThickness', payload: { wall: w.id, value: v, expression: i.expression } }, typedStatus(core))} />
      {layerRows.filter(l => l.fn === 'insulation').map(l => layerField(p, w.id, l, ps))}
      {!p.readOnly && <LayersDiffer p={p} w={w} types={types} />}
      {line && <NumberField label="Axis position" value={line.value} unit={p.units} locale={locale} allowRelative readOnly={ro}
        hint={p.sourceOf?.(w.id, 'line') ? `From ${p.sourceOf(w.id, 'line')!.label}` : 'Signed entry (+52) moves the wall.'}
        onCommit={(v, i) => p.emit(i.relative ? { type: 'floorplan.moveWall', payload: { wall: w.id, delta: v, expression: i.expression } } : { type: 'floorplan.setWallLine', payload: { wall: w.id, value: v, expression: i.expression } }, typedStatus(line))} />}
    </PropsSection>
    <PropsSection tier="more" kind="wall">
      <FieldList className="ds-flist" rows={[
        ['Total thickness', `${fmtNum(w.thickness.v, locale)} mm`],
        ['U-value', th.u !== undefined ? `${fmtNum(th.u, locale, 2)} W/(m²K)${w.kind === 'exterior' ? (th.u > U_MAX_EXTERIOR_WALL + 1e-9 ? ' – above 0.20' : ' – meets 0.20') : ''}` : `Not known (${th.missing.join(', ')})`],
        ['Direction', Math.abs(f.dir[1]) < 1e-9 ? 'Horizontal (X)' : Math.abs(f.dir[0]) < 1e-9 ? 'Vertical (Y)' : 'Oblique'],
        ['Height', `${fmtNum(w.base.v, locale)} → ${fmtNum(w.top.v, locale)} mm`],
        ['Openings', openings.length ? <Links ids={openings.map(x => x.id)} select={p.select} /> : '—'],
      ]} />
      {layerRows.filter(l => l.fn !== 'insulation').map(l => layerField(p, w.id, l, ps))}
      <WallStages w={w} rows={layerRows} emit={c => p.emit(c)} readOnly={p.readOnly} />
      {!p.readOnly && <SaveWallType p={p} w={w} types={types} />}
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[['Element', w.id], ['Dimension source', STATUS_WORD[w.status] ?? w.status], ['Layers', w.layers.map(l => `${l.fn} ${fmtNum(l.thickness.v, locale)}`).join(' · ') || '—']]} />
      <ClaimRows locale={locale} rows={[['Axis position', line], ['Core thickness', core]]} />
    </PropsSection>
  </>;
}

type Wall = NonNullable<ReturnType<typeof wallOf>>;
const autoTypeName = (w: Wall, material: string, locale: PlanPropsInput['locale']) => {
  const coreLayer = w.layers.find(l => l.fn === 'core'), ins = w.layers.filter(l => l.fn === 'insulation');
  const cm = (v: number) => fmtNum(v / 10, locale);
  return `${material} ${cm(coreLayer?.thickness.v ?? 0)} cm${ins.length ? ` + ${ins[0].material} ${cm(ins.reduce((a, l) => a + l.thickness.v, 0))} cm` : ''}`;
};
/** The layers of this wall saved as a wall type that every wall of the same type then uses (one undo step). */
function saveWallType(p: PlanPropsInput, w: Wall, types: readonly WallTypePreset[], material: string, name: string) {
  const base = baseTypeId(w.type), same = p.sol.walls.filter(x => baseTypeId(x.type) === base);
  const slug = name.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toUpperCase().slice(0, 40) || 'WALL';
  const priority = types.find(t => t.id === base)?.priority ?? (w.kind === 'exterior' ? 30 : w.kind === 'partition' ? 10 : 20);
  // a mirrored wall ('~') shows its layers reversed: save them in the type's own order, keep each wall's mirroring
  const ordered = w.type.endsWith('~') ? [...w.layers].reverse() : w.layers;
  const layers = ordered.map(l => ({ name: l.fn === 'core' ? material : l.material, material: l.fn === 'core' ? material : l.material, thickness: l.thickness.v, fn: l.fn }));
  // never overwrite another saved type (or its stored mirrored copy): a name already in use gets a number
  const taken = new Set([...types.map(t => baseTypeId(t.id)), ...p.sol.walls.map(x => baseTypeId(x.type))]);
  let id = `USER-${slug}`; for (let i = 2; taken.has(id); i++) id = `USER-${slug}-${i}`;
  const typeDef = { id, name, priority, layers };
  const cmds: Emitted[] = [{ type: 'floorplan.upsertWallType', payload: { type: typeDef } },
    ...same.map(x => ({ type: 'floorplan.setWallType', payload: { wall: x.id, type: x.type.endsWith('~') ? `${id}~` : id, typeDef } }))];
  if (p.group) p.group(`Wall type ${name}`, cmds); else cmds.forEach(c => p.emit(c));
}

/** Round 9: a changed insulation stayed on the one wall, and "Save as a wall type" sat under More – right below the
 *  layer field, a wall whose layers differ from its type offers to give them to every wall of that type. */
function LayersDiffer({ p, w, types }: { p: PlanPropsInput; w: Wall; types: readonly WallTypePreset[] }) {
  const base = baseTypeId(w.type), def = types.find(t => t.id === base), same = p.sol.walls.filter(x => baseTypeId(x.type) === base);
  if (!def || same.length < 2) return null;
  const mine = (w.type.endsWith('~') ? [...w.layers].reverse() : w.layers).map(l => Math.round(l.thickness.v));
  const theirs = def.layers.map(l => Math.round(l.thickness));
  if (mine.length === theirs.length && mine.every((v, i) => v === theirs[i])) return null;
  const material = w.layers.find(l => l.fn === 'core')?.material || 'masonry';
  return <p className="ds-hint" data-testid="fp-layers-differ">Only this wall has these layers.{' '}
    <Button size="sm" onClick={() => saveWallType(p, w, types, material, autoTypeName(w, material, p.locale))}>Use them for all {same.length} walls of this type</Button></p>;
}

/** Usability round 7: the permit wall (Porotherm 30 + EPS 26) was not in the list, so every exterior wall raised a
 *  U-value warning. Set the layers on one wall, name the core material, then save them as a wall type used by every
 *  wall of the same type in this plan. */
function SaveWallType({ p, w, types }: { p: PlanPropsInput; w: Wall; types: readonly WallTypePreset[] }) {
  const coreLayer = w.layers.find(l => l.fn === 'core');
  const draft = useRef({ material: coreLayer?.material ?? '', name: '' });
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const material = draft.current.material.trim() || coreLayer?.material || 'masonry';
  const auto = autoTypeName(w, material, p.locale);
  const name = draft.current.name.trim() || auto;
  const same = p.sol.walls.filter(x => baseTypeId(x.type) === baseTypeId(w.type));
  const save = () => saveWallType(p, w, types, material, name);
  return <div className="fp-savetype" data-testid="fp-save-walltype">
    <Input label="Core material" value={draft.current.material} onChange={e => { draft.current.material = e.target.value; redraw(); }} placeholder={coreLayer?.material} />
    <Input label="Name of the wall type" value={draft.current.name} placeholder={auto} maxLength={80} onChange={e => { draft.current.name = e.target.value; redraw(); }} />
    <Button size="sm" onClick={save}>{same.length > 1 ? `Save as a wall type for all ${same.length} walls of this type` : 'Save as a wall type'}</Button>
  </div>;
}

/** Non-core layers a wall can change on its own (floorplan.setLayer '<fn>:<side>' = the outermost layer of that
 *  function on that side), from the solved layers (side −1 → +1 around the core run). */
type LayerRow = { key: string; fn: string; side: -1 | 1; thickness: number; material: string; status: Status; label?: string };
const SIDE_WORD = { '-1': 'side 1', '1': 'side 2' } as const;
const FN_WORD: Record<string, string> = { insulation: 'Insulation', finish: 'Finish', membrane: 'Membrane', air: 'Air gap' };
export function layerFields(layers: PlanSolution['walls'][number]['layers']): LayerRow[] {
  const c0 = layers.findIndex(l => l.fn === 'core');
  if (c0 < 0) return [];
  let c1 = c0; while (c1 + 1 < layers.length && layers[c1 + 1].fn === 'core') c1++;   // the kernel's zones: the first core run
  const rows = new Map<string, LayerRow>();
  layers.forEach((l, i) => {
    if ((i >= c0 && i <= c1) || l.fn === 'core') return;
    const side: -1 | 1 = i < c0 ? -1 : 1, key = `${l.fn}:${side}`;
    // outermost of its function on that side: the first one on side −1, the last one on side +1
    if (side === -1 && rows.has(key)) return;
    rows.set(key, { key, fn: l.fn, side, thickness: l.thickness.v, material: l.material, status: l.thickness.status });
  });
  const list = [...rows.values()];
  return list.map(r => ({ ...r, label: list.filter(x => x.fn === r.fn).length > 1 ? `${FN_WORD[r.fn] ?? r.fn} (${SIDE_WORD[String(r.side) as '-1' | '1']})` : FN_WORD[r.fn] ?? r.fn }));
}
function layerField(p: PlanPropsInput, wall: string, l: LayerRow, ps: Record<string, Param>) {
  const pr = ps[`layer:${l.key}`] ?? asParam({ v: l.thickness, status: l.status });
  return <NumberField key={l.key} label={l.label ?? l.key} value={pr.value} unit={p.units} locale={p.locale} min={0} readOnly={p.readOnly}
    hint={l.material} onCommit={(v, i) => p.emit({ type: 'floorplan.setLayer', payload: { wall, key: l.key, value: v, expression: i.expression } }, typedStatus(pr))} />;
}

/** Thickness of a wall's core layers (the whole wall when it has no layers): what floorplan.setThickness sets. */
const coreOf = (w: { thickness: { v: number }; layers: readonly { fn: string; thickness: { v: number } }[] }) =>
  w.layers.filter(l => l.fn === 'core').reduce((a, l) => a + l.thickness.v, 0) || w.thickness.v;

// ---------- opening ----------
function OpeningProps(p: PlanPropsInput & { id: string }) {
  const { locale } = p, o = openingOf(p.sol, p.id)!, ps = p.params.get(o.id) ?? {};
  const label = { along: 'Start along the wall', width: 'Wall opening width', sill: 'Sill', head: 'Head' } as const;
  const field = (k: 'along' | 'width' | 'sill' | 'head') => {
    const pr = ps[k] ?? asParam(o[k]), src = p.sourceOf?.(o.id, k);
    return <NumberField key={k} label={label[k]} value={pr.value} unit={p.units} locale={locale} allowRelative={k === 'along'} readOnly={p.readOnly || !!src}
      // usability round 6: an "Interior door 80" showed width 900 with no word why – it is the hole in the wall
      hint={src ? `From ${src.label}` : k === 'width' && o.kind === 'door' ? `The hole in the wall – the door itself is ${fmtNum(Math.max(0, pr.value - 100) / 10, locale)} cm (a door 80 needs a 90 opening).` : undefined} {...(k === 'width' ? { [FOCUS_ATTR]: 'main' } : {})}
      onCommit={(v, i) => p.emit(i.relative && k === 'along' ? { type: 'floorplan.moveOpening', payload: { opening: o.id, delta: v, expression: i.expression } } : { type: 'floorplan.setOpeningParam', payload: { opening: o.id, param: k, value: v, expression: i.expression } }, typedStatus(pr))} />;
  };
  return <>
    <FieldHeader title={`${KIND_LABEL[o.kind] ?? 'Opening'} ${o.id}`} kind={o.rooms.join(', ') || undefined}><ProvenanceGlyph status={o.status} locale={locale} variant="glyph" /><WhyButton explain={p.explain && (() => p.explain!(o.id))} urn={o.id} locale={locale} /></FieldHeader>
    <PropsSection tier="main">{field('width')}{field('sill')}{field('head')}{field('along')}</PropsSection>
    <PropsSection tier="more" kind={o.kind}>
      <FieldList className="ds-flist" rows={[
        ['Wall', <Links ids={[o.host]} select={p.select} />],
        ['Rooms', o.rooms.join(', ') || '—'],
        ['Opening height', `${fmtNum(o.head.v - o.sill.v, locale)} mm`],
        ...(o.kind === 'door' ? [['Hinge', o.swing === 'R' ? 'Right' : o.swing === 'none' ? 'None' : 'Left'] as [string, string]] : []),
      ]} />
      <OpeningStage o={o} hostKind={wallOf(p.sol, o.host)?.kind} emit={c => p.emit(c)} readOnly={p.readOnly} />
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[['Element', o.id], ['Dimension source', STATUS_WORD[o.status] ?? o.status]]} />
      <ClaimRows locale={locale} rows={(['width', 'sill', 'head', 'along'] as const).map(k => [label[k], ps[k]])} />
    </PropsSection>
  </>;
}

// ---------- several ----------
function MultiProps(p: PlanPropsInput) {
  const { sol, selection, locale } = p, kind = kindIndex(sol);
  const walls = selection.map(id => wallOf(sol, id)).filter((w): w is NonNullable<typeof w> => !!w);
  const ops = selection.map(id => openingOf(sol, id)).filter((o): o is NonNullable<typeof o> => !!o);
  const rooms = selection.filter(id => !!roomOf(sol, id));
  const counts = new Map<string, number>(); for (const id of selection) counts.set(kind(id), (counts.get(kind(id)) ?? 0) + 1);
  const KN: Record<string, string> = { wall: 'walls', opening: 'openings', room: 'rooms', frozen: 'frozen', other: 'other' };
  const common = (vals: number[]) => (vals.every(v => Math.abs(v - vals[0]) < 0.05) ? vals[0] : null);
  const thick = common(walls.map(w => w.thickness.v)), type = walls.every(w => baseTypeId(w.type) === baseTypeId(walls[0]?.type ?? '')) ? walls[0]?.type ?? '' : '';
  return <>
    <FieldHeader title={`${selection.length} selected`} kind={[...counts].map(([k, n]) => `${n} ${KN[k] ?? k}`).join(', ')} />
    <PropsSection tier="main">
      {walls.length > 0 && <>
        <Select label="Wall type" value={baseTypeId(type)} disabled={p.readOnly} placeholder={type ? undefined : '— mixed —'}
          options={wallTypeOptions(p.wallTypes ?? WALL_TYPES, type)}
          onChange={v => { if (v) walls.filter(w => baseTypeId(w.type) !== v).forEach(w => p.emit({ type: 'floorplan.setWallType', payload: { wall: w.id, type: v, ...typeDefOf((p.wallTypes ?? WALL_TYPES).find(x => x.id === v)) } })); }} />
        {/* usability round 7: this box showed the TOTAL thickness but set the core, so 575 typed became 795. It now
            sets the total: each wall's core takes the typed total minus its own finishes and insulation. */}
        <NumberField label="Total thickness" value={thick} emptyText="— mixed —" unit={p.units} locale={locale} min={Math.max(1, ...walls.map(w => w.thickness.v - coreOf(w) + 1))} readOnly={p.readOnly}
          hint="Masonry core changes; insulation and finishes stay."
          onCommit={(v, i) => walls.forEach(w => {
            const rest = w.thickness.v - coreOf(w);
            p.emit({ type: 'floorplan.setThickness', payload: { wall: w.id, value: v - rest, expression: rest ? String(v - rest) : i.expression } }, typedStatus(w.thickness));
          })} />
      </>}
      {ops.length > 0 && (['width', 'sill', 'head'] as const).map(k => (
        <NumberField key={k} label={{ width: 'Opening width', sill: 'Sill', head: 'Head' }[k]} value={common(ops.map(o => o[k].v))} emptyText="— mixed —" unit={p.units} locale={locale} readOnly={p.readOnly}
          onCommit={(v, i) => ops.forEach(o => p.emit({ type: 'floorplan.setOpeningParam', payload: { opening: o.id, param: k, value: v, expression: i.expression } }, typedStatus(o[k])))} />))}
    </PropsSection>
    {walls.length + ops.length > 0 && <PropsSection tier="more" kind="stage">
      <SelectionStage items={[...walls, ...ops]} emit={c => p.emit(c)} readOnly={p.readOnly} />
    </PropsSection>}
    {rooms.length > 0 && <PropsSection tier="more" kind="rooms">
      <RoomHeightPanel sol={sol} rooms={rooms} heights={p.heights} params={p.params} locale={p.locale} readOnly={p.readOnly} emit={p.emit} send={p.send} explain={p.explain} />
    </PropsSection>}
    {!p.readOnly && <div className="ds-row"><Button size="sm" onClick={() => p.select([])}>Clear selection</Button></div>}
  </>;
}

// ---------- nothing selected: the part ----------
function PartProps(p: PlanPropsInput) {
  const { sol, locale, emit, readOnly, heights, north } = p;
  const area = sol.rooms.reduce((s, r) => s + r.area_m2.v, 0), lv = sol.level, overrides = heights.filter(h => h.override).length;
  const level = (label: string, c: Cell, key: 'ceiling' | 'elevation' | 'slab' | 'wallTop', allowZero = false, hint?: ReactNode) => (
    <NumberField key={key} label={label} value={c.v} unit={p.units} locale={locale} allowRelative readOnly={readOnly} hint={hint}
      onCommit={(v, i) => { const value = i.relative ? c.v + v : v; if (allowZero ? value >= 0 || key === 'elevation' : value > 0) emit({ type: 'floorplan.setLevel', payload: { [key]: value }, label: `${label} = ${value}${i.expression && i.expression !== String(value) ? ` ("${i.expression}")` : ''}` }); }} />);
  const same = heights.filter(h => h.override && Math.abs(h.value - lv.ceiling.v) < 0.5 && h.status !== 'measured' && h.status !== 'ordered');
  // closed areas without a room: one-click "Place a room" (the same command as the Room tool's click)
  const free = sol.problems.filter(x => x.code === 'face-no-seed');
  const placeRoom = (q: (typeof free)[number]) => {
    const at = q.params?.map(String).find(s => s.startsWith('at/'))?.slice(3).split(',').map(Number);
    if (!at || at.length !== 2 || !at.every(Number.isFinite)) return undefined;
    return () => emit({ type: 'floorplan.addRoom', payload: { number: nextRoomNumber(sol), name: 'Room', seed: [at[0], at[1]] } });
  };
  return <>
    <StateView kind="nothing-selected" compact />
    {free.map((q, i) => { const fix = readOnly ? undefined : placeRoom(q); return (
      <RemarkCard key={i} kind="fix" title="Closed area without a room" fix={fix ? { label: 'Place a room', onClick: fix, testId: 'fp-place-room' } : undefined}>{q.message.en}</RemarkCard>); })}
    <FieldHeader title={lv.name || 'Level'} kind="Storey" />
    <PropsSection tier="main">
      {/* usability round 4: testers could not name a storey ("First floor" showed as a second Ground floor) */}
      <Input key={lv.name} label="Storey name" defaultValue={lv.name} maxLength={60} readOnly={readOnly} data-testid="fp-storey-name"
        onBlur={e => { const n = e.target.value.trim(); if (n && n !== lv.name) emit({ type: 'floorplan.setLevel', payload: { name: n }, label: `Storey name: ${n}` }); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      {level('Clear height (default)', lv.ceiling, 'ceiling', false, overrides ? `${sol.rooms.length - overrides} of ${sol.rooms.length} rooms inherit it; ${overrides} have their own.` : 'All rooms inherit this value.')}
      {level('Floor level (FFL)', lv.elevation, 'elevation', true)}
      {level('Slab thickness', lv.slab, 'slab', true)}
      {level('Wall top', lv.wallTop, 'wallTop')}
      <NumberField label="Plan north" kind="number" unit="°" value={north.deg} locale={locale} readOnly={readOnly || !north.set}
        hint="Degrees clockwise from up. One project north: the plan arrow, the placement on the plot and the elevation names."
        onCommit={v => { if (Number.isFinite(v) && Math.abs(v - north.deg) > 1e-9) north.set?.(((v % 360) + 360) % 360); }} />
    </PropsSection>
    <FieldList className="ds-flist" rows={[
      ['Walls', String(sol.walls.length)], ['Openings', String(sol.openings.length)], ['Rooms', String(sol.rooms.length)],
      ['Room area', <span className="ds-num">{m2(area, locale)} <ProvenanceGlyph status="derived" locale={locale} variant="glyph" /></span>],
    ]} />
    {(p.underlay || (!readOnly && same.length > 0)) && <PropsSection tier="more" kind="plan">
      {p.underlay && <NumberField label="Underlay opacity" kind="number" unit="%" value={Math.round(p.underlay.opacity * 100)} min={0} max={100} step={5} locale={locale}
        onCommit={v => p.underlay!.set(Math.max(0, Math.min(100, v)) / 100)} />}
      {!readOnly && same.length > 0 && <Button size="sm" onClick={() => emit({ type: 'floorplan.setRoomHeights', payload: { rooms: same.map(h => h.room), reset: true } })}>
        {`Make ${same.length} room(s) with the same value inherit the default`}</Button>}
    </PropsSection>}
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[['Level', lv.id], ['Frozen elements', String(sol.frozen.length)], ['Drawing problems', String(sol.problems.length)]]} />
    </PropsSection>
  </>;
}

// ---------- tool settings ----------
function ToolSettings(p: PlanPropsInput & { tool: NonNullable<PlanPropsInput['tool']> }) {
  const { tool } = p, o = tool.opts;
  if (tool.id === 'wall') return <PropsSection tier="main" title="Wall tool">
    <Select label="Wall type" value={o.wallType.id} options={tool.wallTypes.map(w => ({ value: w.id, label: w.name.en }))}
      onChange={v => { tool.chooseType(); tool.set({ wallType: tool.wallTypes.find(w => w.id === v)! }); }} />
    <Select label="Location line" value={o.location} options={LOCATION_OPTIONS} onChange={v => tool.set({ location: v as LocationLine })} />
    <p className="ds-hint">Click the start (or press Enter to start at the crosshair; arrows move it), then type the length ⏎ · Tab switches to the angle.</p>
  </PropsSection>;
  if (tool.id === 'opening') {
    const same = OPENING_PRESETS.filter(x => x.kind === o.opening.kind);
    return <PropsSection tier="main" title={o.opening.kind === 'window' ? 'Window tool' : o.opening.kind === 'door' ? 'Door tool' : 'Opening tool'}>
      <Select label="Type" value={o.opening.id} options={(same.length ? same : OPENING_PRESETS).map((x: OpeningPreset) => ({ value: x.id, label: x.name.en }))}
        onChange={v => tool.set({ opening: OPENING_PRESETS.find(x => x.id === v)! })} />
      {/* usability round 7: the permit plan had 180 × 155 windows and a 500 cm garage door; the tool offered only a
          short list. Any size can be typed here before placing; the type keeps its symbol and swing. */}
      <NumberField label="Width" value={o.opening.width} unit={p.units} locale={p.locale} min={100}
        onCommit={v => tool.set({ opening: sized(o.opening, { width: v }) })} />
      <NumberField label="Height" value={o.opening.head - o.opening.sill} unit={p.units} locale={p.locale} min={100}
        onCommit={v => tool.set({ opening: sized(o.opening, { height: v }) })} />
      {o.opening.kind !== 'door' && o.opening.kind !== 'passage' && <NumberField label="Sill" value={o.opening.sill} unit={p.units} locale={p.locale} min={0}
        onCommit={v => tool.set({ opening: sized(o.opening, { sill: v }) })} />}
      <p className="ds-hint">Point at a wall and click, or point at it and type the distance from the corner ⏎.</p>
    </PropsSection>;
  }
  return <PropsSection tier="main" title="Room tool">
    <Input label="Name of the new room" value={o.roomName} placeholder="Room" onChange={e => tool.set({ roomName: e.target.value })} />
    <p className="ds-hint">Click inside a closed outline to place the room. A room of a typed size: More tools › Add a room by size.</p>
  </PropsSection>;
}

// ---------- helpers ----------
const KIND_WORD = { door: ['Drzwi', 'Door'], window: ['Okno', 'Window'], passage: ['Przejście', 'Passage'], niche: ['Wnęka', 'Niche'] } as const;
/** The armed opening with a typed size; its name says the size ("Window 180 × 155") so lists show what was placed. */
export function sized(o: OpeningPreset, ch: { width?: number; height?: number; sill?: number }): OpeningPreset {
  const width = ch.width ?? o.width, sill = ch.sill ?? o.sill, height = ch.height ?? o.head - o.sill;
  const cm = (v: number) => String(Math.round(v / 10 * 10) / 10);
  const [pl, en] = KIND_WORD[o.kind] ?? KIND_WORD.window;
  return { ...o, width, sill, head: sill + height, name: { pl: `${pl} ${cm(width)} × ${cm(height)}`, en: `${en} ${cm(width)} × ${cm(height)}` } };
}

function Links({ ids, select }: { ids: string[]; select(ids: string[]): void }) {
  return <span className="fp-links">{ids.map((x, i) => <span key={x}>{i > 0 && <span aria-hidden="true"> · </span>}<button type="button" className="fp-link" onClick={() => select([x])}>{x}</button></span>)}</span>;
}
/** Claim stacks (Pro technical data): every value with its claims, sources and status chips. */
function ClaimRows({ rows, locale }: { rows: [string, Param | undefined][]; locale: 'pl' | 'en' }) {
  const shown = rows.filter((r): r is [string, Param] => !!r[1] && r[1].claims.length > 0);
  if (!shown.length) return null;
  return <div className="fp-claims">{shown.map(([k, v]) => <ParamRow key={k} label={`${k} – claims`} p={v} locale={locale} />)}</div>;
}
