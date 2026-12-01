// Floor plan editor (ported from ui/Plan.tsx + ui/Panels.tsx): 2D plan with select / drag wall
// (perpendicular to its axis) / drag opening (along its wall), snapping to parallel wall faces (10 px), grid
// 10 mm (Shift: 1 mm), live dimensions; inspector with claim stacks; dimension box with the measured-value
// decision. Pointer-up = one command. Writes only through `dispatch`.
import { useMemo, useState } from 'react';
import type { ClaimInput, EditorProps, Json, Parts } from '../../sdk';
import { claimForIntent, elementOf, fmtMm, inputPayloads, urnOf } from '../../sdk';
import { DecisionBar, InspectorHeader, InspectorRows, L, ParamRow, ProvenanceGlyph, ValueBox, Viewport, fitView, type ResistDecision } from '../../sdk/ui';
import { commands, moveCommandFor, resistanceOf } from './commands';
import { bounds, centroid, derive, face, wallById, wallRun } from './geometry';
import type { Measurements, P2 } from './model';
import { planData } from './plan-data';

interface Drag { kind: 'wall' | 'opening'; id: string; axis: 'x' | 'y'; delta: number; moved: boolean }
interface Pending { type: string; payload: Record<string, unknown>; expression?: string; reason: string }

const KIND: Record<string, { pl: string; en: string }> = {
  wall_core: { pl: 'Ściana konstrukcyjna', en: 'Structural wall' }, partition: { pl: 'Ścianka działowa', en: 'Partition' }, column: { pl: 'Słup', en: 'Column' },
  window: { pl: 'Okno', en: 'Window' }, door: { pl: 'Drzwi', en: 'Door' }, passage: { pl: 'Przejście', en: 'Passage' },
};
const byType = new Map(commands.map(c => [c.type, c]));

export default function FloorplanEditor({ component, locale, dispatch, selection, select, inputs }: EditorProps) {
  const t = L(locale);
  const { workspace, id: compId } = component.component;
  const parts = component.parts;
  const plan = useMemo(() => planData(parts, component.component.settings), [parts, component.component.settings]);
  const selected = selection.length ? elementOf(selection[0]) : null;
  const [hovered, setHovered] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const selectId = (id: string | null) => { setPending(null); select(id ? [urnOf(workspace, compId, id)] : []); };
  const send = (type: string, payload: Record<string, unknown>, claim: ClaimInput) => dispatch(type, payload as Json, { claim });
  const request = (type: string, payload: Record<string, unknown>, expression?: string) => {
    const claim: ClaimInput = { status: 'assumed', ...(expression ? { expression } : {}) };
    const r = resistanceOf(parts, type, payload, undefined);
    if (r) { setPending({ type, payload, expression, reason: r === 'measured' ? t('Ta wartość jest zmierzona na budowie.', 'This value was measured on site.') : t('Ta wartość dotyczy zamówionego elementu.', 'This value belongs to an ordered element.') }); return; }
    send(type, payload, claim);
  };
  const decide = (choice: ResistDecision) => {
    const p = pending; setPending(null);
    if (p && choice !== 'cancel') send(p.type, p.payload, claimForIntent(choice, p.expression));
  };

  // live preview while dragging: apply the command locally (deliberate change, so the preview always moves)
  const shownParts: Readonly<Parts> = useMemo(() => {
    if (!drag?.moved || !drag.delta) return parts;
    const cmd = moveCommandFor(parts, drag.id, drag.delta), def = cmd && byType.get(cmd.type);
    if (!cmd || !def) return parts;
    try { return def.apply({ component: component.component, at: '1970-01-01T00:00:00Z', author: 'owner', claim: { status: 'assumed', intent: 'change' } }, parts, cmd.payload as never).parts; } catch { return parts; }
  }, [parts, drag, component.component]);
  const shown = useMemo(() => (shownParts === parts ? plan : planData(shownParts, component.component.settings)), [shownParts, parts, plan, component.component.settings]);
  const d = useMemo(() => derive(shown), [shown]);
  const before = useMemo(() => (shown === plan ? null : derive(plan)), [shown, plan]);
  const initial = useMemo(() => fitView(bounds(plan, derive(plan)), 0.15), []); // eslint-disable-line react-hooks/exhaustive-deps

  const snapDelta = (id: string, raw: number, shift: boolean, radius: number): number => {
    const step = shift ? 1 : 10, w = wallById(plan, id);
    if (!w) return Math.round(raw / step) * step;
    const run = new Set(wallRun(plan, id).map(x => x.id));
    let best: number | null = null;
    for (const o of plan.walls) {
      if (run.has(o.id) || o.axis !== w.axis) continue;
      for (const tf of [face(o, -1), face(o, 1)]) for (const wf of [face(w, -1), face(w, 1)]) {
        const cand = tf - wf;
        if (Math.abs(cand - raw) < radius && (best === null || Math.abs(cand - raw) < Math.abs(best - raw))) best = cand;
      }
    }
    return best !== null ? Math.round(best * 10) / 10 : Math.round(raw / step) * step;
  };

  const run = useMemo(() => new Set(selected ? wallRun(plan, selected).map(w => w.id) : []), [plan, selected]);
  const cls = (id: string, base: string) => base + (id === selected ? ' sel' : run.has(id) ? ' run' : id === hovered ? ' hov' : '');
  const path = (pts: P2[]) => 'M' + pts.map(p => p.join(',')).join('L') + 'Z';
  const hover = (id: string | null) => () => setHovered(id);

  const w = selected ? wallById(plan, selected) : undefined, o = selected ? plan.openings.find(x => x.id === selected) : undefined;
  const r = selected ? plan.rooms.find(x => x.id === selected) : undefined, f = selected ? plan.frozen.find(x => x.id === selected) : undefined;

  const onKey = (e: React.KeyboardEvent) => {
    if (!selected || (!w && !o) || (e.target as HTMLElement).tagName === 'INPUT') return;
    const step = e.shiftKey ? 1 : 10;
    const axis = w ? (w.axis === 'x' ? 'y' : 'x') : (o!.axis ?? wallById(plan, o!.host)?.axis ?? 'x');
    const dir = axis === 'x' ? ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[e.key] : ({ ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key];
    if (!dir) return;
    e.preventDefault();
    const cmd = moveCommandFor(parts, selected, dir * step);
    if (cmd) request(cmd.type, cmd.payload);
  };

  const readings = inputPayloads<Measurements>(inputs, 'measurements').flatMap(m => m.readings);

  return (
    <div className="editor floorplan" tabIndex={0} onKeyDown={onKey}>
      <div className="plan-wrap">
        <Viewport initial={initial} className={'plan2d' + (drag?.moved ? ' dragging' : '')} label={t('Rzut kondygnacji', 'Floor plan')} onSelect={selectId}
          tools={{
            onElementDown: id => {
              if (id !== selected) return false;
              const wl = wallById(plan, id), op = plan.openings.find(x => x.id === id);
              if (wl) { setDrag({ kind: 'wall', id, axis: wl.axis === 'x' ? 'y' : 'x', delta: 0, moved: false }); return true; }
              if (op) { setDrag({ kind: 'opening', id, axis: op.axis ?? wallById(plan, op.host)?.axis ?? 'x', delta: 0, moved: false }); return true; }
              return false;
            },
            onToolMove: ({ dx, dy, shift, moved, scale }) => setDrag(g => {
              if (!g) return g;
              const raw = g.axis === 'x' ? dx : dy, step = shift ? 1 : 10;
              return { ...g, moved, delta: moved ? (g.kind === 'wall' ? snapDelta(g.id, raw, shift, 10 * scale) : Math.round(raw / step) * step) : 0 };
            }),
            onToolUp: () => {
              if (drag?.moved && drag.delta) { const cmd = moveCommandFor(parts, drag.id, drag.delta); if (cmd) request(cmd.type, cmd.payload); }
              setDrag(null);
            },
          }}>
          {({ px }) => {
            const labels: JSX.Element[] = [];
            for (const room of shown.rooms) {
              const g = d.rooms.get(room.id)!, [cx, cy] = centroid(g.polygon);
              const xs = g.polygon.map(p => p[0]), ys = g.polygon.map(p => p[1]);
              const fs = Math.min(px(13), (Math.max(...xs) - Math.min(...xs)) / Math.max(room.name.length * 0.6, 4), (Math.max(...ys) - Math.min(...ys)) / 3.2);
              const prev = before?.rooms.get(room.id)?.area_m2, diff = prev !== undefined ? g.area_m2 - prev : 0;
              labels.push(
                <g key={'l' + room.id} className="label">
                  <text x={cx} y={cy} fontSize={fs} textAnchor="middle">{room.name}</text>
                  <text x={cx} y={cy + fs * 1.3} fontSize={fs * 0.85} textAnchor="middle" className={Math.abs(diff) > 0.0005 ? 'sub changed' : 'sub'}>
                    {g.area_m2.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 2 })} m²{Math.abs(diff) > 0.0005 ? ` (${diff > 0 ? '+' : ''}${diff.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 2 })})` : ''}
                  </text>
                </g>);
            }
            const dims: JSX.Element[] = [];
            const rs = shown.rooms.find(x => x.id === selected);
            if (rs) d.rooms.get(rs.id)!.polygon.forEach((a, i, p) => {
              const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
              if (len > 300) dims.push(<text key={'d' + i} x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2} fontSize={px(12)} textAnchor="middle" className="dim">{fmtMm(len, locale)}</text>);
            });
            const wr = selected ? d.walls.get(selected) : undefined, ws = selected ? wallById(shown, selected) : undefined;
            if (wr && ws) dims.push(<text key="w" x={(wr[0] + wr[2]) / 2} y={wr[1] - px(10)} fontSize={px(12)} textAnchor="middle" className="dim">
              {t('oś', 'axis')} {fmtMm(ws.line.value, locale)} · {fmtMm(ws.thickness.value, locale)}{drag?.delta ? ` · Δ ${drag.delta > 0 ? '+' : ''}${fmtMm(drag.delta, locale)}` : ''}</text>);
            const or = selected ? d.openings.get(selected) : undefined;
            if (or) dims.push(<text key="o" x={(or[0] + or[2]) / 2} y={or[1] - px(10)} fontSize={px(12)} textAnchor="middle" className="dim">
              {fmtMm(Math.max(or[2] - or[0], or[3] - or[1]), locale)}{drag?.delta ? ` · Δ ${drag.delta > 0 ? '+' : ''}${fmtMm(drag.delta, locale)}` : ''}</text>);
            return (
              <g style={{ strokeWidth: px(1) }}>
                {shown.rooms.map(x => <path key={x.id} data-id={x.id} d={path(d.rooms.get(x.id)!.polygon)} className={cls(x.id, 'room')} onPointerEnter={hover(x.id)} onPointerLeave={hover(null)} />)}
                {shown.walls.map(x => { const q = d.walls.get(x.id)!; return <rect key={x.id} data-id={x.id} x={q[0]} y={q[1]} width={q[2] - q[0]} height={q[3] - q[1]} className={cls(x.id, 'wall ' + x.kind + (x.line.status === 'measured' ? ' measured' : ''))} onPointerEnter={hover(x.id)} onPointerLeave={hover(null)} />; })}
                {shown.frozen.map(x => <path key={x.id} data-id={x.id} d={path(x.footprint_mm as P2[])} className={cls(x.id, 'wall frozen')} />)}
                {shown.openings.map(x => {
                  const q = d.openings.get(x.id)!, horizontal = q[2] - q[0] >= q[3] - q[1], mid = horizontal ? (q[1] + q[3]) / 2 : (q[0] + q[2]) / 2;
                  return (
                    <g key={x.id} data-id={x.id} className={cls(x.id, 'opening ' + x.type)} onPointerEnter={hover(x.id)} onPointerLeave={hover(null)}>
                      <rect x={q[0]} y={q[1]} width={q[2] - q[0]} height={q[3] - q[1]} />
                      {x.type === 'window' && (horizontal ? <line x1={q[0]} x2={q[2]} y1={mid} y2={mid} strokeWidth={px(1.5)} /> : <line y1={q[1]} y2={q[3]} x1={mid} x2={mid} strokeWidth={px(1.5)} />)}
                    </g>);
                })}
                {labels}{dims}
              </g>);
          }}
        </Viewport>
        {pending ? <DecisionBar reason={pending.reason} locale={locale} onDecide={decide} /> : (
          <ValueBox locale={locale} resetKey={selected} disabled={!w && !o}
            target={w ? `${w.id} · ${t('oś', 'axis')} ${fmtMm(w.line.value, locale)}` : o ? `${o.id} · ${t('początek', 'start')} ${fmtMm(o.along.value, locale)}` : t('Zaznacz ścianę lub otwór', 'Select a wall or an opening')}
            onValue={v => {
              if (w) request(v.relative ? 'floorplan.moveWall' : 'floorplan.setWallLine', v.relative ? { wall: w.id, delta: v.value } : { wall: w.id, value: v.value }, v.expression);
              else if (o) request(v.relative ? 'floorplan.moveOpening' : 'floorplan.setOpeningParam', v.relative ? { opening: o.id, delta: v.value } : { opening: o.id, param: 'along', value: v.value }, v.expression);
            }} />)}
      </div>
      <aside className="inspector">
        {!selected && (
          <div className="props empty">
            <p>{t('Wybierz element w rzucie.', 'Select an element in the plan.')}</p>
            <p className="hint">{t('Zaznaczoną ścianę przeciągnij albo wpisz w polu wymiaru np. +52,6. Strzałki: 10 mm (Shift: 1 mm).', 'Drag the selected wall or type e.g. +52.6 in the dimension box. Arrows: 10 mm (Shift: 1 mm).')}</p>
          </div>)}
        {w && (() => {
          const runW = wallRun(plan, w.id), rect = d.walls.get(w.id)!;
          return (
            <div className="props">
              <InspectorHeader title={w.id} kind={KIND[w.kind][locale]} />
              <ParamRow label={t('Położenie osi', 'Axis position')} p={w.line} locale={locale} onSet={(v, e) => request('floorplan.setWallLine', { wall: w.id, value: v }, e)} />
              <ParamRow label={t('Grubość (rdzeń)', 'Thickness (core)')} p={w.thickness} locale={locale} onSet={(v, e) => request('floorplan.setThickness', { wall: w.id, value: v }, e)} />
              <InspectorRows rows={[
                [t('Długość', 'Length'), fmtMm(Math.max(rect[2] - rect[0], rect[3] - rect[1]), locale)],
                [t('Kierunek', 'Direction'), w.axis === 'x' ? t('poziomy (oś X)', 'horizontal (X)') : t('pionowy (oś Y)', 'vertical (Y)')],
                [t('Końce', 'Ends'), [w.start, w.end].map(e => ('attach' in e ? `${t('przy', 'at')} ${e.attach.wall}` : t('stały', 'fixed'))).join(' / ')],
                ...(runW.length > 1 ? [[t('Bieg ściany', 'Wall run'), runW.map(x => x.id).join(', ')] as [string, string]] : []),
                [t('Otwory', 'Openings'), plan.openings.filter(x => runW.some(s => s.id === x.host)).map(x => x.id).join(', ') || '—'],
                [t('Wysokość', 'Height'), `${fmtMm(w.z_bottom_mm, locale)} → ${fmtMm(w.z_top_mm, locale)}`],
              ]} />
              {w.provenance.note && <p className="note">{w.provenance.note}</p>}
            </div>);
        })()}
        {o && (
          <div className="props">
            <InspectorHeader title={o.id} kind={KIND[o.type][locale] + (o.label ? ' – ' + o.label : '')} />
            {(['along', 'width', 'sill', 'head'] as const).map(k => (
              <ParamRow key={k} label={{ along: t('Początek wzdłuż ściany', 'Start along wall'), width: t('Szerokość', 'Width'), sill: t('Dół (parapet)', 'Sill'), head: t('Góra (nadproże)', 'Head') }[k]}
                p={o[k]} locale={locale} onSet={(v, e) => request('floorplan.setOpeningParam', { opening: o.id, param: k, value: v }, e)} />))}
            <InspectorRows rows={[[t('Ściana', 'Wall'), o.host + (o.cross_mm ? t(' (własna oś)', ' (own axis)') : '')], [t('Pomieszczenia', 'Rooms'), o.rooms.map(n => 'R' + String(n).padStart(2, '0')).join(', ') || '—']]} />
          </div>)}
        {r && (
          <div className="props">
            <InspectorHeader title={`${r.id} · ${r.name}`}><ProvenanceGlyph status={r.provenance.status} locale={locale} /></InspectorHeader>
            <InspectorRows rows={[
              [t('Pole (model)', 'Area (model)'), `${d.rooms.get(r.id)!.area_m2.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 2 })} m²`],
              ...(r.reported_area_m2 !== undefined ? [[t('Pole (projekt)', 'Area (design)'), `${r.reported_area_m2} m²`] as [string, string]] : []),
              [t('Wysokość w świetle', 'Clear height'), r.clear_height_mm ? fmtMm(r.clear_height_mm, locale) : '—'],
              [t('Krawędzie przy ścianach', 'Edges bound to walls'), `${r.edges.filter(e => e.bind).length} / ${r.edges.length}`],
              [t('Otwory', 'Openings'), plan.openings.filter(x => x.rooms.includes(r.number)).map(x => x.id).join(', ') || '—'],
            ]} />
            <p className="hint">{t('Obrys pomieszczenia wynika ze ścian – przesuń ścianę, a pole przeliczy się samo.', 'The room outline follows the walls – move a wall and the area updates.')}</p>
          </div>)}
        {f && <div className="props"><InspectorHeader title={f.id} kind={t('zamrożona', 'frozen')} /><p className="note">{f.reason}</p></div>}
        {readings.length > 0 && (
          <details className="readings"><summary>{t('Pomiary z inwentaryzacji', 'Survey measurements')} ({readings.length})</summary>
            <ul>{readings.map(m => <li key={m.key}><ProvenanceGlyph status={m.status} locale={locale} variant="dot" /> {m.label}: <b>{fmtMm(m.value_mm, locale)}</b>{m.expression ? ` („${m.expression}”)` : ''}</li>)}</ul>
          </details>)}
      </aside>
    </div>);
}
