// Plumbing editor (E23-F01, ux-v2 S6a) on the shared interiors editor (sdk/ui/interiors): water points, drains and
// risers on the one canvas / Catalog / List / Properties of the interiors kit (wall kinds snap to the nearest
// finished face, offset from a named corner, height above the finished floor), furniture requests as "?" placed in
// one step, and the plumber's sheet as a second view (view bar Plan | Plumber's sheet).
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import { useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { Button, Input, NumberField, PropsSection, StateView } from '../../sdk/ui/kit';
import { Drawing2DView, FocusMark, IK_ICON, type IkAdapter, type IkObject, InteriorsEditor, POINT_CAPS, fail, ok, pointOps, roomLabel } from '../../sdk/ui/interiors';
import { type Analysis, COLORS, type RPoint, analyze } from './compute';
import { type Pt, lastSeg, onWall } from './kit';
import { DEFAULTS, KIND_LABEL, PART, POINT_KINDS, type PlacementLoose, type PlumbingPart, type PointKind, newPointId } from './model';

const WALL_KINDS: PointKind[] = ['cold', 'hot', 'drain', 'wc'];
const CHIP: Record<PointKind, string> = { cold: 'water', hot: 'water', drain: 'drains', wc: 'drains', shower: 'drains', riser: 'risers' };
const CHIPS = [{ value: 'water', label: 'Water points' }, { value: 'drains', label: 'Drains' }, { value: 'risers', label: 'Risers' }];
const GROUP: Record<PointKind, string> = { cold: 'Water points', hot: 'Water points', drain: 'Drains', wc: 'Drains', shower: 'Drains', riser: 'Risers' };
const fmt = (v: number) => String(Math.round(v));
const label = (k: string) => KIND_LABEL[k as PointKind]?.en ?? k;

function Sym({ kind, at, px }: { kind: PointKind; at: Pt; px(n: number): number }) {
  const c = COLORS[kind], w = px(1.5), s = px(7);
  if (kind === 'riser') return <g><circle cx={at[0]} cy={at[1]} r={s * 1.4} stroke={c} strokeWidth={w} fill="#fff" /><circle cx={at[0]} cy={at[1]} r={s * 0.7} stroke={c} strokeWidth={w} fill="none" /></g>;
  if (kind === 'wc' || kind === 'shower') return <g><rect x={at[0] - s} y={at[1] - s} width={2 * s} height={2 * s} stroke={c} strokeWidth={w} fill="#fff" /><line x1={at[0] - s} y1={at[1] - s} x2={at[0] + s} y2={at[1] + s} stroke={c} strokeWidth={w} /></g>;
  return <circle cx={at[0]} cy={at[1]} r={s} stroke={c} strokeWidth={w} fill={kind === 'drain' ? c : '#fff'} />;
}

export default function PlumbingEditor(props: EditorProps) {
  const { component, inputs, outputs, dispatch } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<PlumbingPart>(component.parts, PART);
  const a = useMemo(() => analyze(part, inputs), [part, inputs]);
  const [roomId, setRoomId] = useState('*');
  const [view, setView] = useState('plan');
  const room = a.ctx.rooms.find(r => r.id === roomId);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const run = (type: string, payload: unknown, lbl?: string) => { if (!readOnly) dispatch(type, payload as Json, lbl ? { label: lbl } : undefined); };
  const grouped = (type: string, payload: unknown, group: string, lbl: string) => { if (readOnly) return; if (frame) frame.dispatchGrouped(type, payload as Json, group, { label: lbl }); else dispatch(type, payload as Json); };
  const ops = pointOps({ ns: 'plumbing', ctx: a.ctx, points: a.points, wallKinds: WALL_KINDS, kindLabel: label, nextId: k => newPointId(part.points, k as PointKind), run, grouped });
  const placements = (inputs.placements ?? []).flatMap(x => ((x.payload as { placements?: PlacementLoose[] })?.placements ?? []));
  const openReq = a.requests.filter(q => !q.resolvedBy);
  const byId = (id: string) => a.points.find(x => x.p.id === id);

  const objects = useMemo((): IkObject[] => a.points.filter(x => x.placed).map(x => {
    const bad = a.findings.find(f => f.item === x.p.id && f.severity !== 'info');
    return {
      id: x.p.id, urn: urn(x.p.id), label: `${label(x.p.kind)} ${x.p.id}`, group: GROUP[x.p.kind], at: x.pos, wall: !!x.wall,
      ...(bad ? { tone: bad.severity === 'error' ? 'err' as const : 'warn' as const } : {}),
      glyph: (at: Pt, px: (n: number) => number) => <Sym kind={x.p.kind} at={at} px={px} />,
      value: `h ${fmt(x.height)}`, caps: POINT_CAPS,
    };
  }), [a]); // eslint-disable-line react-hooks/exhaustive-deps
  const resolve = (rid: string) => {
    const q = a.requests.find(r => r.r.urn === rid); if (!q) return fail('That request is gone.');
    run('plumbing.resolveRequest', { id: newPointId(part.points, q.kind), kind: q.kind, room: q.room?.id ?? lastSeg(q.r.room), ...(q.host ? { host: q.host } : { at: q.r.position }), height: q.r.height_mm, resolves: q.r.urn, ...(q.r.label ? { label: q.r.label.split('–').pop()!.trim() } : {}) }, 'Place a point for a request');
    return ok(`${label(q.kind)} placed for “${q.r.label ?? q.r.kind}”.`);
  };

  const adapter: IkAdapter = {
    def: {
      key: 'plumbing', tab: 'Plumbing', noun: 'point',
      shortcuts: [{ chip: 'water', label: 'Water point', icon: IK_ICON.water, keywords: ['cold', 'hot'] }, { chip: 'drains', label: 'Drain', icon: IK_ICON.drain, keywords: ['WC', 'shower'] }, { chip: 'risers', label: 'Riser', icon: IK_ICON.riser }],
      checkExtra: [{ id: 'plumbing.sheet', label: "Plumber's sheet", icon: IK_ICON.sheet, active: view === 'sheet', run: () => setView(view === 'sheet' ? 'plan' : 'sheet'), keywords: ['drawing', 'elevations', 'heights'] }],
    },
    ctx: a.ctx, ...(room ? { room } : {}),
    rooms: [{ value: '*', label: 'All rooms' }, ...a.ctx.rooms.map(r => ({ value: r.id, label: roomLabel(r) }))], setRoom: setRoomId,
    objects,
    background: placements.filter(p => p.footprint).map(p => ({ id: p.urn, footprint: p.footprint! })),
    catalog: { chips: CHIPS, entries: POINT_KINDS.map(k => ({ id: k, title: label(k), subtitle: WALL_KINDS.includes(k) ? `on a wall, h ${DEFAULTS[k].h} mm, DN ${DEFAULTS[k].dn}` : `in the floor, DN ${DEFAULTS[k].dn}`, chip: CHIP[k] })) },
    canPlace: a.ctx.rooms.length ? true : 'There is no room yet – connect a floor plan or a building model.',
    ...(a.ctx.rooms.length ? {} : { notice: <StateView kind="empty" text="No rooms yet. Connect a floor plan (or a building model) to this part – then place water points, drains and risers." /> }),
    requests: openReq.map(q => ({ id: q.r.urn, at: q.wall && q.host ? onWall(q.wall, q.host.u, 150) : q.r.position, label: `${q.r.label ?? q.r.kind} · h ${fmt(q.r.height_mm)}` })),
    resolve,
    place: ops.place, move: ops.move, nudge: ops.nudge,
    rotate: () => fail(POINT_CAPS.rotate as string), mirror: () => fail(POINT_CAPS.mirror as string),
    replace: ops.replace, replaceChip: id => { const x = byId(id); return x ? CHIP[x.p.kind] : undefined; },
    remove: ops.remove, duplicate: ops.duplicate,
    props: (o, ctx) => (o && byId(o.id) ? <PointProps x={byId(o.id)!} readOnly={ctx.readOnly} mode={ctx.mode} run={run} /> : <PartProps a={a} openReq={openReq.length} onSheet={() => setView('sheet')} />),
    partSubtitle: 'Water points, drains and risers',
    views: [{ value: 'plan', label: 'Plan' }, { value: 'sheet', label: "Plumber's sheet" }], view, setView,
    renderView: () => <Sheet a={a} d={outputs.sheet} />,
    facts: [{ id: 'points', text: `${part.points.length} points` }, { id: 'req', text: `${openReq.length} open requests` }],
    summary: `Plumbing plan: ${part.points.length} points, ${openReq.length} open requests.`,
    idleHint: 'Pick a water point, drain or riser in the Catalog, then a place on the drawing. Wall points snap to the finished wall face.',
  };
  return <InteriorsEditor props={props} adapter={adapter} />;
}

function Sheet({ a, d }: { a: Analysis; d: unknown }) {
  return <section data-testid="wk-sheet">
    <h2>Plumber&apos;s sheet</h2>
    <Drawing2DView d={d as never} label="Plumber's sheet" />
    <table className="ik-table"><thead><tr><th>Point</th><th>Kind</th><th>Wall</th><th className="r">From corner</th><th className="r">Height</th><th className="r">DN</th></tr></thead>
      <tbody>{a.points.map(x => <tr key={x.p.id}><td>{x.p.id}</td><td>{label(x.p.kind)}{x.p.label ? ` – ${x.p.label}` : ''}</td><td>{x.wall ? `${x.room?.id}.${x.wall.id}` : x.room?.id ?? x.p.room}</td><td className="r">{x.p.host ? `${fmt(x.p.host.u)} from ${x.corner}` : '—'}</td><td className="r">{fmt(x.height)}</td><td className="r">{x.p.dn ?? ''}</td></tr>)}</tbody></table>
  </section>;
}

function PointProps({ x, readOnly, mode, run }: { x: RPoint; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, l?: string): void }) {
  const p = x.p, id = p.id;
  return <>
    <PropsSection tier="main">
      {p.host && x.wall && <FocusMark><NumberField label={`From corner ${x.corner} (wall ${x.wall.id}, finished face)`} value={p.host.u} min={0} max={x.wall.length} disabled={readOnly} onCommit={v => run('plumbing.setPoint', { id, u: v }, 'From corner')} /></FocusMark>}
      <NumberField label="Axis height above the finished floor" value={x.height} min={0} disabled={readOnly} onCommit={v => run('plumbing.setPoint', { id, height: v }, 'Height')} />
      <NumberField label="Diameter (DN)" kind="number" value={p.dn ?? DEFAULTS[p.kind].dn} min={1} disabled={readOnly} onCommit={v => run('plumbing.setPoint', { id, dn: Math.max(1, Math.round(v)) }, 'Diameter')} />
    </PropsSection>
    <PropsSection tier="more" kind="plumbing-point" marked={!!p.label}>
      <Input key={id + (p.label ?? '')} label="Label" defaultValue={p.label ?? ''} disabled={readOnly} onBlur={e => { const v = e.target.value.trim(); if ((v || null) !== (p.label ?? null)) run('plumbing.setPoint', { id, label: v || null }, 'Label'); }} />
      {p.host && x.wall && <Button size="sm" disabled={readOnly} onClick={() => run('plumbing.setPoint', { id, from: p.host!.from === 'end' ? 'start' : 'end', u: Math.max(0, Math.round(x.wall!.length - p.host!.u)) }, 'Dimension from the other corner')}>Dimension from {p.host.from === 'end' ? x.wall.corners[0] : x.wall.corners[1]}</Button>}
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <p className="ik-muted">{fmt(x.pos[0])}, {fmt(x.pos[1])} mm{p.resolves ? ` · fulfils request ${lastSeg(p.resolves)}` : ''}</p>
    </PropsSection>
  </>;
}

function PartProps({ a, openReq, onSheet }: { a: Analysis; openReq: number; onSheet(): void }) {
  return <>
    <StateView kind="nothing-selected" compact />
    <PropsSection tier="main" title="This part">
      <ul><li><span>Points</span><span>{a.points.length}</span></li><li><span>Open requests</span><span>{openReq}</span></li></ul>
      <Button size="sm" onClick={onSheet}>Show the plumber&apos;s sheet</Button>
    </PropsSection>
  </>;
}
