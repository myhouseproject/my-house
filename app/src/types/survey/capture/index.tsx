// Phone Capture flow (E13-F02-S01): Pomiar ⊕ → obszar roboczy → inwentaryzacja → pomieszczenie → stuknij ścianę →
// duża klawiatura z wyrażeniami (75+100+90) → status / odniesienie / metoda → zapisane na telefonie (offline) →
// „Zapisz” = jedna zmiana (survey.captureBatch). Δ względem rzutu ponad tolerancję = bursztyn, rzut się nie zmienia.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ComponentId, LoadedComponent } from '../../../core/model';
import { fmtNum } from '../../../sdk';
import type { CaptureProps } from './api';
import { READINGS, type Method, type Quantity, type Reading, type ReadingsPart } from '../model';
import { METHOD_LABEL, QUANTITY_LABEL } from '../labels';
import { isPlanLevel, roomsOf, type PlanLevelLike, type RoomGeom } from '../plan';
import {
  batchLabel, batchPayload, delta, upsertDraft, display, evaluate, freeLabel, loadDrafts, makeDraft, pressKey, roomSlots, slotId, suggestNext,
  EMPTY_OUTBOX, openOutbox, outboxDrafts, outboxTarget, putOutbox, type Outbox,
  type Draft, type DraftStore, type Key, type Slot, type Unit,
} from './logic';
import { GuidedRoom, type SaveState } from './guided';
import { ct } from './strings';
import './capture.css';
import '../commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them

const SURVEY = 'myhouse.survey';
type Step = 'ws' | 'survey' | 'room' | 'measure';
const LAST_WS = 'myhouse.capture.lastWorkspace';

const defaultStore = (): DraftStore | undefined => { try { return typeof window !== 'undefined' ? window.localStorage : undefined; } catch { return undefined; } };
const nowIso = () => new Date().toISOString();

export default function CaptureFlow({ runtime, registry, locale, initial, onReview, storage, author = 'owner' }: CaptureProps) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const snap = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
  const store = useMemo(() => storage ?? defaultStore(), [storage]);
  const ws = snap.current?.workspace.id;
  const [step, setStep] = useState<Step>(initial?.survey ? (initial.room ? 'measure' : 'room') : initial?.ws ? 'survey' : 'ws');
  const [survey, setSurvey] = useState<ComponentId | undefined>(initial?.survey);
  const [roomId, setRoomId] = useState<string | undefined>(initial?.room);
  const [box, setBox] = useState<Outbox>(EMPTY_OUTBOX);
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [committed, setCommitted] = useState(false);
  const [roomDone, setRoomDone] = useState(false);
  const [other, setOther] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  // deep link: open the requested workspace
  useEffect(() => { if (initial?.ws && ws !== initial.ws) void runtime.openWorkspace(initial.ws).catch(() => setStep('ws')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the outbox is keyed by project + survey: picking a survey loads its own drafts in the same handler (chooseSurvey);
  // this effect only covers a deep link / the project opening later
  useEffect(() => { if (ws && survey && (box.ws !== ws || box.survey !== survey)) setBox(openOutbox(store, ws, survey)); }, [ws, survey, store]); // eslint-disable-line react-hooks/exhaustive-deps
  const drafts = outboxDrafts(box, ws, survey);
  const chooseSurvey = (id: ComponentId) => { setSurvey(id); setBox(ws ? openOutbox(store, ws, id) : EMPTY_OUTBOX); setCommitted(false); setMessage(null); };
  /** Write the current survey's drafts; refused while the loaded outbox belongs to another survey. */
  const putDrafts = (next: Draft[]) => { const b = putOutbox(store, box, ws, survey, next); if (b) setBox(b); };

  const components = snap.current?.components ?? {};
  const surveys = Object.values(components).filter(c => c.component.type.id === SURVEY && !c.component.lifecycle.deleted);
  const surveyComp = survey ? components[survey] : undefined;
  const tolerance = typeof surveyComp?.component.settings.tolerance_mm === 'number' ? surveyComp.component.settings.tolerance_mm as number : 5;

  // plan geometry: a component consuming this survey's measurements, else any component publishing level geometry
  const plans = useMemo(() => {
    const out: { id: string; name: string; level: PlanLevelLike; connectorId?: string }[] = [];
    for (const c of Object.values(components)) {
      if (c.component.lifecycle.deleted) continue;
      const outs = snap.outputs[c.component.id] ?? {};
      const plugin = registry?.get(c.component.type.id);
      const port = plugin?.manifest.ports.outputs.find(o => o.contract.startsWith('Geometry.Level@'))?.name;
      const level = port ? outs[port] : Object.values(outs).find(isPlanLevel);
      if (!isPlanLevel(level)) continue;
      const k = survey ? c.component.connectors.find(x => x.source.component === survey || x.source.component.endsWith('/' + survey)) : undefined;
      out.push({ id: c.component.id, name: c.component.name, level, ...(k ? { connectorId: k.id } : {}) });
    }
    return out.sort((a, b) => Number(!!b.connectorId) - Number(!!a.connectorId) || a.name.localeCompare(b.name));
  }, [components, snap.outputs, registry, survey]);
  const plan = plans[0];
  const rooms = useMemo(() => (plan ? roomsOf(plan.level) : []), [plan]);
  const room = rooms.find(r => r.id === roomId);

  const existing: Reading[] = surveyComp ? (surveyComp.parts[READINGS] as unknown as ReadingsPart | undefined)?.readings ?? [] : [];

  const commit = () => {
    const target = outboxTarget(box, ws, survey);
    if (!target) return;
    try {
      const label = batchLabel(box.drafts, locale);
      runtime.transact(label, [{ type: 'survey.captureBatch', target, payload: batchPayload(box.drafts, label) as never }]);
      putDrafts([]);
      setCommitted(true);
      setMessage({ kind: 'ok', text: ct(locale, 'f.sentLabel', { label }) });
    } catch (e) {
      setMessage({ kind: 'err', text: ct(locale, 'f.sendFailed', { why: (e as Error).message }) });
    }
  };
  // E26-F01-S02: the outbox is sent by itself when the phone is online and the user is not typing a wall
  const measuring = step === 'measure' && !!roomId && !roomDone;
  useEffect(() => { if (online && drafts.length && !measuring && (step === 'measure' ? !!roomId : step === 'room')) commit(); }, [online, drafts.length, measuring, step, survey]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveState: SaveState = drafts.length ? 'phone' : committed ? 'sent' : 'none';

  const header = (title: string, back?: () => void) => (
    <header className="cap-head">
      {back ? <button className="cap-icon" onClick={back} aria-label={ct(locale, 'f.back')}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button> : <span className="cap-icon-space" />}
      <h1>{title}</h1>
    </header>);
  const banner = (
    <>
      {!online && <div className="cap-banner off" role="status">{t(`Offline – ${drafts.length} odczytów zapisanych na tym telefonie`, `Offline – ${drafts.length} readings saved on this phone`)}</div>}
      {message && <div className={'cap-banner ' + message.kind} role="status">{message.text}</div>}
    </>);

  // ───────── step: workspace ─────────
  if (step === 'ws' || !snap.current) {
    const last = (() => { try { return store?.getItem(LAST_WS) ?? undefined; } catch { return undefined; } })();
    const list = [...snap.workspaces].sort((a, b) => Number(b.id === last) - Number(a.id === last));
    return (
      <div className="cap">
        {header(ct(locale, 'f.whichProject'))}
        {banner}
        <ul className="cap-list" aria-label={ct(locale, 'f.projects')}>
          {list.map(w => (
            <li key={w.id}><button className={'cap-row' + (w.id === ws ? ' on' : '')} onClick={async () => {
              try { if (w.id !== ws) await runtime.openWorkspace(w.id); store?.setItem(LAST_WS, w.id); setStep('survey'); }
              catch (e) { setMessage({ kind: 'err', text: (e as Error).message }); }
            }}>
              <span className="cap-row-main">{w.name}</span><span className="cap-row-sub">{ct(locale, 'f.parts', { n: w.components })}{w.id === last ? ' · ' + ct(locale, 'f.lastUsed') : ''}</span>
            </button></li>))}
          {!list.length && <li className="cap-empty">{snap.loading ? ct(locale, 'f.loading') : ct(locale, 'f.noProjects')}</li>}
        </ul>
      </div>);
  }

  // ───────── step: survey ─────────
  if (step === 'survey' || !survey || !surveyComp) {
    const create = () => {
      const name = t('Inwentaryzacja', 'Survey') + (plans[0] ? ' · ' + plans[0].name : '');
      try {
        const id = runtime.createComponent({ type: SURVEY, name });
        if (plans[0]) { try { runtime.connect({ target: { component: plans[0].id, port: 'measurements' }, source: { component: id, port: 'measurements' }, policy: 'review' }); } catch { /* plan may not accept – the mapping dialog can connect later */ } }
        chooseSurvey(id); setStep('room');
      } catch (e) { setMessage({ kind: 'err', text: (e as Error).message }); }
    };
    return (
      <div className="cap">
        {header(ct(locale, 'f.whichSurvey'), () => setStep('ws'))}
        {banner}
        <ul className="cap-list">
          {surveys.map(c => {
            const n = loadDrafts(store, ws!, c.component.id).length, rs = (c.parts[READINGS] as unknown as ReadingsPart | undefined)?.readings.length ?? 0;
            return <li key={c.component.id}><button className="cap-row" onClick={() => { chooseSurvey(c.component.id); setStep('room'); }}>
              <span className="cap-row-main">{c.component.name}</span>
              <span className="cap-row-sub">{rs} {t('odczytów', 'readings')}{n ? ` · ${n} ${t('na telefonie', 'on this phone')}` : ''}</span>
            </button></li>;
          })}
          <li><button className="cap-row add" onClick={create}><span className="cap-row-main">＋ {t('Nowa inwentaryzacja', 'New survey')}</span></button></li>
        </ul>
      </div>);
  }

  // ───────── step: room ─────────
  if (step === 'room' || (!room && roomId !== '')) {
    return (
      <div className="cap">
        {header(ct(locale, 'f.whichRoom', { survey: surveyComp.component.name }), () => setStep('survey'))}
        {banner}
        <p className="cap-hint">{plan ? t(`Pomieszczenia z rzutu „${plan.name}”`, `Rooms from plan “${plan.name}”`) : t('Brak rzutu – mierz w trybie szkicu.', 'No plan – measure in sketch mode.')}</p>
        <ul className="cap-list">
          {rooms.map(r => {
            const n = [...existing, ...drafts].filter(x => x.room === r.id).length;
            return <li key={r.id}><button className="cap-row" onClick={() => { setRoomId(r.id); setStep('measure'); }}>
              <span className="cap-row-main">{r.id} · {r.name}</span>
              <span className="cap-row-sub">{r.area_m2 !== undefined ? fmtNum(r.area_m2, locale, 2) + ' m² · ' : ''}{n} {t('odczytów', 'readings')}</span>
            </button></li>;
          })}
          <li><button className="cap-row add" onClick={() => { setRoomId(''); setStep('measure'); }}><span className="cap-row-main">{t('Nieznane pomieszczenie / szkic', 'Unknown room / sketch')}</span></button></li>
        </ul>
        <DraftTray drafts={drafts} locale={locale} onRemove={id => putDrafts(drafts.filter(d => d.draftId !== id))} onCommit={commit} committed={committed} review={plan?.connectorId && onReview ? () => onReview({ target: plan.id, connectorId: plan.connectorId! }) : undefined} />
      </div>);
  }

  const keypad = other && <Keypad room={room?.id} locale={locale} tolerance={tolerance} author={author} seq={drafts.length + existing.length + 1}
    onCancel={() => setOther(false)} onSave={d => { putDrafts([...drafts, d]); setCommitted(false); setOther(false); }} />;
  if (room) {
    const review = plan?.connectorId && onReview ? () => onReview({ target: plan.id, connectorId: plan.connectorId! }) : undefined;
    return (
      <>
        <GuidedRoom key={roomId} room={room} level={plan?.level} locale={locale} tolerance={tolerance} existing={existing} drafts={drafts} author={author}
          online={online} saveState={saveState} message={message}
          onSave={d => { putDrafts(upsertDraft(drafts, d)); setCommitted(false); setMessage(null); }}
          onBack={() => { setRoomDone(false); setStep('room'); }} onDone={setRoomDone} onSend={commit} onOther={() => setOther(true)}
          stagePhoto={survey ? async f => (await runtime.stageFile(survey, f)).path : undefined}
          {...(review ? { onReview: review } : {})} />
        {keypad}
      </>);
  }
  return (
    <MeasureRoom key={roomId} room={room} locale={locale} tolerance={tolerance} existing={existing} drafts={drafts} author={author}
      level={plan?.level}
      header={header(ct(locale, 'f.sketchMode'), () => setStep('room'))} banner={banner}
      onAdd={d => { putDrafts([...drafts, d]); setCommitted(false); setMessage(null); }}
      tray={<DraftTray drafts={drafts} locale={locale} onRemove={id => putDrafts(drafts.filter(d => d.draftId !== id))} onCommit={commit} committed={committed}
        review={plan?.connectorId && onReview ? () => onReview({ target: plan.id, connectorId: plan.connectorId! }) : undefined} />} />);
}

// ───────── measuring one room ─────────
function MeasureRoom({ room, level, locale, tolerance, existing, drafts, author, header, banner, onAdd, tray }: {
  room: RoomGeom | undefined; level?: PlanLevelLike; locale: 'pl' | 'en'; tolerance: number; existing: Reading[]; drafts: Draft[]; author: string;
  header: JSX.Element; banner: JSX.Element; onAdd(d: Draft): void; tray: JSX.Element;
}) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const thickness = (w: string) => level?.walls.find(x => (x.id ?? x.urn.split('#')[1]) === w)?.thickness_mm;
  const slots = useMemo(() => (room ? roomSlots(room, thickness) : []), [room]); // eslint-disable-line react-hooks/exhaustive-deps
  const values = new Map<string, number>();
  for (const r of [...existing, ...drafts]) if (r.target) values.set(slotId(r.target), r.value_mm);
  const measured = new Set(values.keys());
  const [active, setActive] = useState<Slot | 'free' | null>(null);
  const [last, setLast] = useState<string | undefined>();
  const next = suggestNext(slots, measured, last);

  return (
    <div className="cap">
      {header}
      {banner}
      {room && <RoomSketch room={room} values={values} tolerance={tolerance} locale={locale} next={next} onPick={s => setActive(s)} slots={slots} />}
      {next && <button className="cap-next" onClick={() => setActive(next)}>{t('Dalej:', 'Next:')} {next.label[locale]}{next.plan !== undefined ? ` · ${t('rzut', 'plan')} ${fmtNum(next.plan, locale)} mm` : ''}</button>}
      <ul className="cap-list slots" aria-label={t('Co zmierzyć', 'What to measure')}>
        {slots.map(s => {
          const v = values.get(s.id), d = v !== undefined ? delta(v, s.plan, tolerance) : null;
          return <li key={s.id}><button className={'cap-row slot' + (v !== undefined ? ' done' : '')} onClick={() => setActive(s)}>
            <span className="cap-row-main">{s.label[locale]}</span>
            <span className="cap-row-sub">
              {v !== undefined ? <b>{fmtNum(v, locale)} mm</b> : s.plan !== undefined ? `${t('rzut', 'plan')} ${fmtNum(s.plan, locale)} mm` : '—'}
              {d && <span className={'cap-delta' + (d.over ? ' over' : '')}> Δ {d.d > 0 ? '+' : ''}{fmtNum(d.d, locale)}</span>}
            </span>
          </button></li>;
        })}
        <li><button className="cap-row add" onClick={() => setActive('free')}><span className="cap-row-main">＋ {t('Inny odczyt', 'Other reading')}</span></button></li>
      </ul>
      {tray}
      {active && <Keypad slot={active === 'free' ? undefined : active} room={room?.id} locale={locale} tolerance={tolerance} author={author} seq={drafts.length + existing.length + 1}
        onCancel={() => setActive(null)}
        onSave={d => { onAdd(d); const id = active === 'free' ? undefined : active.id; setLast(id); setActive(null); }} />}
    </div>);
}

/** Room outline with tappable sides (≥ 44 px hit area), values on measured sides, Δ amber beyond tolerance. */
function RoomSketch({ room, slots, values, tolerance, locale, next, onPick }: { room: RoomGeom; slots: Slot[]; values: Map<string, number>; tolerance: number; locale: 'pl' | 'en'; next?: Slot; onPick(s: Slot): void }) {
  const xs = room.polygon.map(p => p[0]), ys = room.polygon.map(p => p[1]);
  const minx = Math.min(...xs), miny = Math.min(...ys), w = Math.max(...xs) - minx || 1, h = Math.max(...ys) - miny || 1;
  const W = 340, pad = 58, s = Math.min((W - 2 * pad) / w, 300 / h), H = h * s + 2 * pad;
  const P = (p: [number, number]) => [pad + (p[0] - minx) * s, pad + (p[1] - miny) * s] as const;
  const cx = pad + (w * s) / 2, cy = pad + (h * s) / 2;
  return (
    <svg className="cap-sketch" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={locale === 'pl' ? 'Szkic pomieszczenia – stuknij ścianę' : 'Room sketch – tap a wall'}>
      <polygon points={room.polygon.map(p => P(p).join(',')).join(' ')} className="cap-room" />
      {room.sides.map(sd => {
        const slot = slots.find(x => x.target.element === sd.element && x.target.quantity === 'length')!;
        const [x1, y1] = P(sd.a), [x2, y2] = P(sd.b), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const nx = mx - cx, ny = my - cy, nl = Math.hypot(nx, ny) || 1, lx = mx + (nx / nl) * 26, ly = my + (ny / nl) * 18;
        const v = values.get(slot.id), d = v !== undefined ? delta(v, slot.plan, tolerance) : null;
        const cls = 'cap-side' + (v !== undefined ? ' done' : '') + (d?.over ? ' over' : '') + (next?.id === slot.id ? ' next' : '');
        return (
          <g key={sd.name} className={cls} role="button" tabIndex={0} aria-label={`${sd.name}: ${v !== undefined ? fmtNum(v, locale) + ' mm' : locale === 'pl' ? 'zmierz' : 'measure'}`}
            onClick={() => onPick(slot)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(slot); } }}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="hit" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="vis" />
            {sd.openings.map(o => {
              const L = sd.length || 1, f0 = o.from / L, f1 = o.to / L;
              return <line key={o.id} className="cap-open" x1={x1 + (x2 - x1) * f0} y1={y1 + (y2 - y1) * f0} x2={x1 + (x2 - x1) * f1} y2={y1 + (y2 - y1) * f1} />;
            })}
            <text x={Math.min(W - 44, Math.max(44, lx))} y={ly} textAnchor="middle" dominantBaseline="middle">{sd.name} {v !== undefined ? fmtNum(v, locale) : ''}{d?.over ? ` Δ${d.d > 0 ? '+' : ''}${fmtNum(d.d, locale)}` : ''}</text>
          </g>);
      })}
      {room.corners.map(c => { const [x, y] = P(c.at); return <text key={c.name} x={x + (x < cx ? -10 : 10)} y={y + (y < cy ? -8 : 14)} className="cap-corner" textAnchor="middle">{c.name}</text>; })}
    </svg>);
}

// ───────── keypad bottom sheet ─────────
const KEYS: Key[][] = [['7', '8', '9', 'back'], ['4', '5', '6', '+'], ['1', '2', '3', '-'], [',', '0', 'clear']];
const QUANTITIES: Quantity[] = ['length', 'width', 'offset', 'height', 'thickness', 'diagonal', 'sill', 'head', 'other'];
const UNIT_KEY = 'myhouse.capture.unit', METHOD_KEY = 'myhouse.capture.method';
const remember = (k: string, fallback: string) => { try { return (typeof window !== 'undefined' && window.localStorage.getItem(k)) || fallback; } catch { return fallback; } };
const keep = (k: string, v: string) => { try { if (typeof window !== 'undefined') window.localStorage.setItem(k, v); } catch { /* ignore */ } };

function Keypad({ slot, room, locale, tolerance, author, seq, onSave, onCancel }: {
  slot?: Slot; room?: string; locale: 'pl' | 'en'; tolerance: number; author: string; seq: number; onSave(d: Draft): void; onCancel(): void;
}) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const [expr, setExpr] = useState('');
  const [unit, setUnit] = useState<Unit>(remember(UNIT_KEY, 'cm') as Unit);
  const [status, setStatus] = useState<Reading['status']>('measured');
  const [datum, setDatum] = useState<NonNullable<Reading['datum']>>(slot?.datum ?? 'finished');
  const [method, setMethod] = useState<Method>(remember(METHOD_KEY, 'laser') as Method);
  const [freeElement, setFreeElement] = useState('');
  const [freeQuantity, setFreeQuantity] = useState<Quantity>('length');
  const v = evaluate(expr, unit);
  const d = v ? delta(v.value, slot?.plan, tolerance) : null;
  const press = (k: Key) => setExpr(e => pressKey(e, k));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key as Key);
      else if (e.key === '+' || e.key === '-') press(e.key as Key);
      else if (e.key === ',' || e.key === '.') press(',');
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Escape') onCancel();
      else if (e.key === 'Enter') document.getElementById('cap-save')?.click();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!v) return;
    keep(UNIT_KEY, unit); keep(METHOD_KEY, method);
    const el = freeElement.trim().replace(/\s+/g, '');
    const target = slot ? undefined : el && /^[A-Za-z0-9_.-]+$/.test(el) ? { element: el, quantity: freeQuantity } : undefined;
    const label = slot ? slot.label[locale] : freeLabel(room ?? '', el || t('odczyt', 'reading'), freeQuantity, datum, locale);
    onSave(makeDraft({ slot, label, value: v.value, expression: v.expression, status, datum, method, ...(room ? { room } : {}), ...(target ? { target } : {}), by: author, at: nowIso(), seq }));
  };

  const chip = <T extends string>(value: T, cur: T, set: (v: T) => void, label: string) =>
    <button key={value} className={'cap-chip' + (value === cur ? ' on' : '')} aria-pressed={value === cur} onClick={() => set(value)}>{label}</button>;
  const keyLabel = (k: Key) => (k === 'back' ? '⌫' : k === 'clear' ? 'C' : k === '-' ? '−' : k);

  return (
    <div className="cap-sheet-wrap" role="dialog" aria-modal="true" aria-label={slot ? slot.label[locale] : t('Nowy odczyt', 'New reading')}>
      <div className="cap-sheet">
        <div className="cap-sheet-title">
          <b>{slot ? slot.label[locale] : t('Nowy odczyt', 'New reading')}</b>
          <button className="cap-icon" onClick={onCancel} aria-label={t('Anuluj', 'Cancel')}>✕</button>
        </div>
        {!slot && (
          <div className="cap-free">
            <input aria-label={t('Element (np. R03.S2, P5, D2)', 'Element (e.g. R03.S2, P5, D2)')} placeholder={t('Element, np. R03.S2', 'Element, e.g. R03.S2')} value={freeElement} onChange={e => setFreeElement(e.target.value)} />
            <div className="cap-chips">{QUANTITIES.map(q => chip(q, freeQuantity, setFreeQuantity, QUANTITY_LABEL[q][locale]))}</div>
          </div>)}
        <output className="cap-display" aria-live="polite">
          <span className="expr">{display(expr, unit) || <span className="ph">{slot?.plan !== undefined ? `${t('rzut', 'plan')} ${fmtNum(slot.plan, locale)} mm` : t('wpisz wartość', 'type a value')}</span>}</span>
          <span className="val">{v ? `= ${fmtNum(v.value, locale)} mm` : ''}</span>
          {d && <span className={'cap-delta' + (d.over ? ' over' : '')}>Δ {d.d > 0 ? '+' : ''}{fmtNum(d.d, locale)} mm {d.over ? t('· do przeglądu na komputerze', '· to review on desktop') : t('· w tolerancji', '· within tolerance')}</span>}
        </output>
        <div className="cap-chips" role="group" aria-label={t('Jednostka', 'Unit')}>{(['mm', 'cm', 'm'] as Unit[]).map(u => chip(u, unit, setUnit, u))}
          <span className="sep" />{chip<Reading['status']>('measured', status, setStatus, t('pomiar', 'measured'))}{chip<Reading['status']>('to_verify', status, setStatus, t('do weryfikacji', 'to verify'))}</div>
        <div className="cap-chips" role="group" aria-label={t('Odniesienie i metoda', 'Datum and method')}>
          {chip<NonNullable<Reading['datum']>>('finished', datum, setDatum, t('na gotowo', 'finished'))}{chip<NonNullable<Reading['datum']>>('core', datum, setDatum, t('rdzeń', 'core'))}
          <span className="sep" />{(['laser', 'tape', 'lidar', 'drawing'] as Method[]).map(m => chip(m, method, setMethod, METHOD_LABEL[m][locale]))}</div>
        <div className="cap-keys">
          {KEYS.flat().map(k => <button key={k} className={'cap-key' + (k === 'clear' ? ' wide' : '') + (k === '+' || k === '-' || k === 'back' ? ' op' : '')} onClick={() => press(k)} aria-label={k === 'back' ? t('Usuń znak', 'Delete') : k === 'clear' ? t('Wyczyść', 'Clear') : k}>{keyLabel(k)}</button>)}
          <button id="cap-save" className="cap-key ok" disabled={!v} onClick={save}>{t('Zapisz', 'Save')}</button>
        </div>
      </div>
    </div>);
}

function DraftTray({ drafts, locale, onRemove, onCommit, committed, review }: { drafts: Draft[]; locale: 'pl' | 'en'; onRemove(id: string): void; onCommit(): void; committed: boolean; review?: () => void }) {
  const t = (pl: string, en: string) => (locale === 'pl' ? pl : en);
  const [open, setOpen] = useState(false);
  if (!drafts.length && !(committed && review)) return null;
  return (
    <footer className="cap-tray">
      {drafts.length > 0 && <button className="cap-link" aria-expanded={open} onClick={() => setOpen(!open)}>{t(`Na telefonie: ${drafts.length}`, `On this phone: ${drafts.length}`)} {open ? '▾' : '▸'}</button>}
      {open && <ul className="cap-drafts">{drafts.map(d => <li key={d.draftId}><span>{d.label}</span><b>{fmtNum(d.value_mm, locale)} mm</b><button className="cap-icon sm" aria-label={t(`Usuń ${d.label}`, `Remove ${d.label}`)} onClick={() => onRemove(d.draftId)}>✕</button></li>)}</ul>}
      <div className="cap-tray-actions">
        {drafts.length > 0 && <button className="cap-primary" onClick={onCommit}>{t(`Zapisz w inwentaryzacji (${drafts.length})`, `Save to survey (${drafts.length})`)}</button>}
        {committed && review && <button className="cap-secondary" onClick={review}>{t('Przejrzyj Δ i zastosuj w rzucie', 'Review Δ and apply to plan')}</button>}
      </div>
    </footer>);
}

export type { LoadedComponent };
