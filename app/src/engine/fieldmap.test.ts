import { describe, expect, it } from 'vitest';
import { applyFieldMapping, autoMatch, isMappable, sourceFields, targetFields } from './fieldmap';
import { createEngine } from './engine';
import { contracts } from '../contracts';
import { comp, conn, plugin, project, registryOf, setConnector } from './testkit';
import { checkConnect } from '../commands/core';

const T = contracts.resolve('Table@^1')!, Q = contracts.resolve('Quantities@^1')!;
// synthetic CSV (Polish headers, comma decimals, unit aliases)
const csv = {
  columns: [{ id: 'nazwa', label: 'Nazwa', type: 'string' }, { id: 'ilosc', label: 'Ilość', type: 'string' }, { id: 'jm', label: 'J.m.', type: 'string' }, { id: 'zapas', label: 'Zapas', type: 'string' }],
  rows: [
    { id: 'r1', cells: { nazwa: 'Płytka 60×60', ilosc: '12,5', jm: 'm²', zapas: '10%' } },
    { id: 'r2', cells: { nazwa: 'Klej', ilosc: '50', jm: 'kg', zapas: '' } },
  ],
};

describe('field mapping (E04-F02-S07)', () => {
  it('introspects target fields (required first) and source columns', () => {
    const f = targetFields(Q);
    expect(f.filter(x => x.required).map(x => x.name)).toEqual(expect.arrayContaining(['id', 'item', 'unit', 'qty', 'scope', 'status', 'derivation']));
    expect(f.find(x => x.name === 'unit')?.options).toContain('m2');
    expect(sourceFields(T, csv).map(s => s.label)).toEqual(['Nazwa', 'Ilość', 'J.m.', 'Zapas']);
    expect(isMappable(T, Q)).toBe(true);
    expect(isMappable(Q, Q)).toBe(false);
  });

  it('auto-matches Polish headers and maps CSV rows to valid Quantities', () => {
    expect(autoMatch(targetFields(Q), sourceFields(T, csv))).toMatchObject({ item: 'nazwa', qty: 'ilosc', unit: 'jm', waste: 'zapas' });
    const r = applyFieldMapping(T, Q, csv, {});
    expect(r.ok, r.errors.join('\n')).toBe(true);
    const lines = (r.payload as { lines: { id: string; qty: number; unit: string; waste?: number; status: string }[] }).lines;
    expect(lines[0]).toMatchObject({ id: 'r1', qty: 12.5, unit: 'm2', waste: 0.1, status: 'assumed' });
    expect(lines[1]).toMatchObject({ unit: 'kg', qty: 50 });
    expect(lines[1].waste).toBeUndefined();
  });

  it('unmapped required fields block with a clear message; constants fill them', () => {
    const bare = { columns: [{ id: 'a', label: 'Cokolwiek', type: 'string' }], rows: [{ id: 'x', cells: { a: '1' } }] };
    const r = applyFieldMapping(T, Q, bare, {});
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(expect.arrayContaining(['item', 'unit', 'qty']));
    const r2 = applyFieldMapping(T, Q, bare, { item: '=Fuga', unit: '=kg', qty: 'a' });
    expect(r2.ok, r2.errors.join()).toBe(true);
  });

  it('engine: Table → Quantities connector computes through the mapping, blocks when required fields are unmapped', async () => {
    const src = plugin('t.csv', { outputs: [{ name: 'table', contract: 'Table@1.1.0', def: { dependsOn: {}, compute: (_c, parts) => parts.t } }] });
    const costs = plugin('t.costs', {
      inputs: [{ name: 'quantities', contract: 'Quantities@^1', cardinality: '1', required: true }],
      outputs: [{ name: 'out', contract: 'Table@1.1.0', def: { dependsOn: { inputs: ['quantities'] }, compute: (_c, _p, inp) => {
        const q = inp.quantities[0].payload as { lines: { id: string; qty: number }[] };
        return { columns: [{ id: 'q', label: 'q', type: 'number' }], rows: q.lines.map(l => ({ id: l.id, cells: { q: l.qty } })) };
      } } }],
    });
    const reg = registryOf(src, costs);
    let s = project(comp('csv', 't.csv', { parts: { t: csv } }), comp('costs', 't.costs', { connectors: [conn('c-q', 'quantities', 'csv', 'table')] }));
    expect(checkConnect(s, 'costs', conn('c-x', 'quantities', 'csv', 'table'), { registry: reg } as never).reason).toMatch(/one connector/);   // contract ok, cardinality refuses
    const e = createEngine({ purityCheck: true });
    let r = await e.evaluate(s, reg);
    expect(r.statuses.costs.freshness).toBe('fresh');
    expect((r.outputs.costs.out as { rows: { cells: { q: number } }[] }).rows.map(x => x.cells.q)).toEqual([12.5, 50]);
    // a mapping that points item at nothing useful and a CSV without the needed columns → blocked
    s = project(comp('csv', 't.csv', { parts: { t: { columns: [{ id: 'z', label: 'Z', type: 'string' }], rows: [{ id: 'a', cells: { z: '1' } }] } } }), s.components.costs);
    r = await e.evaluate(s, reg);
    expect(r.statuses.costs.freshness).toBe('blocked');
    expect(r.problems.find(p => p.id === 'costs:mapping:c-q')?.message).toMatch(/item.*unit.*qty|wymaganych pól/);
    s = setConnector(s, 'costs', 'c-q', { mapping: { item: '=Robocizna', unit: '=pcs', qty: 'z' } });
    r = await e.evaluate(s, reg);
    expect(r.statuses.costs.freshness).toBe('fresh');
  });
});
