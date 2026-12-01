// States and remarks (ux-v2 spec §6, §8; plan S1a). StateView renders the four states every page, pane and editor
// implements – empty, loading, error, nothing selected – with the copy pattern "what is the case → why → the next
// step (a button)". RemarkCard is the To fix / To consider card of the Check and Properties panes.
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button, Skeleton, cx } from './components';
import { I, Icon } from './icons';
import { kitStrings } from './strings';
import { Disclosure } from './form';

export interface StateAction { label: string; onClick(): void; icon?: string; testId?: string }

export type StateKind = 'empty' | 'loading' | 'error' | 'nothing-selected';

export interface StateViewProps {
  kind: StateKind;
  /** Optional short heading. */
  title?: string;
  /** The sentence: what is the case and why ("The plan is empty. Draw the first wall, or start from a file."). */
  text?: string;
  /** error: what was kept (default "Your project is safe."). */
  kept?: string | false;
  /** The next step as one primary button, then at most one secondary. */
  primary?: StateAction;
  secondary?: StateAction;
  /** error: the technical message. Shown only inside a collapsed "Details" – never on the surface. */
  details?: unknown;
  /** loading: a skeleton matching the final layout (default: 4 rows). The sentence appears after `delayMs`. */
  skeleton?: ReactNode;
  delayMs?: number;
  icon?: string;
  compact?: boolean;
  /** nothing-selected: the part's own properties follow the hint. */
  children?: ReactNode;
  className?: string;
}

/** Technical text of anything thrown, for the Details disclosure. */
export function detailsText(e: unknown): string {
  if (e instanceof Error) return [e.name && e.name !== 'Error' ? `${e.name}: ${e.message}` : e.message, e.stack?.split('\n').slice(1, 6).join('\n')].filter(Boolean).join('\n');
  if (typeof e === 'string') return e;
  try { return JSON.stringify(e, null, 1); } catch { return String(e); }
}

function Actions({ primary, secondary }: { primary?: StateAction; secondary?: StateAction }) {
  if (!primary && !secondary) return null;
  return (
    <div className="ds-row ds-state__actions">
      {primary && <Button variant="primary" icon={primary.icon} onClick={primary.onClick} data-testid={primary.testId}>{primary.label}</Button>}
      {secondary && <Button icon={secondary.icon} onClick={secondary.onClick} data-testid={secondary.testId}>{secondary.label}</Button>}
    </div>
  );
}

export function StateView({ kind, title, text, kept, primary, secondary, details, skeleton, delayMs = 1000, icon, compact, children, className }: StateViewProps) {
  const S = kitStrings();
  const [late, setLate] = useState(delayMs <= 0);
  useEffect(() => {
    if (kind !== 'loading' || delayMs <= 0) return;
    const t = setTimeout(() => setLate(true), delayMs);
    return () => clearTimeout(t);
  }, [kind, delayMs]);
  const tid = useId();
  const cls = cx('ds-state', `ds-state--${kind}`, compact && 'ds-state--compact', className);
  if (kind === 'loading') {
    return (
      <div className={cls} aria-busy="true">
        {skeleton ?? <Skeleton rows={4} />}
        <p className="ds-state__text" role="status">{late ? text ?? S.stillLoading : ''}</p>
      </div>
    );
  }
  if (kind === 'error') {
    const tech = details === undefined ? '' : detailsText(details);
    return (
      <div className={cls} role="alert" aria-labelledby={title ? tid : undefined}>
        <span className="ds-state__icon ds-state__icon--error" aria-hidden="true"><Icon d={I.problems} size={24} /></span>
        {title && <h3 id={tid} className="ds-state__title">{title}</h3>}
        {text && <p className="ds-state__text">{text}{kept !== false && <> {kept ?? S.projectSafe}</>}</p>}
        <Actions primary={primary} secondary={secondary} />
        {tech && <Disclosure label={S.details} className="ds-state__details"><pre className="ds-state__pre">{tech}</pre></Disclosure>}
      </div>
    );
  }
  if (kind === 'nothing-selected') {
    return (
      <div className={cls}>
        <p className="ds-state__text">{text ?? `${S.nothingSelected} ${S.nothingSelectedHint}`}</p>
        {children}
      </div>
    );
  }
  return (
    <div className={cls}>
      {icon && <span className="ds-state__icon" aria-hidden="true"><Icon d={icon} size={28} /></span>}
      {title && <h3 className="ds-state__title">{title}</h3>}
      {text && <p className="ds-state__text">{text}</p>}
      <Actions primary={primary} secondary={secondary} />
      {children}
    </div>
  );
}

// ---------- RemarkCard ----------
export type RemarkKind = 'fix' | 'consider';

/** Check-pane mapping (plan S2): errors and warnings with a regulation (or no) basis → To fix; info or good
 *  practice → To consider (never counted in "To fix: n"). */
export function remarkKindOf(severity: 'error' | 'warning' | 'info', basis?: 'regulation' | 'practice' | 'print'): RemarkKind {
  return severity === 'info' || basis === 'practice' ? 'consider' : 'fix';
}

export interface RemarkCardProps {
  kind: RemarkKind;
  /** "Living room: too little daylight" */
  title: string;
  /** Plain explanation with numbers. */
  children?: ReactNode;
  /** "WT 2026 §53 ust. 2" – rendered as "Basis: …". */
  basis?: string;
  /** One-click fix ("Enlarge window O2 to 180 × 150 cm"); undoable with Ctrl Z. */
  fix?: StateAction & { disabled?: boolean };
  /** "Show on the plan" */
  onShow?(): void;
  showLabel?: string;
  /** Pro: rule id and measured values. */
  meta?: ReactNode;
  className?: string;
}

/** A remark: word + glyph (never colour only), explanation, basis line, fix button, show-on-plan link. */
export function RemarkCard({ kind, title, children, basis, fix, onShow, showLabel, meta, className }: RemarkCardProps) {
  const S = kitStrings();
  const tid = useId();
  return (
    <article className={cx('ds-remark', `ds-remark--${kind}`, className)} aria-labelledby={tid}>
      <div className="ds-remark__tag"><span aria-hidden="true">{kind === 'fix' ? '⚠' : 'i'}</span> {kind === 'fix' ? S.toFix : S.toConsider}</div>
      <h3 id={tid} className="ds-remark__title">{title}</h3>
      {children && <div className="ds-remark__text">{children}</div>}
      {basis && <p className="ds-remark__basis">{S.basis} {basis}</p>}
      {meta && <div className="ds-remark__meta">{meta}</div>}
      {(fix || onShow) && (
        <div className="ds-row">
          {fix && <Button size="sm" variant="primary" icon={fix.icon} disabled={fix.disabled} onClick={fix.onClick} data-testid={fix.testId}>{fix.label}</Button>}
          {onShow && <Button size="sm" variant="ghost" onClick={onShow}>{showLabel ?? S.showOnPlan}</Button>}
        </div>
      )}
    </article>
  );
}
