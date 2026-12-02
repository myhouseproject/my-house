// Check pane (ux-v2 spec §6, host-owned): the part's remarks from snap.problems (logic lifted from the old
// ProblemsPanel), grouped To fix then To consider. Each card: title, plain explanation, "Basis: …", the one-click
// fix (Problem.fix → one undoable command, result in the status bar) and "Show on the plan" (frame.onReveal handler
// of the editor, else selects the element). Pro adds the rule id and the "verify" flag.
import type { ComponentId, Problem } from '../../../../core/model';
import type { ChromeCommand } from '../../../../sdk/chrome';
import { msg } from '../../../../sdk/i18n';
import { RemarkCard, StateView, kitStrings, remarkKindOf } from '../../../../sdk/ui/kit';
import { CommandRow } from '../RibbonV2';
import type { Locale } from '../common';

export interface Remarks { fix: Problem[]; consider: Problem[] }

/** Remarks of one part, To fix (errors first) then To consider. Exported for tests. */
export function groupRemarks(problems: Problem[], component: ComponentId): Remarks {
  const order = { error: 0, warning: 1, info: 2 } as const;
  const mine = problems.filter(p => p.component === component).sort((a, b) => order[a.severity] - order[b.severity]);
  const out: Remarks = { fix: [], consider: [] };
  for (const p of mine) out[remarkKindOf(p.severity, p.basis?.kind)].push(p);
  return out;
}

/** Remark title and explanation: Problem.text (localisable) wins over the legacy message; a first line break
 *  separates the title from the explanation ("Living room: too little daylight\nWindows are 1:11 …"). */
export function remarkText(p: Problem, locale: Locale): { title: string; body?: string } {
  const s = p.text !== undefined ? msg(locale, p.text) : p.message;
  const i = s.indexOf('\n');
  return i > 0 ? { title: s.slice(0, i).trim(), body: s.slice(i + 1).trim() } : { title: s };
}

export function CheckPane({ problems, component, locale, mode, readOnly, actions, elementName, onFix, onShow, labels }: {
  problems: Problem[]; component: ComponentId; locale: Locale; mode: 'basic' | 'pro'; readOnly: boolean;
  actions?: ChromeCommand[];
  elementName(p: Problem): string | undefined;
  onFix(p: Problem): void;
  onShow?(p: Problem): void;
  labels: { none: string; practice: string; rule(id: string): string; verify: string; show(name: string): string; actions: string };
}) {
  const S = kitStrings();
  const r = groupRemarks(problems, component);
  const card = (p: Problem) => {
    const kind = remarkKindOf(p.severity, p.basis?.kind);
    const { title, body } = remarkText(p, locale);
    const name = elementName(p);
    const basis = p.basis ? (p.basis.kind === 'practice' && !p.basis.label ? labels.practice : p.basis.label) : p.source?.label;
    return (
      <RemarkCard key={p.id} kind={kind} title={name && !title.includes(name) ? `${name}: ${title}` : title} basis={basis}
        fix={p.fix ? { label: p.fix.label, onClick: () => onFix(p), disabled: readOnly, testId: `fix-${p.id}` } : undefined}
        onShow={p.urn && onShow ? () => onShow(p) : undefined} showLabel={name ? labels.show(name) : S.showOnPlan}
        meta={mode === 'pro' && (p.source?.rule || p.source?.verify) ? <>{p.source?.rule && <span>{labels.rule(p.source.rule)}</span>}{p.source?.verify && <span> {labels.verify}</span>}</> : undefined}>
        {body || p.hint ? <>{body}{body && p.hint ? ' ' : ''}{p.hint}</> : undefined}
      </RemarkCard>
    );
  };
  return (
    <div className="ev2-check" data-testid="check-pane">
      {actions && actions.length > 0 && <CommandRow commands={actions} label={labels.actions} locale={locale} className="ev2-check__actions" />}
      {!r.fix.length && !r.consider.length
        ? <StateView kind="empty" compact text={labels.none} />
        : <div className="ev2-check__list">{r.fix.map(card)}{r.consider.map(card)}</div>}
      <p className="ds-hint ev2-check__foot">{S.remarksDoNotBlock}</p>
    </div>
  );
}
