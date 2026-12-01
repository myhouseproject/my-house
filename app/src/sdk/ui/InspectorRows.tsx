// Inspector rows: plain key/value rows and parameter rows with the claim stack and an inline value box.
import { useState, type ReactNode } from 'react';
import type { Param } from '../claims';
import { fmtMm, parseLength } from '../expr';
import { ProvenanceGlyph } from './ProvenanceGlyph';
import { L } from './i18n';

export function InspectorHeader({ title, kind, children }: { title: string; kind?: string; children?: ReactNode }) {
  return <div className="props-head"><strong>{title}</strong>{kind && <span className="kind">{kind}</span>}{children}</div>;
}

export function InspectorRows({ rows }: { rows: [string, ReactNode][] }) {
  return <dl>{rows.map(([k, v]) => [<dt key={'k' + k}>{k}</dt>, <dd key={'v' + k}>{v}</dd>])}</dl>;
}

const INTENT = { correction: { pl: 'korekta pomiaru', en: 'measurement correction' }, change: { pl: 'planowana zmiana', en: 'planned change' }, unlock: { pl: 'odblokowane', en: 'unlocked' } };

export function ParamRow({ label, p, locale = 'pl', onSet }: { label: string; p: Param; locale?: 'pl' | 'en'; onSet?: (value: number, expression: string) => void }) {
  const t = L(locale);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  return (
    <div className="param">
      <button type="button" className="param-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="k">{label}</span>
        <span className="v">{fmtMm(p.value, locale)}</span>
        <ProvenanceGlyph status={p.status} locale={locale} />
        {p.claims.length > 1 && <span className="claims-count" title={t('Stos twierdzeń', 'Claim stack')}>{p.claims.length}</span>}
      </button>
      {open && (
        <div className="param-body">
          <ol className="claims">{[...p.claims].reverse().map((c, i) => (
            <li key={i} className={i === 0 && c.value === p.value ? 'win' : ''}>
              <b>{fmtMm(c.value, locale)}</b> <ProvenanceGlyph status={c.status} locale={locale} />
              {c.intent && <span className="intent">{INTENT[c.intent][locale]}</span>}
              <div className="meta">{[c.expression && `„${c.expression}”`, c.source_id, c.on, c.note].filter(Boolean).join(' · ')}</div>
            </li>))}</ol>
          {onSet && (
            <form className="inline-set" onSubmit={e => { e.preventDefault(); const r = parseLength(text); if (r && !r.relative) { onSet(r.value, r.expression); setText(''); } }}>
              <input value={text} onChange={e => setText(e.target.value)} placeholder={t('nowa wartość, np. 150 lub 15cm', 'new value, e.g. 150 or 15cm')} aria-label={label} />
              <button>{t('Ustaw', 'Set')}</button>
            </form>)}
        </div>)}
    </div>);
}
