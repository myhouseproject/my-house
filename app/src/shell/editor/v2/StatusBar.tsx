// Status bar (ux-v2 spec §4.5, §7): left – the result of the user's own action (notify({ kind: 'result' }) /
// frame.report, with Undo while that change is still the top of the undo stack) or else the tool / selection hint;
// right – what happened elsewhere (linked parts updated · Show changes), facts, units. Both sides are polite live
// regions; messages replace each other, never stack and never take focus. The host claims the notifier's status slot
// (notifier.claimStatus) while this bar is mounted.
import type { ReactNode } from 'react';
import type { StatusTone } from '../../../sdk/chrome';
import { cx } from '../../../sdk/ui/kit';

export interface StatusReport { text: string; undo?: () => void; actionLabel?: string; id: number; tone?: StatusTone }

export function StatusBar({ label, hint, hintTone, report, undoLabel, impact, facts, units }: {
  label: string; hint: string; hintTone?: StatusTone; report: StatusReport | null; undoLabel: string;
  impact?: ReactNode; facts: { id: string; text: string; tone?: StatusTone }[]; units: string;
}) {
  return (
    <footer className="ev2-status" aria-label={label} data-f6-region="status">
      <span className={cx('ev2-status__left', report ? report.tone && `is-${report.tone}` : hintTone && `is-${hintTone}`)} role="status" aria-live="polite" data-testid="status-hint">
        {report ? <>{report.text}{report.undo && <> · <button type="button" className="sh-link ev2-status__link" data-testid="status-undo" onClick={report.undo}>{report.actionLabel ?? undoLabel}</button></>}</> : hint}
      </span>
      <span className="ev2-status__right">
        <span role="status" aria-live="polite" className="ev2-status__impact" data-testid="status-impact">{impact}</span>
        {facts.map(f => <span key={f.id} className={cx('ev2-status__fact', f.tone && `is-${f.tone}`)}>{f.text}</span>)}
        <span className="ev2-status__fact">{units}</span>
      </span>
    </footer>
  );
}
