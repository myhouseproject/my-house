// Pin-pending connectors: a same-workspace connector may be created 'pinned' without a pin (the runtime pins it after
// commit). Repro from the architecture review: the bathroom fit-out template was refused whenever a library existed.
import { describe, expect, it } from 'vitest';
import type { ProjectState } from '../core/model';
import { createRegistry } from '../sdk';
import { BUILTIN_TYPES } from '../sdk/catalog';
import { planBathroomFitOut } from '../types/bathroom/template';
import { applyChangeset } from './bus';

const registry = createRegistry(BUILTIN_TYPES);
const comp = (id: string, type: string) => ({ component: { schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: type, version: '1' }, name: id, parts: [], settings: {}, connectors: [], lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'u' }, modified: { at: '2026-01-01T00:00:00Z', by: 'u' } } }, parts: {} });

describe('pin-pending connectors', () => {
  it('bathroom fit-out with a product library: the whole changeset is accepted', () => {
    const st = { workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] },
      components: { model: comp('model', 'myhouse.model'), 'plan-l0': comp('plan-l0', 'myhouse.floorplan'), lib: comp('lib', 'myhouse.library') } } as unknown as ProjectState;
    const plan = planBathroomFitOut(st, { room: 'R07', roomUrn: 'demo/model#R07', rooms: { component: 'model', port: 'rooms' }, level: { component: 'plan-l0', port: 'level' }, surfaces: { component: 'model', port: 'surfaces' }, products: { component: 'lib', port: 'products' } }, registry);
    expect(plan.commands.filter(c => c.type === 'core.connect' && (c.payload as { connector: { policy: string } }).connector.policy === 'pinned')).toHaveLength(2);
    const at = '2026-01-01T00:00:00Z';
    const cs = { id: 'cs1', label: plan.label, author: 'owner', at, commands: plan.commands.map((c, i) => ({ ...c, id: `c${i}`, author: 'owner', at })) };
    const after = applyChangeset(st, cs as never, { registry }).state;
    expect(Object.keys(after.components)).toHaveLength(3 + 6);
  });
});
