import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { defineCommand, definePart, definePlugin, readPart, withPart } from '../../sdk/define';
import { output } from '../../sdk/ports';
import { withOptions } from '../../sdk/options';
import { contracts } from '../../contracts/index';
import { compareOutputs, markOf, optionOutputs, parseCompare } from './compare';

const P = z.object({ rooms: z.array(z.object({ id: z.string(), w: z.number() })) });
const plugin = withOptions(definePlugin({
  manifest: { id: 'myhouse.cmpprobe', version: '1.0.0', name: { pl: 'S', en: 'S' }, description: { pl: 'x', en: 'x' }, category: 'interiors', icon: 'M4 4h16v16H4z',
    ports: { inputs: [], outputs: [output('table', 'Table', { pl: 'T', en: 'T' })] }, capabilities: [], maturity: 'basic' },
  definition: { parts: { 'p.yaml': definePart(P) }, create: () => ({ 'p.yaml': { rooms: [{ id: 'R1', w: 2 }, { id: 'R2', w: 3 }] } }) },
  outputs: { table: { dependsOn: {}, compute: (_c, parts) => ({ columns: [{ id: 'w', label: 'w', type: 'number' }], rows: readPart<z.infer<typeof P>>(parts, 'p.yaml').rooms.map(r => ({ id: r.id, cells: { w: r.w } })) }) } },
  measures: [{ id: 'sum', label: { pl: 'Suma', en: 'Sum' }, unit: 'm', port: 'table', evaluate: p => (p as { rows: { cells: { w: number } }[] }).rows.reduce((a, r) => a + r.cells.w, 0) }],
  commands: [defineCommand<{ rooms: { id: string; w: number }[] }>({ type: 'cmpprobe.set', schema: z.object({ rooms: z.array(z.object({ id: z.string(), w: z.number() })) }), update: (_c, parts, p) => withPart(parts, 'p.yaml', p), describe: { pl: 'x', en: 'x' } })],
  ui: { editor: async () => ({ default: () => createElement('div') }) },
}), { parts: ['p.yaml'] });

describe('compare two options / versions (E08-F02-S03)', () => {
  it('parses the compare param', () => {
    expect(parseCompare('A|B')).toEqual(['opt:A', 'opt:B']);
    expect(parseCompare('v:abc')).toEqual(['v:abc', 'draft']);
    expect(parseCompare('draft|v:1')).toEqual(['draft', 'v:1']);
    expect(parseCompare(undefined)).toBeNull();
  });
  it('computes each option, lists added/removed/changed records and measure deltas', () => {
    const parts = plugin.definition.create({ workspace: 'w', id: 'c', at: '', author: 'owner' }, {});
    const B = { id: 'B', name: 'B', parts: { 'p.yaml': { rooms: [{ id: 'R1', w: 2.5 }, { id: 'R3', w: 1 }] } } };
    const lc = { component: { schema: 'myhouse.component/1' as const, id: 'c', workspace: 'w', type: { id: plugin.manifest.id, version: '1.0.0' }, name: 'C', parts: [], settings: { option: 'A' }, connectors: [], lifecycle: { created: { at: '', by: 'owner' }, modified: { at: '', by: 'owner' } } },
      parts: { ...parts, 'options.yaml': { list: [{ id: 'A', name: 'A' }, B] } } } as never;
    const a = optionOutputs(plugin, lc, {}, 'A'), b = optionOutputs(plugin, lc, {}, 'B');
    const r = compareOutputs(plugin, contracts, a, b);
    expect(r.ports[0].diff).toMatchObject({ added: ['R3'], removed: ['R2'], changed: ['R1'] });
    expect(r.measures[0]).toMatchObject({ a: 5, b: 3.5, delta: -1.5 });
    expect(markOf(r.marks, { id: 'x', pick: 'w/c#R3' }, 'b')).toBe('added');
    expect(markOf(r.marks, { id: 'x', pick: 'w/c#R2' }, 'a')).toBe('removed');
    expect(markOf(r.marks, { id: 'R1.edge' }, 'a')).toBe('changed');
  });
});
