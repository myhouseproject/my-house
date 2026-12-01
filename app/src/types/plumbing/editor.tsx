// Plumbing editor (E23-F01): insert outlets/risers by clicking (wall kinds snap to the nearest finished face),
// drag to move, typed offset from the named corner and height from finished floor, requests from Furniture as
// hollow "?" resolved in one click, and the plumber's sheet preview (tab "Arkusz").
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { L, Viewport, fitView, useIsPhone } from '../../sdk/ui';
import { type Analysis, COLORS, type Req, type RPoint, analyze } from './compute';
import { type Pt, add, nearestWall, onWall, roomAt } from './kit';
import { Drawing2DView, KIT_CSS, RoomsPlan, clientToPlan, planBounds, pts } from './kitview';
import { DEFAULTS, KIND_LABEL, PART, POINT_KINDS, type PlacementLoose, type PlumbingPart, type PointKind } from './model';
import './plumbing.css';

const WALL_KINDS: PointKind[] = ['cold', 'hot', 'drain', 'wc'];

function Sym({ kind, at, px }: { kind: PointKind | 'request'; at: Pt; px(n: number): number }) {
  const c = kind === 'request' ? '#6D28D9' : COLORS[kind], w = px(1.5);
  if (kind === 'request') return <g className="wk-req-sym"><circle cx={at[0]} cy={at[1]} r={110} stroke={c} strokeWidth={w} fill="#fff" strokeDasharray={`${px(5)} ${px(3)}`} /><text x={at[0]} y={at[1] + 45} fontSize={130} fill={c} textAnchor="middle" fontWeight={700}>?</text></g>;
  if (kind === 'riser') return <g><circle cx={at[0]} cy={at[1]} r={90} stroke={c} strokeWidth={w} fill="#fff" /><circle cx={at[0]} cy={at[1]} r={50} stroke={c} strokeWidth={w} fill="none" /></g>;
  if (kind === 'wc' || kind === 'shower') return <g><rect x={at[0] - 70} y={at[1] - 70} width={140} height={140} stroke={c} strokeWidth={w} fill="#fff" /><line x1={at[0] - 70} y1={at[1] - 70} x2={at[0] + 70} y2={at[1] + 70} stroke={c} strokeWidth={w} /></g>;
  return <circle cx={at[0]} cy={at[1]} r={60} stroke={c} strokeWidth={w} fill={kind === 'drain' ? c : '#fff'} />;
}

export default function PlumbingEditor(props: EditorProps) {
  const { component, inputs, outputs, locale, dispatch, selection, select } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<PlumbingPart>(component.parts, PART);
  const a: Analysis = useMemo(() => analyze(part, inputs), [part, inputs]);
  const isPhone = useIsPhone();
  const [tool, setTool] = useState<PointKind | null>(null);
  const [tab, setTab] = useState<'plan' | 'sheet'>('plan');
  const [drag, setDrag] = useState<{ id: string; d: Pt } | null>(null);
  const host = useRef<HTMLDivElement>(null); const down = useRef<Pt | null>(null);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const selId = selection.map(s => s.split('#').pop()!).find(id => part.points.some(p => p.id === id));
  const sel = a.points.find(x => x.p.id === selId);
  const pick = (id: string | null) => select(id ? [urn(id)] : []);
  const run = (type: string, payload: unknown) => { if (!readOnly) dispatch(type, payload as Json); };
  const openReq = a.requests.filter(q => !q.resolvedBy);
  const placements = (inputs.placements ?? []).flatMap(x => ((x.payload as { placements?: PlacementLoose[] })?.placements ?? []));
  const n = (v: number) => Math.round(v).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB');

  const placeAt = (kind: PointKind, p: Pt) => {
    const room = roomAt(a.ctx, p); if (!room) { frame?.notify(t('Kliknij wewnątrz pomieszczenia', 'Click inside a room'), 'warning'); return; }
    if (WALL_KINDS.includes(kind)) { const nw = nearestWall(room, p)!; run('plumbing.addPoint', { kind, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start' } }); }
    else run('plumbing.addPoint', { kind, room: room.id, at: p });
  };
  const resolve = (q: Req) => run('plumbing.resolveRequest', { kind: q.kind, room: q.room?.id ?? q.r.room.split('#').pop()!, ...(q.host ? { host: q.host } : { at: q.r.position }), height: q.r.height_mm, resolves: q.r.urn, ...(q.r.label ? { label: q.r.label.split('–').pop()!.trim() } : {}) });
  const tools = readOnly ? undefined : {
    onElementDown(id: string) { if (!part.points.some(p => p.id === id)) return false; pick(id); setDrag({ id, d: [0, 0] }); frame?.beginInteraction(); return true; },
    onToolMove(d: { dx: number; dy: number }) { setDrag(g => (g ? { ...g, d: [d.dx, d.dy] } : g)); },
    onToolUp() {
      const g = drag; setDrag(null); frame?.endInteraction();
      const x = g && a.points.find(p => p.p.id === g.id); if (!g || !x || Math.hypot(g.d[0], g.d[1]) < 1) return;
      const to = add(x.pos, g.d); const room = roomAt(a.ctx, to) ?? x.room; if (!room) return;
      if (x.p.host) { const nw = nearestWall(room, to)!; run('plumbing.movePoint', { id: x.p.id, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start' } }); }
      else run('plumbing.movePoint', { id: x.p.id, room: room.id, at: [Math.round(to[0]), Math.round(to[1])] });
    },
  };
  useEffect(() => {
    frame?.setStatus([{ id: 'pts', text: `${part.points.length} ${t('punktów', 'points')}` }, { id: 'req', text: `${openReq.length} ${t('otwartych zapotrzebowań', 'open requests')}`, tone: openReq.length ? 'warning' : 'success' }]);
    frame?.setRibbon([{ id: 'plumbing', label: t('Wod-kan', 'Plumbing'), groups: [{ id: 'insert', label: t('Wstaw', 'Insert'), commands: POINT_KINDS.map(k => ({ id: k, label: KIND_LABEL[k][locale], icon: 'M12 5v14M5 12h14', active: tool === k, disabled: readOnly, onClick: () => setTool(tool === k ? null : k) })) }] }]);
  }, [frame, part.points.length, openReq.length, tool, readOnly, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a.ctx.rooms.length) return <div className="page wk"><div className="card empty"><p>{t('Brak pomieszczeń. Połącz wejście „Pomieszczenia” (i najlepiej „Rzut kondygnacji”).', 'No rooms. Connect “Rooms” (ideally also “Floor plan level”).')}</p></div></div>;
  const moved = (x: RPoint): Pt => (drag?.id === x.p.id ? add(x.pos, drag.d) : x.pos);

  return (
    <div className={'page wk' + (isPhone ? ' phone' : '')}>
      <style>{KIT_CSS}</style>
      <div className="wk-tools" role="toolbar" aria-label={t('Wstaw', 'Insert')}>
        <div role="tablist" className="wk-tabs">
          <button role="tab" aria-selected={tab === 'plan'} className={'btn sm' + (tab === 'plan' ? ' on' : '')} onClick={() => setTab('plan')}>{t('Rzut', 'Plan')}</button>
          <button role="tab" aria-selected={tab === 'sheet'} className={'btn sm' + (tab === 'sheet' ? ' on' : '')} onClick={() => setTab('sheet')}>{t('Arkusz hydraulika', 'Plumber’s sheet')}</button>
        </div>
        {tab === 'plan' && POINT_KINDS.map(k => <button key={k} className={'btn sm' + (tool === k ? ' on' : '')} aria-pressed={tool === k} disabled={readOnly} onClick={() => setTool(tool === k ? null : k)}>
          <svg width="20" height="20" viewBox="-130 -130 260 260" aria-hidden><Sym kind={k} at={[0, 0]} px={() => 14} /></svg>{KIND_LABEL[k][locale]}</button>)}
      </div>
      {tab === 'sheet' ? (
        <section className="card wk-sheet">
          <Drawing2DView d={outputs.sheet as never} label={t('Arkusz hydraulika', 'Plumber’s sheet')} />
          <table className="items"><thead><tr><th>{t('Punkt', 'Point')}</th><th>{t('Rodzaj', 'Kind')}</th><th>{t('Ściana', 'Wall')}</th><th className="r">{t('Od narożnika', 'From corner')}</th><th className="r">{t('Wys. od posadzki', 'Height')}</th><th className="r">DN</th></tr></thead>
            <tbody>{a.points.map(x => <tr key={x.p.id}><td>{x.p.id}</td><td>{KIND_LABEL[x.p.kind][locale]}{x.p.label ? ` – ${x.p.label}` : ''}</td><td>{x.wall ? `${x.room?.id}.${x.wall.id}` : x.room?.id ?? x.p.room}</td><td className="r num">{x.p.host ? `${n(x.p.host.u)} ${t('od', 'from')} ${x.corner}` : '—'}</td><td className="r num">{n(x.height)}</td><td className="r num">{x.p.dn ?? ''}</td></tr>)}</tbody></table>
        </section>
      ) : (
        <div className="wk-grid">
          <section className={'card wk-plan' + (tool ? ' placing' : '')} ref={host} aria-label={t('Rzut instalacji wod-kan', 'Plumbing plan')}
            onPointerDown={e => { down.current = [e.clientX, e.clientY]; }}
            onPointerUp={e => { const d0 = down.current; down.current = null; if (!tool && d0 && Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) <= 4) { const el = (typeof document !== 'undefined' ? document.elementFromPoint(e.clientX, e.clientY) : null)?.closest?.('[data-req]'); const hit = el && a.requests.find(q => q.r.urn === el.getAttribute('data-req')); if (hit) resolve(hit); return; } if (!tool || !d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 4 || (e.target as Element).closest?.('[data-id]')) return; const p = clientToPlan(host.current, e.clientX, e.clientY); if (p) placeAt(tool, p); }}>
            <Viewport initial={fitView(planBounds(a.ctx), 0.08)} className="wk-vp" label={t('Rzut', 'Plan')} onSelect={id => pick(id && part.points.some(p => p.id === id) ? id : null)} tools={tools}>
              {api => (
                <g>
                  <RoomsPlan ctx={a.ctx} px={api.px} />
                  {placements.map(pl => pl.footprint ? <polygon key={pl.urn} points={pts(pl.footprint)} className="wk-furn" strokeWidth={api.px(1)} /> : null)}
                  {a.points.filter(x => x.placed).map(x => { const at = moved(x); return (
                    <g key={x.p.id} data-id={x.p.id} className={'wk-pt' + (x.p.id === selId ? ' sel' : '')} role="button" aria-label={`${KIND_LABEL[x.p.kind][locale]} ${x.p.id}`}>
                      {x.p.id === selId && <circle cx={at[0]} cy={at[1]} r={api.px(16)} className="wk-halo" />}
                      <Sym kind={x.p.kind} at={at} px={api.px} />
                      <text x={x.wall ? onWall(x.wall, x.u!, 280)[0] : at[0] + 150} y={x.wall ? onWall(x.wall, x.u!, 280)[1] : at[1] - 150} fontSize={api.px(10)} className="wk-lbl" textAnchor="middle">{x.p.id} h{n(x.height)}</text>
                    </g>); })}
                  {openReq.map(q => { const at = q.wall && q.host ? onWall(q.wall, q.host.u, 130) : q.r.position; return (
                    <g key={q.r.urn} className="wk-req" data-req={q.r.urn} role="button" tabIndex={0} aria-label={`${t('Zapotrzebowanie', 'Request')}: ${q.r.label ?? q.r.kind}`} onClick={() => resolve(q)} onKeyDown={e => { if (e.key === 'Enter') resolve(q); }}>
                      <Sym kind="request" at={at} px={api.px} /><title>{q.r.label}</title></g>); })}
                </g>)}
            </Viewport>
          </section>
          <aside className="card wk-side">
            {sel ? (
              <div className="wk-insp">
                <h2>{KIND_LABEL[sel.p.kind][locale]} <span className="meta">{sel.p.id}</span></h2>
                {sel.p.host && sel.wall && <Num label={`${t('Od narożnika', 'From corner')} ${sel.corner} (${sel.room?.id}.${sel.wall.id}, ${t('lico gotowe', 'finished face')})`} value={sel.p.host.u} disabled={readOnly} onSet={v => run('plumbing.setPoint', { id: sel.p.id, u: v })} />}
                {sel.p.host && sel.wall && <button className="btn sm" disabled={readOnly} onClick={() => run('plumbing.setPoint', { id: sel.p.id, from: sel.p.host!.from === 'end' ? 'start' : 'end', u: Math.max(0, Math.round(sel.wall!.length - sel.p.host!.u)) })}>{t('Wymiaruj od', 'Dimension from')} {sel.p.host.from === 'end' ? sel.wall.corners[0] : sel.wall.corners[1]}</button>}
                <Num label={t('Wysokość osi od gotowej posadzki', 'Axis height above finished floor')} value={sel.height} disabled={readOnly} onSet={v => run('plumbing.setPoint', { id: sel.p.id, height: v })} />
                <Num label="DN" unit="" value={sel.p.dn ?? DEFAULTS[sel.p.kind].dn} disabled={readOnly} onSet={v => run('plumbing.setPoint', { id: sel.p.id, dn: Math.max(1, Math.round(v)) })} />
                {sel.p.resolves && <p className="meta">{t('Realizuje zapotrzebowanie', 'Fulfils request')} {sel.p.resolves.split('#').pop()}</p>}
                <button className="btn sm danger" disabled={readOnly} onClick={() => { run('plumbing.removePoint', { id: sel.p.id }); pick(null); }}>{t('Usuń', 'Delete')}</button>
              </div>) : <p className="meta">{t('Wybierz punkt albo narzędzie „Wstaw”. Punkty ścienne mierzone od narożnika po licu gotowej ściany.', 'Select a point or an Insert tool. Wall points are measured from a corner on the finished face.')}</p>}
            <h3>{t('Zapotrzebowanie', 'Requests')} ({openReq.length})</h3>
            <ul className="wk-list">{a.requests.map(q => <li key={q.r.urn} className={q.resolvedBy ? 'done' : ''}><span>{q.resolvedBy ? '✓' : '?'} {q.r.label ?? q.r.kind} · h {n(q.r.height_mm)}</span>{q.resolvedBy ? <span className="meta">{q.resolvedBy}</span> : <button className="btn sm" disabled={readOnly} onClick={() => resolve(q)}>{t('Umieść', 'Place')}</button>}</li>)}</ul>
            <h3>{t('Uwagi', 'Issues')}</h3>
            <ul className="wk-list">{a.findings.map((f, i) => <li key={i} className={'sev-' + f.severity}>{f.message[locale]}</li>)}</ul>
          </aside>
        </div>)}
    </div>);
}

function Num({ label, value, onSet, disabled, unit = 'mm' }: { label: string; value: number; onSet(v: number): void; disabled?: boolean; unit?: string }) {
  const [v, setV] = useState(String(value)); useEffect(() => setV(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => { const x = Number(v.replace(',', '.')); if (Number.isFinite(x) && x >= 0 && x !== value) onSet(x); };
  return <label className="wk-num">{label}<span><input value={v} disabled={disabled} inputMode="decimal" onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />{unit}</span></label>;
}
