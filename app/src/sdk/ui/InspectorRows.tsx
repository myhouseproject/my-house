// Inspector rows (E15-F02-S03): plain key/value rows and parameter rows bound to a claim stack. A parameter row
// shows the effective value with its provenance glyph, the claim stack (newest first, winner marked) and an
// inline editor where the status of the new claim is chosen with chips (measured / from drawing / assumed).
// Protected values resist: the caller runs the three-choice rule (DecisionBar) before dispatching.
// Since ux-v2 S1a these are thin wrappers over the kit's Field family (sdk/ui/kit/form.tsx) with the editors'
// legacy markup kept (classic classes), so editors render unchanged until their migration (S3–S6).
import { useState, type ReactNode } from 'react';
import type { Param } from '../claims';
import type { Status } from '../types';
import { fmtMm } from '../expr';
import { parseLength } from './length';
import { ProvenanceGlyph, STATUS_GLYPH, STATUS_HINT } from './ProvenanceGlyph';
import { L } from './i18n';
import { Field, FieldHeader, FieldList } from './kit/form';

/** Inspector heading → kit FieldHeader (legacy classes). */
export function InspectorHeader({ title, kind, children }: { title: string; kind?: string; children?: ReactNode }) {
  return <FieldHeader classic title={title} kind={kind}>{children}</FieldHeader>;
}

/** Key/value facts → kit FieldList (a dl of read-only FieldRows). */
export function InspectorRows({ rows }: { rows: [string, ReactNode][] }) {
  return <FieldList rows={rows} />;
}

const INTENT = { correction: { pl: 'korekta pomiaru', en: 'measurement correction' }, change: { pl: 'planowana zmiana', en: 'planned change' }, unlock: { pl: 'odblokowane', en: 'unlocked' } };
const CHIPS: Status[] = ['measured', 'project', 'assumed'];

export interface ParamRowProps {
  label: string;
  /** The parameter (claim stack). Omit with `mixed` for a multi-selection with differing values. */
  p?: Param;
  locale?: 'pl' | 'en';
  /** value (mm), expression as typed, chosen status of the new claim, relative entry. */
  onSet?: (value: number, expression: string, status: Status, relative: boolean) => void;
  mixed?: boolean;
  /** Consumed value: read-only, edited at its source ('z ⬡ Model ↗'). */
  source?: { label: string; onJump?(): void };
  /** Driven by a dimension (⨍) – value computed, edit the dimension instead. */
  driven?: boolean;
  allowRelative?: boolean;
}

export function ParamRow({ label, p, locale = 'en', onSet, mixed, source, driven, allowRelative = false }: ParamRowProps) {
  const t = L(locale);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Status>(p?.status === 'measured' ? 'measured' : 'assumed');
  const [err, setErr] = useState('');
  const editable = !!onSet && !source;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseLength(text);
    if (!r.ok) { setErr(r.error[locale]); return; }
    if (r.relative && !allowRelative) { setErr(t('Wpisz wartość bezwzględną', 'Enter an absolute value')); return; }
    setErr(''); setText('');
    onSet!(r.mm, r.expression, status, r.relative);
  };
  return (
    <div className={'param' + (open ? ' open' : '')}>
      <button type="button" className="param-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="k">{label}</span>
        <span className="v num">{mixed ? t('— mieszane —', '— mixed —') : p ? fmtMm(p.value, locale) : '—'}</span>
        {!mixed && p && <ProvenanceGlyph status={driven ? 'derived' : p.status} locale={locale} variant="glyph" />}
        {source && <span className="src">{t('z', 'from')} ⬡ {source.label} ↗</span>}
        {!mixed && p && p.claims.length > 1 && <span className="claims-count" title={t('Stos twierdzeń', 'Claim stack')}>{p.claims.length}</span>}
      </button>
      {open && (
        <div className="param-body">
          {!mixed && p && (
            <ol className="claims">{[...p.claims].reverse().map((c, i) => (
              <li key={i} className={i === 0 && c.value === p.value ? 'win' : ''}>
                <b className="num">{fmtMm(c.value, locale)}</b> <ProvenanceGlyph status={c.status} locale={locale} />
                {c.intent && <span className="intent">{INTENT[c.intent][locale]}</span>}
                <div className="meta">{[c.expression && `„${c.expression}”`, c.source_id, c.on, c.by, c.note].filter(Boolean).join(' · ')}</div>
              </li>))}</ol>)}
          {source && <p className="hint">{t('Wartość pochodzi z innego składnika.', 'This value comes from another component.')} {source.onJump && <button type="button" className="link" onClick={source.onJump}>{t('Edytuj u źródła', 'Edit at source')} ↗</button>}</p>}
          {driven && <p className="hint">⨍ {t('Wartość wynika z wymiaru wiodącego – zmień wymiar.', 'Value is driven by a dimension – change the dimension.')}</p>}
          {editable && (
            <form className="inline-set" onSubmit={submit}>
              <div className="chips" role="radiogroup" aria-label={t('Status nowej wartości', 'Status of the new value')}>
                {CHIPS.map(s => (
                  <button type="button" key={s} role="radio" aria-checked={status === s} className={'chip' + (status === s ? ' on' : '')} title={STATUS_HINT[s][locale]} onClick={() => setStatus(s)}>
                    <span aria-hidden="true">{STATUS_GLYPH[s]}</span> {{ measured: t('pomiar', 'measured'), project: t('z rysunku', 'drawing'), assumed: t('założenie', 'assumed') }[s as 'measured']}
                  </button>))}
              </div>
              {/* the entry is a kit Field: label (visually hidden – the row head shows it), error linked by aria-describedby */}
              <Field label={label} hideLabel error={err || undefined} alertError className="grow">
                {f => (
                  <div className="row">
                    <input {...f} value={text} onChange={e => setText(e.target.value)} inputMode="decimal" autoComplete="off"
                      placeholder={mixed ? t('wartość dla wszystkich', 'value for all') : t('np. 150, 15cm, +12', 'e.g. 150, 15cm, +12')} />
                    <button className="btn sm primary">{t('Ustaw', 'Set')}</button>
                  </div>)}
              </Field>
            </form>)}
        </div>)}
    </div>);
}
