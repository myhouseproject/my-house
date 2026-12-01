// Height editing (owner feedback R2): a room's clear height made visible – level default, room override (with the
// status of its claim), effective value – and changed by dragging the ceiling handle in 3D or typing '2880' / '+50'
// (snapped to 10 mm). Scope: this room (floorplan.setRoom clearHeight) or the level default (floorplan.setLevel
// ceiling). Measured / ordered values show the decision bar first (the editor's routed request does that).
import type { ParsedLength } from '../../../sdk';
import { DecisionBar, ValueBox, type ResistDecision } from '../../../sdk/ui';
import type { HeightInfo, HeightScope } from '../scene/heights';
import type { LevelInfo } from '../scene/levels';
import type { RouteCheck } from '../scene/routing';
import { routeExplanation } from '../scene/routing';

type T = (pl: string, en: string) => string;
const STATUS: Record<string, [string, string]> = { measured: ['zmierzona', 'measured'], ordered: ['zamówiona', 'ordered'], project: ['projekt', 'design'], assumed: ['założona', 'assumed'], derived: ['wyliczona', 'derived'], to_verify: ['do sprawdzenia', 'to verify'] };
const fmt = (v: number, locale: 'pl' | 'en') => `${v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB')} mm`;

export function HeightPanel({ t, locale, info, roomId, levelName, scope, onScope, route, drag, pending, onDecide, onValue }: {
  t: T; locale: 'pl' | 'en'; info: HeightInfo; roomId: string; levelName: string; scope: HeightScope; onScope(s: HeightScope): void;
  route: RouteCheck; drag: number | null; pending: { reason: string } | null; onDecide(c: ResistDecision): void; onValue(v: ParsedLength): void;
}) {
  const st = (s: string) => (locale === 'pl' ? STATUS[s]?.[0] : STATUS[s]?.[1]) ?? s;
  const rule = info.override ? 'room' : 'level';
  return (
    <section className="me-heightpanel" aria-label={t('Wysokość pomieszczenia', 'Room height')}>
      <h4 className="me-sub">{t('Wysokość w świetle', 'Clear height')}</h4>
      <div className="me-heights">
        <span className={rule === 'level' ? 'on' : ''}>{t(`Domyślna kondygnacji (${levelName})`, `Level default (${levelName})`)}</span><span className="num">{fmt(info.level, locale)}</span><span className="meta">{t('projekt', 'design')}</span>
        <span className={rule === 'room' ? 'on' : ''}>{t(`Nadpisanie ${roomId}`, `${roomId} override`)}</span><span className="num">{info.override ? fmt(info.override.value, locale) : '—'}</span><span className="meta">{info.override ? st(info.override.status) : ''}</span>
        <span className="on">{t('Obowiązuje', 'In effect')}</span><span className="num on">{fmt(drag ?? info.effective, locale)}</span><span className="meta">{info.measured ? t('zmierzona – zmiana wymaga decyzji', 'measured – a change needs a decision') : ''}</span>
      </div>
      <fieldset className="me-scope" disabled={!route.ok}>
        <legend className="sr-only">{t('Zakres zmiany', 'Scope of the change')}</legend>
        <label className="me-check"><input type="radio" name="height-scope" checked={scope === 'room'} onChange={() => onScope('room')} /> {t('Tylko to pomieszczenie', 'This room only')}</label>
        <label className="me-check"><input type="radio" name="height-scope" checked={scope === 'level'} onChange={() => onScope('level')} /> {t('Cała kondygnacja (domyślna)', 'Whole level (default)')}</label>
      </fieldset>
      <p className="hint">{route.ok ? t('Przeciągnij pomarańczową strzałkę nad sufitem albo wpisz: 2880 albo +50 (co 10 mm; Shift co 1 mm, Alt co 50 mm). Zmiana zapisuje się w rzucie.', 'Drag the arrow above the ceiling or type 2880 or +50 (10 mm steps; Shift 1 mm, Alt 50 mm). The change is saved in the floor plan.') : routeExplanation(route, t)}</p>
      {pending && <DecisionBar reason={pending.reason} locale={locale} onDecide={onDecide} />}
      <ValueBox target={scope === 'room' ? t('Wysokość pomieszczenia', 'Room height') : t('Wysokość kondygnacji', 'Level height')} disabled={!route.ok || !!pending} locale={locale} resetKey={`${roomId}|${scope}`} onValue={onValue} />
    </section>);
}

/** Level defaults in the model overview: one value box per storey (floorplan.setLevel ceiling). */
export function LevelHeights({ t, locale, levels, readOnly, canEdit, pending, onDecide, onValue }: {
  t: T; locale: 'pl' | 'en'; levels: LevelInfo[]; readOnly: boolean; canEdit(l: LevelInfo): boolean;
  pending: { reason: string } | null; onDecide(c: ResistDecision): void; onValue(l: LevelInfo, v: ParsedLength): void;
}) {
  if (!levels.length) return null;
  return (
    <section aria-label={t('Wysokości kondygnacji', 'Level heights')}>
      <h4 className="me-sub">{t('Wysokości kondygnacji', 'Level heights')}</h4>
      {pending && <DecisionBar reason={pending.reason} locale={locale} onDecide={onDecide} />}
      {levels.map(l => (
        <div key={l.id} className="me-levelheight">
          <div className="me-heights"><span>{l.name}</span><span className="num">{fmt(l.ceiling, locale)}</span><span className="meta">{t('w świetle', 'clear')}</span></div>
          <ValueBox target={t(`Wysokość ${l.name}`, `${l.name} height`)} disabled={readOnly || !canEdit(l) || !!pending} locale={locale} resetKey={l.id} onValue={v => onValue(l, v)} />
        </div>))}
      <p className="hint">{t('Wybierz pomieszczenie, żeby zmienić tylko jego wysokość.', 'Select a room to change only its height.')}</p>
    </section>);
}
