// S3 host addition: remarks of the selected elements at the top of the Properties pane (same data as the Check pane).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Problem } from '../../../../core/model';
import { SelectionRemarks, selectionRemarks } from './SelectionRemarks';

const P = (id: string, urn: string, severity: Problem['severity'], basis?: Problem['basis']): Problem =>
  ({ id, severity, component: 'plan', urn, message: 'pl', text: { en: `${id} title\nWhy it matters.` }, ...(basis ? { basis } : {}) });

describe('selection remarks', () => {
  const ps = [P('a', 'w/plan#R1', 'info', { kind: 'practice', label: 'Good practice' }), P('b', 'w/plan#R1', 'error', { kind: 'regulation', label: 'WT 2026 §53' }), P('c', 'w/plan#R2', 'error'), { ...P('d', 'w/other#R1', 'error'), component: 'other' }];
  it('only the selected elements of this part, To fix first', () => {
    expect(selectionRemarks(ps, 'plan', ['w/plan#R1']).map(p => p.id)).toEqual(['b', 'a']);
    expect(selectionRemarks(ps, 'plan', [])).toEqual([]);
  });
  it('renders title, explanation, basis and the fix button', () => {
    const fix = { ...P('e', 'w/plan#R2', 'warning'), fix: { label: 'Enlarge window O2', command: {} as never } };
    const html = renderToStaticMarkup(<SelectionRemarks problems={[fix]} component="plan" selection={['w/plan#R2']} locale="en" readOnly={false} onFix={() => undefined} labels={{ practice: 'Good practice' }} />);
    expect(html).toContain('e title'); expect(html).toContain('Why it matters.'); expect(html).toContain('data-testid="selfix-e"'); expect(html).toContain('Enlarge window O2');
  });
});
