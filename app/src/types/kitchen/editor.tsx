// Kitchen run editor (E21-F02-S01, ux.md §4.16): select a wall, define a run, insert modular units from the
// palette, reorder (buttons – the non-drag alternative), typed widths/heights; front elevation with the ceiling
// line and units over the clear height in red; plan with worktop and clearance zone.
import { useEffect, useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { L, Viewport, fitView, useIsPhone } from '../../sdk/ui';
import { type Analysis, type LRun, type LUnit, analyze } from './compute';
import { onWall } from './kit';
import { roomForPurpose, roomsByPurpose } from './rooms';
import { Drawing2DView, KIT_CSS, RoomsPlan, planBounds, pts } from './kitview';
import { BASE_TYPES, type KitchenPart, MODULE_WIDTHS, PART, UNIT_LABEL, UPPER_TYPES, type UnitType } from './model';
import './kitchen.css';

const PALETTE: [UnitType, number][] = [['base', 600], ['base', 400], ['base', 800], ['drawers', 600], ['sink', 800], ['hob', 600], ['dishwasher', 600], ['oven', 600], ['fridge', 600], ['tall', 600], ['filler', 150], ['wall', 600], ['wall', 400], ['wall', 800], ['hood', 600]];

export default function KitchenEditor(props: EditorProps) {
  const { component, inputs, outputs, locale, dispatch } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const readOnly = !!frame?.readOnly;
  const part = readPart<KitchenPart>(component.parts, PART);
  const a: Analysis = useMemo(() => analyze(part, inputs), [part, inputs]);
  const isPhone = useIsPhone();
  const [runId, setRunId] = useState<string | undefined>();
  const [unitId, setUnitId] = useState<string | undefined>();
  const [view, setView] = useState<'edit' | 'drawing'>('edit');
  const [focusRoom, setFocusRoom] = useState<string | undefined>();
  const lr = a.runs.find(r => r.run.id === runId) ?? a.runs[0];
  const sel = lr?.units.find(x => x.unit.id === unitId);
  const run = (type: string, payload: unknown) => { if (!readOnly) dispatch(type, payload as Json); };
  const n = (v: number) => Math.round(v).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB');
  const errs = a.findings.filter(f => f.severity === 'error').length;

  useEffect(() => {
    frame?.setStatus([{ id: 'runs', text: `${part.runs.length} ${t('ciągów', 'runs')} · ${part.runs.reduce((s, r) => s + r.base.length + r.upper.length, 0)} ${t('modułów', 'units')}` }, { id: 'err', text: `${errs} ${t('błędów', 'errors')}`, tone: errs ? 'danger' : 'success' }]);
  }, [frame, part, errs, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a.ctx.rooms.length) return <div className="page kt"><div className="card empty"><p>{t('Brak pomieszczeń. Połącz wejście „Pomieszczenia”.', 'No rooms. Connect “Rooms”.')}</p></div></div>;
  // the kitchen room: the current run's, the user's pick, else the one named kuchnia/aneks – never silently the first
  const kitchenRoom = lr?.room?.id ?? focusRoom ?? roomForPurpose(a.ctx.rooms, 'kitchen')?.id;
  const orderedRooms = roomsByPurpose(a.ctx.rooms, 'kitchen');
  const insert = (type: UnitType, width: number) => { if (lr) run('kitchen.insertUnit', { run: lr.run.id, type, width, ...(sel && sel.row === (UPPER_TYPES.includes(type) && type !== 'filler' ? 'upper' : 'base') ? { index: lr.run[sel.row].findIndex(u => u.id === sel.unit.id) + 1 } : {}) }); };

  return (
    <div className={'page kt' + (isPhone ? ' phone' : '')}>
      <style>{KIT_CSS}</style>
      <div className="kt-grid">
        <aside className="card kt-side">
          <h2>{t('Ściany', 'Walls')}</h2>
          {!kitchenRoom && <div className="kt-pickroom" role="group" aria-label={t('Pomieszczenie kuchni', 'Kitchen room')}>
            <p className="meta">{t('Które pomieszczenie to kuchnia? Żadna nazwa nie wskazuje kuchni – wybierz:', 'Which room is the kitchen? No room is named kitchen – choose:')}</p>
            {orderedRooms.map(r => <button key={r.id} className="btn sm" onClick={() => setFocusRoom(r.id)}>{r.id} · {r.name}</button>)}
          </div>}
          {orderedRooms.map(room => <details key={room.id + (room.id === kitchenRoom ? ':k' : '')} open={room.id === kitchenRoom}><summary>{room.id} · {room.name}</summary>
            <ul className="kt-walls">{room.walls.map(w => <li key={w.id}><span>{w.id} <span className="meta">{w.corners[0]}→{w.corners[1]} · {n(w.length)}</span></span>
              <button className="btn sm" disabled={readOnly} onClick={() => run('kitchen.addRun', { room: room.id, wall: w.id, start: 0 })}>{t('+ ciąg', '+ run')}</button></li>)}</ul></details>)}
          <h2>{t('Ciągi', 'Runs')}</h2>
          <ul className="kt-runs">{a.runs.map(r => <li key={r.run.id}><button className={'link' + (r === lr ? ' on' : '')} onClick={() => { setRunId(r.run.id); setUnitId(undefined); }}>{r.run.id} {r.run.label ?? ''} · {r.run.room}.{r.run.wall} · {n(r.end - r.run.start)} mm</button></li>)}
            {!a.runs.length && <li className="meta">{t('Wybierz ścianę i dodaj ciąg.', 'Pick a wall and add a run.')}</li>}</ul>
          {lr && <>
            <label className="kt-num">{t('Początek od narożnika', 'Start from corner')} {lr.wall?.corners[0]}<input key={lr.run.id + lr.run.start} defaultValue={lr.run.start} disabled={readOnly} inputMode="numeric" onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v !== lr.run.start) run('kitchen.setRun', { id: lr.run.id, start: v }); }} /></label>
            <button className="btn sm danger" disabled={readOnly} onClick={() => run('kitchen.removeRun', { id: lr.run.id })}>{t('Usuń ciąg', 'Delete run')}</button>
          </>}
          <h3>{t('Kontrole', 'Checks')}</h3>
          <ul className="kt-find">{a.findings.map((f, i) => <li key={i} className={'sev-' + f.severity}><button className="link" onClick={() => setUnitId(f.item)}>{f.message[locale]}</button></li>)}{!a.findings.length && <li className="meta">{t('Brak uwag.', 'No issues.')}</li>}</ul>
        </aside>
        <section className="kt-main">
          <div className="card kt-palette" role="toolbar" aria-label={t('Moduły', 'Modules')}>
            {PALETTE.map(([ty, w]) => <button key={ty + w} className="btn sm" disabled={readOnly || !lr} onClick={() => insert(ty, w)}>{UNIT_LABEL[ty][locale]} {w}</button>)}
            <span className="grow" />
            <button className={'btn sm' + (view === 'drawing' ? ' on' : '')} aria-pressed={view === 'drawing'} onClick={() => setView(view === 'edit' ? 'drawing' : 'edit')}>{view === 'edit' ? t('Rysunek frontów', 'Front drawing') : t('Edycja', 'Edit')}</button>
          </div>
          {view === 'drawing' ? <div className="card kt-elev"><Drawing2DView d={outputs.elevation as never} label={t('Widok frontów', 'Front elevation')} /></div>
            : lr?.placed ? <Elevation lr={lr} a={a} sel={unitId} onSel={setUnitId} t={t} /> : <div className="card empty"><p className="meta">{t('Dodaj ciąg na ścianie.', 'Add a run on a wall.')}</p></div>}
          <div className="card kt-plan">
            <Viewport initial={fitView(planBounds(a.ctx), 0.08)} className="kt-vp" label={t('Rzut', 'Plan')} onSelect={id => { if (id) setUnitId(id); }}>
              {api => <g>
                <RoomsPlan ctx={a.ctx} px={api.px} activeRoom={lr?.room?.id} />
                {a.runs.filter(r => r.placed).map(r => <g key={r.run.id}>
                  {r.zone && <polygon points={pts(r.zone)} className="kt-zone" strokeWidth={api.px(1)} />}
                  {r.worktops.map((w, i) => <polygon key={i} points={pts(w.footprint)} className="kt-wt" strokeWidth={api.px(1)} />)}
                  {r.units.filter(x => x.row === 'base').map(x => <polygon key={x.unit.id} data-id={x.unit.id} points={pts(x.footprint)} className={'kt-u' + (x.unit.id === unitId ? ' sel' : '')} strokeWidth={api.px(1.2)} />)}
                  {r.units.filter(x => x.row === 'upper').map(x => <polygon key={x.unit.id} data-id={x.unit.id} points={pts(x.footprint)} className={'kt-u up' + (x.unit.id === unitId ? ' sel' : '')} strokeWidth={api.px(1)} />)}
                  <text {...(() => { const p = onWall(r.wall!, r.run.start, -api.px(14)); return { x: p[0], y: p[1] }; })()} fontSize={api.px(10)} className="kt-lbl">{r.run.id}</text>
                </g>)}
              </g>}
            </Viewport>
          </div>
        </section>
        <aside className="card kt-side">
          {sel && lr ? <UnitInspector x={sel} lr={lr} t={t} locale={locale} readOnly={readOnly} run={run} n={n} onGone={() => setUnitId(undefined)} /> : <p className="meta">{t('Kliknij moduł w widoku frontów. Moduły wstawiane są za zaznaczonym.', 'Click a unit in the elevation. New units go after the selected one.')}</p>}
          <h3>{t('Wymiary systemu', 'System dimensions')}</h3>
          {(['plinth', 'body', 'worktop', 'upperBottom', 'tallHeight', 'clearanceFront'] as const).map(k => <label key={k} className="kt-num">{{ plinth: t('Cokół', 'Plinth'), body: t('Korpus dolny', 'Base body'), worktop: t('Blat', 'Worktop'), upperBottom: t('Spód szafek górnych', 'Wall units bottom'), tallHeight: t('Słupek (korpus)', 'Tall unit body'), clearanceFront: t('Wolne przed ciągiem', 'Free in front') }[k]}
            <input key={k + part.settings[k]} defaultValue={part.settings[k]} disabled={readOnly} inputMode="numeric" onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0 && v !== part.settings[k]) run('kitchen.setSettings', { [k]: v }); }} /></label>)}
        </aside>
      </div>
    </div>);
}

function Elevation({ lr, a, sel, onSel, t }: { lr: LRun; a: Analysis; sel?: string; onSel(id: string): void; t: (pl: string, en: string) => string }) {
  const w = lr.wall!, H = lr.room!.clearHeight, pad = 300;
  const bad = new Set(a.findings.filter(f => f.severity === 'error').map(f => f.item));
  const top = a.s.plinth + a.s.body;
  const maxZ = Math.max(H, ...lr.units.map(x => x.z1));
  return (
    <div className="card kt-elev">
      <svg viewBox={`${-pad} ${-pad - (maxZ - H)} ${w.length + 2 * pad} ${maxZ + 2 * pad}`} role="img" aria-label={t('Widok frontów', 'Front elevation')}>
        <rect x={0} y={0} width={w.length} height={H} className="kt-wall" />
        <line x1={-pad / 2} y1={0} x2={w.length + pad / 2} y2={0} className="kt-ceil" /><text x={w.length + 20} y={-20} className="kt-t">{t('sufit', 'ceiling')} {Math.round(H)}</text>
        {lr.room!.openings.filter(o => o.wall === w.id).map(o => <rect key={o.id} x={o.u0} y={H - o.head} width={o.u1 - o.u0} height={o.head - o.sill} className="kt-open" />)}
        {lr.worktops.map((wt, i) => <rect key={i} x={wt.u0} y={H - top - a.s.worktop} width={wt.u1 - wt.u0} height={a.s.worktop} className="kt-wtop" />)}
        {lr.units.map((x: LUnit) => <g key={x.unit.id} role="button" tabIndex={0} aria-label={`${x.unit.id} ${x.unit.width}`} onClick={() => onSel(x.unit.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onSel(x.unit.id); }} className={'kt-eu' + (bad.has(x.unit.id) ? ' bad' : '') + (x.unit.id === sel ? ' sel' : '') + (x.unit.type === 'filler' ? ' fill' : '')}>
          <rect x={x.u0 + 2} y={H - x.z1} width={x.unit.width - 4} height={x.z1 - x.z0} />
          <text x={(x.u0 + x.u1) / 2} y={H - (x.z0 + x.z1) / 2} textAnchor="middle" className="kt-t">{x.unit.id}</text>
          <text x={(x.u0 + x.u1) / 2} y={H - (x.z0 + x.z1) / 2 + 90} textAnchor="middle" className="kt-t small">{Math.round(x.unit.width)}</text>
        </g>)}
        <text x={0} y={H + 120} className="kt-t">{w.corners[0]}</text><text x={w.length} y={H + 120} className="kt-t" textAnchor="end">{w.corners[1]}</text>
      </svg>
    </div>);
}

function UnitInspector({ x, lr, t, locale, readOnly, run, n, onGone }: { x: LUnit; lr: LRun; t: (pl: string, en: string) => string; locale: 'pl' | 'en'; readOnly: boolean; run(type: string, p: unknown): void; n(v: number): string; onGone(): void }) {
  const row = lr.run[x.row], i = row.findIndex(u => u.id === x.unit.id);
  const types = x.row === 'base' ? BASE_TYPES : UPPER_TYPES;
  return (
    <div className="kt-insp">
      <h2>{x.unit.label ?? UNIT_LABEL[x.unit.type][locale]} <span className="meta">{x.unit.id}</span></h2>
      <p className="meta">{types.includes(x.unit.type) ? '' : '⚠'} {x.row === 'base' ? t('rząd dolny', 'base row') : t('rząd górny', 'upper row')} · {t('od', 'from')} {n(x.u0)} {t('do', 'to')} {n(x.u1)} mm · {t('góra', 'top')} {n(x.z1)} mm</p>
      <label className="kt-num">{t('Szerokość modułu', 'Module width')}<select value={MODULE_WIDTHS.includes(x.unit.width) ? x.unit.width : ''} disabled={readOnly} onChange={e => run('kitchen.setUnit', { run: lr.run.id, unit: x.unit.id, width: Number(e.target.value) })}>
        {!MODULE_WIDTHS.includes(x.unit.width) && <option value="">{x.unit.width}</option>}{MODULE_WIDTHS.map(w => <option key={w} value={w}>{w}</option>)}</select></label>
      <label className="kt-num">{t('Wysokość korpusu (puste = systemowa)', 'Body height (empty = system)')}<input key={x.unit.id + (x.unit.height ?? '')} defaultValue={x.unit.height ?? ''} disabled={readOnly} inputMode="numeric" onBlur={e => { const v = e.target.value.trim(); const num = Number(v); if (!v) { if (x.unit.height) run('kitchen.setUnit', { run: lr.run.id, unit: x.unit.id, height: null }); } else if (Number.isFinite(num) && num > 0 && num !== x.unit.height) run('kitchen.setUnit', { run: lr.run.id, unit: x.unit.id, height: num }); }} /></label>
      <div className="kt-row">
        <button className="btn sm" disabled={readOnly || i <= 0} onClick={() => run('kitchen.moveUnit', { run: lr.run.id, unit: x.unit.id, index: i - 1 })} aria-label={t('Przesuń w lewo', 'Move left')}>◀</button>
        <button className="btn sm" disabled={readOnly || i >= row.length - 1} onClick={() => run('kitchen.moveUnit', { run: lr.run.id, unit: x.unit.id, index: i + 1 })} aria-label={t('Przesuń w prawo', 'Move right')}>▶</button>
        <button className="btn sm danger" disabled={readOnly} onClick={() => { run('kitchen.removeUnit', { run: lr.run.id, unit: x.unit.id }); onGone(); }}>{t('Usuń', 'Delete')}</button>
      </div>
    </div>);
}
