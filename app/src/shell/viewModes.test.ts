import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { applyChangeset } from '../commands/bus';
import type { ProjectState } from '../core/model';
import { hasViewModes, levelOf, modelFor, plansOf, viewModeOf } from './viewModes';

const empty = (): ProjectState => ({ workspace: { schema: 'myhouse.workspace/1', id: 'w', name: 'W', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: {} });
const run = (st: ProjectState, commands: { type: string; target: string; payload: unknown }[], registry: ReturnType<typeof createBuiltinRegistry>) =>
  applyChangeset(st, { id: 'cs', label: 'x', author: 'o', at: 'a', commands: commands.map((c, i) => ({ ...c, id: `c${i}`, author: 'o', at: 'a' })) } as never, { registry }).state;

describe('view modes (#823)', () => {
  const registry = createBuiltinRegistry();
  const conn = (to: string, port: string, from: string, out: string) => ({ type: 'core.connect', target: `w/${to}`, payload: { connector: { id: `c-${port}-${from}`, target: { port }, source: { component: from, port: out }, policy: 'live' } } });
  const st = run(empty(), [
    { type: 'core.createComponent', target: 'w/', payload: { id: 'gf', type: 'myhouse.floorplan', name: 'Ground floor', settings: { level: 'L0' } } },
    { type: 'core.createComponent', target: 'w/', payload: { id: 'model', type: 'myhouse.model', name: 'Model' } },
    { type: 'core.createComponent', target: 'w/', payload: { id: 'kit', type: 'myhouse.kitchen', name: 'Kitchen' } },
    { type: 'core.createComponent', target: 'w/', payload: { id: 'sched', type: 'myhouse.schedule', name: 'Rooms' } },
    { type: 'core.createComponent', target: 'w/', payload: { id: 'lone', type: 'myhouse.floorplan', name: 'Shed' } },
    conn('model', 'levels', 'gf', 'level'), conn('kit', 'rooms', 'gf', 'rooms'),
  ], registry);

  it('Building, Installations and Interior design items have the switcher; lists, documents and the 3D model itself do not', () => {
    expect(hasViewModes(st, registry, 'gf')).toBe(true);
    expect(hasViewModes(st, registry, 'kit')).toBe(true);
    expect(hasViewModes(st, registry, 'model')).toBe(false);
    expect(hasViewModes(st, registry, 'sched')).toBe(false);
  });
  it('a new item opens in Plan; a stored mode is restored; an unknown one falls back to Plan', () => {
    expect(viewModeOf({})).toBe('plan');
    expect(viewModeOf({ viewMode: 'dollhouse' })).toBe('dollhouse');
    expect(viewModeOf({ viewMode: 'nonsense' })).toBe('plan');
  });
  it('the 3D modes show the model that reads the building, at the plan\'s storey', () => {
    expect(plansOf(st, 'kit')).toEqual(['gf']);
    expect(modelFor(st, 'gf')).toBe('model');
    expect(modelFor(st, 'kit')).toBe('model');
    expect(modelFor(st, 'model')).toBe('model');
    expect(modelFor(st, 'lone')).toBeUndefined();
    expect(levelOf(st, 'kit')).toBe('L0');
  });
});
