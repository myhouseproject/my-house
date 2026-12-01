import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { comp, conn, plugin, project, registryOf } from './testkit';

describe('E-R9: undefined compute result = no output yet', () => {
  it('no problem, no hash, downstream incomplete instead of an error', async () => {
    const src = plugin('t.render', { outputs: [{ name: 'image', contract: 'Table@1.1.0', def: { dependsOn: {}, compute: () => undefined } }] });
    const dst = plugin('t.use', { inputs: [{ name: 'in', contract: 'Table@^1', cardinality: '0..1' }], outputs: [{ name: 'out', contract: 'Table@1.1.0', def: { dependsOn: { inputs: ['in'] }, compute: (_c, _p, i) => ({ columns: [{ id: 'n', label: 'n', type: 'number' }], rows: [{ id: 'r', cells: { n: i.in?.length ?? 0 } }] }) } }] });
    const s = project(comp('r', 't.render'), comp('u', 't.use', { connectors: [conn('c', 'in', 'r', 'image')] }));
    const res = await createEngine({ purityCheck: true }).evaluate(s, registryOf(src, dst));
    expect(res.problems.filter(p => p.component === 'r')).toEqual([]);
    expect(res.statuses.r.ports[0]).toMatchObject({ port: 'image', freshness: 'incomplete' });
    expect(res.statuses.r.ports[0].hash).toBeUndefined();
    expect(res.statuses.u.freshness).not.toBe('error');
  });
});
