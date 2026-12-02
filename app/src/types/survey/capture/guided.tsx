// Guided wall-by-wall Measure screen (ux-v2 S6p, spec §11, Phone.dc.html; E26-F01-S01/S02/S03): header "Measuring:
// <room>" with the save state, "Wall n of m", a progress bar, the room sketch with the current wall, one large numeric
// field, an instant plausibility line (opposite wall, else the plan), laser meter and photo, the primary "Save and go
// to wall n+1", and Back / Skip. Every reading goes to the phone's outbox first (drafts in localStorage); the flow
// sends them as one change when the room is done and the phone is online. English only (new v2 text).
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fmtNum } from '../../../sdk';
import type { Method, Reading } from '../model';
import type { PlanLevelLike, RoomGeom } from '../plan';
import { delta, evaluate, makeDraft, plausibility, roomSlots, slotId, wallSlots, type Draft, type Slot, type Unit } from './logic';
import { withoutLocation } from './photo';
import { ct, type CapKey } from './strings';

const METHOD_KEY = 'myhouse.capture.method', UNIT_KEY = 'myhouse.capture.guidedUnit';
const remember = (k: string, fallback: string) => { try { return (typeof window !== 'undefined' && window.localStorage.getItem(k)) || fallback; } catch { return fallback; } };
const keep = (k: string, v: string) => { try { if (typeof window !== 'undefined') window.localStorage.setItem(k, v); } catch { /* ignore */ } };
const ICON_CHECK = 'M5 12l5 5 9-10', ICON_WARN = 'M12 4l9 16H3zM12 10v4M12 17v.01', ICON_BACK = 'M15 5l-7 7 7 7';
const ICON_METER = 'M3 17L17 3l4 4L7 21H3zM12 8l2 2M9 11l1 1M15 5l2 2', ICON_PHOTO = 'M4 6h16v13H4zM4 16l4-4 3 3 4-5 5 6';
const Glyph = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>);

export type SaveState = 'none' | 'phone' | 'sent';
export interface GuidedRoomProps {
  room: RoomGeom;
  level?: PlanLevelLike;
  locale: 'pl' | 'en';
  tolerance: number;
  existing: Reading[];
  drafts: Draft[];
  author: string;
  online: boolean;
  saveState: SaveState;
  /** Errors / results of sending (role=status line). */
  message?: { kind: 'ok' | 'err'; text: string } | null;
  onSave(d: Draft): void;
  onBack(): void;
  /** The room is done (summary shown): the flow may send the outbox now. */
  onDone(done: boolean): void;
  onSend(): void;
  /** Store a photo in the project (local); returns its path. */
  stagePhoto?(f: File): Promise<string>;
  onReview?(): void;
  onOther(): void;
}

export function GuidedRoom(p: GuidedRoomProps) {
  const { room, locale, tolerance } = p;
  const thickness = (w: string) => p.level?.walls.find(x => (x.id ?? x.urn.split('#')[1]) === w)?.thickness_mm;
  const slots = useMemo(() => roomSlots(room, thickness), [room]); // eslint-disable-line react-hooks/exhaustive-deps
  const walls = useMemo(() => wallSlots(slots), [slots]);
  const extras = useMemo(() => slots.filter(s => s.group !== 'side'), [slots]);
  const values = new Map<string, number>();
  for (const r of [...p.existing, ...p.drafts]) if (r.target) values.set(slotId(r.target), r.value_mm);
  const firstOpen = walls.findIndex(w => !values.has(w.id));
  const [idx, setIdx] = useState(firstOpen < 0 ? 0 : firstOpen);
  const [phase, setPhase] = useState<'wall' | 'summary' | 'extra'>(firstOpen < 0 && walls.length ? 'summary' : 'wall');
  const [extra, setExtra] = useState<Slot | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const slot: Slot | undefined = phase === 'extra' ? extra ?? undefined : walls[idx];
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [unit, setUnit] = useState<Unit>(remember(UNIT_KEY, 'mm') as Unit);
  const [method, setMethod] = useState<Method>(remember(METHOD_KEY, 'tape') as Method);
  const [status, setStatus] = useState<Reading['status']>('measured');
  const [meterNote, setMeterNote] = useState(false);
  /** The photo of the CURRENT wall: `for` = the slot it was taken for (a late result for another wall is dropped). */
  const [photo, setPhoto] = useState<{ for: string; path?: string; busy?: boolean; error?: string } | null>(null);
  const slotRef = useRef<string | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const hintId = `${uid}-hint`, errId = `${uid}-err`;

  useEffect(() => { p.onDone(phase === 'summary'); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // a new wall: prefill its current value (correcting a wall), clear the per-wall state
  useEffect(() => {
    const v = slot ? values.get(slot.id) : undefined;
    setInput(v !== undefined ? fmtRaw(v, unit) : ''); setError(''); setMeterNote(false); setPhoto(null);
  }, [slot?.id, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  slotRef.current = phase === 'summary' ? undefined : slot?.id;
  const photoNow = photo && photo.for === slot?.id ? photo : null;
  const n = walls.length, num = idx + 1;
  const v = evaluate(input.replace(/\s+/g, ''), unit);
  const check = v && slot && phase === 'wall' ? plausibility(v.value, idx, walls, values, tolerance) : null;
  const extraDelta = v && slot && phase === 'extra' ? delta(v.value, slot.plan, tolerance) : null;
  const mm = (x: number) => `${fmtNum(x, locale, 0)} mm`;
  const T = (k: CapKey, vars?: Record<string, string | number>) => ct(locale, k, vars);
  const wallLabel = (i: number) => T('g.lengthOf', { n: i + 1 });
  const label = phase === 'extra' && slot ? slot.label[locale] : wallLabel(idx);

  const save = () => {
    if (!slot || photoNow?.busy) return;
    if (!v) { const ex = unit === 'mm' ? '2140' : unit === 'cm' ? '214' : '2,14'; setError(input.trim() ? T('g.notLength', { v: input }) : phase === 'extra' ? T('g.typeValue', { unit, ex }) : T('g.typeLength', { n: num, unit, ex })); inputRef.current?.focus(); return; }
    keep(METHOD_KEY, method); keep(UNIT_KEY, unit);
    const d = makeDraft({ slot, label: slot.label[locale], value: v.value, expression: v.expression, status, datum: slot.datum, method, room: room.id, by: p.author, at: new Date().toISOString(), seq: p.drafts.length + p.existing.length + 1,
      ...(photoNow?.path ? { note: T('g.photoNote', { path: photoNow.path }) } : {}) });
    p.onSave(d);
    setInput(''); setPhoto(null);
    if (phase === 'extra') { setPhase('summary'); setExtra(null); return; }
    const s = new Set(skipped); s.delete(slot.id); setSkipped(s);
    if (idx + 1 < n) setIdx(idx + 1); else setPhase('summary');
  };
  const skip = () => { if (!slot) return; setInput(''); setSkipped(new Set(skipped).add(slot.id)); if (idx + 1 < n) setIdx(idx + 1); else setPhase('summary'); };
  const back = () => { if (idx > 0) setIdx(idx - 1); };
  const pickPhoto = async (f: File | undefined) => {
    const forSlot = slot?.id;
    if (!f || !p.stagePhoto || !forSlot) return;
    setPhoto({ for: forSlot, busy: true });
    const done = (v: { path?: string; error?: string }) => { if (slotRef.current === forSlot) setPhoto({ for: forSlot, ...v }); };
    try { const clean = await withoutLocation(f); done({ path: await p.stagePhoto(clean) }); }
    catch { done({ error: T('g.photoError') }); }
  };

  const queued = p.drafts.length;
  const stateText = p.saveState === 'phone' ? T('g.savedPhone') : p.saveState === 'sent' ? T('g.sent') : '';
  const header = (
    <header className="cap-g-head">
      <div className="cap-g-bar">
        <button type="button" className="cap-g-icon" onClick={phase === 'extra' ? () => setPhase('summary') : p.onBack} aria-label={phase === 'extra' ? T('g.backRoom') : T('g.backRooms')}><Glyph d={ICON_BACK} size={22} /></button>
        <h1>{T('g.measuring', { room: room.name })}</h1>
        <span className={'cap-g-state' + (p.saveState === 'none' ? ' is-empty' : '')} role="status" data-testid="capture-save-state">{stateText && <><Glyph d={ICON_CHECK} size={16} />{stateText}</>}</span>
      </div>
      {phase !== 'extra' && (
        <div className="cap-g-progress">
          <span className="cap-g-sub" data-testid="capture-progress">
            {phase === 'summary' ? T('g.allDone', { m: n }) : T('g.wallOf', { n: num, m: n })}
            {queued > 0 && ' ' + (queued === 1 ? T('g.waitingOne') : T('g.waiting', { n: queued }))}
            {!p.online && ' ' + T('g.noSignal')}
          </span>
          <span className="cap-g-steps" role="progressbar" aria-label={T('g.progress')} aria-valuemin={0} aria-valuemax={n} aria-valuenow={walls.filter(w => values.has(w.id)).length}>
            {walls.map((w, i) => <span key={w.id} className={values.has(w.id) ? 'is-done' : phase === 'wall' && i === idx ? 'is-now' : skipped.has(w.id) ? 'is-skipped' : ''} />)}
          </span>
        </div>
      )}
    </header>
  );
  const sketch = (
    <div className="cap-g-sketchwrap">
      <GuidedSketch room={room} walls={walls} values={values} current={phase === 'wall' ? idx : -1} locale={locale} onPick={i => { setPhase('wall'); setIdx(i); }} />
    </div>
  );

  if (phase === 'summary') {
    const anyOver = walls.some((w, i) => { const val = values.get(w.id); const c = val !== undefined ? plausibility(val, i, walls, values, tolerance) : null; return c && !c.ok; });
    return (
      <div className="cap-g">
        {header}
        {sketch}
        <div className="cap-g-main">
          {p.message && <p className={'cap-g-msg ' + p.message.kind} role="status">{p.message.text}</p>}
          <h2 className="cap-g-h2">{T('g.walls')}</h2>
          <ul className="cap-g-list">
            {walls.map((w, i) => { const val = values.get(w.id); return (
              <li key={w.id}><button type="button" className="cap-g-row" onClick={() => { setPhase('wall'); setIdx(i); }}>
                <span>{T('g.wall', { n: i + 1 })}</span><b>{val !== undefined ? mm(val) : skipped.has(w.id) ? T('g.skipped') : T('g.notMeasured')}</b>
              </button></li>); })}
          </ul>
          {anyOver && <p className="cap-g-check is-warn"><Glyph d={ICON_WARN} />{T('g.someOver', { tol: mm(tolerance) })}</p>}
          <h2 className="cap-g-h2">{T('g.also')}</h2>
          <ul className="cap-g-list">
            {extras.map(s => { const val = values.get(s.id); return (
              <li key={s.id}><button type="button" className="cap-g-row" onClick={() => { setExtra(s); setPhase('extra'); }}>
                <span>{s.label[locale]}</span><b>{val !== undefined ? mm(val) : s.plan !== undefined ? T('g.planValue', { v: mm(s.plan) }) : '—'}</b>
              </button></li>); })}
            <li><button type="button" className="cap-g-row is-add" onClick={p.onOther}><span>{T('g.other')}</span></button></li>
          </ul>
          <div className="cap-g-actions">
            {queued > 0
              ? <button type="button" className="cap-g-primary" onClick={p.onSend} disabled={!p.online} aria-describedby={!p.online ? `${uid}-off` : undefined} data-testid="capture-send">{queued === 1 ? T('g.sendOne') : T('g.send', { n: queued })}</button>
              : <button type="button" className="cap-g-primary" onClick={p.onBack} data-testid="capture-next-room">{T('g.another')}</button>}
            {queued > 0 && !p.online && <p id={`${uid}-off`} className="cap-g-hint">{T('g.offlineSend')}</p>}
            {p.onReview && queued === 0 && p.saveState === 'sent' && <button type="button" className="cap-g-link" onClick={p.onReview}>{T('g.review')}</button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cap-g">
      {header}
      {phase === 'wall' && sketch}
      <div className="cap-g-main">
        {p.message && <p className={'cap-g-msg ' + p.message.kind} role="status">{p.message.text}</p>}
        <label className="cap-g-field" htmlFor={`${uid}-in`}>{label}</label>
        <span className={'cap-g-inputbox' + (error ? ' is-error' : '')}>
          <input id={`${uid}-in`} ref={inputRef} inputMode="decimal" autoComplete="off" enterKeyHint="next" value={input} data-testid="capture-value"
            aria-describedby={[error ? errId : '', hintId].filter(Boolean).join(' ')} aria-invalid={error ? true : undefined}
            onChange={e => { setInput(e.target.value.replace(/[^0-9.,+\- ]/g, '')); setError(''); }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
          <span className="cap-g-unit">{unit}</span>
        </span>
        {error && <p id={errId} className="cap-g-check is-error" role="alert">{error}</p>}
        <p id={hintId} className={'cap-g-check' + (check && !check.ok ? ' is-warn' : extraDelta?.over ? ' is-warn' : check || extraDelta ? ' is-ok' : '')} role="status" data-testid="capture-check">
          {check ? <><Glyph d={check.ok ? ICON_CHECK : ICON_WARN} /><span>{checkText(locale, check, tolerance, mm)}</span></>
            : extraDelta ? <><Glyph d={extraDelta.over ? ICON_WARN : ICON_CHECK} /><span>{T(extraDelta.over ? 'g.extraOver' : 'g.extraOk', { ref: mm(slot!.plan!), d: mm(Math.abs(extraDelta.d)), tol: mm(tolerance) })}</span></>
            : slot?.plan !== undefined ? <span>{T('g.planSays', { v: mm(slot.plan) })}</span> : null}
        </p>
        {meterNote && <p className="cap-g-device" role="status"><b><Glyph d={ICON_WARN} />{T('g.meterNone')}</b><span>{T('g.meterText')}</span></p>}
        {photoNow?.error && <p className="cap-g-check is-error" role="alert">{photoNow.error}</p>}
        <div className="cap-g-tools">
          <button type="button" className="cap-g-secondary" onClick={() => setMeterNote(true)} aria-expanded={meterNote}><Glyph d={ICON_METER} size={20} />{T('g.meter')}</button>
          {p.stagePhoto && <button type="button" className="cap-g-secondary" onClick={() => fileRef.current?.click()} disabled={photoNow?.busy} data-testid="capture-photo">
            <Glyph d={photoNow?.path ? ICON_CHECK : ICON_PHOTO} size={20} />{photoNow?.busy ? T('g.photoBusy') : photoNow?.path ? T('g.photoAdded') : T('g.photo')}</button>}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <details className="cap-g-more">
          <summary>{T(status === 'to_verify' ? 'g.howCheck' : 'g.how', { unit, method: T(`g.m.${method}` as CapKey).toLowerCase() })}</summary>
          <div className="cap-g-chips" role="group" aria-label={T('g.unit')}>{(['mm', 'cm', 'm'] as Unit[]).map(u => <button key={u} type="button" className="cap-g-chip" aria-pressed={unit === u} onClick={() => setUnit(u)}>{u}</button>)}</div>
          <div className="cap-g-chips" role="group" aria-label={T('g.with')}>{(['tape', 'laser', 'lidar', 'drawing'] as Method[]).map(m => <button key={m} type="button" className="cap-g-chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{T(`g.m.${m}` as CapKey)}</button>)}</div>
          <div className="cap-g-chips" role="group" aria-label={T('g.certainty')}><button type="button" className="cap-g-chip" aria-pressed={status === 'measured'} onClick={() => setStatus('measured')}>{T('g.sure')}</button><button type="button" className="cap-g-chip" aria-pressed={status === 'to_verify'} onClick={() => setStatus('to_verify')}>{T('g.toCheck')}</button></div>
        </details>
        <span className="cap-g-spacer" />
        <div className="cap-g-actions">
          <button type="button" className="cap-g-primary" onClick={save} disabled={!!photoNow?.busy} data-testid="capture-save">
            {phase === 'extra' ? T('g.save') : idx + 1 < n ? T('g.saveNext', { n: num + 1 }) : T('g.saveFinish')}</button>
          {phase === 'wall' && (
            <div className="cap-g-pair">
              {idx > 0 ? <button type="button" className="cap-g-link" onClick={back} data-testid="capture-back">{T('g.backTo', { n: idx })}</button> : <span />}
              <button type="button" className="cap-g-link" onClick={skip} data-testid="capture-skip">{T('g.skip')}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function checkText(locale: 'pl' | 'en', c: NonNullable<ReturnType<typeof plausibility>>, tol: number, mm: (x: number) => string): string {
  const key: CapKey = c.ref === 'opposite' ? (c.ok ? 'g.oppOk' : 'g.oppOver') : (c.ok ? 'g.planOk' : 'g.planOver');
  return ct(locale, key, { ref: mm(c.refValue), d: mm(Math.abs(c.diff)), tol: mm(tol) });
}
/** A stored mm value back in the field's unit (no thousands separators: the field stays editable). */
const fmtRaw = (v: number, unit: Unit) => String(Math.round((unit === 'mm' ? v : unit === 'cm' ? v / 10 : v / 1000) * 1000) / 1000).replace('.', ',');

/** Room outline: measured walls carry their value, the current wall is thick blue, the rest "later". Each wall is a
 *  ≥ 44 px tap target (jump to that wall). */
function GuidedSketch({ room, walls, values, current, locale, onPick }: { room: RoomGeom; walls: Slot[]; values: Map<string, number>; current: number; locale: 'pl' | 'en'; onPick(i: number): void }) {
  const xs = room.polygon.map(q => q[0]), ys = room.polygon.map(q => q[1]);
  const minx = Math.min(...xs), miny = Math.min(...ys), w = Math.max(...xs) - minx || 1, h = Math.max(...ys) - miny || 1;
  const W = 300, pad = 40, s = Math.min((W - 2 * pad) / w, 130 / h), H = h * s + 2 * pad;
  const P = (q: [number, number]) => [pad + (q[0] - minx) * s, pad + (q[1] - miny) * s] as const;
  const cx = pad + (w * s) / 2, cy = pad + (h * s) / 2;
  const desc = walls.map((sl, i) => { const v = values.get(sl.id); return ct(locale, 'g.sketchWall', { n: i + 1, state: v !== undefined ? fmtNum(v, locale, 0) + ' mm' : ct(locale, i === current ? 'g.nowMeasuring' : 'g.notYet') }); }).join(', ');
  return (
    <svg className="cap-g-sketch" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={ct(locale, 'g.sketch', { room: room.name, walls: desc })}>
      <polygon points={room.polygon.map(q => P(q).join(',')).join(' ')} className="cap-g-room" />
      {room.sides.map((sd, i) => {
        const sl = walls[i]; if (!sl) return null;
        const [x1, y1] = P(sd.a), [x2, y2] = P(sd.b), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const nx = mx - cx, ny = my - cy, nl = Math.hypot(nx, ny) || 1, lx = mx + (nx / nl) * 18, ly = my + (ny / nl) * 14;
        const v = values.get(sl.id);
        const cls = 'cap-g-side' + (v !== undefined ? ' is-done' : '') + (i === current ? ' is-now' : '');
        const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
        return (
          <g key={sd.name} className={cls} role="button" tabIndex={0} aria-label={ct(locale, 'g.wallBtn', { n: i + 1, state: v !== undefined ? fmtNum(v, locale, 0) + ' mm' : ct(locale, 'g.measure') })}
            onClick={() => onPick(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); } }}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="hit" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="vis" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" transform={vertical ? `rotate(${lx < cx ? -90 : 90} ${lx} ${ly})` : undefined}>
              {i + 1} · {v !== undefined ? fmtNum(v, locale, 0) : ct(locale, i === current ? 'g.lblMeasuring' : 'g.lblLater')}
            </text>
          </g>);
      })}
    </svg>
  );
}
