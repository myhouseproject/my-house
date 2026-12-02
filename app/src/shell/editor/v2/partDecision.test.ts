import { describe, expect, it } from 'vitest';
import { createNotifier } from '../../notify/notify';
import { decidePart, partDecisionId } from './partDecision';

describe('hostExtras.decide → decision notice on the part (S4c)', () => {
  it('raises a decision tagged with the part (Notifications + PartBanner), replaces by id, dismisses', () => {
    const n = createNotifier();
    let ran = '';
    decidePart(n, 'sheets', { id: 'review', title: 'This sheet changed together with Floor plan.', body: 'A-01 shows a drawing that changed.', actions: [{ label: 'Reviewed', primary: true, run: () => { ran = 'first'; } }] });
    const d = n.get().decisions;
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ id: partDecisionId('sheets', 'review'), part: 'sheets', title: 'This sheet changed together with Floor plan.' });
    expect(d[0].actions[0].primary).toBe(true);
    // the same text again: kept in place (no re-order), latest handler runs
    const at = d[0].at;
    decidePart(n, 'sheets', { id: 'review', title: 'This sheet changed together with Floor plan.', body: 'A-01 shows a drawing that changed.', actions: [{ label: 'Reviewed', run: () => { ran = 'second'; } }] });
    expect(n.get().decisions).toHaveLength(1);
    expect(n.get().decisions[0].at).toBe(at);
    n.get().decisions[0].actions[0].run();
    expect(ran).toBe('second');
    // new text replaces the open one (same id)
    decidePart(n, 'sheets', { id: 'review', title: 'These sheets changed together with Floor plan.', body: 'A-01, A-03 …', actions: [] });
    expect(n.get().decisions.map(x => x.title)).toEqual(['These sheets changed together with Floor plan.']);
    // ids are scoped by part
    decidePart(n, 'other', { id: 'review', title: 'x', body: 'y', actions: [] });
    expect(n.get().decisions).toHaveLength(2);
    decidePart(n, 'sheets', { id: 'review', dismiss: true });
    expect(n.get().decisions.map(x => x.part)).toEqual(['other']);
  });
});
