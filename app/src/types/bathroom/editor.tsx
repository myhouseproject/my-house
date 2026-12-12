// Bathroom editor (E21-F01-S02, ux-v2 S6a) on the shared interiors editor (sdk/ui/interiors). A façade – it owns no
// data: fixtures, water points, electrical points and tiles of ONE room are placed from one Catalog and edited on one
// canvas, and every edit is dispatchTo()'d to the member part that owns it (same bus, same undo stack). Nudges are
// sent as one move after the person stops (another part's commands cannot be grouped by the frame). When the set
// has no fixtures part yet, the canvas offers the "Bathroom fit-out" set (E21-F01-S01) through the host's transact.
import { useMemo } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { LAYER_OF, frameOf, readPart } from '../../sdk';
import { Button, NumberField, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { ALL_CAPS, FocusMark, IK_ICON, type IkAdapter, type IkCaps, type IkObject, InteriorsEditor, POINT_CAPS, fail, ok, roomLabel } from '../../sdk/ui/interiors';
import { bathroomFindings, view, zoneOf } from './compute';
import { type Pt, add, lastSeg, mul, nearestWall, normDeg, onWall, pointInPolygon, rot, wallOf, wallRot } from './kit';
import { roomsByPurpose } from './rooms';
import { type BathroomPart, MEMBER_ROLES, MEMBER_TYPE, type MemberRole, PART, type PlacementLoose } from './model';
import { CMD, FIXTURES, finishProduct } from './facade';
import { planBathroomFitOut } from './template';
import { type MemberCommand, movePlacement, nudgePlacement, nudgePoint } from './edits';

const PLUMB: { kind: string; en: string; wall: boolean; contract: string }[] = [{ kind: 'cold', en: 'Cold water', wall: true, contract: 'water_cold' }, { kind: 'hot', en: 'Hot water', wall: true, contract: 'water_hot' }, { kind: 'drain', en: 'Drain', wall: true, contract: 'waste' }, { kind: 'wc', en: 'WC drain', wall: true, contract: 'waste' }, { kind: 'shower', en: 'Shower drain', wall: false, contract: 'waste' }];
const ELEC: { kind: string; en: string; wall: boolean; contract: string }[] = [{ kind: 'light', en: 'Ceiling light', wall: false, contract: 'light' }, { kind: 'wall_light', en: 'Wall light', wall: true, contract: 'light' }, { kind: 'socket', en: 'Socket', wall: true, contract: 'socket' }, { kind: 'switch', en: 'Switch', wall: true, contract: 'switch' }];
const KIND_COLOR: Record<string, string> = { water_cold: '#1D4ED8', water_hot: '#B91C1C', waste: '#4B5563', socket: '#6D28D9', switch: '#6D28D9', light: '#B45309', data: '#6D28D9', other: '#6D28D9' };
const ROLE_LABEL: Record<MemberRole, string> = { furnishing: 'Fixtures', plumbing: 'Plumbing', lighting: 'Electrics', cladding: 'Tiles', room: 'Room sheet' };
const CHIPS = [{ value: 'fixtures', label: 'Fixtures' }, { value: 'plumbing', label: 'Plumbing' }, { value: 'lighting', label: 'Lighting points' }, { value: 'tiles', label: 'Tiles' }];
const FINISH_CATS = new Set(['tile', 'stone', 'board', 'panel', 'paint', 'plaster', 'wallpaper', 'carpet', 'ceiling', 'trim']);
const fmt = (v: number) => String(Math.round(v));
const POINT_KIND_LABEL: Record<string, string> = { water_cold: 'Cold water', water_hot: 'Hot water', waste: 'Drain', socket: 'Socket', switch: 'Switch', light: 'Light', data: 'Data outlet', other: 'Point' };

type Transact = NonNullable<EditorProps['transact']>;
interface CatProduct { urn: string; name: string; category?: string; nominal?: string }

/** Same as plumbing TAG_PREFIX (types never import each other). */
const PLUMB_PREFIX: Record<string, string> = { cold: 'CW', hot: 'HW', drain: 'W', wc: 'WC', shower: 'SD', riser: 'R' };

export default function BathroomEditor(props: EditorProps) {
  const { component, inputs, dispatch, dispatchTo, project } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<BathroomPart>(component.parts, PART);
  const v = useMemo(() => view(part, inputs), [part, inputs]);
  const room = v.room;
  const transact = props.transact as Transact | undefined;

  // ---- members: explicit ids in the part, else the sources of our connectors by type ----
  const members = useMemo(() => {
    const m: Partial<Record<MemberRole, string>> = {};
    for (const c of component.component.connectors) {
      const src = typeof c.source.component === 'string' ? c.source.component : (c.source.component as { id: string }).id;
      const type = project.components[src]?.component.type.id;
      const role = MEMBER_ROLES.find(r => MEMBER_TYPE[r] === type); if (role && !m[role]) m[role] = src;
    }
    for (const r of MEMBER_ROLES) if (part.members[r]) m[r] = part.members[r];
    return m;
  }, [component.component.connectors, project.components, part.members]);
  const ws = project.workspace.id;
  const roleOfUrn = (urn: string): MemberRole | undefined => { const comp = urn.split('#')[0].split('/').pop(); return MEMBER_ROLES.find(r => members[r] === comp); };
  const send = (role: MemberRole, type: string, payload: unknown, label?: string): boolean => {
    const target = members[role];
    if (readOnly || !target || !dispatchTo) return false;
    dispatchTo(target, type, payload as Json, label ? { label } : undefined);
    return true;
  };
  const sendMany = (label: string, cmds: { role: MemberRole; type: string; payload: unknown }[]) => {
    if (readOnly) return;
    if (transact) transact(label, cmds.map(c => ({ type: c.type, target: `${ws}/${members[c.role]}`, payload: c.payload as Json })));
    else for (const c of cmds) send(c.role, c.type, c.payload, label);
  };
  const missing = (['furnishing', 'plumbing', 'lighting', 'cladding'] as MemberRole[]).filter(r => !members[r]);
  const needs = (role: MemberRole) => (members[role] ? true : `This bathroom has no ${ROLE_LABEL[role].toLowerCase()} part yet – create the bathroom set first.`);

  function firstOfType(type: string, port: string) {
    const id = Object.keys(project.components).find(k => project.components[k]?.component.type.id === type && !project.components[k]?.component.lifecycle.deleted);
    return id ? { component: id, port } : undefined;
  }
  const fitOut = () => {
    if (!transact || !room) return;
    const src = (port: string) => { const c = component.component.connectors.find(k => k.target.port === port); return c ? { component: typeof c.source.component === 'string' ? c.source.component : (c.source.component as { id: string }).id, port: c.source.port } : undefined; };
    const rooms = src('rooms'); if (!rooms) return;
    // a model that reads this bathroom's own floor plan (never another room's: every room plan has an R01)
    const level = src('level');
    const modelId = level && Object.keys(project.components).find(k => { const c = project.components[k]?.component; return c?.type.id === 'myhouse.model' && !c.lifecycle.deleted && c.connectors.some(x => x.source.component === level.component); });
    const surfaces = src('surfaces') ?? (modelId ? { component: modelId, port: 'surfaces' } : undefined);
    const surfacePayload = (surfaces && props.outputOf?.(surfaces.component, surfaces.port)) as { surfaces?: { urn: string; room: string }[] } | undefined;
    const surfaceUrns = surfacePayload?.surfaces?.filter(x => x.room === room.urn || (!!level && lastSeg(x.room) === room.id && x.room.includes(`/${level.component}`))).map(x => x.urn);
    const folder = component.component.folder;
    const plan = planBathroomFitOut(project, { room: room.id, roomUrn: room.urn, rooms, level, surfaces, ...(surfaceUrns?.length ? { surfaceUrns } : {}), products: firstOfType('myhouse.library', 'products'), locale: 'en', bathroom: component.component.id, ...(folder ? { folder } : {}) });
    // a failed change is shown by the host; never also claim the set was made (round 8 tester saw both)
    if (!transact(plan.label, plan.commands)) return;
    // one room = one item: what the set adds are layers of this bathroom (they fold under it in the sidebar)
    const own = `${component.component.name} · `;
    const made = plan.commands.filter(c => c.type === 'core.createComponent').map(c => String((c.payload as { name?: string }).name ?? '')).filter(n => n.startsWith(own)).map(n => n.slice(own.length).toLowerCase());
    frame?.report?.(`The bathroom is ready. Its layers: ${made.join(', ')} – switch them with Fixtures, Plumbing, Lighting points and Tiles.`, { undo: true });
  };
  const chooseRoom = (id: string) => { if (!readOnly) dispatch('bathroom.setScope', { room: id }, { label: `Bathroom: room ${id}` }); };

  // ---- tiles: products of the cladding's library (else the project's first library) ----
  const tiles = useMemo((): { products: CatProduct[]; library?: string; connected: boolean } => {
    if (!props.outputOf) return { products: [], connected: false };
    const cl = members.cladding ? project.components[members.cladding] : undefined;
    const k = cl?.component.connectors.find(c => c.target.port === 'products');
    const libId = k ? (typeof k.source.component === 'string' ? k.source.component : (k.source.component as { id: string }).id) : Object.keys(project.components).find(id => project.components[id]?.component.type.id === 'myhouse.library');
    if (!libId) return { products: [], connected: false };
    const payload = props.outputOf(libId, k?.source.port ?? 'products') as { products?: Record<string, unknown>[]; product?: Record<string, unknown> } | undefined;
    const list = payload?.products ?? (payload?.product ? [payload.product] : []);
    return { products: list.filter(p => !p.category || FINISH_CATS.has(String(p.category))).map(p => ({ urn: String(p.urn), name: String(p.name ?? p.urn), ...(p.category ? { category: String(p.category) } : {}), ...(p.nominal ? { nominal: String(p.nominal) } : {}) })), library: libId, connected: !!k };
  }, [project, members.cladding, props.outputOf]); // eslint-disable-line react-hooks/exhaustive-deps
  const assignTile = (surfaces: string[], productUrn: string) => {
    const cl = members.cladding; if (!cl || readOnly) return;
    const cmds = surfaces.map(surface => ({ type: CMD.cladding.assign, target: `${ws}/${cl}`, payload: { surface, product: productUrn } as Json }));
    if (!tiles.connected && tiles.library && transact) {
      const ids = new Set(project.components[cl]?.component.connectors.map(c => c.id) ?? []);
      let kid = 'c-products'; for (let i = 2; ids.has(kid); i++) kid = `c-products-${i}`;
      transact('Tiles: library product', [{ type: 'core.connect', target: `${ws}/${cl}`, payload: { connector: { id: kid, target: { port: 'products' }, source: { component: tiles.library, port: 'products' }, policy: 'pinned' } } }, ...cmds]);
    } else if (transact) transact('Tiles', cmds);
    else for (const c of cmds) send('cladding', c.type, c.payload, 'Tiles');
  };

  // ---- objects ----
  const pls = v.placements, pts = v.points;
  const findings = useMemo(() => bathroomFindings(v), [v]);
  const objects = useMemo((): IkObject[] => [
    ...pls.filter(p => p.footprint).map(p => {
      const bad = findings.some(f => f.urn === p.urn && f.severity === 'warning'), zone = zoneOf(p);
      return {
        id: p.urn, urn: p.urn, label: `${p.label ?? 'Fixture'} ${lastSeg(p.urn)}`, group: 'Fixtures', footprint: p.footprint, at: [p.transform.x_mm, p.transform.y_mm] as Pt,
        front: rot([0, 1], p.transform.rotDeg), wall: p.mount === 'wall', ...(bad ? { tone: 'warn' as const } : {}),
        ...(zone ? { zone, zoneBad: findings.some(f => f.urn === p.urn && f.code === 'clearance-door') } : {}), value: p.host ? `wall ${lastSeg(p.host.surface).split('.').pop()}` : undefined, caps: ALL_CAPS,
      };
    }),
    ...pts.map(p => ({
      id: p.urn, urn: p.urn, label: `${p.label ?? POINT_KIND_LABEL[p.kind] ?? p.kind} ${lastSeg(p.urn)}`, group: ['socket', 'switch', 'light', 'data'].includes(p.kind) ? 'Electrical points' : 'Water and drains', at: p.position, wall: !!p.surface,
      glyph: (at: Pt, px: (n: number) => number) => <circle cx={at[0]} cy={at[1]} r={px(7)} stroke={KIND_COLOR[p.kind] ?? '#111827'} strokeWidth={px(2)} fill={p.kind === 'waste' ? '#4B5563' : '#fff'} />,
      value: `h ${fmt(p.height_mm)}`, caps: POINT_CAPS as IkCaps,
    })),
  ], [pls, pts, findings]);
  // element ids of the drawing are member URNs: two parts may both have a "K1" (a drain and a wall light)
  const plOf = (urn: string) => pls.find(p => p.urn === urn);
  const ptOf = (urn: string) => pts.find(p => p.urn === urn);
  const eid = (urn: string) => lastSeg(urn);
  /** Send to the part that owns the element (its URN), only when it is a member of this set. */
  const sendUrn = (urn: string, type: string, payload: Record<string, unknown>, label: string): boolean => {
    const role = roleOfUrn(urn); return role ? send(role, type, payload, label) : false;
  };
  const sendCmd = (c: MemberCommand | null, label: string) => { if (!c) return false; const role = MEMBER_ROLES.find(r => members[r] === c.component); return role ? send(role, c.type, c.payload, label) : false; };
  const fixtureUrn = (id: string) => `${ws}/${members.furnishing}#${id}`;
  const nameOf = (id: string) => objects.find(o => o.id === id)?.label ?? id;
  const nextFixtureId = () => { let n = 0; for (const p of pls) { const m = lastSeg(p.urn).match(/^F(\d+)$/); if (m) n = Math.max(n, Number(m[1])); } return `F${n + 1}`; };

  /** Host on the wall nearest to the BACK of an item whose centre would be `c` (u clamped so the whole width stays on the wall). */
  const hostFor = (c: Pt, w: number, d: number, rotDeg?: number) => {
    if (!room) return undefined;
    const back = rotDeg === undefined ? c : add(c, mul(rot([0, 1], rotDeg), -d / 2));
    const nw = nearestWall(room, back)!, len = nw.wall.length;
    const u = len >= w ? Math.min(len - w / 2, Math.max(w / 2, nw.u)) : len / 2;
    return { wall: nw.wall.id, u: Math.round(u), from: 'start' as const, gap: 0, ...(nw.wall.host ? { onWall: nw.wall.host } : {}) };
  };

  const place = (entry: string, at: Pt) => {
    if (!room || !pointInPolygon(at, room.polygon)) return fail('Click inside the bathroom – everything stays inside the room outline.');
    const [kind, key] = [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1)];
    if (kind === 'fix') {
      const f = FIXTURES.find(x => x.key === key); if (!f) return fail('That fixture is not in the catalog.');
      if (!members.furnishing) return fail(needs('furnishing') as string);
      const id = nextFixtureId(), host = hostFor(at, f.w, f.d);
      send('furnishing', CMD.furnishing.place, { id, product: f.key, room: room.id, host }, `Place ${f.en}`);
      return ok(`${f.en} placed with its back to wall ${host!.wall}.`, fixtureUrn(id));
    }
    if (kind === 'tile') {
      if (!members.cladding) return fail(needs('cladding') as string);
      const pr = tiles.products.find(p => p.urn === key); if (!pr) return fail('That product is not in the library.');
      const nw = nearestWall(room, at)!, surface = Math.abs(nw.d) < 500 ? nw.wall.surface : `${room.id}.F`;
      assignTile([surface], pr.urn);
      return ok(`${pr.name} on ${surface.endsWith('.F') ? 'the floor' : `wall ${nw.wall.id}`}.`);
    }
    const spec = (kind === 'plumb' ? PLUMB : ELEC).find(k => k.kind === key); if (!spec) return fail('Unknown point.');
    const role: MemberRole = kind === 'plumb' ? 'plumbing' : 'lighting';
    if (!members[role]) return fail(needs(role) as string);
    const nw = nearestWall(room, at)!;
    send(role, role === 'plumbing' ? CMD.plumbing.add : CMD.lighting.add, { ...(role === 'plumbing' ? { id: plumbId(spec.kind) } : {}), kind: spec.kind, room: room.id, ...(spec.wall ? { host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start', ...(nw.wall.host ? { onWall: nw.wall.host } : {}) } } : { at: [Math.round(at[0]), Math.round(at[1])] }) }, `Place ${spec.en}`);
    return ok(`${spec.en} placed${spec.wall ? ` on wall ${nw.wall.id}` : ''}.`);
  };
  const move = (id: string, to: Pt) => {
    if (!room || !pointInPolygon(to, room.polygon)) return fail('Outside the bathroom – the element stays where it was.');
    const pl = plOf(id);
    if (pl) {
      const c = movePlacement(room, pl, to);
      if (!sendCmd(c, `Move ${nameOf(id)}`)) return fail('This fixture belongs to a part outside the set.');
      const host = c.payload.host as { wall: string } | undefined;
      return ok(host ? `${nameOf(id)} against wall ${host.wall}.` : `${nameOf(id)} moved.`);
    }
    const pt = ptOf(id); if (!pt) return fail('That element is gone.');
    const role = roleOfUrn(pt.urn); if (!role) return fail('This point belongs to a part outside the set.');
    const nw = nearestWall(room, to)!;
    send(role, role === 'plumbing' ? CMD.plumbing.move : CMD.lighting.move, pt.surface ? { id: eid(id), room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start', ...(nw.wall.host ? { onWall: nw.wall.host } : {}) } } : { id: eid(id), room: room.id, at: [Math.round(to[0]), Math.round(to[1])] }, `Move ${nameOf(id)}`);
    return ok(`${nameOf(id)} moved.`);
  };
  /** Summed arrow nudges (sent once after a pause): keeps wall, corner, gap, free position and rotation. */
  const nudgeBy = (id: string, d: Pt) => {
    if (!room) return fail('Choose the bathroom room first.');
    const pl = plOf(id), pt = ptOf(id);
    const c = pl ? nudgePlacement(room, pl, d) : pt ? nudgePoint(room, pt, d) : null;
    if (!pl && !pt) return fail('That element is gone.');
    if (!c) return fail(`${nameOf(id)} is already as far as it goes that way.`);
    return sendCmd(c, `Nudge ${nameOf(id)}`) ? ok() : fail('This element belongs to a part outside the set.');
  };
  const relRot = (p: PlacementLoose) => { const w = p.host && room ? wallOf(room, lastSeg(p.host.surface).split('.').pop()) : undefined; return normDeg(p.transform.rotDeg - (w ? wallRot(w) : 0)); };
  /** Id of a new plumbing point, passed with the command so a replay gives the same id (acceptance-5 review): the
   *  plumbing part's English prefix and the next number of that kind (same rule as plumbing newPointId). */
  const plumbId = (kind: string) => {
    const pts = v.points.filter(p => !p.request && members.plumbing && p.urn.includes(`/${members.plumbing}#`));
    const ids = new Set(pts.map(p => lastSeg(p.urn)));
    let n = 1 + Math.max(0, ...pts.filter(p => p.subtype === kind).map(p => Number(lastSeg(p.urn).match(/(\d+)$/)?.[1] ?? 0)));
    const pre = PLUMB_PREFIX[kind] ?? 'P';
    while (ids.has(`${pre}${n}`)) n++;
    return `${pre}${n}`;
  };
  const resolve = (rid: string) => {
    const r = v.openRequests.find(q => q.urn === rid); if (!r || !room) return fail('That request is gone.');
    const role: MemberRole = ['socket', 'data'].includes(r.kind) ? 'lighting' : 'plumbing';
    if (!members[role]) return fail(needs(role) as string);
    const kind = role === 'lighting' ? (r.kind === 'data' ? 'data' : 'socket') : r.kind === 'water_cold' ? 'cold' : r.kind === 'water_hot' ? 'hot' : /wc/i.test(r.label ?? '') ? 'wc' : 'drain';
    const w = wallOf(room, r.surface ? lastSeg(r.surface).split('.').pop() : undefined);
    send(role, role === 'lighting' ? CMD.lighting.resolve : CMD.plumbing.resolve, { ...(role === 'plumbing' ? { id: plumbId(kind) } : {}), kind, room: room.id, ...(w && r.u_mm !== undefined ? { host: { wall: w.id, u: r.u_mm, from: 'start', ...(w.host ? { onWall: w.host } : {}) } } : { at: r.position }), height: r.height_mm, resolves: r.urn }, 'Place a point for a request');
    return ok(`Placed for “${r.label ?? r.kind}”.`);
  };

  const shortcutsReady: true | string = room ? true : 'Choose the bathroom room first.';
  const noRoom = !room ? (() => {
    const choices = roomsByPurpose(v.ctx.rooms, 'bathroom');
    return choices.length
      ? <StateView kind="empty" title="Which room is the bathroom?" text="No room is named bathroom or WC. Choose the room:">
        <div className="ik-row" role="group" aria-label="Rooms">{choices.map(r => <Button key={r.id} size="sm" disabled={readOnly} data-testid={`ba-room-${r.id}`} onClick={() => chooseRoom(r.id)}>{roomLabel(r)}</Button>)}</div>
      </StateView>
      : <StateView kind="empty" text="No room yet. Connect a floor plan (or a building model) to this bathroom." />;
  })() : undefined;
  const noFixtures = room && !members.furnishing ? <StateView kind="empty" title="This bathroom has no fixtures part yet"
    text="Create the bathroom set: fixtures, plumbing, electrics and tiles of this room, connected in one step."
    primary={transact && !readOnly ? { label: 'Create the bathroom set', onClick: fitOut, testId: 'ba-fitout' } : undefined} /> : undefined;

  // usability round 7: tiles (with waste and packs) were in Tiles › Quantities and the fixtures in a separate list
  // with 0.00 – one order list reads both
  const orderList = () => {
    const me = component.component.id, ws = component.component.workspace;
    const srcs = (['furnishing', 'cladding'] as MemberRole[]).map(r => members[r]).filter((x): x is string => !!x);
    const live = Object.values(project.components).filter(c => !c.component.lifecycle.deleted);
    const mine = live.find(c => c.component.type.id === 'myhouse.schedule' && srcs.length > 0 && srcs.some(s => c.component.connectors.some(k => k.target.port === 'quantities' && k.source.component === s)));
    if (mine) { props.openComponent?.(mine.component.id); return; }
    if (readOnly || !transact || !srcs.length) return;
    const taken = new Set(Object.keys(project.components));
    let id = `order-list-${me}`.slice(0, 40); for (let i = 2; taken.has(id); i++) id = `order-list-${me}-${i}`.slice(0, 44);
    const folder = component.component.folder;
    // prices of tiles, adhesive and grout come from the catalogue the set reads its products from
    const prodSrc = srcs.map(x => project.components[x]?.component.connectors.find(k => k.target.port === 'products')?.source).find(x => !!x);
    // round 8: every row said "whole house" – the list reads this bathroom's room, so its rows carry the room
    const roomsIn = component.component.connectors.find(k => k.target.port === 'rooms');
    transact('Order list for the bathroom', [
      { type: 'core.createComponent', target: `${ws}/`, payload: { id, type: 'myhouse.schedule', name: `${component.component.name} · Order list`, ...(folder ? { folder } : {}), settings: { [LAYER_OF]: component.component.id } } as Json, label: 'Order list' },
      ...srcs.map(src => ({ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: `c-quantities-${src}`, target: { port: 'quantities' }, source: { component: src, port: 'quantities' }, policy: 'live' } } as unknown as Json, label: 'Order list' })),
      ...(prodSrc ? [{ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: 'c-products', target: { port: 'products' }, source: prodSrc, policy: 'pinned' } } as unknown as Json, label: 'Order list' }] : []),
      ...(roomsIn ? [{ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: 'c-rooms', target: { port: 'rooms' }, source: roomsIn.source, policy: 'live', ...(roomsIn.filter ? { filter: roomsIn.filter } : {}) } } as unknown as Json, label: 'Order list' }] : []),
      ...(members.furnishing ? [{ type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: 'c-placements', target: { port: 'placements' }, source: { component: members.furnishing, port: 'placements' }, policy: 'live' } } as unknown as Json, label: 'Order list' }] : []),
      { type: 'schedule.setTemplate', target: `${ws}/${id}`, payload: { template: 'shopping' } as Json, label: 'Order list' },
    ]);
    frame?.report?.('Bathroom order list created – tiles, adhesive and grout with fixtures, with prices where the catalogue has them.', { undo: true });
    props.openComponent?.(id);
  };

  const adapter: IkAdapter = {
    def: {
      key: 'bathroom', tab: 'Bathroom', noun: 'element',
      shortcuts: [{ chip: 'fixtures', label: 'Fixtures', icon: IK_ICON.fixture, keywords: ['WC', 'basin', 'bath', 'shower'] }, { chip: 'tiles', label: 'Tiles', icon: IK_ICON.tiles, keywords: ['cladding', 'finish'] }, { chip: 'lighting', label: 'Lighting points', icon: IK_ICON.light, keywords: ['socket', 'switch'] }],
      more: [{ id: 'bathroom.orderList', label: 'Order list', icon: IK_ICON.sheet, run: orderList, keywords: ['shopping list', 'order', 'bill of materials', 'price', 'tiles to buy'], ...(!members.furnishing && !members.cladding ? { disabled: { reason: 'Create the bathroom set first.' } } : {}) }, { id: 'bathroom.fitOut', label: 'Create the bathroom set', icon: IK_ICON.set, run: fitOut, ...(readOnly ? { disabled: { reason: 'This is a past version – it cannot be changed.' } } : !transact || !room ? { disabled: { reason: 'Choose the bathroom room first.' } } : missing.length ? {} : { disabled: { reason: 'The set is complete.' } }) }],
    },
    ctx: v.ctx, ...(room ? { room } : {}),
    rooms: roomsByPurpose(v.ctx.rooms, 'bathroom').map(r => ({ value: r.id, label: roomLabel(r) })), setRoom: chooseRoom,
    objects,
    catalog: {
      chips: CHIPS, entries: [
        ...FIXTURES.map(f => ({ id: `fix:${f.key}`, title: f.en, subtitle: `${f.w} × ${f.d} mm`, chip: 'fixtures', size: { w: f.w, d: f.d }, testId: `ba-cat-${f.key.split(':').pop()}` })),
        ...PLUMB.map(k => ({ id: `plumb:${k.kind}`, title: k.en, subtitle: k.wall ? 'on a wall' : 'in the floor', chip: 'plumbing' })),
        ...ELEC.map(k => ({ id: `elec:${k.kind}`, title: k.en, subtitle: k.wall ? 'on a wall' : 'on the ceiling', chip: 'lighting' })),
        ...tiles.products.slice(0, 60).map(p => ({ id: `tile:${p.urn}`, title: p.name, subtitle: [p.nominal, 'click a wall or the floor'].filter(Boolean).join(' · '), chip: 'tiles' })),
      ],
    },
    canPlace: shortcutsReady,
    ...(noRoom ? { notice: noRoom } : noFixtures ? { notice: noFixtures } : {}),
    requests: v.openRequests.map(r => { const w = room ? wallOf(room, r.surface ? lastSeg(r.surface).split('.').pop() : undefined) : undefined; return { id: r.urn, at: w && r.u_mm !== undefined ? onWall(w, r.u_mm, 120) : r.position, label: `Open request: place a point for ${r.label ?? r.kind} · h ${fmt(r.height_mm)} mm` }; }),
    resolve,
    place, move, nudgeBy,
    rotate: (id, by) => { const p = plOf(id); if (!p) return fail(POINT_CAPS.rotate as string); sendUrn(id, CMD.furnishing.rotate, { id: eid(id), rot: normDeg(relRot(p) + by) }, `Rotate ${nameOf(id)}`); return ok(`${nameOf(id)} rotated ${by > 0 ? '+' : ''}${by}°.`); },
    mirror: id => { if (!plOf(id)) return fail(POINT_CAPS.mirror as string); sendUrn(id, 'furnishing.mirror', { id: eid(id) }, `Mirror ${nameOf(id)}`); return ok(`${nameOf(id)} mirrored – its connections swap sides.`); },
    replace: (id, entry) => {
      const [kind, key] = [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1)];
      if (plOf(id) && kind === 'fix') { sendUrn(id, 'furnishing.setProduct', { id: eid(id), product: key }, `Replace ${nameOf(id)}`); return ok(`${nameOf(id)} replaced – same place.`); }
      const pt = ptOf(id), role = pt ? roleOfUrn(pt.urn) : undefined;
      const spec = (kind === 'plumb' ? PLUMB : kind === 'elec' ? ELEC : []).find(k => k.kind === key);
      if (!pt || !role || !spec || (role === 'plumbing') !== (kind === 'plumb')) return fail('Pick a replacement of the same kind (a fixture for a fixture, a point for a point).');
      const w = room ? wallOf(room, pt.surface ? lastSeg(pt.surface).split('.').pop() : undefined) : undefined;
      sendMany(`Replace ${nameOf(id)}`, [
        { role, type: role === 'plumbing' ? CMD.plumbing.remove : CMD.lighting.remove, payload: { id: eid(id) } },
        { role, type: role === 'plumbing' ? CMD.plumbing.add : CMD.lighting.add, payload: { kind: spec.kind, room: room!.id, ...(w && pt.u_mm !== undefined && spec.wall ? { host: { wall: w.id, u: pt.u_mm, from: 'start', ...(w.host ? { onWall: w.host } : {}) } } : { at: pt.position }) } },
      ]);
      return ok(`${nameOf(id)} replaced by ${spec.en}.`);
    },
    replaceChip: id => (plOf(id) ? 'fixtures' : ptOf(id) && roleOfUrn(ptOf(id)!.urn) === 'plumbing' ? 'plumbing' : 'lighting'),
    remove: id => {
      const pl = plOf(id);
      if (pl) { sendUrn(id, CMD.furnishing.remove, { id: eid(id) }, `Delete ${nameOf(id)}`); return ok(`${nameOf(id)} deleted.`); }
      const pt = ptOf(id), role = pt ? roleOfUrn(pt.urn) : undefined; if (!role) return fail('This point belongs to a part outside the set.');
      send(role, role === 'plumbing' ? CMD.plumbing.remove : CMD.lighting.remove, { id: eid(id) }, `Delete ${nameOf(id)}`); return ok(`${nameOf(id)} deleted.`);
    },
    duplicate: id => {
      const pl = plOf(id);
      if (pl?.host && room) {
        const w = wallOf(room, lastSeg(pl.host.surface).split('.').pop()), nid = nextFixtureId();
        if (!w) return fail('The wall of this fixture is not in the room.');
        const width = pl.size_mm?.w ?? 600, u0 = pl.host.from === 'end' ? w.length - pl.host.u_mm : pl.host.u_mm;
        const u = Math.min(w.length - width / 2, u0 + width);
        if (!sendUrn(id, CMD.furnishing.place, { id: nid, product: pl.product, room: room.id, host: { wall: w.id, u: Math.round(u), from: 'start', gap: pl.host.gap_mm ?? 0, ...(w.host ? { onWall: w.host } : {}) } }, `Duplicate ${nameOf(id)}`)) return fail('This fixture belongs to a part outside the set.');
        return ok(`${nameOf(id)} duplicated.`, `${pl.urn.split('#')[0]}#${nid}`);
      }
      return fail('Duplicate works for fixtures on a wall – place another point from the Catalog.');
    },
    props: (o, ctx) => {
      const pl = o ? plOf(o.id) : undefined, pt = o ? ptOf(o.id) : undefined;
      if (pl) return <PropsSection tier="main">
        {pl.host && <FocusMark><NumberField label={`Axis from corner (wall ${lastSeg(pl.host.surface).split('.').pop()})`} value={pl.host.u_mm} min={0} disabled={ctx.readOnly} onCommit={x => sendUrn(o!.id, CMD.furnishing.setOffset, { id: eid(o!.id), u: x }, 'Axis from corner')} /></FocusMark>}
        <NumberField label="Mounting height" value={pl.transform.z_mm} min={0} disabled={ctx.readOnly} onCommit={x => sendUrn(o!.id, CMD.furnishing.setHeight, { id: eid(o!.id), z: x }, 'Mounting height')} />
        <p className="ik-muted">Stored in the part “{project.components[pl.urn.split('#')[0].split('/').pop() ?? '']?.component.name ?? pl.urn.split('#')[0]}”.</p>
      </PropsSection>;
      if (pt) { const role = roleOfUrn(pt.urn); return <PropsSection tier="main">
        {pt.u_mm !== undefined && <FocusMark><NumberField label={`From corner ${pt.corner ?? ''}`} value={pt.u_mm} min={0} disabled={ctx.readOnly} onCommit={x => { if (role) send(role, role === 'plumbing' ? CMD.plumbing.set : CMD.lighting.set, { id: eid(o!.id), u: x, from: 'start' }, 'From corner'); }} /></FocusMark>}
        <NumberField label="Height above the floor" value={pt.height_mm} min={0} disabled={ctx.readOnly} onCommit={x => { if (role) send(role, role === 'plumbing' ? CMD.plumbing.set : CMD.lighting.set, { id: eid(o!.id), height: x }, 'Height'); }} />
      </PropsSection>; }
      return <PartProps v={v} members={members} project={project} readOnly={ctx.readOnly} rooms={roomsByPurpose(v.ctx.rooms, 'bathroom')} onRoom={chooseRoom} onFitOut={transact && missing.length ? fitOut : undefined} />;
    },
    partSubtitle: room ? `Bathroom: ${roomLabel(room)}` : 'Bathroom',
    facts: [...(room ? [{ id: 'ceiling', text: `ceiling ${fmt(room.clearHeight)} mm` }] : []), { id: 'req', text: `${v.openRequests.length} open requests` }],
    summary: `Bathroom plan${room ? ` of ${roomLabel(room)}` : ''}: ${pls.length} fixtures, ${pts.length} points, ${findings.length} remarks.`,
    idleHint: 'Pick a fixture, a point or a tile in the Catalog, then a place on the drawing. Edits go to the parts of the bathroom set.',
  };
  return <InteriorsEditor props={props} adapter={adapter} />;
}

function PartProps({ v, members, project, readOnly, rooms, onRoom, onFitOut }: { v: ReturnType<typeof view>; members: Partial<Record<MemberRole, string>>; project: EditorProps['project']; readOnly: boolean; rooms: { id: string; number: number; name: string }[]; onRoom(id: string): void; onFitOut?: () => void }) {
  const room = v.room;
  const fin = (id: string) => finishProduct(v.finishes.find(s => s.surface === id || lastSeg(s.surface) === id));
  return <>
    <StateView kind="nothing-selected" compact />
    <PropsSection tier="main" title="Bathroom">
      <Select label="Room" value={room?.id ?? ''} disabled={readOnly} options={rooms.map(r => ({ value: r.id, label: roomLabel(r) }))} onChange={onRoom} />
      <ul>{(['furnishing', 'plumbing', 'lighting', 'cladding'] as MemberRole[]).map(r => <li key={r}><span>{ROLE_LABEL[r]}</span><span>{members[r] ? project.components[members[r]!]?.component.name ?? members[r] : 'missing'}</span></li>)}</ul>
      {onFitOut && <Button size="sm" disabled={readOnly} onClick={onFitOut}>Create the bathroom set</Button>}
    </PropsSection>
    {room && <PropsSection tier="more" kind="bathroom-tiles" title="Tiles on the surfaces">
      <ul>{[...room.walls.map(w => ({ id: w.surface, label: `Wall ${w.id} (${fmt(w.length)} mm)` })), { id: `${room.id}.F`, label: 'Floor' }].map(s => <li key={s.id}><span>{s.label}</span><span>{fin(s.id) ? lastSeg(fin(s.id)!) : 'none'}</span></li>)}</ul>
      <p className="ik-muted">To tile a surface: Catalog › Tiles, pick a product, then click near the wall (or in the middle for the floor).</p>
    </PropsSection>}
  </>;
}
