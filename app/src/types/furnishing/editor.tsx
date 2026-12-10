// Furniture & fixtures editor (E20-F01, ux-v2 S6a) on the shared interiors editor (sdk/ui/interiors): this module
// only builds the ADAPTER – catalogue (Library input + type defaults), the placed items, and how a placement / move /
// nudge / rotation becomes a furnishing.* command. Snaps: back-to-wall, edge-to-edge, corners (./snap.ts); nothing
// reaches through a wall face (kernel/interiors/fit.ts). Every write is a command; nudges merge into one undo step.
import { useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { Button, Checkbox, Input, NumberField, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { ALL_CAPS, FocusMark, IK_ICON, type IkAdapter, type IkObject, InteriorsEditor, fail, ok, roomLabel } from '../../sdk/ui/interiors';
import { type Analysis, type Resolved, analyze, builtinSections, effectiveCat, fitTo, resolveItem, servicePoint, stretch, zoneViolated } from './compute';
import { type Pt, roomAt } from './kit';
import { type Builtin, type CatalogItem, type Category, type FurnishingPart, PART, SECTION_KINDS, type SectionKind, SERVICE_LABEL, nextId } from './model';
import { CATEGORY_LABEL } from './labels';
import { nudgeStep, snapPlacement } from './snap';
import { FUNCTIONS, FUNCTION_LABEL, type RoomFunction, furnishRoom, guessFunction } from './furnish';
import type { RoomGeo } from './kit';
import { money, priceChip, priceTotal } from './price';
import { STYLES, styleById } from '../../kernel/interiors/styles';

const chipOf = (c: Category) => (c === 'sanitary' ? 'fixtures' : c === 'appliance' || c === 'kitchen' ? 'appliances' : 'furniture');
const CHIPS = [{ value: 'furniture', label: 'Furniture' }, { value: 'fixtures', label: 'Fixtures' }, { value: 'appliances', label: 'Appliances' }];
const fmt = (v: number) => String(Math.round(v));

export default function FurnishingEditor(props: EditorProps) {
  const { component, inputs, dispatch } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<FurnishingPart>(component.parts, PART);
  const a = useMemo(() => analyze(part, inputs), [part, inputs]);
  const [roomId, setRoomId] = useState('*');
  const room = a.ctx.rooms.find(r => r.id === roomId);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const run = (type: string, payload: unknown, label?: string) => { if (!readOnly) dispatch(type, payload as Json, label ? { label } : undefined); };
  const grouped = (type: string, payload: unknown, group: string, label: string) => { if (readOnly) return; if (frame) frame.dispatchGrouped(type, payload as Json, group, { label }); else dispatch(type, payload as Json); };
  // several places as ONE changeset / undo step (host transact); without it, one grouped step per place
  const placeMany = (label: string, places: unknown[]): boolean => {
    if (readOnly) return false;
    if (props.transact) { props.transact(label, places.map(p => ({ type: 'furnishing.place', target: `${component.component.workspace}/${component.component.id}`, payload: p as Json }))); return true; }
    const g = `furnish-${Date.now()}`; for (const p of places) grouped('furnishing.place', p, g, label); return !!frame;
  };
  // several commands as ONE changeset (style change re-applies built-in materials)
  const many = (label: string, cmds: { type: string; payload: unknown }[]) => {
    if (readOnly || !cmds.length) return;
    if (props.transact) { props.transact(label, cmds.map(c => ({ type: c.type, target: `${component.component.workspace}/${component.component.id}`, payload: c.payload as Json }))); return; }
    const g = `many-${Date.now()}`; for (const c of cmds) grouped(c.type, c.payload, g, label);
  };
  const nameOf = (r: Resolved) => r.item.label ?? `${r.cat.name.en} ${r.item.id}`;
  const byId = (id: string) => a.resolved.find(r => r.item.id === id);

  const objects = useMemo((): IkObject[] => a.resolved.filter(r => r.placed).map(r => {
    const probs = a.findings.filter(f => f.item === r.item.id && f.severity !== 'info');
    return {
      id: r.item.id, urn: urn(r.item.id), label: nameOf(r), group: CATEGORY_LABEL[r.cat.category].en,
      footprint: r.footprint, at: r.center, front: r.front, wall: r.cat.mount === 'wall',
      ...(probs.some(f => f.severity === 'error') ? { tone: 'err' as const } : probs.length ? { tone: 'warn' as const } : {}),
      ...(r.zone ? { zone: r.zone, zoneBad: zoneViolated(a, r.item.id) } : {}),
      value: `${r.room?.id ?? ''}`, caps: ALL_CAPS,
    };
  }), [a]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = (key: string, at: Pt) => {
    const c = a.catalog.find(x => x.key === key); if (!c) return fail('That product is not in the catalog any more.');
    if (!roomAt(a.ctx, at)) return fail('Click inside a room – fixtures and furniture stay inside the room outline.');
    const s = snapPlacement(a.ctx, c, at, { resolved: a.resolved }); if (!s) return fail('Click inside a room.');
    const id = nextId(part.items);
    // feature 8: a stretchable item dropped against a wall fills the free run of the wall at once (same undo step)
    const fitted = s.host && part.settings.autoFit !== false && stretch(c) ? fitTo(a, resolveItem({ id, product: c.key, room: s.room, host: s.host, rot: 0, status: 'project' }, c, a.ctx)) : undefined;
    if (s.host && fitted && 'w' in fitted) {
      run('furnishing.place', { id, product: c.key, room: s.room, host: { ...s.host, u: fitted.u }, size: { ...c.size, w: fitted.w }, fit: 'wall' }, `Place ${c.name.en}`);
      return ok(`${c.name.en} fitted to wall ${s.host.wall} of ${s.room} (${fmt(fitted.w)} mm).`, id);
    }
    run('furnishing.place', { id, product: c.key, room: s.room, ...(s.host ? { host: s.host } : { at: s.at }) }, `Place ${c.name.en}`);
    return ok(s.host ? `${c.name.en} placed with its back to wall ${s.host.wall} of ${s.room}.` : `${c.name.en} placed in ${s.room}.`, id);
  };
  const move = (id: string, to: Pt) => {
    const r = byId(id); if (!r) return fail('That element is gone.');
    if (!roomAt(a.ctx, to)) return fail('Outside the rooms – the element stays where it was.');
    const s = snapPlacement(a.ctx, r.cat, to, { roomHint: r.item.room, self: id, from: r.item.host?.from, resolved: a.resolved, rot: r.rot, relRot: r.item.host ? r.item.rot : 0 });
    if (!s) return fail('Outside the rooms – the element stays where it was.');
    run('furnishing.move', { id, room: s.room, ...(s.host ? { host: s.host } : { at: s.at, rot: r.rot }) }, `Move ${nameOf(r)}`);
    return ok(s.host ? `${nameOf(r)} against wall ${s.host.wall}.` : `${nameOf(r)} moved.`);
  };
  const nudge = (id: string, d: Pt, group: string) => {
    const r = byId(id); if (!r) return fail('That element is gone.');
    const step = nudgeStep(r, d);
    if (!step.ok) return fail(step.text.replace('{name}', nameOf(r)));
    grouped(step.type, step.payload, group, `Nudge ${nameOf(r)}`);
    return ok();
  };

  const adapter: IkAdapter = {
    def: {
      key: 'furnishing', tab: 'Furnish', noun: 'element',
      shortcuts: [{ chip: 'furniture', label: 'Furniture', icon: IK_ICON.furniture, keywords: ['bed', 'sofa', 'wardrobe', 'table'] }, { chip: 'fixtures', label: 'Fixtures', icon: IK_ICON.fixture, keywords: ['WC', 'basin', 'bath', 'shower'] }],
      checkExtra: [{ id: 'furnishing.swings', label: 'Door swings', icon: IK_ICON.door, active: part.settings.swingChecks, run: () => run('furnishing.setSettings', { swingChecks: !part.settings.swingChecks }, 'Door swing checks'), ...(readOnly ? { disabled: { reason: 'This is a past version – it cannot be changed.' } } : {}) }],
    },
    ctx: a.ctx, ...(room ? { room } : {}),
    rooms: [{ value: '*', label: 'All rooms' }, ...a.ctx.rooms.map(r => ({ value: r.id, label: roomLabel(r) }))],
    setRoom: setRoomId,
    objects,
    catalog: { chips: CHIPS, entries: a.catalog.map(c => ({ id: c.key, title: c.name.en, subtitle: `${fmt(c.size.w)} × ${fmt(c.size.d)} × ${fmt(c.size.h)} mm${c.price !== undefined ? ` · ${fmt(c.price)} PLN` : ''}`, chip: chipOf(c.category), size: { w: c.size.w, d: c.size.d } })) },
    canPlace: a.ctx.rooms.length ? true : 'There is no room yet – connect a floor plan or a building model.',
    ...(a.ctx.rooms.length ? {} : { notice: <StateView kind="empty" text="No rooms yet. Connect a floor plan (or a building model) to this part – then place furniture and fixtures in its rooms." /> }),
    place, move, nudge,
    rotate: (id, by) => { const r = byId(id); if (!r) return fail('That element is gone.'); run('furnishing.rotate', { id, rot: r.item.rot + by }, `Rotate ${nameOf(r)}`); return ok(`${nameOf(r)} rotated ${by > 0 ? '+' : ''}${by}°.`); },
    mirror: id => { const r = byId(id); if (!r) return fail('That element is gone.'); run('furnishing.mirror', { id }, `Mirror ${nameOf(r)}`); return ok(`${nameOf(r)} mirrored – its connections swap sides.`); },
    replace: (id, key) => { const r = byId(id), c = a.catalog.find(x => x.key === key); if (!r || !c) return fail('That product is not in the catalog any more.'); run('furnishing.setProduct', { id, product: key }, `Replace ${nameOf(r)}`); return ok(`${nameOf(r)} is now ${c.name.en} – same place.`); },
    replaceChip: id => { const r = byId(id); return r ? chipOf(r.cat.category) : undefined; },
    remove: id => { const r = byId(id); if (!r) return fail('That element is gone.'); run('furnishing.remove', { id }, `Delete ${nameOf(r)}`); return ok(`${nameOf(r)} deleted.`); },
    duplicate: id => { const r = byId(id); if (!r) return fail('That element is gone.'); const nid = nextId(part.items); run('furnishing.duplicate', { id, shift: r.cat.size.w }, `Duplicate ${nameOf(r)}`); return ok(`${nameOf(r)} duplicated.`, nid); },
    props: (o, ctx) => o ? <ItemProps r={byId(o.id)!} a={a} catalog={a.catalog} readOnly={ctx.readOnly} mode={ctx.mode} run={run} /> : <PartProps part={part} a={a} room={room} readOnly={ctx.readOnly} run={run} placeMany={placeMany} many={many} />,
    partSubtitle: 'Furniture and fixtures of this part',
    facts: [{ id: 'price', text: priceChip(priceTotal(a, room?.id, styleById(part.settings.style)?.priceFactor)) }, { id: 'items', text: `${part.items.length} elements` }, { id: 'requests', text: `${a.resolved.reduce((n, r) => n + (r.placed ? r.cat.services.length : 0), 0)} connection requests`, pro: true }],
    summary: `Furniture plan: ${a.ctx.rooms.length} rooms, ${part.items.length} elements, ${a.findings.filter(f => f.severity !== 'info').length} remarks.`,
    overlay: px => <g className="fu-req" aria-hidden="true">{a.resolved.filter(r => r.placed).flatMap(r => r.cat.services.map((s, i) => { const p = servicePoint(r, s); return <circle key={`${r.item.id}-${i}`} cx={p[0]} cy={p[1]} r={px(4)} fill="#fff" stroke="#6D28D9" strokeWidth={px(1)} />; }))}</g>,
  };
  return <InteriorsEditor props={props} adapter={adapter} />;
}

function ItemProps({ r, a, catalog, readOnly, mode, run }: { r: Resolved; a: Analysis; catalog: CatalogItem[]; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, label?: string): void }) {
  if (!r) return <StateView kind="nothing-selected" compact />;
  const it = r.item, id = it.id, wall = r.wall;
  const corner = wall && it.host ? (it.host.from === 'end' ? wall.corners[1] : wall.corners[0]) : undefined;
  const b = r.cat.builtin;
  const stored = effectiveCat(it, catalog).size;          // without the "up to the ceiling" height
  const rotHeight = <>
    <NumberField label="Rotation" kind="number" unit="°" value={it.rot} min={-360} max={360} disabled={readOnly} onCommit={v => run('furnishing.rotate', { id, rot: v }, 'Rotation')} />
    <NumberField label="Mounting height (bottom)" value={r.z0} min={0} disabled={readOnly} onCommit={v => run('furnishing.setHeight', { id, z: v }, 'Mounting height')} />
  </>;
  return <>
    <PropsSection tier="main">
      <Select label="Product" value={it.product} disabled={readOnly} onChange={v => run('furnishing.setProduct', { id, product: v }, 'Replace product')}
        options={catalog.filter(c => c.category === r.cat.category || c.key === it.product).map(c => ({ value: c.key, label: c.name.en }))} />
      <Input key={id + (it.label ?? '')} label="Label" defaultValue={it.label ?? ''} disabled={readOnly} onBlur={e => { const v = e.target.value.trim(); if ((v || null) !== (it.label ?? null)) run('furnishing.setLabel', { id, label: v || null }, 'Label'); }} />
      {it.host && wall
        ? <FocusMark><NumberField label={`Axis from corner ${corner} (wall ${wall.id})`} value={it.host.u} min={0} max={wall.length} disabled={readOnly} onCommit={v => run('furnishing.setOffset', { id, u: v }, 'Axis from corner')} /></FocusMark>
        : <FocusMark><NumberField label="Position X" value={r.center[0]} disabled={readOnly} onCommit={v => run('furnishing.move', { id, at: [v, r.center[1]], rot: r.rot }, 'Position')} /></FocusMark>}
      {!it.host && <NumberField label="Position Y" value={r.center[1]} disabled={readOnly} onCommit={v => run('furnishing.move', { id, at: [r.center[0], v], rot: r.rot }, 'Position')} />}
      {b ? <BuiltinMain r={r} a={a} b={b} stored={stored} readOnly={readOnly} run={run} /> : <>{stretch(r.cat) && <FitButton r={r} a={a} stored={stored} readOnly={readOnly} run={run} />}{rotHeight}</>}
    </PropsSection>
    {b && <BuiltinMore r={r} b={b} readOnly={readOnly} run={run} />}
    <PropsSection tier="more" kind="furnishing-item" marked={!!it.size || !!it.clearance || (it.host?.gap ?? 0) > 0}>
      {b && rotHeight}
      <NumberField label="Width" value={r.cat.size.w} min={1} disabled={readOnly} onCommit={v => run('furnishing.setSize', { id, size: { ...stored, w: v } }, 'Size')} />
      <NumberField label="Depth" value={r.cat.size.d} min={1} disabled={readOnly} onCommit={v => run('furnishing.setSize', { id, size: { ...stored, d: v } }, 'Size')} />
      <NumberField label={b?.toCeiling ? 'Height (follows the ceiling)' : 'Height'} value={r.cat.size.h} min={1} disabled={readOnly || !!b?.toCeiling} onCommit={v => run('furnishing.setSize', { id, size: { ...stored, h: v } }, 'Size')} />
      <NumberField label="Free space in front" value={r.cat.clearance.front} min={0} disabled={readOnly} onCommit={v => run('furnishing.setClearance', { id, clearance: { front: v, side: r.cat.clearance.side } }, 'Free space in front')} />
      {it.host && wall && <>
        <NumberField label="Gap from the wall face" value={it.host.gap} min={0} disabled={readOnly} onCommit={v => run('furnishing.setOffset', { id, gap: v }, 'Gap from the wall')} />
        <div className="ik-row">
          <Button size="sm" disabled={readOnly} onClick={() => run('furnishing.setOffset', { id, from: it.host!.from === 'end' ? 'start' : 'end', u: Math.max(0, wall.length - it.host!.u) }, 'Measure from the other corner')}>Measure from {it.host.from === 'end' ? wall.corners[0] : wall.corners[1]}</Button>
          <Button size="sm" disabled={readOnly} onClick={() => run('furnishing.move', { id, at: r.center, rot: r.rot }, 'Detach from the wall')}>Detach from the wall</Button>
        </div>
      </>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <p className="ik-muted">Top at {fmt(r.z1)} mm · ceiling {fmt(r.room?.clearHeight ?? 0)} mm · product {it.product}</p>
      {r.cat.services.length > 0 && <ul>{r.cat.services.map((s, i) => <li key={i}><span>{SERVICE_LABEL[s.kind].en}</span><span>h {fmt(s.h)} mm</span></li>)}</ul>}
    </PropsSection>
  </>;
}

function PartProps({ part, a, room, readOnly, run, placeMany, many }: { part: FurnishingPart; a: ReturnType<typeof analyze>; room?: RoomGeo; readOnly: boolean; run(type: string, p: unknown, label?: string): void; placeMany(label: string, places: unknown[]): boolean; many(label: string, cmds: { type: string; payload: unknown }[]): void }) {
  return <>
    <StateView kind="nothing-selected" compact />
    {room && <FurnishRoom key={room.id} part={part} a={a} room={room} readOnly={readOnly} placeMany={placeMany} />}
    <StylePicker part={part} a={a} readOnly={readOnly} many={many} />
    <PriceSection a={a} room={room} factor={styleById(part.settings.style)?.priceFactor} readOnly={readOnly} run={run} />
    <PropsSection tier="main" title="Checks">
      <Checkbox label="Check door swings" checked={part.settings.swingChecks} disabled={readOnly} onChange={v => run('furnishing.setSettings', { swingChecks: v }, 'Door swing checks')} />
      <NumberField label="Keep clear in front of doors" value={part.settings.doorZone_mm} min={0} disabled={readOnly} onCommit={v => run('furnishing.setSettings', { doorZone_mm: v }, 'Door zone')} />
      <Checkbox label="Fit stretchable items to the wall when placed" checked={part.settings.autoFit !== false} disabled={readOnly} onChange={v => run('furnishing.setSettings', { autoFit: v }, 'Auto-fit')} />
    </PropsSection>
    <PropsSection tier="more" kind="furnishing-part">
      <ul>{a.ctx.rooms.map(r => <li key={r.id}><span>{roomLabel(r)}</span><span>ceiling {fmt(r.clearHeight)} mm{r.clearHeightKnown ? '' : ' (assumed)'}</span></li>)}</ul>
      <p className="ik-muted">{a.ctx.source === 'solution' ? 'Doors and their swings come from the floor plan.' : 'Door positions are not known – connect the floor plan level.'}</p>
    </PropsSection>
  </>;
}

/** Pick a style first (feature 3): colours in 3D, materials of built-ins (also re-applied to built-ins placed with the
 *  previous style's words), generic price level, and what "Furnish this room" places. One undo step. */
function StylePicker({ part, a, readOnly, many }: { part: FurnishingPart; a: Analysis; readOnly: boolean; many(label: string, cmds: { type: string; payload: unknown }[]): void }) {
  const cur = styleById(part.settings.style);
  const pick = (id: string) => {
    const next = styleById(id);
    const cmds: { type: string; payload: unknown }[] = [{ type: 'furnishing.setSettings', payload: { style: next ? next.id : null } }];
    // built-ins still carrying the old style's words (or none) follow the new style; hand-typed materials stay
    if (next) for (const r of a.resolved) {
      const b = r.cat.builtin; if (!b) continue;
      const styled = (v: string | undefined) => v === undefined || (cur ? v === cur.materials.fronts || v === cur.materials.carcass : false);
      if (styled(b.fronts) && styled(b.carcass)) cmds.push({ type: 'furnishing.setBuiltin', payload: { id: r.item.id, builtin: { ...b, fronts: next.materials.fronts, carcass: next.materials.carcass } } });
    }
    many(next ? `Style: ${next.name.en}` : 'No style', cmds);
  };
  return <PropsSection tier="main" title={`Style${cur ? `: ${cur.name.en}` : ''}`}>
    <Select label="Style" value={cur?.id ?? ''} disabled={readOnly} onChange={pick}
      options={[{ value: '', label: 'No style' }, ...STYLES.map(s => ({ value: s.id, label: `${s.name.en} – ${s.lead.en}` }))]} />
    {cur && <p className="ik-muted">Fronts {cur.materials.fronts.toLowerCase()}, wood {cur.materials.carcass.toLowerCase()}, floor {cur.materials.floor.toLowerCase()}, walls {cur.materials.walls.toLowerCase()}.{cur.priceFactor !== 1 ? ` Generic prices × ${String(cur.priceFactor).replace('.', ',')}.` : ''}</p>}
  </PropsSection>;
}

/** Live price (feature 6): total by category for the room (or all rooms) and a price field for each product that has
 *  none (stored as a project product with that price, used by this total). */
function PriceSection({ a, room, factor, readOnly, run }: { a: Analysis; room?: RoomGeo; factor?: number; readOnly: boolean; run(type: string, p: unknown, label?: string): void }) {
  const t = priceTotal(a, room?.id, factor);
  if (!t.lines.length) return null;
  const missing = [...new Map(t.unpriced.map(l => [l.product, l])).values()];
  return <PropsSection tier="main" title={`Price${room ? ` – ${roomLabel(room)}` : ''}: ${money(t.total)}`}>
    <ul>{t.byCategory.map(c => <li key={c.category}><span>{CATEGORY_LABEL[c.category].en} ({c.count})</span><span>{money(c.total)}</span></li>)}</ul>
    {missing.map(l => { const c = a.catalog.find(x => x.key === l.product); return c && <NumberField key={l.product} label={`Price of ${c.name.en} (PLN per piece)`} value={0} min={0} disabled={readOnly} onCommit={v => { if (v > 0) run('furnishing.defineProduct', { ...c, price: v }, `Price of ${c.name.en}`); }} />; })}
    <p className="ik-muted">Prices of generic items are rough guides; stretched items are priced by width. The Shopping list schedule prices Library products with shops and links.</p>
  </PropsSection>;
}

/** "Furnish this room": one proposal of a standard set for the room's function; one undo step; move things after. */
function FurnishRoom({ part, a, room, readOnly, placeMany }: { part: FurnishingPart; a: Analysis; room: RoomGeo; readOnly: boolean; placeMany(label: string, places: unknown[]): boolean }) {
  const [fn, setFn] = useState<RoomFunction | ''>(guessFunction(room.name) ?? '');
  const [note, setNote] = useState('');
  const go = () => {
    if (!fn) return;
    const used = part.items.map(i => ({ id: i.id }));
    const res = furnishRoom(a, room, fn, () => { const id = nextId(used as never); used.push({ id }); return id; }, part.settings.doorZone_mm, styleById(part.settings.style));
    const label = `Furnish ${roomLabel(room)} as ${FUNCTION_LABEL[fn].toLowerCase()}`;
    const oneStep = res.places.length ? placeMany(label, res.places) : false;
    const unknown = res.openingsUnknown ? ' Door and window positions are not known (connect the floor plan level) – check nothing blocks them.' : '';
    setNote(res.places.length
      ? `Placed ${res.places.length} items.${res.skipped.length ? ` No free space for: ${res.skipped.join(', ')}.` : ''}${unknown} Move them as you like${oneStep ? '; Undo removes them all' : ''}.`
      : `Nothing fits: no free wall long enough for ${res.skipped.join(', ')}.${unknown}`);
  };
  return <PropsSection tier="main" title="Furnish this room">
    <Select label="Room function" value={fn} disabled={readOnly} onChange={v => { setFn(v as RoomFunction); setNote(''); }}
      options={[...(fn ? [] : [{ value: '', label: 'Choose…' }]), ...FUNCTIONS.map(f => ({ value: f, label: FUNCTION_LABEL[f] }))]} />
    <Button size="sm" disabled={readOnly || !fn} onClick={go}>Furnish {roomLabel(room)}</Button>
    {note && <p className="ik-muted" role="status">{note}</p>}
  </PropsSection>;
}

const SECTION_LABEL: Record<SectionKind, string> = { doors: 'Doors', drawers: 'Drawers', shelves: 'Open shelves', niche: 'Open niche', slats: 'Slats' };
const withSections = (b: Builtin, n: number): Builtin => ({ ...b, sections: n > b.sections.length ? [...b.sections, ...Array.from({ length: n - b.sections.length }, () => ({ kind: b.sections[b.sections.length - 1]?.kind ?? 'doors' as SectionKind }))] : b.sections.slice(0, n) });

/** "Fit to wall" for any stretchable item (feature 8): fills the free run of the wall, within the item's width range. */
function FitButton({ r, a, stored, readOnly, run }: { r: Resolved; a: Analysis; stored: { d: number; h: number }; readOnly: boolean; run(type: string, p: unknown, label?: string): void }) {
  const f = fitTo(a, r);
  const same = 'w' in f && Math.abs(f.w - r.cat.size.w) < 1 && Math.abs(f.u - (r.item.host?.u ?? -1)) < 1;
  const off = 'reason' in f ? f.reason : same ? (r.item.fit ? 'It already fills the free run of the wall.' : undefined) : undefined;
  return <Button size="sm" disabled={readOnly || !!off} title={off} onClick={() => { if ('w' in f) run('furnishing.fit', { id: r.item.id, u: f.u, w: f.w, d: stored.d, h: stored.h }, 'Fit to wall'); }}>Fit to wall{'w' in f && !off ? ` (${fmt(f.w)} mm)` : ''}</Button>;
}

/** Built-in joinery, main fields: Fit to wall, number of sections, fronts material. */
function BuiltinMain({ r, a, b, stored, readOnly, run }: { r: Resolved; a: Analysis; b: Builtin; stored: { w: number; d: number; h: number }; readOnly: boolean; run(type: string, p: unknown, label?: string): void }) {
  const id = r.item.id;
  return <>
    <FitButton r={r} a={a} stored={stored} readOnly={readOnly} run={run} />
    <NumberField label="Sections" kind="number" value={b.sections.length} min={1} max={24} disabled={readOnly} onCommit={v => run('furnishing.setBuiltin', { id, builtin: withSections(b, Math.max(1, Math.min(24, Math.round(v)))) }, 'Sections')} />
    <Input key={id + 'fr' + (b.fronts ?? '')} label="Fronts (material or colour)" defaultValue={b.fronts ?? ''} disabled={readOnly} onBlur={e => { const v = e.target.value.trim(); if ((v || undefined) !== b.fronts) { const { fronts: _f, ...rest } = b; run('furnishing.setBuiltin', { id, builtin: v ? { ...rest, fronts: v } : rest }, 'Fronts'); } }} />
  </>;
}

/** Built-in joinery, more settings: each section's kind and width, carcass, plinth, height to the ceiling. */
function BuiltinMore({ r, b, readOnly, run }: { r: Resolved; b: Builtin; readOnly: boolean; run(type: string, p: unknown, label?: string): void }) {
  const id = r.item.id, secs = builtinSections(r);
  const set = (next: Builtin, label: string) => run('furnishing.setBuiltin', { id, builtin: next }, label);
  const setSec = (i: number, patch: Partial<Builtin['sections'][number]>) => {
    let sections = b.sections.map((x, j) => (j === i ? { ...x, ...patch } : x));
    // every width typed: a neighbour takes up what is left, so the width just typed is kept as typed
    if (patch.w !== undefined && sections.length > 1 && sections.every(x => x.w !== undefined)) { const n = i + 1 < sections.length ? i + 1 : i - 1; const { w: _w, ...rest } = sections[n]; sections = sections.map((x, j) => (j === n ? rest : x)); }
    set({ ...b, sections }, `Section ${i + 1}`);
  };
  return <PropsSection tier="more" title="Sections and materials" kind="furnishing-builtin" marked={!!r.item.builtin}>
    {b.sections.map((x, i) => <div className="ik-row" key={i}>
      <Select label={`Section ${i + 1}`} value={x.kind} disabled={readOnly} onChange={v => setSec(i, { kind: v as SectionKind })} options={SECTION_KINDS.map(k => ({ value: k, label: SECTION_LABEL[k] }))} />
      <NumberField label={`Section ${i + 1} width`} value={secs.find(x => x.index === i)?.w ?? 0} min={50} max={Math.max(50, r.cat.size.w - 50 * (b.sections.length - 1))} disabled={readOnly} onCommit={v => setSec(i, { w: v })} />
    </div>)}
    {b.sections.some(x => x.w !== undefined) && <Button size="sm" disabled={readOnly} onClick={() => set({ ...b, sections: b.sections.map(x => ({ kind: x.kind })) }, 'Equal sections')}>Make sections equal</Button>}
    <Input key={id + 'ca' + (b.carcass ?? '')} label="Carcass and shelves (material)" defaultValue={b.carcass ?? ''} disabled={readOnly} onBlur={e => { const v = e.target.value.trim(); if ((v || undefined) !== b.carcass) { const { carcass: _c, ...rest } = b; set(v ? { ...rest, carcass: v } : rest, 'Carcass'); } }} />
    <NumberField label="Plinth" value={b.plinth ?? 0} min={0} max={300} disabled={readOnly} onCommit={v => { const { plinth: _p, ...rest } = b; set(v > 0 ? { ...rest, plinth: v } : rest, 'Plinth'); }} />
    <Checkbox label="Up to the ceiling" checked={!!b.toCeiling} disabled={readOnly} onChange={v => { const { toCeiling: _t, ...rest } = b; set(v ? { ...rest, toCeiling: true } : rest, 'Up to the ceiling'); }} />
  </PropsSection>;
}
