// Room clear height editor (owner feedback R2: "heights must be trivially easy and intuitive to adjust"). Used in the
// Properties pane ("More settings" of one room or of a multi-selection of rooms; the main tier has the plain Height
// field, reached from the on-object action "Clear height"). Value box with the expression grammar (2880, 288cm, 2,88m, 2600+280), status chips
// (measured / drawing / assumed – measured beats project in the claim stack), reset to the level default, the Δ badge
// of a survey height reading with a one-click "Przyjmij pomiar" (bound claim, R1-A5) and the "why" text.
// Every user action is ONE command (multi-select: floorplan.setRoomHeights over all rooms).
import { useEffect, useRef, useState } from 'react';
import type { PlanSolution, Status } from '../../../kernel/api';
import type { ClaimInput, Param } from '../../../sdk';
import { fmtMm, fmtNum } from '../../../sdk';
import { L, ParamRow, ProvenanceGlyph, STATUS_GLYPH, STATUS_HINT, WhyButton, parseLengthExpr, type Emitted } from '../../../sdk/ui';
import { heightWhy } from '../heights';
import { bindSource, type RoomHeight } from '../roomHeights';

export interface RoomHeightPanelProps {
  sol: PlanSolution;
  rooms: string[];
  heights: RoomHeight[];
  params: Map<string, Record<string, Param>>;
  locale: 'pl' | 'en';
  readOnly?: boolean;
  /** Status rules path (resists measured values through the decision bar). */
  emit(cmd: Emitted, status?: Status): void;
  /** Direct dispatch with an explicit claim (accepting a reading = bound measured claim). */
  send(cmd: Emitted, claim: ClaimInput): void;
  explain?(id: string, field?: string): void;
  /** Focus the value box on mount (popover). */
  autoFocus?: boolean;
  compact?: boolean;
  /** The "why" line is shown elsewhere (the Properties pane puts it under the main Height field). */
  hideWhy?: boolean;
}

const CHIPS: Status[] = ['measured', 'project', 'assumed'];
const READING_STATUS: Record<string, Status> = { measured: 'measured', ordered: 'ordered', project: 'project', assumed: 'assumed', derived: 'derived', to_verify: 'assumed' };

/** The accept-reading command for one room (exported for tests). */
export function acceptCommand(h: RoomHeight): { cmd: Emitted; claim: ClaimInput } | null {
  const r = h.reading;
  if (!r) return null;
  const status = READING_STATUS[r.status] ?? 'assumed';
  return {
    cmd: { type: 'floorplan.setRoom', payload: { room: h.room, clearHeight: r.value }, label: `${h.room} h = ${r.value} (pomiar ${r.key})` },
    claim: { status, ...(status === 'measured' ? { intent: 'correction' as const } : {}), sourceId: bindSource(r), note: r.label, ...(r.expression ? { expression: r.expression } : {}) },
  };
}

/** The set-height command for one or many rooms (exported for tests). */
export function setHeightCommand(rooms: string[], value: number, expression?: string): Emitted {
  return rooms.length === 1
    ? { type: 'floorplan.setRoom', payload: { room: rooms[0], clearHeight: value, ...(expression ? { expression } : {}) } }
    : { type: 'floorplan.setRoomHeights', payload: { rooms, clearHeight: value, ...(expression ? { expression } : {}) } };
}

export function RoomHeightPanel(p: RoomHeightPanelProps) {
  const { sol, locale } = p, t = L(locale);
  const hs = p.rooms.map(id => p.heights.find(h => h.room === id)).filter((h): h is RoomHeight => !!h);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Status>('project');
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (p.autoFocus) input.current?.focus({ preventScroll: true }); }, [p.autoFocus]);
  if (!hs.length) return null;
  const def = sol.level.ceiling.v;
  const common = hs.every(h => Math.abs(h.value - hs[0].value) < 0.05) ? hs[0].value : null;
  const overrides = hs.filter(h => h.override);
  const single = hs.length === 1 ? hs[0] : null;
  const param = single ? p.params.get(single.room)?.clearHeight : undefined;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = text.trim();
    if (!raw) { setErr(t('Wpisz wysokość, np. 2880, 288cm, 2,88m', 'Enter a height, e.g. 2880, 288cm, 2.88m')); return; }
    const r = parseLengthExpr(raw);
    if (!r.ok) { setErr(r.error[locale]); return; }
    const value = r.relative ? (common ?? def) + r.mm : r.mm;
    if (!(value > 0) || value > 20000) { setErr(t('Wysokość poza zakresem (0–20 m)', 'Height out of range (0–20 m)')); return; }
    setErr(''); setText('');
    p.emit(setHeightCommand(hs.map(h => h.room), value, r.expression), status);
  };
  const why = single ? heightWhy(param, def, single.value, locale) : undefined;
  return (
    <div className={'fp-height' + (p.compact ? ' compact' : '')} aria-label={t('Wysokość w świetle', 'Clear height')}>
      <div className="fp-height-head">
        <strong>{t('Wysokość w świetle', 'Clear height')}</strong>
        <span className="num big">{common !== null ? fmtMm(common, locale) : t('— mieszane —', '— mixed —')}</span>
        {single && <ProvenanceGlyph status={single.status as Status} locale={locale} variant="glyph" />}
        {single && <WhyButton explain={p.explain && (() => p.explain!(single.room, 'clearHeight_mm'))} urn={single.room} locale={locale} />}
      </div>
      <p className="fp-height-src">
        {hs.length > 1 ? t(`${hs.length} pomieszczenia · własną wartość ma ${overrides.length}`, `${hs.length} rooms · ${overrides.length} with their own value`)
          : single!.override ? t(`własna wartość pomieszczenia · domyślna kondygnacji ${fmtNum(def, locale)} mm`, `room override · level default ${fmtNum(def, locale)} mm`)
          : t(`domyślna kondygnacji (${sol.level.name || 'kondygnacja'})`, `level default (${sol.level.name || 'level'})`)}
      </p>
      {!p.readOnly && (
        <form className="fp-height-set" onSubmit={submit}>
          <div className="row">
            <input ref={input} value={text} onChange={e => { setText(e.target.value); setErr(''); }} inputMode="decimal" autoComplete="off"
              placeholder={common !== null ? fmtNum(common, locale) : t('dla wszystkich', 'for all')} aria-label={t('Nowa wysokość w świetle (mm, cm, m, wyrażenie)', 'New clear height (mm, cm, m, expression)')} />
            <button className="btn sm primary">{hs.length > 1 ? t(`Ustaw dla ${hs.length}`, `Set for ${hs.length}`) : t('Ustaw', 'Set')}</button>
          </div>
          <div className="chips" role="radiogroup" aria-label={t('Status nowej wartości', 'Status of the new value')}>
            {CHIPS.map(s => (
              <button type="button" key={s} role="radio" aria-checked={status === s} className={'chip' + (status === s ? ' on' : '')} title={STATUS_HINT[s][locale]} onClick={() => setStatus(s)}>
                <span aria-hidden="true">{STATUS_GLYPH[s]}</span> {{ measured: t('pomiar', 'measured'), project: t('z projektu', 'design'), assumed: t('założenie', 'assumed') }[s as 'measured']}
              </button>))}
          </div>
          {err && <div className="err" role="alert">{err}</div>}
        </form>)}
      {hs.filter(h => h.delta !== undefined && h.reading).map(h => {
        const a = acceptCommand(h)!;
        return (
          <div key={h.room} className="fp-height-delta" role="group" aria-label={t('Pomiar wysokości', 'Height reading')}>
            <span className="badge warn">Δ {h.delta! > 0 ? '+' : ''}{fmtNum(h.delta!, locale)} mm</span>
            <span>{hs.length > 1 ? `${h.room}: ` : ''}{t('pomiar', 'reading')} {fmtNum(h.reading!.value, locale)} mm <span className="muted">({h.reading!.component} · {h.reading!.label})</span></span>
            {!p.readOnly && <button type="button" className="btn sm primary" onClick={() => p.send(a.cmd, a.claim)}>{t(`Przyjmij pomiar ${fmtNum(h.reading!.value, locale)} mm`, `Accept reading ${fmtNum(h.reading!.value, locale)} mm`)}</button>}
          </div>);
      })}
      {hs.some(h => h.bound) && <p className="hint">⛓ {t('Wartość powiązana z pomiarem – odświeża się, gdy pomiar się zmieni.', 'Bound to the reading – follows it when it changes.')}</p>}
      {!p.readOnly && overrides.length > 0 && (
        <button type="button" className="btn sm" onClick={() => p.emit({ type: 'floorplan.setRoomHeights', payload: { rooms: overrides.map(h => h.room), reset: true } })}>
          {t(`Przywróć domyślną kondygnacji (${fmtNum(def, locale)} mm)`, `Reset to level default (${fmtNum(def, locale)} mm)`)}
        </button>)}
      {why && !p.hideWhy && <p className="hint fp-height-why" data-testid="fp-height-why" data-basis={why.source === 'level/ceiling' ? 'level' : 'room'}><b>{t('Dlaczego:', 'Why:')}</b> {why.derivation}</p>}
      {single && param && !p.compact && <ParamRow label={t('Stos twierdzeń', 'Claim stack')} p={param} locale={locale} />}
    </div>);
}
