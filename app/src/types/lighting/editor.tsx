// Lighting & electrics editor (E22-F01, ux.md §4.17): insert tools, PN-EN 60617-style symbols, switching by
// dragging a switch onto a light (non-drag alternative: checkboxes in the inspector), circuits with load,
// furniture requests as hollow "?" resolved by placing a real point, simple lux estimate per room.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { L, Viewport, fitView, useIsPhone } from '../../sdk/ui';
import { type Analysis, type RPoint, type Req, analyze, symbolFor } from './compute';
import { type Pt, add, dist, nearestWall, onWall, roomAt, wallRot } from './kit';
import { KIT_CSS, RoomsPlan, clientToPlan, planBounds, pts } from './kitview';
import { DEFAULT_HEIGHT, KIND_LABEL, type LightingPart, PART, POINT_KINDS, type PointKind, type PlacementLoose } from './model';
import { type Shape, arcPath, placeShapes, symbolShapes } from './symbols';
import './lighting.css';

const WALL_KINDS: PointKind[] = ['wall_light', 'socket', 'switch', 'data', 'tv'];
type Drag = { id: string; d: Pt };

export function Shapes({ shapes, px, className }: { shapes: Shape[]; px(n: number): number; className?: string }) {
  return (
    <g className={className}>
      {shapes.map((s, i) => s.k === 'circle' ? <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.r} className={s.fill ? 'fill' : ''} strokeWidth={px(1.3)} />
        : s.k === 'line' ? <line key={i} x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} strokeWidth={px(1.3)} />
          : s.k === 'arc' ? <path key={i} d={arcPath(s)} strokeWidth={px(1.3)} fill="none" />
            : <text key={i} x={s.at[0]} y={s.at[1]} fontSize={s.size} textAnchor="middle">{s.t}</text>)}
    </g>);
}

export default function LightingEditor(props: EditorProps) {
  const { component, inputs, locale, dispatch, selection, select } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<LightingPart>(component.parts, PART);
  const a: Analysis = useMemo(() => analyze(part, inputs), [part, inputs]);
  const isPhone = useIsPhone();
  const [tool, setTool] = useState<PointKind | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const down = useRef<Pt | null>(null);
  const urn = (id: string) => `${component.component.workspace}/${component.component.id}#${id}`;
  const selId = selection.map(s => s.split('#').pop()!).find(id => part.points.some(p => p.id === id));
  const sel = a.points.find(x => x.p.id === selId);
  const pick = (id: string | null) => select(id ? [urn(id)] : []);
  const run = (type: string, payload: unknown) => { if (!readOnly) dispatch(type, payload as Json); };
  const placements = (inputs.placements ?? []).flatMap(x => ((x.payload as { placements?: PlacementLoose[] })?.placements ?? []));
  const openReq = a.requests.filter(r => !r.resolvedBy);

  const placeAt = (kind: PointKind, p: Pt) => {
    const room = roomAt(a.ctx, p); if (!room) { frame?.notify(t('Kliknij wewnątrz pomieszczenia', 'Click inside a room'), 'warning'); return; }
    if (WALL_KINDS.includes(kind)) { const nw = nearestWall(room, p)!; run('lighting.addPoint', { kind, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start' }, height: DEFAULT_HEIGHT[kind] }); }
    else run('lighting.addPoint', { kind, room: room.id, at: p });
  };
  const resolve = (q: Req) => {
    const kind: PointKind = q.r.kind === 'data' ? 'data' : 'socket';
    const room = q.room?.id ?? q.r.room.split('#').pop()!;
    run('lighting.resolveRequest', { kind, room, ...(q.host ? { host: q.host } : { at: q.r.position }), height: q.r.height_mm, resolves: q.r.urn, ...(q.r.label ? { label: q.r.label.split('–').pop()!.trim() } : {}) });
  };

  const tools = readOnly ? undefined : {
    onElementDown(id: string) { if (!part.points.some(p => p.id === id)) return false; pick(id); setDrag({ id, d: [0, 0] }); frame?.beginInteraction(); return true; },
    onToolMove(d: { dx: number; dy: number }) { setDrag(g => (g ? { ...g, d: [d.dx, d.dy] } : g)); },
    onToolUp() {
      const g = drag; setDrag(null); frame?.endInteraction();
      const x = g && a.points.find(p => p.p.id === g.id); if (!g || !x || Math.hypot(g.d[0], g.d[1]) < 1) return;
      const to = add(x.pos, g.d);
      // switching: a switch dropped onto a light (within 250 mm) toggles the link instead of moving
      if (x.p.kind === 'switch') {
        const target = a.points.find(p => (p.p.kind === 'light' || p.p.kind === 'wall_light') && dist(p.pos, to) < 250);
        if (target) { run('lighting.connectSwitch', { switch: x.p.id, light: target.p.id }); return; }
      }
      const room = roomAt(a.ctx, to) ?? x.room; if (!room) return;
      if (x.p.host) { const nw = nearestWall(room, to)!; run('lighting.movePoint', { id: x.p.id, room: room.id, host: { wall: nw.wall.id, u: Math.round(nw.u), from: 'start' } }); }
      else run('lighting.movePoint', { id: x.p.id, room: room.id, at: [Math.round(to[0]), Math.round(to[1])] });
    },
  };

  useEffect(() => {
    frame?.setStatus([
      { id: 'points', text: `${part.points.length} ${t('punktów', 'points')}` },
      ...a.circuits.map(c => ({ id: 'c' + c.c.id, text: `${c.c.id}: ${c.points.length} · ${Math.round(c.watts)} W`, tone: c.watts > c.capacity ? 'warning' as const : 'neutral' as const })),
      { id: 'req', text: `${openReq.length} ${t('otwartych zapotrzebowań', 'open requests')}`, tone: openReq.length ? 'warning' : 'success' },
    ]);
  }, [frame, part, openReq.length, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    frame?.setRibbon([{ id: 'electrical', label: t('Elektryka', 'Electrical'), groups: [
      { id: 'insert', label: t('Wstaw', 'Insert'), commands: POINT_KINDS.map(k => ({ id: k, label: KIND_LABEL[k][locale], icon: 'M12 5v14M5 12h14', active: tool === k, disabled: readOnly, onClick: () => setTool(tool === k ? null : k) })) },
    ] }]);
  }, [frame, tool, readOnly, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a.ctx.rooms.length) return <div className="page el"><div className="card empty"><p>{t('Brak pomieszczeń. Połącz wejście „Pomieszczenia” (i najlepiej „Rzut kondygnacji”).', 'No rooms. Connect “Rooms” (ideally also “Floor plan level”).')}</p></div></div>;
  const n = (v: number) => Math.round(v).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB');
  const moved = (x: RPoint): RPoint => (drag?.id === x.p.id ? { ...x, pos: add(x.pos, drag.d) } : x);

  return (
    <div className={'page el' + (isPhone ? ' phone' : '')}>
      <style>{KIT_CSS}</style>
      <div className="el-tools" role="toolbar" aria-label={t('Wstaw', 'Insert')}>
        {POINT_KINDS.map(k => <button key={k} className={'btn sm' + (tool === k ? ' on' : '')} aria-pressed={tool === k} disabled={readOnly} onClick={() => setTool(tool === k ? null : k)}>
          <svg width="22" height="22" viewBox="-260 -120 520 420" aria-hidden><Shapes shapes={symbolShapes(k, { count: 1 })} px={() => 18} className="el-sym" /></svg>{KIND_LABEL[k][locale]}</button>)}
        {tool && <span className="meta">{WALL_KINDS.includes(tool) ? t('Kliknij przy ścianie – punkt stanie na najbliższej ścianie.', 'Click near a wall – the point goes on the nearest wall.') : t('Kliknij w pomieszczeniu.', 'Click inside a room.')} <button className="btn sm" onClick={() => setTool(null)}>Esc</button></span>}
      </div>
      <div className="el-grid">
        <aside className="card el-side">
          <h2>{t('Obwody', 'Circuits')}</h2>
          <ul className="el-circ">
            {a.circuits.map(c => <li key={c.c.id} className={c.watts > c.capacity ? 'over' : ''}><b>{c.c.id}</b> {c.c.name}<span className="meta">{c.points.length} {t('pkt', 'pts')} · {n(c.watts)} W / {n(c.capacity)} W{c.c.breaker_A ? ` · B${c.c.breaker_A}` : ''}</span></li>)}
            {!a.circuits.length && <li className="meta">{t('Obwód L1 powstanie przy pierwszej oprawie lub łączeniu.', 'Circuit L1 is created with the first light or switching.')}</li>}
          </ul>
          <button className="btn sm" disabled={readOnly} onClick={() => run('lighting.addCircuit', { name: t('Gniazda', 'Sockets'), kind: 'sockets', breaker_A: 16 })}>{t('+ Obwód gniazd', '+ Socket circuit')}</button>
          <h2>{t('Zapotrzebowanie', 'Requests')} ({openReq.length})</h2>
          <ul className="el-req">
            {a.requests.map(q => <li key={q.r.urn} className={q.resolvedBy ? 'done' : ''}>
              <span>{q.resolvedBy ? '✓' : '?'} {q.r.label ?? q.r.kind} · h {n(q.r.height_mm)}</span>
              {q.resolvedBy ? <button className="link" onClick={() => pick(q.resolvedBy!)}>{q.resolvedBy}</button> : <button className="btn sm" disabled={readOnly} onClick={() => resolve(q)}>{t('Umieść gniazdo', 'Place outlet')}</button>}
            </li>)}
            {!a.requests.length && <li className="meta">{t('Brak – połącz wyjście „Zapotrzebowanie na przyłącza” z Wyposażenia.', 'None – connect “Service requests” from Furnishing.')}</li>}
          </ul>
          <h2>{t('Oświetlenie (szacunek)', 'Lighting (estimate)')}</h2>
          <ul className="el-lux">{a.lux.map(l => <li key={l.room.id}>{l.room.id}: {n(l.lux)} lx {l.lux >= l.target ? '✓' : '⚠'} <span className="meta">({t('cel', 'target')} {l.target})</span></li>)}</ul>
        </aside>
        <section className={'card el-plan' + (tool ? ' placing' : '')} ref={host} aria-label={t('Rzut instalacji', 'Installation plan')}
          onPointerDown={e => { down.current = [e.clientX, e.clientY]; }}
          onPointerUp={e => { const d0 = down.current; down.current = null; if (!tool && d0 && Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) <= 4) { const el = (typeof document !== 'undefined' ? document.elementFromPoint(e.clientX, e.clientY) : null)?.closest?.('[data-req]'); const hit = el && a.requests.find(q => q.r.urn === el.getAttribute('data-req')); if (hit) resolve(hit); return; } if (!tool || !d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 4 || (e.target as Element).closest?.('[data-id]')) return; const p = clientToPlan(host.current, e.clientX, e.clientY); if (p) placeAt(tool, p); }}>
          <Viewport initial={fitView(planBounds(a.ctx), 0.08)} className="el-vp" label={t('Rzut', 'Plan')} onSelect={id => pick(id && part.points.some(p => p.id === id) ? id : null)} tools={tools}>
            {api => (
              <g>
                <RoomsPlan ctx={a.ctx} px={api.px} />
                {placements.map(pl => pl.footprint ? <polygon key={pl.urn} points={pts(pl.footprint)} className="el-furn" strokeWidth={api.px(1)} /> : null)}
                {a.points.filter(x => x.placed && x.p.kind === 'switch').flatMap(s0 => { const s = moved(s0); return (s.p.controls ?? []).map(id => { const l = a.points.find(p => p.p.id === id); if (!l) return null; const m: Pt = [(s.pos[0] + l.pos[0]) / 2 + (l.pos[1] - s.pos[1]) * 0.15, (s.pos[1] + l.pos[1]) / 2 - (l.pos[0] - s.pos[0]) * 0.15]; return <path key={s.p.id + id} d={`M${s.pos[0]},${s.pos[1]} Q${m[0]},${m[1]} ${l.pos[0]},${l.pos[1]}`} className="el-arc" strokeWidth={api.px(1.2)} />; }); })}
                {a.points.filter(x => x.placed).map(x0 => { const x = moved(x0); return (
                  <g key={x.p.id} data-id={x.p.id} className={'el-pt' + (x.p.id === selId ? ' sel' : '')} role="button" aria-label={`${KIND_LABEL[x.p.kind][locale]} ${x.p.id}`}>
                    <circle cx={x.pos[0]} cy={x.pos[1]} r={api.px(12)} className="el-hit" />
                    <Shapes shapes={drag?.id === x.p.id ? placeShapes(symbolShapes(x.p.kind, { count: x.p.count, ...(x.p.letter ? { letter: x.p.letter } : {}) }), x.pos, x.wall ? x.rot : 0) : symbolFor(x)} px={api.px} className="el-sym" />
                    <text x={x.wall ? onWall(x.wall, x.u!, 340)[0] : x.pos[0] + 160} y={x.wall ? onWall(x.wall, x.u!, 340)[1] : x.pos[1] - 160} fontSize={api.px(10)} className="el-lbl" textAnchor="middle">{x.p.id}{x.wall ? ` h${n(x.height)}` : ''}</text>
                  </g>); })}
                {openReq.map(q => { const pos = q.wall && q.host ? onWall(q.wall, q.host.u) : q.r.position; return (
                  <g key={q.r.urn} className="el-request" data-req={q.r.urn} role="button" tabIndex={0} aria-label={`${t('Zapotrzebowanie', 'Request')}: ${q.r.label ?? q.r.kind}`} onClick={() => resolve(q)} onKeyDown={e => { if (e.key === 'Enter') resolve(q); }}>
                    <Shapes shapes={placeShapes(symbolShapes('request'), pos, q.wall ? wallRot(q.wall) : 0)} px={api.px} /><title>{q.r.label} – {t('kliknij, aby umieścić', 'click to place')}</title>
                  </g>); })}
              </g>)}
          </Viewport>
        </section>
        <aside className="card el-side">
          {sel ? <Inspector sel={sel} a={a} part={part} t={t} locale={locale} readOnly={readOnly} run={run} n={n} pick={pick} /> : <p className="meta">{t('Wybierz punkt. Przeciągnij łącznik na oprawę, aby je połączyć (linia przerywana).', 'Select a point. Drag a switch onto a light to link them (dashed line).')}</p>}
          <h3>{t('Uwagi', 'Issues')} ({a.findings.length})</h3>
          <ul className="el-find">{a.findings.map((f, i) => <li key={i} className={'sev-' + f.severity}>{f.message[locale]}</li>)}</ul>
        </aside>
      </div>
    </div>);
}

function NumIn({ label, value, onSet, disabled, unit = 'mm' }: { label: string; value: number; onSet(v: number): void; disabled?: boolean; unit?: string }) {
  const [v, setV] = useState(String(value)); useEffect(() => setV(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => { const x = Number(v.replace(',', '.')); if (Number.isFinite(x) && x >= 0 && x !== value) onSet(x); };
  return <label className="el-num">{label}<span><input value={v} disabled={disabled} inputMode="decimal" onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />{unit}</span></label>;
}

function Inspector({ sel, a, part, t, locale, readOnly, run, n, pick }: { sel: RPoint; a: Analysis; part: LightingPart; t: (pl: string, en: string) => string; locale: 'pl' | 'en'; readOnly: boolean; run(type: string, p: unknown): void; n(v: number): string; pick(id: string | null): void }) {
  const p = sel.p, id = p.id;
  const lights = a.points.filter(x => (x.p.kind === 'light' || x.p.kind === 'wall_light') && x.room?.id === sel.room?.id);
  return (
    <div className="el-insp">
      <h2>{KIND_LABEL[p.kind][locale]} <span className="meta">{id}</span></h2>
      {p.host && sel.wall && <NumIn label={`${t('Od narożnika', 'From corner')} ${sel.corner} (${sel.room?.id}.${sel.wall.id})`} value={p.host.u} disabled={readOnly} onSet={v => run('lighting.setPoint', { id, u: v })} />}
      <NumIn label={t('Wysokość od posadzki', 'Height above floor')} value={sel.height} disabled={readOnly} onSet={v => run('lighting.setPoint', { id, height: v })} />
      {p.kind !== 'switch' && p.kind !== 'data' && <NumIn label={t('Moc', 'Power')} unit="W" value={p.watts ?? 0} disabled={readOnly} onSet={v => run('lighting.setPoint', { id, watts: v })} />}
      {(p.kind === 'socket' || p.kind === 'switch') && <label className="el-num">{p.kind === 'socket' ? t('Krotność', 'Gangs') : t('Klawisze', 'Gangs')}<select value={p.count ?? 1} disabled={readOnly} onChange={e => run('lighting.setPoint', { id, count: Number(e.target.value) })}>{[1, 2, 3, 4].map(k => <option key={k} value={k}>{k}</option>)}</select></label>}
      <label className="el-num">{t('Obwód', 'Circuit')}<select value={p.circuit ?? ''} disabled={readOnly} onChange={e => run('lighting.assignCircuit', { points: [id], circuit: e.target.value || null })}><option value="">—</option>{part.circuits.map(c => <option key={c.id} value={c.id}>{c.id} {c.name}</option>)}</select></label>
      <label className="el-num">IP<select value={p.ip ?? ''} disabled={readOnly} onChange={e => run('lighting.setPoint', { id, ip: e.target.value || null })}><option value="">—</option>{['IP20', 'IP44', 'IP65', 'IP67'].map(k => <option key={k}>{k}</option>)}</select></label>
      {p.kind === 'switch' && <fieldset className="el-ctl"><legend>{t('Łączy oprawy', 'Switches lights')}</legend>
        {lights.map(l => <label key={l.p.id}><input type="checkbox" disabled={readOnly} checked={p.controls?.includes(l.p.id) ?? false} onChange={e => run('lighting.connectSwitch', { switch: id, light: l.p.id, on: e.target.checked })} /> {l.p.id} {KIND_LABEL[l.p.kind][locale]}</label>)}
        {!lights.length && <span className="meta">{t('Brak opraw w pomieszczeniu.', 'No lights in this room.')}</span>}</fieldset>}
      {p.resolves && <p className="meta">{t('Realizuje zapotrzebowanie', 'Fulfils request')} {p.resolves.split('#').pop()}</p>}
      <div className="el-row"><button className="btn sm danger" disabled={readOnly} onClick={() => { run('lighting.removePoint', { id }); pick(null); }}>{t('Usuń', 'Delete')}</button></div>
      <p className="meta">{n(sel.pos[0])}, {n(sel.pos[1])}</p>
    </div>);
}
