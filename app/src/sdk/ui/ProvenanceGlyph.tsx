// Provenance status shown as a coloured badge or dot (measured / ordered / design / assumed / derived / to verify).
import type { ReadingStatus } from '../types';
import { STATUS_COLOR, STATUS_LABEL } from '../claims';

export function ProvenanceGlyph({ status, locale = 'pl', variant = 'badge' }: { status: ReadingStatus; locale?: 'pl' | 'en'; variant?: 'badge' | 'dot' }) {
  const label = STATUS_LABEL[status][locale];
  if (variant === 'dot') return <span className="dot" title={label} aria-label={label} style={{ background: STATUS_COLOR[status] }} />;
  return <span className="badge" style={{ background: STATUS_COLOR[status] }}>{label}</span>;
}

/** Pill for a reading status used in tables (ok / warn). */
export function StatusPill({ status, locale = 'pl' }: { status: ReadingStatus; locale?: 'pl' | 'en' }) {
  return <span className={'pill ' + (status === 'to_verify' ? 'warn' : 'ok')}>{STATUS_LABEL[status][locale]}</span>;
}
