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
  const [photo, setPhoto] = useState<{ path?: string; busy?: boolean; error?: string } | null>(null);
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

  const n = walls.length, num = idx + 1;
  const v = evaluate(input.replace(/\s+/g, ''), unit);
  const check = v && slot && phase === 'wall' ? plausibility(v.value, idx, walls, values, tolerance) : null;
  const extraDelta = v && slot && phase === 'extra' ? delta(v.value, slot.plan, tolerance) : null;
  const mm = (x: number) => `${fmtNum(x, locale, 0)} mm`;
  const wallLabel = (i: number) => `Length of wall ${i + 1}`;
  const label = phase === 'extra' && slot ? slot.label[locale] : wallLabel(idx);

  const save = () => {
    if (!slot) return;
    if (!v) { setError(input.trim() ? `“${input}” is not a length. Type a number, for example 2140.` : `Type the ${phase === 'extra' ? 'value' : `length of wall ${num}`} in ${unit}, for example ${unit === 'mm' ? '2140' : unit === 'cm' ? '214' : '2,14'}.`); inputRef.current?.focus(); return; }
    keep(METHOD_KEY, method); keep(UNIT_KEY, unit);
    const d = makeDraft({ slot, label: slot.label[locale], value: v.value, expression: v.expression, status, datum: slot.datum, method, room: room.id, by: p.author, at: new Date().toISOString(), seq: p.drafts.length + p.existing.length + 1,
      ...(photo?.path ? { note: `Photo: ${photo.path}` } : {}) });
    p.onSave(d);
    setInput(''); setPhoto(null);
    if (phase === 'extra') { setPhase('summary'); setExtra(null); return; }
    const s = new Set(skipped); s.delete(slot.id); setSkipped(s);
    if (idx + 1 < n) setIdx(idx + 1); else setPhase('summary');
  };
  const skip = () => { if (!slot) return; setInput(''); setSkipped(new Set(skipped).add(slot.id)); if (idx + 1 < n) setIdx(idx + 1); else setPhase('summary'); };
  const back = () => { if (idx > 0) setIdx(idx - 1); };
  const pickPhoto = async (f: File | undefined) => {
    if (!f || !p.stagePhoto) return;
    setPhoto({ busy: true });
    try { const clean = await withoutLocation(f); setPhoto({ path: await p.stagePhoto(clean) }); }
    catch { setPhoto({ error: 'This photo could not be read. Take it again, or choose a JPEG or PNG.' }); }
  };

  const queued = p.drafts.length;
  const stateText = p.saveState === 'phone' ? 'Saved on this phone' : p.saveState === 'sent' ? 'Sent to the project' : '';
  const header = (
    <header className="cap-g-head">
      <div className="cap-g-bar">
        <button type="button" className="cap-g-icon" onClick={phase === 'extra' ? () => setPhase('summary') : p.onBack} aria-label={phase === 'extra' ? 'Back to the room' : 'Back to the rooms'}><Glyph d={ICON_BACK} size={22} /></button>
        <h1>Measuring: {room.name}</h1>
        <span className={'cap-g-state' + (p.saveState === 'none' ? ' is-empty' : '')} role="status" data-testid="capture-save-state">{stateText && <><Glyph d={ICON_CHECK} size={16} />{stateText}</>}</span>
      </div>
      {phase !== 'extra' && (
        <div className="cap-g-progress">
          <span className="cap-g-sub" data-testid="capture-progress">
            {phase === 'summary' ? `All ${n} walls done.` : `Wall ${num} of ${n}.`}
            {queued > 0 && ` ${queued} ${queued === 1 ? 'measurement' : 'measurements'} waiting to be sent.`}
            {!p.online && ' No signal — we will send the measurements when you are connected.'}
          </span>
          <span className="cap-g-steps" role="progressbar" aria-label="Measuring progress" aria-valuemin={0} aria-valuemax={n} aria-valuenow={walls.filter(w => values.has(w.id)).length}>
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
          <h2 className="cap-g-h2">Walls</h2>
          <ul className="cap-g-list">
            {walls.map((w, i) => { const val = values.get(w.id); return (
              <li key={w.id}><button type="button" className="cap-g-row" onClick={() => { setPhase('wall'); setIdx(i); }}>
                <span>Wall {i + 1}</span><b>{val !== undefined ? mm(val) : skipped.has(w.id) ? 'Skipped' : 'Not measured'}</b>
              </button></li>); })}
          </ul>
          {anyOver && <p className="cap-g-check is-warn"><Glyph d={ICON_WARN} />Some walls differ from the opposite wall by more than {mm(tolerance)}. They will be reviewed on a computer before the plan changes.</p>}
          <h2 className="cap-g-h2">Also worth measuring</h2>
          <ul className="cap-g-list">
            {extras.map(s => { const val = values.get(s.id); return (
              <li key={s.id}><button type="button" className="cap-g-row" onClick={() => { setExtra(s); setPhase('extra'); }}>
                <span>{s.label[locale]}</span><b>{val !== undefined ? mm(val) : s.plan !== undefined ? `plan ${mm(s.plan)}` : '—'}</b>
              </button></li>); })}
            <li><button type="button" className="cap-g-row is-add" onClick={p.onOther}><span>Other reading</span></button></li>
          </ul>
          <div className="cap-g-actions">
            {queued > 0
              ? <button type="button" className="cap-g-primary" onClick={p.onSend} disabled={!p.online} aria-describedby={!p.online ? `${uid}-off` : undefined} data-testid="capture-send">Send {queued} {queued === 1 ? 'measurement' : 'measurements'} to the project</button>
              : <button type="button" className="cap-g-primary" onClick={p.onBack} data-testid="capture-next-room">Measure another room</button>}
            {queued > 0 && !p.online && <p id={`${uid}-off`} className="cap-g-hint">No signal. The measurements are saved on this phone and will be sent when you are connected.</p>}
            {p.onReview && queued === 0 && p.saveState === 'sent' && <button type="button" className="cap-g-link" onClick={p.onReview}>Review the differences on the plan</button>}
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
          {check ? <><Glyph d={check.ok ? ICON_CHECK : ICON_WARN} /><span>{checkText(check, tolerance, mm)}</span></>
            : extraDelta ? <><Glyph d={extraDelta.over ? ICON_WARN : ICON_CHECK} /><span>{`The plan says ${mm(slot!.plan!)}. ` + (extraDelta.over ? `A ${mm(Math.abs(extraDelta.d))} difference is more than the ${mm(tolerance)} tolerance; it will be reviewed on a computer.` : `A ${mm(Math.abs(extraDelta.d))} difference is within tolerance.`)}</span></>
            : slot?.plan !== undefined ? <span>The plan says {mm(slot.plan)}.</span> : null}
        </p>
        {meterNote && <p className="cap-g-device" role="status"><b><Glyph d={ICON_WARN} />No laser meter connected</b><span>Connecting a laser meter is not available yet. Type the length shown on the meter.</span></p>}
        {photo?.error && <p className="cap-g-check is-error" role="alert">{photo.error}</p>}
        <div className="cap-g-tools">
          <button type="button" className="cap-g-secondary" onClick={() => setMeterNote(true)} aria-expanded={meterNote}><Glyph d={ICON_METER} size={20} />Connect laser meter</button>
          {p.stagePhoto && <button type="button" className="cap-g-secondary" onClick={() => fileRef.current?.click()} disabled={photo?.busy} data-testid="capture-photo">
            <Glyph d={photo?.path ? ICON_CHECK : ICON_PHOTO} size={20} />{photo?.busy ? 'Adding photo…' : photo?.path ? 'Photo added' : 'Add photo'}</button>}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <details className="cap-g-more">
          <summary>How it was measured: {unit}, {method === 'tape' ? 'tape' : method === 'laser' ? 'laser meter' : method}{status === 'to_verify' ? ', to check' : ''}</summary>
          <div className="cap-g-chips" role="group" aria-label="Unit">{(['mm', 'cm', 'm'] as Unit[]).map(u => <button key={u} type="button" className="cap-g-chip" aria-pressed={unit === u} onClick={() => setUnit(u)}>{u}</button>)}</div>
          <div className="cap-g-chips" role="group" aria-label="Measured with">{(['tape', 'laser', 'lidar', 'drawing'] as Method[]).map(m => <button key={m} type="button" className="cap-g-chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{m === 'tape' ? 'Tape' : m === 'laser' ? 'Laser meter' : m === 'lidar' ? 'Room scan' : 'From a drawing'}</button>)}</div>
          <div className="cap-g-chips" role="group" aria-label="Certainty"><button type="button" className="cap-g-chip" aria-pressed={status === 'measured'} onClick={() => setStatus('measured')}>Sure</button><button type="button" className="cap-g-chip" aria-pressed={status === 'to_verify'} onClick={() => setStatus('to_verify')}>To check</button></div>
        </details>
        <span className="cap-g-spacer" />
        <div className="cap-g-actions">
          <button type="button" className="cap-g-primary" onClick={save} data-testid="capture-save">
            {phase === 'extra' ? 'Save' : idx + 1 < n ? `Save and go to wall ${num + 1}` : 'Save and finish the room'}</button>
          {phase === 'wall' && (
            <div className="cap-g-pair">
              {idx > 0 ? <button type="button" className="cap-g-link" onClick={back} data-testid="capture-back">Back to wall {idx}</button> : <span />}
              <button type="button" className="cap-g-link" onClick={skip} data-testid="capture-skip">Skip this wall</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function checkText(c: NonNullable<ReturnType<typeof plausibility>>, tol: number, mm: (x: number) => string): string {
  const d = mm(Math.abs(c.diff));
  if (c.ref === 'opposite') return c.ok ? `Matches the opposite wall (${mm(c.refValue)}). A ${d} difference is within tolerance.` : `Differs from the opposite wall (${mm(c.refValue)}) by ${d}, more than the ${mm(tol)} tolerance. Measure again, or save it to review on a computer.`;
  return c.ok ? `Matches the plan (${mm(c.refValue)}). A ${d} difference is within tolerance.` : `Differs from the plan (${mm(c.refValue)}) by ${d}, more than the ${mm(tol)} tolerance. It will be reviewed on a computer before the plan changes.`;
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
  const desc = walls.map((sl, i) => { const v = values.get(sl.id); return `wall ${i + 1}: ${v !== undefined ? fmtNum(v, locale, 0) + ' mm' : i === current ? 'measuring now' : 'not measured yet'}`; }).join(', ');
  return (
    <svg className="cap-g-sketch" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Sketch of ${room.name}. ${desc}.`}>
      <polygon points={room.polygon.map(q => P(q).join(',')).join(' ')} className="cap-g-room" />
      {room.sides.map((sd, i) => {
        const sl = walls[i]; if (!sl) return null;
        const [x1, y1] = P(sd.a), [x2, y2] = P(sd.b), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const nx = mx - cx, ny = my - cy, nl = Math.hypot(nx, ny) || 1, lx = mx + (nx / nl) * 18, ly = my + (ny / nl) * 14;
        const v = values.get(sl.id);
        const cls = 'cap-g-side' + (v !== undefined ? ' is-done' : '') + (i === current ? ' is-now' : '');
        const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
        return (
          <g key={sd.name} className={cls} role="button" tabIndex={0} aria-label={`Wall ${i + 1}: ${v !== undefined ? fmtNum(v, locale, 0) + ' mm' : 'measure'}`}
            onClick={() => onPick(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); } }}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="hit" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="vis" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" transform={vertical ? `rotate(${lx < cx ? -90 : 90} ${lx} ${ly})` : undefined}>
              {i + 1} · {v !== undefined ? fmtNum(v, locale, 0) : i === current ? 'measuring' : 'later'}
            </text>
          </g>);
      })}
    </svg>
  );
}
