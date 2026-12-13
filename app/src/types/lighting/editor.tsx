// Lighting & electrics editor (E22-F01, ux-v2 S6a) on the shared interiors editor (sdk/ui/interiors): the adapter
// maps points (PN-EN 60617-style symbols, ./symbols.ts), switching, circuits and furniture requests onto the one
// canvas / Catalog / List / Properties of the interiors kit. Dropping a switch onto a light links them; the
// keyboard alternative is the "Switches these lights" checkboxes in Properties.
import { useMemo, useState } from 'react';
import './commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { Button, Checkbox, Input, NumberField, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { FocusMark, IK_ICON, type IkAdapter, type IkObject, InteriorsEditor, POINT_CAPS, fail, ok, pointOps, roomLabel } from '../../sdk/ui/interiors';
import { type RPoint, analyze, kindName, symbolFor } from './compute';
import { type Pt, dist, lastSeg, roomAt } from './kit';
import { DEFAULT_HEIGHT, FIXTURE_DEFAULT, FIXTURE_LABEL, FIXTURES, type Fixture, KIND_LABEL, type LightingPart, PART, POINT_KINDS, PREFIX, type PointKind, type PlacementLoose, isLinear, nextId } from './model';
import { type Shape, arcPath } from './symbols';

const WALL_KINDS: PointKind[] = ['wall_light', 'socket', 'switch', 'data', 'tv'];
const CHIP: Record<PointKind, string> = { light: 'lights', wall_light: 'lights', socket: 'sockets', data: 'sockets', tv: 'sockets', switch: 'switches' };
const CHIPS = [{ value: 'lights', label: 'Lights' }, { value: 'sockets', label: 'Sockets' }, { value: 'switches', label: 'Switches' }];
const GROUP: Record<PointKind, string> = { light: 'Lights', wall_light: 'Lights', socket: 'Sockets and outlets', data: 'Sockets and outlets', tv: 'Sockets and outlets', switch: 'Switches' };
const fmt = (v: number) => String(Math.round(v));
const fixtureDefaults = (f: Fixture) => ({ fixture: f, ...(f === 'pendant' ? { drop: FIXTURE_DEFAULT.drop } : { length: FIXTURE_DEFAULT.length, dir: 0, ...(f === 'track' ? { spots: FIXTURE_DEFAULT.spots } : { wPerM: FIXTURE_DEFAULT.wPerM }) }) });
const label = (k: string) => KIND_LABEL[k as PointKind]?.en ?? FIXTURE_LABEL[k as Fixture]?.en ?? k;
const FIXTURE_SUB: Record<Fixture, string> = { pendant: `on the ceiling, cord ${FIXTURE_DEFAULT.drop} mm`, track: `on the ceiling, ${FIXTURE_DEFAULT.length / 1000} m with ${FIXTURE_DEFAULT.spots} spots`, strip: `on the ceiling, ${FIXTURE_DEFAULT.length / 1000} m at ${FIXTURE_DEFAULT.wPerM} W/m` };

export function Shapes({ shapes, px }: { shapes: Shape[]; px(n: number): number }) {
  return (
    <g className="el-sym" stroke="#111827" fill="none">
      {shapes.map((s, i) => s.k === 'circle' ? <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.r} fill={s.fill ? '#111827' : '#fff'} strokeWidth={px(1.3)} />
        : s.k === 'line' ? <line key={i} x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} strokeWidth={px(1.3)} />
          : s.k === 'arc' ? <path key={i} d={arcPath(s)} strokeWidth={px(1.3)} />
            : <text key={i} x={s.at[0]} y={s.at[1]} fontSize={s.size} textAnchor="middle" fill="#111827" stroke="none">{s.t}</text>)}
    </g>);
}

export default function LightingEditor(props: EditorProps) {
  const { component, inputs, dispatch } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<LightingPart>(component.parts, PART);
  const a = useMemo(() => analyze(part, inputs), [part, inputs]);
  const [roomId, setRoomId] = useState('*');
  const room = a.ctx.rooms.find(r => r.id === roomId);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const run = (type: string, payload: unknown, lbl?: string) => { if (!readOnly) dispatch(type, payload as Json, lbl ? { label: lbl } : undefined); };
  const grouped = (type: string, payload: unknown, group: string, lbl: string) => { if (readOnly) return; if (frame) frame.dispatchGrouped(type, payload as Json, group, { label: lbl }); else dispatch(type, payload as Json); };
  const ops = pointOps({
    ns: 'lighting', ctx: a.ctx, points: a.points, wallKinds: WALL_KINDS, kindLabel: label,
    nextId: k => nextId(part.points.map(p => p.id), PREFIX[k as PointKind]), run, grouped,
    extra: k => (DEFAULT_HEIGHT[k as PointKind] !== undefined ? { height: DEFAULT_HEIGHT[k as PointKind] } : {}),
  });
  const placements = (inputs.placements ?? []).flatMap(x => ((x.payload as { placements?: PlacementLoose[] })?.placements ?? []));
  const openReq = a.requests.filter(q => !q.resolvedBy);
  const byId = (id: string) => a.points.find(x => x.p.id === id);

  const objects = useMemo((): IkObject[] => a.points.filter(x => x.placed).map(x => {
    const bad = a.findings.find(f => f.item === x.p.id && f.severity !== 'info');
    return {
      id: x.p.id, urn: urn(x.p.id), label: `${kindName(x.p)} ${x.p.id}`, group: GROUP[x.p.kind], at: x.pos, wall: !!x.wall,
      ...(bad ? { tone: bad.severity === 'error' ? 'err' as const : 'warn' as const } : {}),
      glyph: (_at: Pt, px: (n: number) => number) => <Shapes shapes={symbolFor(x)} px={px} />,
      value: x.wall ? `h ${fmt(x.height)}` : x.room?.id, caps: POINT_CAPS,
    };
  }), [a]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (id: string, to: Pt) => {
    const x = byId(id);
    if (x?.p.kind === 'switch') {
      const target = a.points.find(p => (p.p.kind === 'light' || p.p.kind === 'wall_light') && dist(p.pos, to) < 250);
      if (target) { run('lighting.connectSwitch', { switch: id, light: target.p.id }, 'Switching'); return ok(`${ops.nameOf(x)} ${x.p.controls?.includes(target.p.id) ? 'no longer switches' : 'now switches'} ${target.p.id}.`); }
    }
    return ops.move(id, to);
  };
  const resolve = (rid: string) => {
    const q = a.requests.find(r => r.r.urn === rid); if (!q) return fail('That request is gone.');
    const kind: PointKind = q.r.kind === 'data' ? 'data' : 'socket';
    run('lighting.resolveRequest', { kind, room: q.room?.id ?? lastSeg(q.r.room), ...(q.host ? { host: q.host } : { at: q.r.position }), height: q.r.height_mm, resolves: q.r.urn, ...(q.r.label ? { label: q.r.label.split('–').pop()!.trim() } : {}) }, 'Place an outlet for a request');
    return ok(`${label(kind)} placed for “${q.r.label ?? q.r.kind}”.`);
  };

  const adapter: IkAdapter = {
    def: {
      key: 'lighting', tab: 'Electrics', noun: 'point',
      shortcuts: [{ chip: 'lights', label: 'Light', icon: IK_ICON.light }, { chip: 'sockets', label: 'Socket', icon: IK_ICON.socket }, { chip: 'switches', label: 'Switch', icon: IK_ICON.switch }],
      extra: [{ id: 'lighting.circuit', label: 'Circuit', icon: IK_ICON.circuit, keywords: ['sockets circuit', 'breaker'], run: () => { run('lighting.addCircuit', { name: 'Sockets', kind: 'sockets', breaker_A: 16 }, 'Add a socket circuit'); frame?.report?.('Socket circuit added (16 A).', { undo: true }); }, ...(readOnly ? { disabled: { reason: 'This is a past version – it cannot be changed.' } } : {}) }],
    },
    ctx: a.ctx, ...(room ? { room } : {}),
    rooms: [{ value: '*', label: 'All rooms' }, ...a.ctx.rooms.map(r => ({ value: r.id, label: roomLabel(r) }))], setRoom: setRoomId,
    objects,
    background: placements.filter(p => p.footprint).map(p => ({ id: p.urn, footprint: p.footprint! })),
    catalog: { chips: CHIPS, entries: [...POINT_KINDS.map(k => ({ id: k, title: label(k), subtitle: WALL_KINDS.includes(k) ? `on a wall, h ${DEFAULT_HEIGHT[k]} mm` : 'on the ceiling', chip: CHIP[k] })), ...FIXTURES.map(f => ({ id: f, title: FIXTURE_LABEL[f].en, subtitle: FIXTURE_SUB[f], chip: 'lights' }))] },
    canPlace: a.ctx.rooms.length ? true : 'There is no room yet – connect a floor plan or a building model.',
    ...(a.ctx.rooms.length ? {} : { notice: <StateView kind="empty" text="No rooms yet. You can still draw up the electrical scheme – board, circuits and points – in Properties. Connect a floor plan (or a building model) later to place the points in rooms." /> }),
    requests: openReq.map(q => ({ id: q.r.urn, at: q.wall && q.host ? [q.wall.a[0] + q.wall.dir[0] * q.host.u + q.wall.n[0] * 150, q.wall.a[1] + q.wall.dir[1] * q.host.u + q.wall.n[1] * 150] : q.r.position, label: `${q.r.label ?? q.r.kind} · h ${fmt(q.r.height_mm)}` })),
    resolve,
    place: (k, at) => {
      if (!(FIXTURES as readonly string[]).includes(k)) return ops.place(k, at);
      const r = roomAt(a.ctx, at); if (!r) return fail('Click inside a room – lights stay inside the room outline.');
      const f = k as Fixture, id = nextId(part.points.map(p => p.id), PREFIX.light);
      run('lighting.addPoint', { id, kind: 'light', room: r.id, at: [Math.round(at[0]), Math.round(at[1])], ...fixtureDefaults(f) }, `Place ${FIXTURE_LABEL[f].en}`);
      return ok(`${FIXTURE_LABEL[f].en} ${id} placed in ${r.id}.`, id);
    },
    move, nudge: ops.nudge,
    rotate: () => fail(POINT_CAPS.rotate as string), mirror: () => fail(POINT_CAPS.mirror as string),
    replace: (id, k) => {
      const x = byId(id); if (!x) return fail('That point is gone.');
      if (!(FIXTURES as readonly string[]).includes(k)) return ops.replace(id, k);
      // a fixture is a ceiling light: remove + add as ONE undo step, at the same place (wall points move into the room)
      const f = k as Fixture, at: Pt = x.wall ? [x.pos[0] + x.wall.n[0] * 300, x.pos[1] + x.wall.n[1] * 300] : x.pos, room = x.room;
      if (!room) return fail('That point is not in a room.');
      const g = `replace:${id}:${Date.now()}`, nid = nextId(part.points.filter(p => p.id !== id).map(p => p.id), PREFIX.light);
      grouped('lighting.removePoint', { id }, g, `Replace ${kindName(x.p)} ${id}`);
      grouped('lighting.addPoint', { id: nid, kind: 'light', room: room.id, at: [Math.round(at[0]), Math.round(at[1])], ...fixtureDefaults(f), ...(x.p.circuit ? { circuit: x.p.circuit } : {}) }, g, `Replace ${kindName(x.p)} ${id}`);
      return ok(`${kindName(x.p)} ${id} replaced by ${FIXTURE_LABEL[f].en}.`, nid);
    }, replaceChip: id => { const x = byId(id); return x ? CHIP[x.p.kind] : undefined; },
    remove: ops.remove,
    duplicate: id => {
      const x = byId(id); if (!x) return fail('That point is gone.');
      if (!(x.p.kind === 'light' && x.p.fixture) || !x.room) return ops.duplicate(id);
      // keep the fixture; a track / strip copy sits beside the original (across its direction)
      const a0 = (((x.p.dir ?? 0) + 90) * Math.PI) / 180, at: Pt = isLinear(x.p) ? [x.pos[0] + Math.cos(a0) * 300, x.pos[1] + Math.sin(a0) * 300] : [x.pos[0] + 300, x.pos[1]];
      if (!roomAt(a.ctx, at)) return fail('No room beside it for a copy – move it first.');
      const { id: _i, host: _h, at: _a, resolves: _r, controls: _c, ...rest } = x.p, nid = nextId(part.points.map(p => p.id), PREFIX.light);
      run('lighting.addPoint', { ...rest, id: nid, room: x.room.id, at: [Math.round(at[0]), Math.round(at[1])] }, `Duplicate ${kindName(x.p)} ${id}`);
      return ok(`${kindName(x.p)} ${id} duplicated as ${nid}.`, nid);
    },
    props: (o, ctx) => (o && byId(o.id) ? <PointProps x={byId(o.id)!} a={a} part={part} readOnly={ctx.readOnly} mode={ctx.mode} run={run} /> : <PartProps a={a} part={part} readOnly={ctx.readOnly} run={run} openReq={openReq.length} />),
    partSubtitle: 'Lights, sockets, switches and circuits',
    facts: [{ id: 'points', text: `${part.points.length} points` }, ...a.circuits.map(c => ({ id: 'c' + c.c.id, text: `${c.c.id} ${fmt(c.watts)} W`, pro: true }))],
    summary: `Electrical plan: ${part.points.length} points, ${a.circuits.length} circuits, ${openReq.length} open requests.`,
    overlay: px => <g aria-hidden="true">
      {a.points.filter(x => x.placed && x.p.kind === 'switch').flatMap(s => (s.p.controls ?? []).map(id => {
        const l = a.points.find(p => p.p.id === id); if (!l) return null;
        const m: Pt = [(s.pos[0] + l.pos[0]) / 2 + (l.pos[1] - s.pos[1]) * 0.15, (s.pos[1] + l.pos[1]) / 2 - (l.pos[0] - s.pos[0]) * 0.15];
        return <path key={s.p.id + id} d={`M${s.pos[0]},${s.pos[1]} Q${m[0]},${m[1]} ${l.pos[0]},${l.pos[1]}`} fill="none" stroke="#6D28D9" strokeDasharray={`${px(5)} ${px(3)}`} strokeWidth={px(1.2)} />;
      }))}
    </g>,
    idleHint: 'Pick a light, socket or switch in the Catalog, then a place on the drawing. Drop a switch onto a light to link them.',
  };
  return <InteriorsEditor props={props} adapter={adapter} />;
}

function PointProps({ x, a, part, readOnly, mode, run }: { x: RPoint; a: ReturnType<typeof analyze>; part: LightingPart; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, l?: string): void }) {
  const p = x.p, id = p.id;
  const lights = a.points.filter(y => (y.p.kind === 'light' || y.p.kind === 'wall_light') && y.room?.id === x.room?.id);
  return <>
    <PropsSection tier="main">
      {p.host && x.wall && <FocusMark><NumberField label={`From corner ${x.corner} (wall ${x.wall.id})`} value={p.host.u} min={0} max={x.wall.length} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, u: v }, 'From corner')} /></FocusMark>}
      {p.fixture === 'pendant' ? <NumberField label="Cord length below the ceiling" value={p.drop ?? FIXTURE_DEFAULT.drop} min={0} max={x.room?.clearHeight} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, drop: v, height: null }, 'Cord length')} />
        : !isLinear(p) && <NumberField label="Height above the floor" value={x.height} min={0} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, height: v }, 'Height')} />}
      {isLinear(p) && <>
        <NumberField label="Length" value={p.length ?? FIXTURE_DEFAULT.length} min={100} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, length: v }, 'Length')} />
        <Select label="Direction" value={String(((Math.round(p.dir ?? 0) % 180) + 180) % 180)} disabled={readOnly} options={[{ value: '0', label: 'Across the plan (→)' }, { value: '90', label: 'Up and down the plan (↓)' }, { value: '45', label: 'Diagonal (↘)' }, { value: '135', label: 'Diagonal (↙)' }].concat([0, 45, 90, 135].includes(((Math.round(p.dir ?? 0) % 180) + 180) % 180) ? [] : [{ value: String(((Math.round(p.dir ?? 0) % 180) + 180) % 180), label: `${Math.round(p.dir ?? 0)}°` }])} onChange={v => run('lighting.setPoint', { id, dir: Number(v) }, 'Direction')} />
        {p.fixture === 'track' ? <NumberField label="Spots" kind="number" value={p.spots ?? FIXTURE_DEFAULT.spots} min={0} max={60} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, spots: Math.max(0, Math.min(60, Math.round(v))) }, 'Spots')} />
          : <NumberField label="Power per metre" kind="number" unit="W/m" value={p.wPerM ?? FIXTURE_DEFAULT.wPerM} min={0} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, wPerM: v }, 'Power per metre')} />}
      </>}
      {p.kind !== 'switch' && p.kind !== 'data' && !isLinear(p) && <NumberField label="Power" kind="number" unit="W" value={p.watts ?? 0} min={0} disabled={readOnly} onCommit={v => run('lighting.setPoint', { id, watts: v }, 'Power')} />}
      {(p.kind === 'socket' || p.kind === 'switch') && <Select label="Gangs" value={String(p.count ?? 1)} disabled={readOnly} options={[1, 2, 3, 4].map(k => ({ value: String(k), label: String(k) }))} onChange={v => run('lighting.setPoint', { id, count: Number(v) }, 'Gangs')} />}
      <Select label="Circuit" value={p.circuit ?? ''} disabled={readOnly} placeholder="None" options={part.circuits.map(c => ({ value: c.id, label: `${c.id} ${c.name}` }))} onChange={v => run('lighting.assignCircuit', { points: [id], circuit: v || null }, 'Circuit')} />
    </PropsSection>
    <PropsSection tier="more" kind="lighting-point" marked={!!p.ip || !!p.controls?.length}>
      <Select label="Protection (IP)" value={p.ip ?? ''} disabled={readOnly} placeholder="None" options={['IP20', 'IP44', 'IP65', 'IP67'].map(k => ({ value: k, label: k }))} onChange={v => run('lighting.setPoint', { id, ip: v || null }, 'Protection')} />
      {p.kind === 'switch' && <fieldset className="ik-pane"><legend>Switches these lights</legend>
        {lights.map(l => <Checkbox key={l.p.id} label={`${kindName(l.p)} ${l.p.id}`} disabled={readOnly} checked={p.controls?.includes(l.p.id) ?? false} onChange={on => run('lighting.connectSwitch', { switch: id, light: l.p.id, on }, 'Switching')} />)}
        {!lights.length && <p className="ik-muted">No lights in this room yet.</p>}
      </fieldset>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <p className="ik-muted">{fmt(x.pos[0])}, {fmt(x.pos[1])} mm{p.resolves ? ` · fulfils request ${lastSeg(p.resolves)}` : ''}</p>
    </PropsSection>
  </>;
}

function PartProps({ a, part, readOnly, run, openReq }: { a: ReturnType<typeof analyze>; part: LightingPart; readOnly: boolean; run(type: string, p: unknown, l?: string): void; openReq: number }) {
  return <>
    <StateView kind="nothing-selected" compact />
    <SchemePanel a={a} part={part} readOnly={readOnly} run={run} />
    <PropsSection tier="main" title="Circuits">
      <ul>{a.circuits.map(c => <li key={c.c.id}><span>{c.c.id} {c.c.name}</span><span>{fmt(c.watts)} / {fmt(c.capacity)} W</span></li>)}</ul>
      {!a.circuits.length && <p className="ik-muted">Circuit L1 is created with the first light or switch.</p>}
      <Button size="sm" disabled={readOnly} onClick={() => run('lighting.addCircuit', { name: 'Sockets', kind: 'sockets', breaker_A: 16 }, 'Add a socket circuit')}>Add a socket circuit</Button>
    </PropsSection>
    <PropsSection tier="more" kind="lighting-part" title="Light level and requests">
      <ul>{a.lux.map(l => <li key={l.room.id}><span>{roomLabel(l.room)}</span><span>about {fmt(l.lux)} lx (aim {l.target})</span></li>)}</ul>
      <p className="ik-muted">{openReq} open requests from furniture – select them in the List to place an outlet.</p>
    </PropsSection>
  </>;
}

/** The electrical scheme (logical item, 2026-12-12): board, circuits and their points, with no walls needed. A point
 *  added here has no room; "Place in" puts it in a room later (lighting.movePoint), then it is drawn on the plan. */
export function SchemePanel({ a, part, readOnly, run }: { a: ReturnType<typeof analyze>; part: LightingPart; readOnly: boolean; run(type: string, p: unknown, l?: string): void }) {
  const [kind, setKind] = useState<PointKind>('socket');
  const [circuit, setCircuit] = useState('');
  const scheme = a.points.filter(x => !x.p.room);
  const centre = (id: string): Pt => { const r = a.ctx.rooms.find(x => x.id === id)!; const n = r.polygon.length || 1; return [Math.round(r.polygon.reduce((s, p) => s + p[0], 0) / n), Math.round(r.polygon.reduce((s, p) => s + p[1], 0) / n)]; };
  const loose = part.points.filter(p => !p.circuit);
  const row = (x: RPoint) => <li key={x.p.id} data-scheme-point={x.p.id}>
    <span>{kindName(x.p)} {x.p.id}{x.p.label ? ` · ${x.p.label}` : ''}{x.p.room ? ` · ${x.p.room}` : ' · on the scheme only'}</span>
    {!x.p.room && a.ctx.rooms.length > 0 && <Select label={`Place ${x.p.id} in`} hideLabel value="" placeholder="Place in…" disabled={readOnly}
      options={a.ctx.rooms.map(r => ({ value: r.id, label: roomLabel(r) }))} onChange={v => v && run('lighting.movePoint', { id: x.p.id, room: v, at: centre(v) }, `Place ${x.p.id}`)} />}
  </li>;
  return <PropsSection tier="main" title="Electrical scheme">
    <Input label="Board" defaultValue={part.board?.name ?? ''} placeholder="Main board" disabled={readOnly} key={'b' + (part.board?.name ?? '')}
      onBlur={e => { const v = e.currentTarget.value.trim(); if (v && v !== part.board?.name) run('lighting.setBoard', { name: v }, 'Board'); }} />
    <NumberField label="Main breaker" kind="number" unit="A" value={part.board?.main_A ?? null} min={1} disabled={readOnly} onCommit={v => run('lighting.setBoard', { main_A: v > 0 ? v : null }, 'Main breaker')} />
    {a.circuits.map(c => <fieldset key={c.c.id} className="ik-pane" data-scheme-circuit={c.c.id}><legend>{c.c.id} {c.c.name}{c.c.breaker_A ? ` · ${c.c.breaker_A} A` : ''}</legend>
      <ul>{c.points.map(row)}</ul>{!c.points.length && <p className="ik-muted">No points on this circuit yet.</p>}
    </fieldset>)}
    {loose.length > 0 && <fieldset className="ik-pane"><legend>Not on a circuit</legend><ul>{a.points.filter(x => !x.p.circuit).map(row)}</ul></fieldset>}
    <fieldset className="ik-pane"><legend>Add a point to the scheme</legend>
      <Select label="Kind" value={kind} disabled={readOnly} options={POINT_KINDS.map(k => ({ value: k, label: label(k) }))} onChange={v => setKind(v as PointKind)} />
      <Select label="On circuit" value={circuit} disabled={readOnly} placeholder="Pick automatically" options={part.circuits.map(c => ({ value: c.id, label: `${c.id} ${c.name}` }))} onChange={setCircuit} />
      <Button size="sm" disabled={readOnly} onClick={() => run('lighting.addSchemePoint', { kind, ...(circuit ? { circuit } : {}) }, `Add ${label(kind)} to the scheme`)}>Add to the scheme</Button>
    </fieldset>
    {scheme.length > 0 && <p className="ik-muted">{scheme.length} point{scheme.length === 1 ? '' : 's'} on the scheme only – place them in a room when the plan is ready.</p>}
  </PropsSection>;
}
