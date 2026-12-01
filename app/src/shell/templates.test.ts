import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { applyChangeset } from '../commands/bus';
import type { ProjectState } from '../core/model';
import { TEMPLATES, planTemplate } from './templates';

const empty = (): ProjectState => ({ workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: {} });

describe('workspace templates (E02-F04-S01)', () => {
  const registry = createBuiltinRegistry();
  it('"Existing house from PDF" creates the wired chain as one changeset', () => {
    const plan = planTemplate('existing-pdf', empty(), registry, 'pl');
    expect(Object.values(plan.created)).toEqual(['documents', 'pdf-underlay', 'floor-plan-ground', 'building-model', 'room-schedule']);
    expect(plan.wired.map(w => `${w.from}→${w.to}.${w.port}`)).toEqual(['documents→pdf-underlay.source', 'pdf-underlay→floor-plan-ground.underlay', 'floor-plan-ground→building-model.levels', 'building-model→room-schedule.semantic']);
    expect(plan.skipped.map(s => `${s.from}→${s.to}`)).toEqual([]);   // R1: the floor plan has an underlay input
    const cs = { id: 'cs1', label: plan.label, author: 'owner', at: '2026-01-01T00:00:00Z', commands: plan.commands.map((c, i) => ({ ...c, id: `c${i}`, author: 'owner', at: '2026-01-01T00:00:00Z' })) };
    const r = applyChangeset(empty(), cs as never, { registry });
    expect(Object.keys(r.state.components)).toHaveLength(5);
    expect(r.state.components['room-schedule'].component.connectors[0].source).toEqual({ component: 'building-model', port: 'semantic' });
  });
  it('every template plans without errors and avoids id clashes', () => {
    const st = empty();
    for (const t of TEMPLATES) {
      const plan = planTemplate(t.id, st, registry, 'en');
      expect(plan.commands.length).toBeGreaterThan(0);
      const cs = { id: 'x', label: plan.label, author: 'owner', at: 'a', commands: plan.commands.map((c, i) => ({ ...c, id: `c${i}`, author: 'owner', at: 'a' })) };
      Object.assign(st, applyChangeset(st, cs as never, { registry }).state);
    }
    expect(Object.keys(st.components)).toContain('floor-plan-ground-2');
  });
  it('records the starting point (S5): one room is a renovation, everything else a new house', () => {
    const one = planTemplate('one-room', empty(), registry, 'en');
    expect(one.startingPoint).toBe('renovation');
    const cs = { id: 'cs', label: one.label, author: 'owner', at: 'a', commands: one.commands.map((c, i) => ({ ...c, id: `c${i}`, author: 'owner', at: 'a' })) };
    const st = applyChangeset(empty(), cs as never, { registry }).state;
    expect(st.workspace.settings.startingPoint).toBe('renovation');
    expect(planTemplate('existing-pdf', empty(), registry, 'en').startingPoint).toBe('new-house');
    // a second template keeps the stored starting point
    expect(planTemplate('blank-plot', st, registry, 'en').commands.some(c => c.type === 'core.updateWorkspace')).toBe(false);
  });
});
