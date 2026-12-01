// Bathroom editor (E21-F01-S02): ONE ribbon scoped to one room that combines furniture, plumbing, electrical and
// cladding tools. A façade – it owns no data: every edit is dispatchTo()'d to the owning member component (same
// bus, same undo stack). Switching tabs keeps one selection (element URNs of the members). When members are
// missing it offers the "Bathroom fit-out" template (E21-F01-S01) through the host's transact (when provided).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { L, Viewport, fitView, useIsPhone } from '../../sdk/ui';
import { view } from './compute';
import { type Pt, add, bbox, lastSeg, nearestWall, onWall, pointInPolygon, wallOf } from './kit';
import { roomsByPurpose } from './rooms';
import { Drawing2DView, KIT_CSS, RoomsPlan, clientToPlan, pts } from './kitview';
import { type BathroomPart, CMD, FIXTURES, MEMBER_ROLES, MEMBER_TYPE, type MemberRole, PART, type PointLoose, finishProduct } from './model';
import { planBathroomFitOut } from './template';
import './bathroom.css';

type Tab = 'furnishing' | 'plumbing' | 'lighting' | 'cladding';
const TABS: Tab[] = ['furnishing', 'plumbing', 'lighting', 'cladding'];
/** How a person names a room: its number and name (the internal id only when it has neither). */
const roomLabel = (r: { id: string; number?: number | string; name?: string }) => [r.number ? String(r.number) : '', r.name ?? ''].filter(Boolean).join(' ') || r.id;
const TAB_LABEL: Record<Tab, { pl: string; en: string }> = { furnishing: { pl: 'Wyposażenie', en: 'Fixtures' }, plumbing: { pl: 'Wod-kan', en: 'Plumbing' }, lighting: { pl: 'Elektryka', en: 'Electrical' }, cladding: { pl: 'Okładziny', en: 'Cladding' } };
const PLUMB: { kind: string; pl: string; en: string; wall: boolean }[] = [{ kind: 'cold', pl: 'Woda zimna', en: 'Cold water', wall: true }, { kind: 'hot', pl: 'Ciepła woda', en: 'Hot water', wall: true }, { kind: 'drain', pl: 'Odpływ', en: 'Drain', wall: true }, { kind: 'wc', pl: 'Odpływ WC', en: 'WC drain', wall: true }, { kind: 'shower', pl: 'Odpływ prysznica', en: 'Shower drain', wall: false }];
const ELEC: { kind: string; pl: string; en: string; wall: boolean }[] = [{ kind: 'light', pl: 'Punkt świetlny', en: 'Ceiling light', wall: false }, { kind: 'wall_light', pl: 'Kinkiet', en: 'Wall light', wall: true }, { kind: 'socket', pl: 'Gniazdo', en: 'Socket', wall: true }, { kind: 'switch', pl: 'Łącznik', en: 'Switch', wall: true }];
const KIND_COLOR: Record<string, string> = { water_cold: '#1D4ED8', water_hot: '#B91C1C', waste: '#4B5563', socket: '#6D28D9', switch: '#6D28D9', light: '#B45309', data: '#6D28D9', other: '#6D28D9' };

type Transact = (label: string, cmds: { type: string; target: string; payload: Json }[]) => string;

export default function BathroomEditor(props: EditorProps) {
  const { component, inputs, outputs, locale, dispatch, dispatchTo, selection, select, project } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<BathroomPart>(component.parts, PART);
  const v = useMemo(() => view(part, inputs), [part, inputs]);
  const isPhone = useIsPhone();
  const [tab, setTab] = useState<Tab>('furnishing');
  const [tool, setTool] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ urn: string; d: Pt } | null>(null);
  const host = useRef<HTMLDivElement>(null); const down = useRef<Pt | null>(null);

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
  const roleOfUrn = (urn: string): MemberRole | undefined => { const comp = urn.split('#')[0].split('/').pop(); return MEMBER_ROLES.find(r => members[r] === comp); };
  const send = (role: MemberRole, type: string, payload: unknown) => {
    const target = members[role];
    if (readOnly || !target) return;
    if (!dispatchTo) { frame?.notify(t('Edycja składników zestawu wymaga nowszej powłoki (dispatchTo).', 'Editing members needs dispatchTo from the shell.'), 'warning'); return; }
    dispatchTo(target, type, payload as Json);
  };
  const room = v.room;
  const sel = selection[0];
  const selPlacement = v.placements.find(p => p.urn === sel);
  const selPoint = v.points.find(p => p.urn === sel);

  const transact = (props as EditorProps & { transact?: Transact }).transact;
  const missing = (['furnishing', 'plumbing', 'lighting', 'cladding'] as MemberRole[]).filter(r => !members[r]);
  const fitOut = () => {
    if (!transact || !room) return;
    const src = (port: string) => { const c = component.component.connectors.find(k => k.target.port === port); return c ? { component: typeof c.source.component === 'string' ? c.source.component : (c.source.component as { id: string }).id, port: c.source.port } : undefined; };
    const rooms = src('rooms'); if (!rooms) return;
    // surfaces: our own input, else the building model's; only this room's surfaces go to the cladding
    const surfaces = src('surfaces') ?? firstOfType('myhouse.model', 'surfaces');
    const surfacePayload = (surfaces && props.outputOf?.(surfaces.component, surfaces.port)) as { surfaces?: { urn: string; room: string }[] } | undefined;
    const surfaceUrns = surfacePayload?.surfaces?.filter(x => lastSeg(x.room) === room.id || x.room === room.urn).map(x => x.urn);
    const plan = planBathroomFitOut(project, { room: room.id, roomUrn: room.urn, rooms, level: src('level'), surfaces, ...(surfaceUrns?.length ? { surfaceUrns } : {}), products: firstOfType('myhouse.library', 'products'), locale, bathroom: component.component.id });
    transact(plan.label, plan.commands);
  };

  function firstOfType(type: string, port: string) {
    const id = Object.keys(project.components).find(k => project.components[k]?.component.type.id === type);
    return id ? { component: id, port } : undefined;
  }
  const chooseRoom = (id: string) => { if (!readOnly) dispatch('bathroom.setScope', { room: id }, { label: t(`Łazienka: pomieszczenie ${id}`, `Bathroom: room ${id}`) }); };

  // ---- products for the cladding: the library the cladding member reads, else a library of the workspace ----
  const catalogue = useMemo(() => productCatalogue(project, members.cladding, props.outputOf), [project, members.cladding, props.outputOf]);

  /** Assign a library product; when the cladding does not read that library yet, connect it in the same step. */
  const assignProduct = (surfaces: string[], urn: string) => {
    const cl = members.cladding;
    if (readOnly || !cl || !surfaces.length) return;
    if (!catalogue.connected && catalogue.library && transact) {
      const ws = project.workspace.id;
      const ids = new Set(project.components[cl]?.component.connectors.map(c => c.id) ?? []);
      let kid = 'c-products'; for (let i = 2; ids.has(kid); i++) kid = `c-products-${i}`;
      transact(t('Okładziny: produkt z biblioteki', 'Cladding: library product'), [
        { type: 'core.connect', target: `${ws}/${cl}`, payload: { connector: { id: kid, target: { port: 'products' }, source: { component: catalogue.library, port: 'products' }, policy: 'pinned' } } },
        ...surfaces.map(surface => ({ type: CMD.cladding.assign, target: `${ws}/${cl}`, payload: { surface, product: urn } })),
      ]);
      return;
    }
    if (surfaces.length > 1 && transact) { transact(t('Okładziny: produkt na ściany', 'Cladding: product on walls'), surfaces.map(surface => ({ type: CMD.cladding.assign, target: `${project.workspace.id}/${cl}`, payload: { surface, product: urn } }))); return; }
    for (const surface of surfaces) send('cladding', CMD.cladding.assign, { surface, product: urn });
  };

  // ---- plan interactions ----
  const placeAt = (p: Pt) => {
    if (!room || !tool || !pointInPolygon(p, room.polygon)) { frame?.notify(t('Kliknij wewnątrz pomieszczenia', 'Click inside the room'), 'warning'); return; }
    const nw = nearestWall(room, p)!;
    if (tab === 'furnishing') { send('furnishing', CMD.furnishing.place, { product: tool, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start', gap: 0 } }); return; }
    const spec = (tab === 'plumbing' ? PLUMB : ELEC).find(k => k.kind === tool); if (!spec) return;
    const role = tab === 'plumbing' ? 'plumbing' : 'lighting';
    send(role, role === 'plumbing' ? CMD.plumbing.add : CMD.lighting.add, { kind: spec.kind, room: room.id, ...(spec.wall ? { host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start' } } : { at: [Math.round(p[0]), Math.round(p[1])] }) });
  };
  const resolve = (r: PointLoose) => {
    if (!room) return;
    const role: MemberRole = ['socket', 'data'].includes(r.kind) ? 'lighting' : 'plumbing';
    const kind = role === 'lighting' ? (r.kind === 'data' ? 'data' : 'socket') : r.kind === 'water_cold' ? 'cold' : r.kind === 'water_hot' ? 'hot' : /wc/i.test(r.label ?? '') ? 'wc' : 'drain';
    const w = wallOf(room, r.surface ? lastSeg(r.surface).split('.').pop() : undefined);
    send(role, role === 'lighting' ? CMD.lighting.resolve : CMD.plumbing.resolve, { kind, room: room.id, ...(w && r.u_mm !== undefined ? { host: { wall: w.id, u: r.u_mm, from: 'start' } } : { at: r.position }), height: r.height_mm, resolves: r.urn });
  };
  const tools = readOnly ? undefined : {
    onElementDown(id: string) { if (!v.placements.some(p => p.urn === id) && !v.points.some(p => p.urn === id)) return false; select([id]); setDrag({ urn: id, d: [0, 0] }); frame?.beginInteraction(); return true; },
    onToolMove(d: { dx: number; dy: number }) { setDrag(g => (g ? { ...g, d: [d.dx, d.dy] } : g)); },
    onToolUp() {
      const g = drag; setDrag(null); frame?.endInteraction();
      if (!g || !room || Math.hypot(g.d[0], g.d[1]) < 1) return;
      const role = roleOfUrn(g.urn); if (!role) return;
      const pl = v.placements.find(p => p.urn === g.urn), pt = v.points.find(p => p.urn === g.urn);
      const from: Pt = pl ? [pl.transform.x_mm, pl.transform.y_mm] : pt!.position; const to = add(from, g.d);
      const nw = nearestWall(room, to)!; const id = lastSeg(g.urn);
      if (role === 'furnishing') send(role, CMD.furnishing.move, { id, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start', gap: 0 } });
      else if (role === 'plumbing' || role === 'lighting') send(role, role === 'plumbing' ? CMD.plumbing.move : CMD.lighting.move, pt?.surface ? { id, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start' } } : { id, room: room.id, at: [Math.round(to[0]), Math.round(to[1])] });
    },
  };

  useEffect(() => {
    if (!frame) return;
    frame.setRibbon(TABS.map(tb => ({ id: 'bath-' + tb, label: TAB_LABEL[tb][locale], groups: [{ id: 'insert', label: t('Wstaw', 'Insert'), commands: (tb === 'furnishing' ? FIXTURES.map(f => ({ id: f.key, label: f[locale] })) : tb === 'plumbing' ? PLUMB.map(k => ({ id: k.kind, label: k[locale] })) : tb === 'lighting' ? ELEC.map(k => ({ id: k.kind, label: k[locale] })) : []).map(c => ({ ...c, icon: 'M12 5v14M5 12h14', active: tab === tb && tool === c.id, disabled: readOnly || !members[tb], onClick: () => { setTab(tb); setTool(c.id); } })) }] })));
    frame.setStatus([{ id: 'room', text: room ? roomLabel(room) : t('brak pomieszczenia', 'no room') }, { id: 'req', text: `${v.openRequests.length} ${t('otwartych zapotrzebowań', 'open requests')}`, tone: v.openRequests.length ? 'warning' : 'success' }, ...(missing.length ? [{ id: 'miss', text: `${t('brak składników', 'missing')}: ${missing.map(r => TAB_LABEL[r as Tab]?.[locale] ?? r).join(', ')}`, tone: 'warning' as const }] : [])]);
  }, [frame, tab, tool, readOnly, locale, room?.id, v.openRequests.length, missing.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!room) {
    const choices = roomsByPurpose(v.ctx.rooms, 'bathroom');
    return <div className="page ba"><div className="card empty">
      {choices.length ? <>
        <p>{t('Które pomieszczenie to łazienka? Żadna nazwa nie wskazuje łazienki ani WC – wybierz:', 'Which room is the bathroom? No room is named bathroom or WC – choose:')}</p>
        <div className="ba-rooms" role="group" aria-label={t('Pomieszczenia', 'Rooms')}>{choices.map(r => <button key={r.id} className="btn sm" disabled={readOnly} onClick={() => chooseRoom(r.id)}>{r.id} · {r.name}</button>)}</div>
      </> : <p>{t('Brak pomieszczenia. Połącz wejście „Pomieszczenie” (rzut kondygnacji lub model budynku).', 'No room. Connect the “Room” input (floor plan or building model).')}</p>}
    </div></div>;
  }
  const b = bbox(room.polygon);
  const n = (x: number) => Math.round(x).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB');
  const palette = tab === 'furnishing' ? FIXTURES.map(f => ({ id: f.key, label: f[locale] })) : tab === 'plumbing' ? PLUMB.map(k => ({ id: k.kind, label: k[locale] })) : tab === 'lighting' ? ELEC.map(k => ({ id: k.kind, label: k[locale] })) : [];
  const tabRequests = v.openRequests.filter(r => (tab === 'lighting' ? ['socket', 'data'] : tab === 'plumbing' ? ['water_cold', 'water_hot', 'waste'] : []).includes(r.kind));
  const at = (urn: string, p: Pt): Pt => (drag?.urn === urn ? add(p, drag.d) : p);

  return (
    <div className={'page ba' + (isPhone ? ' phone' : '')}>
      <style>{KIT_CSS}</style>
      <div className="ba-head">
        <div role="tablist" aria-label={t('Narzędzia łazienki', 'Bathroom tools')} className="ba-tabs">
          {TABS.map(tb => <button key={tb} role="tab" aria-selected={tab === tb} className={'btn sm' + (tab === tb ? ' on' : '')} onClick={() => { setTab(tb); setTool(null); }}>{TAB_LABEL[tb][locale]}{members[tb] ? '' : ' ○'}</button>)}
        </div>
        <label className="ba-roomsel">{t('Pomieszczenie', 'Room')} <select value={room.id} disabled={readOnly} onChange={e => chooseRoom(e.target.value)}>
          {roomsByPurpose(v.ctx.rooms, 'bathroom').map(r => <option key={r.id} value={r.id}>{r.id} · {r.name}</option>)}</select></label>
        {v.guessed && v.ctx.rooms.length > 1 && <span className="meta">{t('dobrane po nazwie', 'picked by name')}</span>}
        <span className="meta">{t('sufit', 'ceiling')} {n(room.clearHeight)} mm · {t('zaznaczenie wspólne dla wszystkich kart', 'one selection across tabs')}</span>
      </div>
      {missing.length > 0 && <div className="card ba-missing" role="status">
        <span>{t('Brakuje składników zestawu', 'Missing members')}: {missing.map(r => TAB_LABEL[r as Tab]?.[locale] ?? r).join(', ')}.</span>
        {transact ? <button className="btn sm" disabled={readOnly} onClick={fitOut}>{t('Utwórz zestaw „Łazienka – wykończenie”', 'Create the “Bathroom fit-out” set')}</button> : <span className="meta">{t('Użyj szablonu „Łazienka – wykończenie” w Obszarze roboczym.', 'Use the “Bathroom fit-out” template in the workspace.')}</span>}
      </div>}
      <div className="ba-grid">
        <section className={'card ba-plan' + (tool ? ' placing' : '')} ref={host} aria-label={t('Rzut łazienki', 'Bathroom plan')}
          onPointerDown={e => { down.current = [e.clientX, e.clientY]; }}
          onPointerUp={e => { const d0 = down.current; down.current = null; if (!tool && d0 && Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) <= 4) { const el = (typeof document !== 'undefined' ? document.elementFromPoint(e.clientX, e.clientY) : null)?.closest?.('[data-req]'); const hit = el && tabRequests.find(r => r.urn === el.getAttribute('data-req')); if (hit) resolve(hit); return; } if (!tool || !d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 4 || (e.target as Element).closest?.('[data-id]')) return; const p = clientToPlan(host.current, e.clientX, e.clientY); if (p) placeAt(p); }}>
          <div className="ba-palette" role="toolbar" aria-label={t('Wstaw', 'Insert')}>
            {palette.map(c => <button key={c.id} className={'btn sm' + (tool === c.id ? ' on' : '')} aria-pressed={tool === c.id} disabled={readOnly || !members[tab]} onClick={() => setTool(tool === c.id ? null : c.id)}>{c.label}</button>)}
            {tool && <span className="meta">{t('Kliknij przy ścianie.', 'Click near a wall.')}</span>}
          </div>
          <Viewport initial={fitView(b, 0.15)} className="ba-vp" label={t('Rzut', 'Plan')} onSelect={id => select(id ? [id] : [])} tools={tools}>
            {api => <g>
              <RoomsPlan ctx={{ ...v.ctx, rooms: [room] }} px={api.px} activeRoom={room.id} />
              {v.placements.map(p => p.footprint && <polygon key={p.urn} data-id={p.urn} points={pts(p.footprint.map(q => at(p.urn, q)))} className={'ba-fix' + (p.urn === sel ? ' sel' : '') + (tab === 'furnishing' ? ' active' : '')} strokeWidth={api.px(p.urn === sel ? 2.5 : 1.3)}><title>{p.label}</title></polygon>)}
              {v.placements.map(p => { const c = at(p.urn, [p.transform.x_mm, p.transform.y_mm]); return <text key={'t' + p.urn} x={c[0]} y={c[1]} fontSize={api.px(10)} textAnchor="middle" className="ba-lbl">{p.label}</text>; })}
              {v.points.map(p => { const c = at(p.urn, p.position); return <g key={p.urn} data-id={p.urn} className={'ba-pt' + (p.urn === sel ? ' sel' : '')}><circle cx={c[0]} cy={c[1]} r={api.px(7)} stroke={KIND_COLOR[p.kind] ?? '#111827'} strokeWidth={api.px(2)} fill={p.kind === 'waste' ? '#4B5563' : '#fff'} /><text x={c[0] + api.px(9)} y={c[1] - api.px(9)} fontSize={api.px(9)} className="ba-lbl">{lastSeg(p.urn)} h{n(p.height_mm)}</text></g>; })}
              {tabRequests.map(r => { const w = wallOf(room, r.surface ? lastSeg(r.surface).split('.').pop() : undefined); const c = w && r.u_mm !== undefined ? onWall(w, r.u_mm, 120) : r.position; return <g key={r.urn} className="ba-req" data-req={r.urn} role="button" tabIndex={0} aria-label={`${t('Zapotrzebowanie', 'Request')}: ${r.label ?? r.kind}`} onClick={() => resolve(r)} onKeyDown={e => { if (e.key === 'Enter') resolve(r); }}><circle cx={c[0]} cy={c[1]} r={api.px(10)} strokeWidth={api.px(1.5)} /><text x={c[0]} y={c[1]} fontSize={api.px(12)} textAnchor="middle" dominantBaseline="central">?</text><title>{r.label}</title></g>; })}
            </g>}
          </Viewport>
        </section>
        <aside className="card ba-side">
          {tab === 'cladding' ? <Cladding v={v} room={room} t={t} has={!!members.cladding} readOnly={readOnly} catalogue={catalogue} blobUrl={props.blobUrl} onAssign={assignProduct} /> : <>
            {selPlacement ? <div className="ba-insp">
              <h2>{selPlacement.label} <span className="meta">{lastSeg(selPlacement.urn)} · {t('w składniku', 'in')} {members.furnishing}</span></h2>
              {selPlacement.host && <NumIn label={`${t('Oś od narożnika', 'Axis from corner')} (${lastSeg(selPlacement.host.surface)})`} value={selPlacement.host.u_mm} disabled={readOnly} onSet={x => send('furnishing', CMD.furnishing.setOffset, { id: lastSeg(selPlacement.urn), u: x })} />}
              <NumIn label={t('Wysokość montażu', 'Mounting height')} value={selPlacement.transform.z_mm} disabled={readOnly} onSet={x => send('furnishing', CMD.furnishing.setHeight, { id: lastSeg(selPlacement.urn), z: x })} />
              <div className="ba-row"><button className="btn sm" disabled={readOnly} onClick={() => send('furnishing', CMD.furnishing.rotate, { id: lastSeg(selPlacement.urn), rot: 180 })}>{t('Obróć 180°', 'Rotate 180°')}</button>
                <button className="btn sm danger" disabled={readOnly} onClick={() => { send('furnishing', CMD.furnishing.remove, { id: lastSeg(selPlacement.urn) }); select([]); }}>{t('Usuń', 'Delete')}</button></div>
            </div> : selPoint ? <div className="ba-insp">
              <h2>{selPoint.label ?? selPoint.kind} <span className="meta">{lastSeg(selPoint.urn)} · {members[roleOfUrn(selPoint.urn) ?? 'plumbing']}</span></h2>
              {selPoint.u_mm !== undefined && <NumIn label={`${t('Od narożnika', 'From corner')} ${selPoint.corner ?? ''}`} value={selPoint.u_mm} disabled={readOnly} onSet={x => { const r = roleOfUrn(selPoint.urn); if (r) send(r, r === 'plumbing' ? CMD.plumbing.set : CMD.lighting.set, { id: lastSeg(selPoint.urn), u: x, from: 'start' }); }} />}
              <NumIn label={t('Wysokość od posadzki', 'Height above floor')} value={selPoint.height_mm} disabled={readOnly} onSet={x => { const r = roleOfUrn(selPoint.urn); if (r) send(r, r === 'plumbing' ? CMD.plumbing.set : CMD.lighting.set, { id: lastSeg(selPoint.urn), height: x }); }} />
              <button className="btn sm danger" disabled={readOnly} onClick={() => { const r = roleOfUrn(selPoint.urn); if (r) send(r, r === 'plumbing' ? CMD.plumbing.remove : CMD.lighting.remove, { id: lastSeg(selPoint.urn) }); select([]); }}>{t('Usuń', 'Delete')}</button>
            </div> : <p className="meta">{t('Wybierz element albo narzędzie. Zmiany trafiają do składników zestawu (jedno cofanie).', 'Select an item or a tool. Edits go to the member components (one undo stack).')}</p>}
            <h3>{t('Zapotrzebowanie', 'Requests')} ({tabRequests.length})</h3>
            <ul className="ba-list">{tabRequests.map(r => <li key={r.urn}><span>? {r.label ?? r.kind} · h {n(r.height_mm)}</span><button className="btn sm" disabled={readOnly || !members[tab === 'lighting' ? 'lighting' : 'plumbing']} onClick={() => resolve(r)}>{t('Umieść', 'Place')}</button></li>)}</ul>
          </>}
          <h3>{t('Stan', 'Status')}</h3>
          <ul className="ba-list">{((outputs.summary as { rows?: { id: string; cells: { item: string; item_en: string; count: number } }[] })?.rows ?? []).map(r => <li key={r.id}><span>{locale === 'pl' ? r.cells.item : r.cells.item_en}</span><b>{r.cells.count}</b></li>)}</ul>
        </aside>
      </div>
      <details className="card ba-drawing"><summary>{t('Rysunek zestawu', 'Combined drawing')}</summary><Drawing2DView d={outputs.view as never} label={t('Rzut łazienki', 'Bathroom plan')} /></details>
    </div>);
}

interface CatProduct { urn: string; name: string; category?: string; sku?: string; nominal?: string; color?: string; image?: string }
interface Catalogue { products: CatProduct[]; library?: string; connected: boolean }
/** Products the bathroom's cladding can use: its `products` connection (library output), else the first Product
 *  library in the workspace (choosing a product then also connects it to the cladding). Read-only, via outputOf. */
function productCatalogue(project: EditorProps['project'], cladding: string | undefined, outputOf: EditorProps['outputOf']): Catalogue {
  if (!outputOf) return { products: [], connected: false };
  const cl = cladding ? project.components[cladding] : undefined;
  const k = cl?.component.connectors.find(c => c.target.port === 'products');
  const libId = k ? (typeof k.source.component === 'string' ? k.source.component : (k.source.component as { id: string }).id) : Object.keys(project.components).find(id => project.components[id]?.component.type.id === 'myhouse.library');
  if (!libId) return { products: [], connected: false };
  const payload = outputOf(libId, k?.source.port ?? 'products') as { products?: Record<string, unknown>[]; product?: Record<string, unknown> } | undefined;
  const list = payload?.products ?? (payload?.product ? [payload.product] : []);
  const products = list.map(p => {
    const img = (p.texture as { blob?: string } | undefined)?.blob ?? (p.assets as { kind: string; blob: string }[] | undefined)?.find(a => a.kind === 'texture' || a.kind === 'image')?.blob;
    return { urn: String(p.urn), name: String(p.name ?? p.urn), ...(p.category ? { category: String(p.category) } : {}), ...(p.sku ? { sku: String(p.sku) } : {}), ...(p.nominal ? { nominal: String(p.nominal) } : {}), ...(typeof p.color === 'string' ? { color: p.color } : {}), ...(img ? { image: img } : {}) };
  });
  return { products, library: libId, connected: !!k };
}

const FINISH_CATS = ['tile', 'stone', 'board', 'panel', 'paint', 'plaster', 'wallpaper', 'carpet', 'ceiling', 'trim'];
/** Library categories (Product@1 category codes) as the chips show them – every code, so no English code leaks. */
const CAT_PL: Record<string, string> = { tile: 'Płytki', stone: 'Kamień', board: 'Deski / panele', panel: 'Panele ścienne', paint: 'Farby', plaster: 'Tynki', wallpaper: 'Tapety', carpet: 'Wykładziny', ceiling: 'Sufity', trim: 'Listwy',
  material: 'Materiały', fixture: 'Armatura i ceramika', furniture: 'Meble', lighting: 'Oświetlenie', appliance: 'AGD', door: 'Drzwi', window: 'Okna', other: 'Inne' };

function Cladding({ v, room, t, has, readOnly, catalogue, blobUrl, onAssign }: { v: ReturnType<typeof view>; room: NonNullable<ReturnType<typeof view>['room']>; t: (pl: string, en: string) => string; has: boolean; readOnly: boolean; catalogue: Catalogue; blobUrl?: (p: string) => string; onAssign(surfaces: string[], urn: string): void }) {
  const [product, setProduct] = useState<CatProduct | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const surfaces = [...room.walls.map(w => ({ id: w.surface, label: `${t('Ściana', 'Wall')} ${lastSeg(w.surface).split('.').pop()} (${Math.round(w.length)} mm)` })), { id: `${room.id}.F`, label: t('Posadzka', 'Floor') }];
  const fin = (id: string) => finishProduct(v.finishes.find(s => s.surface === id || lastSeg(s.surface) === id));
  const nameOf = (urn: string) => catalogue.products.find(p => p.urn === urn || lastSeg(p.urn) === lastSeg(urn))?.name ?? lastSeg(urn);
  const cats = [...new Set(catalogue.products.map(p => p.category).filter((c): c is string => !!c))].sort((a, b) => (FINISH_CATS.indexOf(a) + 100) % 100 - (FINISH_CATS.indexOf(b) + 100) % 100);
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  const shown = catalogue.products.filter(p => (!cat || p.category === cat) && (!q.trim() || norm(`${p.name} ${p.sku ?? ''} ${p.nominal ?? ''} ${p.category ?? ''}`).includes(norm(q.trim())))).slice(0, 40);
  const assign = (surface: string) => { if (product) onAssign([surface], product.urn); };
  return (
    <div className="ba-insp">
      <h2>{t('Okładziny', 'Cladding')}</h2>
      {!has && <p className="meta">{t('Brak składnika „Okładziny” w zestawie.', 'No “Cladding” member.')}</p>}
      {catalogue.products.length ? <div className="ba-pick" role="group" aria-label={t('Wybór produktu z biblioteki', 'Choose a library product')}>
        <input type="search" value={q} placeholder={t('Szukaj produktu (nazwa, format, SKU)…', 'Search products (name, size, SKU)…')} aria-label={t('Szukaj produktu', 'Search products')} onChange={e => setQ(e.target.value)} disabled={readOnly || !has} />
        {cats.length > 1 && <div className="ba-cats">{['', ...cats].map(c => <button key={c || 'all'} className={'btn sm' + (cat === c ? ' on' : '')} aria-pressed={cat === c} onClick={() => setCat(c)}>{c ? CAT_PL[c] ?? c : t('Wszystkie', 'All')}</button>)}</div>}
        <ul className="ba-prods" role="listbox" aria-label={t('Produkty', 'Products')}>{shown.map(p => <li key={p.urn}>
          <button role="option" aria-selected={product?.urn === p.urn} className={product?.urn === p.urn ? 'on' : ''} disabled={readOnly || !has} onClick={() => setProduct(p)}>
            <span className="ba-sw" style={{ background: p.image && blobUrl ? `center/cover url(${JSON.stringify(blobUrl(p.image))})` : p.color ?? '#E5E7EB' }} aria-hidden="true" />
            <span>{p.name}<span className="meta">{[p.nominal, p.category ? CAT_PL[p.category] ?? p.category : undefined].filter(Boolean).join(' · ')}</span></span>
          </button></li>)}
          {!shown.length && <li className="meta">{t('Nic nie pasuje.', 'No match.')}</li>}</ul>
        {!catalogue.connected && <p className="meta">{t('Okładziny nie są jeszcze połączone z biblioteką – wybór produktu użyje biblioteki obszaru roboczego.', 'The cladding is not connected to a library yet – the workspace library is used.')}</p>}
      </div> : <p className="meta">{t('Brak biblioteki produktów w obszarze roboczym. Dodaj składnik „Biblioteka produktów” albo dodaj produkty w edytorze okładzin.', 'No product library in the workspace. Add a “Product library” component, or add products in the cladding editor.')}</p>}
      {product && <p className="ba-chosen"><span className="ba-sw" style={{ background: product.color ?? '#E5E7EB' }} aria-hidden="true" /> {t('Wybrany', 'Chosen')}: <b>{product.name}</b></p>}
      <ul className="ba-list">{surfaces.map(s => <li key={s.id}><span>{s.label}{fin(s.id) ? ` · ${nameOf(fin(s.id)!)}` : ''}</span>
        <button className="btn sm" disabled={readOnly || !has || !product} onClick={() => assign(s.id)}>{t('Przypisz', 'Assign')}</button></li>)}</ul>
      {product && <button className="btn sm" disabled={readOnly || !has} onClick={() => onAssign(room.walls.map(w => w.surface), product.urn)}>{t('Przypisz do wszystkich ścian', 'Assign to all walls')}</button>}
    </div>);
}

function NumIn({ label, value, onSet, disabled }: { label: string; value: number; onSet(v: number): void; disabled?: boolean }) {
  const [s, setS] = useState(String(value)); useEffect(() => setS(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => { const x = Number(s.replace(',', '.')); if (Number.isFinite(x) && x >= 0 && x !== value) onSet(x); };
  return <label className="ba-num">{label}<span><input value={s} disabled={disabled} inputMode="decimal" onChange={e => setS(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />mm</span></label>;
}
