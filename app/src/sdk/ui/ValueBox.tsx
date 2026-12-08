// Dimension / value box (§7.1): type '+52,6', '2650' or '75+100+90cm'; shows the owner's decision when a
// measured or ordered value resists the change (correction / planned change / unlock / cancel).
import { useEffect, useState } from 'react';
import { parseLength, type ParsedLength } from '../parseLength';
import { L } from './i18n';

export type ResistDecision = 'correction' | 'change' | 'unlock' | 'cancel';

export function DecisionBar({ reason, locale = 'en', onDecide }: { reason: string; locale?: 'pl' | 'en'; onDecide(choice: ResistDecision): void }) {
  const t = L(locale);
  return (
    <div className="decision" role="alertdialog" aria-label={t('Wartość chroniona', 'Protected value')}>
      <span>🔒 {reason} {t('Co chcesz zrobić?', 'What do you want to do?')}</span>
      <button onClick={() => onDecide('correction')} title={t('Nowy pomiar zastępuje poprzedni (stary zostaje w historii)', 'A new measurement replaces the old one (kept in history)')}>{t('Popraw pomiar', 'Correct measurement')}</button>
      <button onClick={() => onDecide('change')} title={t('Rzeczywistość zostaje; to projektowana zmiana', 'Reality stays; this is a design change')}>{t('Zaplanuj zmianę', 'Plan a change')}</button>
      <button onClick={() => onDecide('unlock')} title={t('Pomiar traci rangę – pojawi się w Problemach', 'The measurement loses rank – shows in Problems')}>{t('Odblokuj jako założenie', 'Unlock as assumption')}</button>
      <button className="ghost" onClick={() => onDecide('cancel')}>{t('Anuluj', 'Cancel')}</button>
    </div>);
}

export function ValueBox({ target, disabled, locale = 'en', resetKey, onValue, pending, onDecide, allowRelative = true }: {
  target: string; disabled?: boolean; locale?: 'pl' | 'en'; resetKey?: unknown; allowRelative?: boolean;
  onValue(parsed: ParsedLength): void;
  pending?: { reason: string } | null; onDecide?(choice: ResistDecision): void;
}) {
  const t = L(locale);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setText(''); setErr(''); }, [resetKey]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseLength(text);
    if (!r || (!allowRelative && r.relative)) { setErr(t('Nie rozumiem wartości – przykłady: 2650, +52,6, 265cm, 75+100+90cm', 'Cannot read the value – examples: 2650, +52.6, 265cm, 75+100+90cm')); return; }
    setErr(''); setText(''); onValue(r);
  };
  return (
    <div className="dimbox">
      {pending && onDecide && <DecisionBar reason={pending.reason} locale={locale} onDecide={onDecide} />}
      <form onSubmit={submit}>
        <label>{target}
          <input value={text} onChange={e => setText(e.target.value)} disabled={disabled} inputMode="decimal" autoComplete="off"
            placeholder={disabled ? '' : t('np. +52,6 · 2650 · 75+100+90cm', 'e.g. +52.6 · 2650 · 75+100+90cm')} />
        </label>
        <button disabled={disabled} aria-label={t('Zastosuj', 'Apply')}>↵</button>
      </form>
      {err && <div className="err">{err}</div>}
    </div>);
}
