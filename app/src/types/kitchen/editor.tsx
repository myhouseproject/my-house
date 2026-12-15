// Kitchen editor (E21-F02, ux-v2 S6a) on the shared interiors editor (sdk/ui/interiors). Cabinet runs along a wall:
// placing a cabinet or an appliance from the Catalog puts it into the run on the nearest wall (a new run starts
// there when the wall has none – one undo step); arrows / Move reorder it along the run; the worktop is generated.
// View bar: Plan | Fronts (the dimensioned front elevation with the ceiling line).
import { useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import './commands.impl';   // the command bodies (lazy chunk for boot; an open editor always has them)
import { Button, Input, NumberField, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { Drawing2DView, FocusMark, IK_ICON, type IkAdapter, type IkCaps, type IkObject, InteriorsEditor, fail, ok, roomLabel } from '../../sdk/ui/interiors';
import { type Analysis, type LRun, type LUnit, analyze } from './compute';
import { type Pt, centroid, dot, nearestWall, roomAt, sub } from './kit';
import { roomForPurpose } from './rooms';
import { hoodAt, hoodPlan } from './hood';
import { runGroup, worktopPieces, worktopSummary } from './listing';
import { STYLES, styleById } from '../../kernel/interiors/styles';
import { DEFAULT_RATES } from './price';
import { RATE_KEYS, kitchenChip, kitchenPrice, money, rateLabel } from './priceView';
import { type KitchenPart, MODULE_WIDTHS, PART, UNIT_LABEL, UPPER_TYPES, type UnitType, allIds, nextId } from './model';

const PALETTE: [UnitType, number][] = [['base', 600], ['base', 400], ['base', 800], ['drawers', 600], ['sink', 800], ['tall', 600], ['filler', 150], ['wall', 600], ['wall', 400], ['wall', 800], ['hob', 600], ['dishwasher', 600], ['oven', 600], ['fridge', 600], ['hood', 600]];
const APPLIANCES: UnitType[] = ['hob', 'oven', 'dishwasher', 'fridge', 'hood'];
const CHIPS = [{ value: 'cabinets', label: 'Cabinets' }, { value: 'appliances', label: 'Appliances' }];
const CAPS: IkCaps = { move: true, rotate: 'Kitchen units always face the room from their wall.', mirror: 'Kitchen units have no left or right hand here – change the hinge side with the supplier.', replace: true, duplicate: true };
const fmt = (v: number) => String(Math.round(v));
const rowOf = (t: UnitType) => (UPPER_TYPES.includes(t) && t !== 'filler' ? 'upper' as const : 'base' as const);
const SETTINGS: [Exclude<keyof KitchenPart['settings'], 'prices' | 'style'>, string][] = [['plinth', 'Plinth'], ['body', 'Base unit body'], ['worktop', 'Worktop thickness'], ['upperBottom', 'Wall units – bottom'], ['tallHeight', 'Tall unit body'], ['clearanceFront', 'Free in front of the run']];

export default function KitchenEditor(props: EditorProps) {
  const { component, inputs, outputs, dispatch } = props;
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<KitchenPart>(component.parts, PART);
  const a = useMemo(() => analyze(part, inputs), [part, inputs]);
  const [roomId, setRoomId] = useState<string | undefined>(undefined);
  const [view, setView] = useState('plan');
  const [worktop, setWorktop] = useState(false);
  const kitchen = roomForPurpose(a.ctx.rooms, 'kitchen');
  const sel0 = roomId ?? kitchen?.id ?? '*';
  const room = a.ctx.rooms.find(r => r.id === sel0);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const run = (type: string, payload: unknown, lbl?: string) => { if (!readOnly) dispatch(type, payload as Json, lbl ? { label: lbl } : undefined); };
  const grouped = (type: string, payload: unknown, group: string, lbl: string) => { if (readOnly) return; if (frame) frame.dispatchGrouped(type, payload as Json, group, { label: lbl }); else dispatch(type, payload as Json); };
  const units = a.runs.flatMap(r => r.units.map(x => ({ x, lr: r })));
  const unitOf = (id: string) => units.find(u => u.x.unit.id === id);
  const nameOf = (x: LUnit) => `${x.unit.label ?? UNIT_LABEL[x.unit.type].en} ${x.unit.id}`;

  const objects = useMemo((): IkObject[] => units.filter(u => u.lr.placed).map(({ x, lr }) => {
    const bad = a.findings.find(f => (f.item === x.unit.id || f.item === lr.run.id) && f.severity !== 'info');
    const c = centroid(x.footprint);
    return {
      id: x.unit.id, urn: urn(x.unit.id), label: nameOf(x), group: runGroup(lr, x.row === 'upper'),
      footprint: x.footprint, at: c, front: lr.wall?.n, wall: x.row === 'upper',
      ...(bad ? { tone: bad.severity === 'error' ? 'err' as const : 'warn' as const } : {}),
      ...(x.row === 'base' && lr.zone && lr.units.find(u => u.row === 'base')?.unit.id === x.unit.id ? { zone: lr.zone, zoneBad: a.findings.some(f => f.code === 'clearance' && f.item === lr.run.id) } : {}),
      value: `${fmt(x.unit.width)} mm`, caps: CAPS,
    };
  }), [a]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Index in the row for a plan point projected on the run's wall. */
  const indexAt = (lr: LRun, row: 'base' | 'upper', p: Pt, self?: string) => {
    const u = dot(sub(p, lr.wall!.a), lr.wall!.dir);
    return lr.units.filter(x => x.row === row && x.unit.id !== self && (x.u0 + x.u1) / 2 < u).length;
  };
  /** Round 10: a hood dropped over the hob stays there (hood.ts); false = no hob under the point. */
  const hoodOverHob = (lr: LRun, at: Pt, hood: { id: string; width: number; exists: boolean }, g: string): boolean => {
    const plan = hoodPlan(part, lr, dot(sub(at, lr.wall!.a), lr.wall!.dir), hood);
    for (const c of plan ?? []) grouped(c.type, c.payload, g, 'Hood over the hob');
    return !!plan;
  };
  const place = (entry: string, at: Pt) => {
    const [type, w] = entry.split(':') as [UnitType, string]; const width = Number(w);
    const rm = roomAt(a.ctx, at); if (!rm) return fail('Click inside a room – cabinets stand against a wall of the room.');
    const nw = nearestWall(rm, at)!;
    const row = rowOf(type), ids = allIds(part);
    const id = nextId(ids, row === 'base' ? 'D' : 'G');
    // usability round 3: a click just past the end of a run (in a corner the other wall is nearer) still extends it
    const near = (r: LRun) => { if (!r.wall || r.room?.id !== rm.id) return false; const u = dot(sub(at, r.wall.a), r.wall.dir), d = dot(sub(at, r.wall.a), r.wall.n);
      const len = r.wall.length, u0 = r.run.start, u1 = r.end; if (d < -50 || d > 650) return false;
      return (u > u1 && u <= u1 + width + 150 && u1 + width <= len + 0.5) || (u < u0 && u >= u0 - width - 150 && u0 - width >= 0); };
    const lr = a.runs.find(r => r.room?.id === rm.id && r.wall?.id === nw.wall.id) ?? a.runs.find(near);
    if (lr) {
      const index = indexAt(lr, row, at);
      // a unit put before the first one takes the free wall there: the run grows to the left and the units already
      // placed (the sink under the window) stay where they are. Testers saw the whole row slide right.
      const first = lr.units.filter(x => x.row === row);
      const before = index === 0 && first.length > 0 && lr.units.every(x => x.row === row) && lr.wall ?   // both rows share the start: only when the other row is empty
        dot(sub(at, lr.wall.a), lr.wall.dir) < first[0].u0 : false;
      const g = `place:${id}`;
      if (type === 'hood' && hoodOverHob(lr, at, { id, width, exists: false }, g)) return ok(`Hood ${width} added over the hob of run ${lr.run.id}.`, id);
      if (before) {
        const start = Math.max(0, Math.round(lr.run.start - width));
        grouped('kitchen.setRun', { id: lr.run.id, start }, g, `Insert ${UNIT_LABEL[type].en}`);
        grouped('kitchen.insertUnit', { run: lr.run.id, type, width, id, index }, g, `Insert ${UNIT_LABEL[type].en}`);
        return ok(lr.run.start - width < 0 ? `${UNIT_LABEL[type].en} ${width} added at the start of run ${lr.run.id} – the wall ends there, so the row moved ${fmt(width - lr.run.start)} mm.` : `${UNIT_LABEL[type].en} ${width} added at the start of run ${lr.run.id}; the other units stay where they are.`, id);
      }
      if (type === 'hood') {   // #862: a second hood never pushes the units already there (the first hood) along
        const plan = hoodAt(lr, index, { id, width });
        if (typeof plan === 'string') return fail(plan);
        for (const c of plan) grouped(c.type, c.payload, g, `Insert ${UNIT_LABEL[type].en}`);
        return ok(`${UNIT_LABEL[type].en} ${width} added to run ${lr.run.id}; the other units stay where they are.`, id);
      }
      run('kitchen.insertUnit', { run: lr.run.id, type, width, id, index }, `Insert ${UNIT_LABEL[type].en}`);
      return ok(`${UNIT_LABEL[type].en} ${width} added to run ${lr.run.id}.`, id);
    }
    const rid = nextId(ids, 'C'), g = `place:${rid}`;
    // usability round 4: a new run snaps to the corner or tight against the leg on the next wall (testers got a
    // 25 cm gap at the corner and L-legs that did not meet). Units already standing in front of this wall block it.
    const W = nw.wall, depth = rowOf(type) === 'base' ? 600 : 350;
    const blocked: [number, number][] = a.runs.filter(r => r.placed && r.room?.id === rm.id && r.wall?.id !== W.id).flatMap(r => r.units.filter(x => x.row === 'base' || rowOf(type) === 'upper').map(x => {
      const us = x.footprint.map(q => ({ u: dot(sub(q, W.a), W.dir), d: dot(sub(q, W.a), W.n) }));
      return Math.min(...us.map(q => q.d)) < depth - 1 && Math.max(...us.map(q => q.d)) > 1 ? [Math.min(...us.map(q => q.u)), Math.max(...us.map(q => q.u))] as [number, number] : null;
    }).filter((v): v is [number, number] => !!v));
    const free = (st: number) => st >= -0.5 && st + width <= W.length + 0.5 && blocked.every(([b0, b1]) => st + width <= b0 + 0.5 || st >= b1 - 0.5);
    const want = nw.u - width / 2;
    const snaps = [0, W.length - width, ...blocked.flatMap(([b0, b1]) => [b1, b0 - width])].filter(free).filter(c => Math.abs(c - want) <= Math.max(400, width * 0.75));
    const start = Math.max(0, Math.min(W.length - width, Math.round(snaps.length ? snaps.reduce((b, c) => (Math.abs(c - want) < Math.abs(b - want) ? c : b)) : want)));
    grouped('kitchen.addRun', { id: rid, room: rm.id, wall: nw.wall.id, ...(nw.wall.host ? { onWall: nw.wall.host } : {}), start }, g, `Insert ${UNIT_LABEL[type].en}`);
    grouped('kitchen.insertUnit', { run: rid, type, width, id }, g, `Insert ${UNIT_LABEL[type].en}`);
    return ok(`New run ${rid} on wall ${nw.wall.id} with ${UNIT_LABEL[type].en} ${width}.`, id);
  };
  const move = (id: string, to: Pt) => {
    const u = unitOf(id); if (!u || !u.lr.wall) return fail('That unit is gone.');
    const rm = roomAt(a.ctx, to), nw = rm ? nearestWall(rm, to) : undefined;
    if (!nw || rm!.id !== u.lr.room?.id || nw.wall.id !== u.lr.wall.id) return fail('Units move along their run – to use another wall, delete the unit and place it there.');
    if (u.x.unit.type === 'hood' && hoodOverHob(u.lr, to, { id, width: u.x.unit.width, exists: true }, `move:${id}:${Date.now()}`)) return ok(`${nameOf(u.x)} moved over the hob.`);
    run('kitchen.moveUnit', { run: u.lr.run.id, unit: id, index: indexAt(u.lr, u.x.row, to, id) }, `Move ${nameOf(u.x)}`);
    return ok(`${nameOf(u.x)} moved along run ${u.lr.run.id}.`);
  };
  const nudge = (id: string, d: Pt, g: string) => {
    const u = unitOf(id); if (!u || !u.lr.wall) return fail('That unit is gone.');
    const along = dot(d, u.lr.wall.dir);
    if (Math.abs(along) < 0.5) return fail('Units move along their run (left and right).');
    const row = u.lr.run[u.x.row], i = row.findIndex(x => x.id === id), j = i + (along > 0 ? 1 : -1);
    if (j < 0 || j >= row.length) return fail(`${nameOf(u.x)} is already at the end of the run.`);
    grouped('kitchen.moveUnit', { run: u.lr.run.id, unit: id, index: j }, g, `Move ${nameOf(u.x)}`);
    return ok();
  };
  const replace = (id: string, entry: string) => {
    const u = unitOf(id); if (!u) return fail('That unit is gone.');
    const [type, w] = entry.split(':') as [UnitType, string];
    const i = u.lr.run[u.x.row].findIndex(x => x.id === id), g = `replace:${id}:${Date.now()}`, row = rowOf(type);
    grouped('kitchen.removeUnit', { run: u.lr.run.id, unit: id }, g, `Replace ${nameOf(u.x)}`);
    const nid = nextId(allIds(part), row === 'base' ? 'D' : 'G');
    grouped('kitchen.insertUnit', { run: u.lr.run.id, type, width: Number(w), id: nid, ...(row === u.x.row ? { index: i } : {}) }, g, `Replace ${nameOf(u.x)}`);
    return ok(`${nameOf(u.x)} replaced by ${UNIT_LABEL[type].en} ${w}.`, nid);
  };
  // #844: the Worktop command opens the worktop section on top of Properties, whatever is selected (it used to clear
  // the selection and change nothing visible when Properties already showed the kitchen)
  const focusWorktop = () => {
    setWorktop(true); frame?.openPane?.('props');
    frame?.report?.(worktopSummary(a), {});
    if (typeof requestAnimationFrame === 'undefined') return;
    let tries = 0;
    const go = () => { const el = document.querySelector<HTMLElement>('[data-testid="kt-worktop"] input'); if (el) el.focus(); else if (++tries < 10) requestAnimationFrame(go); };
    requestAnimationFrame(go);
  };
  // usability round 4: the order list was only reachable through search › Schedule › Template › Shopping list
  const orderList = () => {
    const ws = component.component.workspace, me = component.component.id;
    const live = Object.values(props.project?.components ?? {}).filter(c => !c.component.lifecycle.deleted);
    const mine = live.find(c => c.component.type.id === 'myhouse.schedule' && c.component.connectors.some(k => k.target.port === 'quantities' && k.source.component === me));
    // round 10: rows said "whole house" – the list reads where the units stand (the kitchen's placements)
    const placements = (target: string) => ({ type: 'core.connect', target: `${ws}/${target}`, payload: { connector: { id: 'c-placements', target: { port: 'placements' }, source: { component: me, port: 'placements' }, policy: 'live' } } as unknown as Json, label: 'Order list' });
    if (mine) {
      if (!readOnly && props.transact && !mine.component.connectors.some(k => k.target.port === 'placements')) props.transact('Order list names the kitchen', [placements(mine.component.id)] as never);
      props.openComponent?.(mine.component.id); return;
    }
    if (readOnly || !props.transact) return;
    const taken = new Set(Object.keys(props.project?.components ?? {}));
    let id = `order-list-${me}`.slice(0, 40); for (let i = 2; taken.has(id); i++) id = `order-list-${me}-${i}`.slice(0, 44);
    const folder = component.component.folder;
    props.transact('Order list for the kitchen', [
      { type: 'core.createComponent', target: `${ws}/`, payload: { id, type: 'myhouse.schedule', name: 'Kitchen order list', ...(folder ? { folder } : {}) } as Json, label: 'Order list' },
      { type: 'core.connect', target: `${ws}/${id}`, payload: { connector: { id: 'c-quantities', target: { port: 'quantities' }, source: { component: me, port: 'quantities' }, policy: 'live' } } as unknown as Json, label: 'Order list' },
      placements(id),
      { type: 'schedule.setTemplate', target: `${ws}/${id}`, payload: { template: 'shopping' } as Json, label: 'Order list' },
    ] as never);
    frame?.report?.('Kitchen order list created – units, worktop and plinth with prices.', { undo: true });
    props.openComponent?.(id);
  };

  const adapter: IkAdapter = {
    def: {
      key: 'kitchen', tab: 'Kitchen', noun: 'unit',
      shortcuts: [{ chip: 'cabinets', label: 'Cabinets', icon: IK_ICON.cabinet, keywords: ['base unit', 'wall unit', 'sink'] }, { chip: 'appliances', label: 'Appliances', icon: IK_ICON.appliance, keywords: ['hob', 'oven', 'fridge', 'dishwasher'] }],
      extra: [{ id: 'kitchen.worktop', label: 'Worktop', icon: IK_ICON.worktop, run: focusWorktop, keywords: ['thickness', 'system dimensions'] },
        { id: 'kitchen.orderList', label: 'Order list', icon: IK_ICON.sheet, run: orderList, keywords: ['shopping list', 'parts list', 'order', 'bill of materials', 'price'] }],
      checkExtra: [{ id: 'kitchen.fronts', label: 'Fronts', icon: IK_ICON.sheet, active: view === 'fronts', run: () => setView(view === 'fronts' ? 'plan' : 'fronts'), keywords: ['elevation', 'ceiling'] }],
    },
    ctx: a.ctx, ...(room ? { room } : {}),
    rooms: [{ value: '*', label: 'All rooms' }, ...a.ctx.rooms.map(r => ({ value: r.id, label: roomLabel(r) }))], setRoom: setRoomId,
    objects,
    catalog: { chips: CHIPS, entries: PALETTE.map(([t, w]) => ({ id: `${t}:${w}`, title: `${UNIT_LABEL[t].en} ${w}`, subtitle: rowOf(t) === 'upper' ? 'wall unit row' : 'base row', chip: APPLIANCES.includes(t) ? 'appliances' : 'cabinets', size: { w, d: rowOf(t) === 'upper' ? part.settings.upperDepth : part.settings.baseDepth } })) },
    canPlace: a.ctx.rooms.length ? true : 'There is no room yet – connect a floor plan or a building model.',
    ...(a.ctx.rooms.length ? {} : { notice: <StateView kind="empty" text="No rooms yet. Connect a floor plan (or a building model) to this part – then place cabinets along the kitchen walls." /> }),
    place, move, nudge,
    rotate: () => fail(CAPS.rotate as string), mirror: () => fail(CAPS.mirror as string),
    replace, replaceChip: id => { const u = unitOf(id); return u ? (APPLIANCES.includes(u.x.unit.type) ? 'appliances' : 'cabinets') : undefined; },
    remove: id => { const u = unitOf(id); if (!u) return fail('That unit is gone.'); run('kitchen.removeUnit', { run: u.lr.run.id, unit: id }, `Delete ${nameOf(u.x)}`); return ok(`${nameOf(u.x)} deleted.`); },
    duplicate: id => {
      const u = unitOf(id); if (!u) return fail('That unit is gone.');
      const nid = nextId(allIds(part), u.x.row === 'base' ? 'D' : 'G');
      run('kitchen.insertUnit', { run: u.lr.run.id, type: u.x.unit.type, width: u.x.unit.width, id: nid, row: u.x.row, index: u.lr.run[u.x.row].findIndex(x => x.id === id) + 1 }, `Duplicate ${nameOf(u.x)}`);
      return ok(`${nameOf(u.x)} duplicated.`, nid);
    },
    props: (o, ctx) => {
      const u = o ? unitOf(o.id) : undefined;
      return <>
        {worktop && <WorktopProps part={part} a={a} readOnly={ctx.readOnly} run={run} close={() => setWorktop(false)} />}
        {u ? <UnitProps x={u.x} lr={u.lr} readOnly={ctx.readOnly} mode={ctx.mode} run={run} /> : <PartProps part={part} a={a} readOnly={ctx.readOnly} run={run} />}
      </>;
    },
    partSubtitle: 'Cabinet runs and system dimensions',
    views: [{ value: 'plan', label: 'Plan' }, { value: 'fronts', label: 'Fronts' }], view, setView,
    renderView: () => <section data-testid="kt-fronts"><h2>Fronts</h2>{(outputs.elevation as { items?: unknown[] } | undefined)?.items?.length ? <Drawing2DView d={outputs.elevation as never} label="Front elevation of the cabinet runs" /> : <StateView kind="empty" compact text="No cabinets yet – place them in the Plan view." />}</section>,
    overlay: px => <g aria-hidden="true">{a.runs.filter(r => r.placed).flatMap(r => r.worktops.map((w, i) => <polygon key={r.run.id + i} points={w.footprint.map(p => p.join(',')).join(' ')} fill="rgba(214,199,161,.35)" stroke="#A8916A" strokeWidth={px(1)} />))}</g>,
    facts: [{ id: 'price', text: kitchenChip(kitchenPrice(a, room?.id)) }, { id: 'runs', text: `${part.runs.length} runs · ${part.runs.reduce((s, r) => s + r.base.length + r.upper.length, 0)} units` }],
    summary: `Kitchen plan: ${part.runs.length} cabinet runs, ${units.length} units, ${a.findings.filter(f => f.severity !== 'info').length} remarks.`,
    idleHint: 'Pick a cabinet or an appliance in the Catalog, then click near a wall – it joins the run on that wall.',
  };
  return <InteriorsEditor props={props} adapter={adapter} />;
}

function UnitProps({ x, lr, readOnly, mode, run }: { x: LUnit; lr: LRun; readOnly: boolean; mode: 'basic' | 'pro'; run(type: string, p: unknown, l?: string): void }) {
  const row = lr.run[x.row], i = row.findIndex(u => u.id === x.unit.id);
  return <>
    <PropsSection tier="main">
      <FocusMark><Select label="Module width" value={String(x.unit.width)} disabled={readOnly} options={[...new Set([...MODULE_WIDTHS, x.unit.width])].sort((p, q) => p - q).map(w => ({ value: String(w), label: `${w} mm` }))} onChange={v => run('kitchen.setUnit', { run: lr.run.id, unit: x.unit.id, width: Number(v) }, 'Module width')} /></FocusMark>
      <NumberField label="Body height (empty = system)" value={x.unit.height ?? null} emptyText="system" min={1} disabled={readOnly} onCommit={v => run('kitchen.setUnit', { run: lr.run.id, unit: x.unit.id, height: v }, 'Body height')} />
      <Input key={x.unit.id + (x.unit.label ?? '')} label="Label" defaultValue={x.unit.label ?? ''} disabled={readOnly} onBlur={e => { const v = e.target.value.trim(); if ((v || null) !== (x.unit.label ?? null)) run('kitchen.setUnit', { run: lr.run.id, unit: x.unit.id, label: v || null }, 'Label'); }} />
      {/* round 10 (INT-KITCH-010): the run's offset from the corner is in plain sight, not under "More" – a run starts
          where it is put, and the number says where that is */}
      <NumberField label={`Run ${lr.run.id} starts from corner ${lr.wall?.corners[0] ?? ''} (mm)`} value={lr.run.start} min={0} disabled={readOnly} onCommit={v => run('kitchen.setRun', { id: lr.run.id, start: v }, 'Run start')} />
      <div className="ik-row">
        <Button size="sm" disabled={readOnly || i <= 0} onClick={() => run('kitchen.moveUnit', { run: lr.run.id, unit: x.unit.id, index: i - 1 }, 'Move left')}>Move left</Button>
        <Button size="sm" disabled={readOnly || i >= row.length - 1} onClick={() => run('kitchen.moveUnit', { run: lr.run.id, unit: x.unit.id, index: i + 1 }, 'Move right')}>Move right</Button>
      </div>
    </PropsSection>
    <PropsSection tier="more" kind="kitchen-run" title={`Run ${lr.run.id}`}>
      <Button size="sm" variant="danger" disabled={readOnly} onClick={() => run('kitchen.removeRun', { id: lr.run.id }, 'Delete the run')}>Delete run {lr.run.id}</Button>
    </PropsSection>
    <PropsSection tier="technical" mode={mode}>
      <p className="ik-muted">{x.row === 'base' ? 'Base row' : 'Wall unit row'} · from {fmt(x.u0)} to {fmt(x.u1)} mm · top {fmt(x.z1)} mm</p>
    </PropsSection>
  </>;
}

/** Live price (feature 6): the estimate by unit type; own rates per metre in More. */
function KitchenPriceSection({ part, a, readOnly, run }: { part: KitchenPart; a: Analysis; readOnly: boolean; run(type: string, p: unknown, l?: string): void }) {
  const p = kitchenPrice(a);
  return <>
    <PropsSection tier="more" kind="kitchen-style" title="Style" marked={!!part.settings.style}>
      <Select label="Style" value={styleById(part.settings.style)?.id ?? ''} disabled={readOnly} onChange={v => run('kitchen.setSettings', { style: v }, v ? `Style: ${styleById(v)?.name.en}` : 'No style')}
        options={[{ value: '', label: 'No style' }, ...STYLES.map(s => ({ value: s.id, label: `${s.name.en} – fronts ${s.materials.fronts.toLowerCase()}, worktop ${s.materials.worktop.toLowerCase()}` }))]} />
    </PropsSection>
    <PropsSection tier="main" title={`Price estimate: ${money(p.total)}`}>
      {p.byType.length ? <ul>{p.byType.map(x => <li key={x.key}><span>{rateLabel(x.key)}{x.count ? ` (${x.count})` : ''}</span><span>{money(x.total)}</span></li>)}</ul> : <p className="ik-muted">No units yet.</p>}
      <p className="ik-muted">Carcasses, fronts, appliance housings and worktop at mid-range rates, not the appliances themselves. Set your own rates in More.</p>
    </PropsSection>
    <PropsSection tier="more" kind="kitchen-prices" title="Own rates (PLN per metre)" marked={!!part.settings.prices}>
      {RATE_KEYS.map(k => <NumberField key={k} label={rateLabel(k)} value={part.settings.prices?.[k] ?? DEFAULT_RATES[k]} min={0} disabled={readOnly} onCommit={v => run('kitchen.setSettings', { prices: { ...(part.settings.prices ?? {}), [k]: v } }, `Rate: ${rateLabel(k)}`)} />)}
    </PropsSection>
  </>;
}

/** #844: the worktop – thickness and the worktop pieces of each run (lengths come from the base units under it). */
function WorktopProps({ part, a, readOnly, run, close }: { part: KitchenPart; a: Analysis; readOnly: boolean; run(type: string, p: unknown, l?: string): void; close(): void }) {
  const pieces = worktopPieces(a);
  return <PropsSection tier="main" title="Worktop">
    <div data-testid="kt-worktop" data-ik-focus="">
      <NumberField label="Worktop thickness" value={part.settings.worktop} min={1} disabled={readOnly} onCommit={v => run('kitchen.setSettings', { worktop: v }, 'Worktop thickness')} />
    </div>
    {pieces.length ? <ul>{pieces.map(p => <li key={p.key}><span>{p.label}</span><span>{fmt(p.length)} mm</span></li>)}</ul>
      : <p className="ik-muted">No worktop yet – it is laid over the base units of a run.</p>}
    <Button size="sm" variant="ghost" onClick={close}>Close</Button>
  </PropsSection>;
}

function PartProps({ part, a, readOnly, run }: { part: KitchenPart; a: Analysis; readOnly: boolean; run(type: string, p: unknown, l?: string): void }) {
  return <>
    <StateView kind="nothing-selected" compact />
    <PropsSection tier="main" title="System dimensions">
      {SETTINGS.map(([k, l]) => <div key={k} {...(k === 'worktop' ? { 'data-ik-focus': '' } : {})}><NumberField label={l} value={part.settings[k]} min={1} disabled={readOnly} onCommit={v => run('kitchen.setSettings', { [k]: v }, l)} /></div>)}
    </PropsSection>
    <KitchenPriceSection part={part} a={a} readOnly={readOnly} run={run} />
    <PropsSection tier="more" kind="kitchen-part" title="Runs">
      <ul>{a.runs.map(r => <li key={r.run.id}><span>Run {r.run.id} · {r.run.room}.{r.run.wall} · starts {fmt(r.run.start)} mm from {r.wall?.corners[0] ?? 'the corner'}</span><span>{fmt(r.end - r.run.start)} mm</span></li>)}</ul>
      {!a.runs.length && <p className="ik-muted">No runs yet – place a cabinet near a wall.</p>}
    </PropsSection>
  </>;
}
