// Status bar (ux-v2 spec §4.5, §7): left – the result of the user's own action (frame.report, with Undo) or else the
// tool / selection hint; right – what happened elsewhere (linked parts updated · Show changes), facts, units.
// Both sides are polite live regions; messages replace each other, they never stack and never take focus.
import type { ReactNode } from 'react';

export interface StatusReport { text: string; undo?: () => void; id: number }

export function StatusBar({ label, hint, report, undoLabel, impact, facts, units }: {
  label: string; hint: string; report: StatusReport | null; undoLabel: string;
  impact?: ReactNode; facts: { id: string; text: string }[]; units: string;
}) {
  return (
    <footer className="ev2-status" aria-label={label} data-f6-region="status">
      <span className="ev2-status__left" role="status" aria-live="polite" data-testid="status-hint">
        {report ? <>{report.text}{report.undo && <> · <button type="button" className="sh-link ev2-status__link" onClick={report.undo}>{undoLabel}</button></>}</> : hint}
      </span>
      <span className="ev2-status__right">
        <span role="status" aria-live="polite" className="ev2-status__impact" data-testid="status-impact">{impact}</span>
        {facts.map(f => <span key={f.id} className="ev2-status__fact">{f.text}</span>)}
        <span className="ev2-status__fact">{units}</span>
      </span>
    </footer>
  );
}
