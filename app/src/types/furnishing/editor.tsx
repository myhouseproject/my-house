// Furniture & fixtures editor (E20-F01, ux-v2 S6a) on the shared interiors editor (sdk/ui/interiors): this module
// only builds the ADAPTER – catalogue (Library input + type defaults), the placed items, and how a placement / move /
// nudge / rotation becomes a furnishing.* command. Snaps: back-to-wall, edge-to-edge, corners (./snap.ts); nothing
// reaches through a wall face (kernel/interiors/fit.ts). Every write is a command; nudges merge into one undo step.
import { useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { Button, Checkbox, Input, NumberField, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { ALL_CAPS, FocusMark, IK_ICON, type IkAdapter, type IkObject, InteriorsEditor, fail, ok, roomLabel } from '../../sdk/ui/interiors';
import { type Resolved, analyze, servicePoint, zoneViolated } from './compute';
import { type Pt, dot, roomAt } from './kit';
import { type CatalogItem, type Category, type FurnishingPart, CATEGORY_LABEL, PART, SERVICE_LABEL, nextId } from './model';
import { snapPlacement } from './snap';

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
    run('furnishing.place', { id, product: c.key, room: s.room, ...(s.host ? { host: s.host } : { at: s.at }) }, `Place ${c.name.en}`);
    return ok(s.host ? `${c.name.en} placed with its back to wall ${s.host.wall} of ${s.room}.` : `${c.name.en} placed in ${s.room}.`, id);
  };
  const move = (id: string, to: Pt) => {
    const r = byId(id); if (!r) return fail('That element is gone.');
    if (!roomAt(a.ctx, to)) return fail('Outside the rooms – the element stays where it was.');
    const s = snapPlacement(a.ctx, r.cat, to, { roomHint: r.item.room, self: id, from: r.item.host?.from, resolved: a.resolved, rot: r.rot });
    if (!s) return fail('Outside the rooms – the element stays where it was.');
    run('furnishing.move', { id, room: s.room, ...(s.host ? { host: s.host } : { at: s.at, rot: r.rot }) }, `Move ${nameOf(r)}`);
    return ok(s.host ? `${nameOf(r)} against wall ${s.host.wall}.` : `${nameOf(r)} moved.`);
  };
  const nudge = (id: string, d: Pt, group: string) => {
    const r = byId(id); if (!r) return fail('That element is gone.');
    if (r.item.host && r.wall) {
      const du = dot(d, r.wall.dir), dn = dot(d, r.wall.n), w = r.cat.size.w, len = r.wall.length;
      if (Math.abs(du) >= Math.abs(dn)) {
        const along = (r.uCenter ?? 0) + du, clamped = len >= w ? Math.min(len - w / 2, Math.max(w / 2, along)) : along;
        if (Math.abs(clamped - (r.uCenter ?? 0)) < 0.5) return fail(`${nameOf(r)} is already in the corner.`);
        grouped('furnishing.setOffset', { id, u: Math.max(0, r.item.host.from === 'end' ? len - clamped : clamped) }, group, `Nudge ${nameOf(r)}`);
      } else {
        const gap = Math.max(0, r.item.host.gap + dn);
        if (gap === r.item.host.gap) return fail(`${nameOf(r)} is already against the wall.`);
        grouped('furnishing.setOffset', { id, gap }, group, `Nudge ${nameOf(r)}`);
      }
      return ok();
    }
    const s = snapPlacement(a.ctx, r.cat, [r.center[0] + d[0], r.center[1] + d[1]], { roomHint: r.item.room, self: id, free: true, rot: r.rot });
    if (!s?.at) return fail('Outside the rooms.');
    if (Math.abs(s.at[0] - r.center[0]) < 0.5 && Math.abs(s.at[1] - r.center[1]) < 0.5) return fail(`${nameOf(r)} stops at the wall face.`);
    grouped('furnishing.move', { id, at: s.at, rot: r.rot }, group, `Nudge ${nameOf(r)}`);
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
    props: (o, ctx) => o ? <ItemProps r={byId(o.id)!} catalog={a.catalog} readOnly={ctx.readOnly} mode={ctx.mode} run={run} /> : <PartProps part={part} a={a} readOnly={ctx.readOnly} run={run} />,
    partSubtitle: 'Furniture and fixtures of this part',
    facts: [{ id: 'items', text: `${part.items.length} elements` }, { id: 'requests', text: `${a.resolved.reduce((n, r) => n + (r.placed ? r.cat.services.length : 0), 0)} connection requests`, pro: true }],
    summary: `Furniture plan: ${a.ctx.rooms.length} rooms, ${part.items.length} elements, ${a.findings.filter(f => f.severity !== 'info').length} remarks.`,
    overlay: px => <g className="fu-req" aria-hidden="true">{a.resolved.filter(r => r.placed).flatMap(r => r.cat.services.map((s, i) => { const p = servicePoint(r, s); return <circle key={`${r.item.id}-${i}`} cx={p[0]} cy={p[1]} r={px(4)} fill="#fff" stroke="#6D28D9" strokeWidth={px(1)} />; }))}</g>,
  };
  return <InteriorsEditor props={props} adapter={adapter} />;
}

function ItemProps({ r, catalog, readOnly, mode, run }: { r: Resolved; catalog: CatalogItem[]; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, label?: string): void }) {
  if (!r) return <StateView kind="nothing-selected" compact />;
  const it = r.item, id = it.id, wall = r.wall;
  const corner = wall && it.host ? (it.host.from === 'end' ? wall.corners[1] : wall.corners[0]) : undefined;
  return <>
    <PropsSection tier="main">
      <Select label="Product" value={it.product} disabled={readOnly} onChange={v => run('furnishing.setProduct', { id, product: v }, 'Replace product')}
        options={catalog.filter(c => c.category === r.cat.category || c.key === it.product).map(c => ({ value: c.key, label: c.name.en }))} />
      <Input key={id + (it.label ?? '')} label="Label" defaultValue={it.label ?? ''} disabled={readOnly} onBlur={e => { const v = e.target.value.trim(); if ((v || null) !== (it.label ?? null)) run('furnishing.setLabel', { id, label: v || null }, 'Label'); }} />
      {it.host && wall
        ? <FocusMark><NumberField label={`Axis from corner ${corner} (wall ${wall.id})`} value={it.host.u} min={0} max={wall.length} disabled={readOnly} onCommit={v => run('furnishing.setOffset', { id, u: v }, 'Axis from corner')} /></FocusMark>
        : <FocusMark><NumberField label="Position X" value={r.center[0]} disabled={readOnly} onCommit={v => run('furnishing.move', { id, at: [v, r.center[1]], rot: r.rot }, 'Position')} /></FocusMark>}
      {!it.host && <NumberField label="Position Y" value={r.center[1]} disabled={readOnly} onCommit={v => run('furnishing.move', { id, at: [r.center[0], v], rot: r.rot }, 'Position')} />}
      <NumberField label="Rotation" kind="number" unit="°" value={it.rot} min={-360} max={360} disabled={readOnly} onCommit={v => run('furnishing.rotate', { id, rot: v }, 'Rotation')} />
      <NumberField label="Mounting height (bottom)" value={r.z0} min={0} disabled={readOnly} onCommit={v => run('furnishing.setHeight', { id, z: v }, 'Mounting height')} />
    </PropsSection>
    <PropsSection tier="more" kind="furnishing-item" marked={!!it.size || !!it.clearance || (it.host?.gap ?? 0) > 0}>
      <NumberField label="Width" value={r.cat.size.w} min={1} disabled={readOnly} onCommit={v => run('furnishing.setSize', { id, size: { ...r.cat.size, w: v } }, 'Size')} />
      <NumberField label="Depth" value={r.cat.size.d} min={1} disabled={readOnly} onCommit={v => run('furnishing.setSize', { id, size: { ...r.cat.size, d: v } }, 'Size')} />
      <NumberField label="Height" value={r.cat.size.h} min={1} disabled={readOnly} onCommit={v => run('furnishing.setSize', { id, size: { ...r.cat.size, h: v } }, 'Size')} />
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

function PartProps({ part, a, readOnly, run }: { part: FurnishingPart; a: ReturnType<typeof analyze>; readOnly: boolean; run(type: string, p: unknown, label?: string): void }) {
  return <>
    <StateView kind="nothing-selected" compact />
    <PropsSection tier="main" title="Checks">
      <Checkbox label="Check door swings" checked={part.settings.swingChecks} disabled={readOnly} onChange={v => run('furnishing.setSettings', { swingChecks: v }, 'Door swing checks')} />
      <NumberField label="Keep clear in front of doors" value={part.settings.doorZone_mm} min={0} disabled={readOnly} onCommit={v => run('furnishing.setSettings', { doorZone_mm: v }, 'Door zone')} />
    </PropsSection>
    <PropsSection tier="more" kind="furnishing-part">
      <ul>{a.ctx.rooms.map(r => <li key={r.id}><span>{roomLabel(r)}</span><span>ceiling {fmt(r.clearHeight)} mm{r.clearHeightKnown ? '' : ' (assumed)'}</span></li>)}</ul>
      <p className="ik-muted">{a.ctx.source === 'solution' ? 'Doors and their swings come from the floor plan.' : 'Door positions are not known – connect the floor plan level.'}</p>
    </PropsSection>
  </>;
}
