// Provenance (E36-F01-S03): glyph + text, never colour only – ● measured, ◉ ordered, ◐ from drawing (design),
// ○ assumed, ⨍ computed, ? to verify. The glyph carries the label as tooltip and accessible name.
import type { ReadingStatus } from '../types';
import { STATUS_COLOR, STATUS_LABEL } from '../claims';

export const STATUS_GLYPH: Record<ReadingStatus, string> = { measured: '●', ordered: '◉', project: '◐', assumed: '○', derived: '⨍', to_verify: '?' };
/** Longer explanation for tooltips and the printed legend. */
export const STATUS_HINT: Record<ReadingStatus, { pl: string; en: string }> = {
  measured: { pl: 'zmierzone na budowie', en: 'measured on site' },
  ordered: { pl: 'z zamówienia (wymiar produktu)', en: 'from an order (product size)' },
  project: { pl: 'z rysunku (projekt)', en: 'from the drawing (design)' },
  assumed: { pl: 'założone – do sprawdzenia', en: 'assumed – to check' },
  derived: { pl: 'wyliczone z innych wartości', en: 'computed from other values' },
  to_verify: { pl: 'do weryfikacji', en: 'to verify' },
};

export function ProvenanceGlyph({ status, locale = 'pl', variant = 'badge' }: { status: ReadingStatus; locale?: 'pl' | 'en'; variant?: 'badge' | 'dot' | 'glyph' }) {
  const label = STATUS_LABEL[status][locale], hint = STATUS_HINT[status][locale];
  if (variant === 'dot' || variant === 'glyph')
    return <span className="pglyph" title={`${STATUS_GLYPH[status]} ${hint}`} aria-label={label} role="img" style={{ color: STATUS_COLOR[status] }}>{STATUS_GLYPH[status]}</span>;
  return <span className="badge" title={hint} style={{ background: STATUS_COLOR[status] }}><span aria-hidden="true">{STATUS_GLYPH[status]} </span>{label}</span>;
}

/** Pill for a reading status used in tables (ok / warn). */
export function StatusPill({ status, locale = 'pl' }: { status: ReadingStatus; locale?: 'pl' | 'en' }) {
  return <span className={'pill ' + (status === 'to_verify' ? 'warn' : 'ok')}><span aria-hidden="true">{STATUS_GLYPH[status]}</span> {STATUS_LABEL[status][locale]}</span>;
}

/** Legend of the glyphs (sheets print it; the editor shows it in the '?' sheet). */
export function ProvenanceLegend({ locale = 'pl' }: { locale?: 'pl' | 'en' }) {
  return (
    <ul className="plegend">{(['measured', 'ordered', 'project', 'assumed', 'derived'] as const).map(s => (
      <li key={s}><span style={{ color: STATUS_COLOR[s] }} aria-hidden="true">{STATUS_GLYPH[s]}</span> {STATUS_HINT[s][locale]}</li>))}</ul>);
}
