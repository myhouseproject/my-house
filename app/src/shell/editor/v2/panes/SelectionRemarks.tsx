// Inline remarks of the selection at the bottom of the Properties pane, below the element's fields (ux-v2 spec §6: "An inline To fix card appears
// when the selection has a remark, with its one-click fix"). Host-owned – the same data and fix path as the Check
// pane – so every migrated editor gets it without reading problems itself (added in S3, logged in
// INTERFACE_REQUESTS "UXV2-S3 API changes").
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/** Acceptance-5 (minor 9 / C): the cards collapse to one line ("To fix · title ▸") when, expanded, they would push
 *  the element's own fields (or the armed tool's settings) below the fold, and always while a placement tool is armed,
 *  so a field the user is about to pick never moves under the pointer when a remark appears. A line expands on click. */
export function SelectionRemarks({ problems, component, selection, locale, readOnly, onFix, labels, toolArmed = false }: {
  problems: Problem[]; component: ComponentId; selection: readonly Urn[]; locale: Locale; readOnly: boolean;
  onFix(p: Problem): void; labels: { practice: string; toFix?: string; toConsider?: string; expand?: string }; toolArmed?: boolean;
}) {
  const mine = selectionRemarks(problems, component, selection);
  const ref = useRef<HTMLDivElement>(null);
  const [crowded, setCrowded] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const key = mine.map(p => p.id).join('|');
  useEffect(() => setOpen(new Set()), [key]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || crowded) return;
    // the pane body that scrolls: if the remarks plus the slot content below them overflow it, collapse
    const pane = el.closest<HTMLElement>('.ev2-pane__body');
    const own = el.previousElementSibling as HTMLElement | null; // the element's own fields sit above the remarks
    if (pane && pane.clientHeight > 0 && el.offsetHeight + (own?.offsetHeight ?? 0) > pane.clientHeight) setCrowded(true);
  }, [key, crowded]);
  useEffect(() => setCrowded(false), [key]);
  if (!mine.length) return null;
  const collapsed = toolArmed || crowded || mine.length > 2;
  return (
    <div ref={ref} className="ev2-selremarks" data-testid="selection-remarks" data-collapsed={collapsed ? 'true' : undefined}>
      {mine.map(p => {
        const { title, body } = remarkText(p, locale);
        const kind = remarkKindOf(p.severity, p.basis?.kind);
        if (collapsed && !open.has(p.id)) return (
          <button key={p.id} type="button" className={`ev2-selremark-line ev2-selremark-line--${kind}`} aria-expanded="false" data-testid={`selremark-line-${p.id}`}
            onClick={() => setOpen(o => new Set([...o, p.id]))} title={labels.expand}>
            <span className="ev2-selremark-tag">{kind === 'fix' ? `⚠ ${labels.toFix ?? 'To fix'}` : `i ${labels.toConsider ?? 'To consider'}`}</span>
            <span className="ev2-selremark-title">{title}</span><span aria-hidden="true">▸</span>
          </button>
        );
        const basis = p.basis ? (p.basis.kind === 'practice' && !p.basis.label ? labels.practice : p.basis.label) : p.source?.label;
        return (
          <RemarkCard key={p.id} kind={kind} title={title} basis={basis}
            fix={p.fix ? { label: p.fix.label, onClick: () => onFix(p), disabled: readOnly, testId: `selfix-${p.id}` } : undefined}>
            {body || p.hint ? <>{body}{body && p.hint ? ' ' : ''}{p.hint}</> : undefined}
          </RemarkCard>
        );
      })}
    </div>
  );
}
