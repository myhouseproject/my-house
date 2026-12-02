// Inline remarks of the selection at the top of the Properties pane (ux-v2 spec §6: "An inline To fix card appears
// when the selection has a remark, with its one-click fix"). Host-owned – the same data and fix path as the Check
// pane – so every migrated editor gets it without reading problems itself (added in S3, logged in
// INTERFACE_REQUESTS "UXV2-S3 API changes").
import type { ComponentId, Problem, Urn } from '../../../../core/model';
import { RemarkCard, remarkKindOf } from '../../../../sdk/ui/kit';
import { remarkText } from './CheckPane';
import type { Locale } from '../common';

/** Remarks of `component` pinned to one of the selected elements, To fix first. Exported for tests. */
export function selectionRemarks(problems: Problem[], component: ComponentId, selection: readonly Urn[]): Problem[] {
  if (!selection.length) return [];
  const sel = new Set(selection);
  const order = { error: 0, warning: 1, info: 2 } as const;
  return problems.filter(p => p.component === component && !!p.urn && sel.has(p.urn))
    .sort((a, b) => (remarkKindOf(a.severity, a.basis?.kind) === 'fix' ? 0 : 1) - (remarkKindOf(b.severity, b.basis?.kind) === 'fix' ? 0 : 1) || order[a.severity] - order[b.severity]);
}

export function SelectionRemarks({ problems, component, selection, locale, readOnly, onFix, labels }: {
  problems: Problem[]; component: ComponentId; selection: readonly Urn[]; locale: Locale; readOnly: boolean;
  onFix(p: Problem): void; labels: { practice: string };
}) {
  const mine = selectionRemarks(problems, component, selection);
  if (!mine.length) return null;
  return (
    <div className="ev2-selremarks" data-testid="selection-remarks">
      {mine.map(p => {
        const { title, body } = remarkText(p, locale);
        const basis = p.basis ? (p.basis.kind === 'practice' && !p.basis.label ? labels.practice : p.basis.label) : p.source?.label;
        return (
          <RemarkCard key={p.id} kind={remarkKindOf(p.severity, p.basis?.kind)} title={title} basis={basis}
            fix={p.fix ? { label: p.fix.label, onClick: () => onFix(p), disabled: readOnly, testId: `selfix-${p.id}` } : undefined}>
            {body || p.hint ? <>{body}{body && p.hint ? ' ' : ''}{p.hint}</> : undefined}
          </RemarkCard>
        );
      })}
    </div>
  );
}
