import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { BUILTIN_TYPES } from './catalog';
import { formatReport, runConformance } from './conformance';
import { defineCommand, definePart, definePlugin, readPart, withPart } from './define';
import { output } from './ports';
import type { ComponentTypePlugin } from './types';
import { C, UNREGISTERED_PLANNED, type ContractId } from './ports';
import { contracts } from '../contracts/index';

describe('port helpers agree with the contract registry', () => {
  it('every produced version is the latest registered one (except planned-only ids)', () => {
    for (const id of Object.keys(C) as ContractId[]) {
      if (UNREGISTERED_PLANNED.includes(id)) { expect(contracts.get(id), id).toBeUndefined(); continue; }
      expect(contracts.get(id)?.version, id).toBe(C[id]);
    }
  });
  it('built-in types that compute only reference registered contracts', () => {
    for (const p of BUILTIN_TYPES) {
      if (p.manifest.maturity === 'planned') continue;
      for (const port of [...p.manifest.ports.inputs, ...p.manifest.ports.outputs])
        expect(contracts.resolve(port.contract), `${p.manifest.id} › ${port.name}: ${port.contract}`).toBeDefined();
    }
  });
});

describe('conformance kit – every built-in type', () => {
  for (const plugin of BUILTIN_TYPES) {
    it(plugin.manifest.id, async () => {
      const report = await runConformance(plugin);
      expect(report.ok, formatReport(report)).toBe(true);
    }, 30_000);
  }
});

// A minimal valid type, then deliberately broken variants: the kit must catch each defect.
const Part = z.object({ n: z.number() });
function base(overrides: Partial<ComponentTypePlugin> = {}): ComponentTypePlugin {
  const component = { schema: 'myhouse.component/1' as const, id: 'c', workspace: 'w', type: { id: 'myhouse.probe', version: '1.0.0' }, name: 'c', parts: [{ path: 'p.yaml', schema: 'p.yaml/1' }], settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } } };
  return definePlugin({
    manifest: { id: 'myhouse.probe', version: '1.0.0', name: { pl: 'Sonda', en: 'Probe' }, description: { pl: 'x', en: 'x' }, category: 'library', icon: 'M4 4h16v16H4z',
      ports: { inputs: [], outputs: [output('table', 'Table', { pl: 'T', en: 'T' })] }, capabilities: [], maturity: 'basic' },
    definition: { parts: { 'p.yaml': definePart(Part) }, create: () => ({ 'p.yaml': { n: 1 } }) },
    outputs: { table: { dependsOn: { parts: ['p.yaml'] }, compute: (_c, parts) => ({ columns: [{ id: 'n', label: 'n', type: 'number' }], rows: [{ id: 'r1', cells: { n: readPart<{ n: number }>(parts, 'p.yaml').n } }] }) } },
    commands: [defineCommand<{ by: number }>({ type: 'probe.inc', schema: z.object({ by: z.number() }), update: (_c, parts, p) => withPart(parts, 'p.yaml', { n: readPart<{ n: number }>(parts, 'p.yaml').n + p.by }), describe: { pl: 'Zwiększ', en: 'Increment' }, examples: () => [{ by: 2 }] })],
    ui: { editor: async () => ({ default: () => createElement('div', null, 'probe') }) },
    fixtures: async () => ({ cases: [{ name: 'one', component: { component, parts: { 'p.yaml': { n: 3 } } }, inputs: {} }] }),
    ...overrides,
  });
}
const failed = async (p: ComponentTypePlugin) => (await runConformance(p)).results.filter(r => !r.ok).map(r => r.check + ': ' + r.detail).join('\n');

describe('conformance kit – detects defects', () => {
  it('accepts the valid probe', async () => { const r = await runConformance(base()); expect(r.ok, formatReport(r)).toBe(true); });
  it('impure compute (Math.random)', async () => {
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ columns: [], rows: [{ r: Math.random() }] }) } } }))).toMatch(/impure: Math.random/);
  });
  it('compute reading the clock', async () => {
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ columns: [], rows: [{ t: new Date().toISOString() }] }) } } }))).toMatch(/impure: new Date/);
  });
  it('output not matching the declared contract (real registry)', async () => {
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ rows: 'nope' }) } } }))).toMatch(/does not match Table@1\.1\.0/);
    // the pre-integration private shape (column key + rows as plain records) is rejected by the real Table contract
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ columns: [{ key: 'n', label: { pl: 'n', en: 'n' }, type: 'number' }], rows: [{ n: 1 }] }) } } }))).toMatch(/does not match Table@1\.1\.0/);
  });
  it('output port with an unregistered contract', async () => {
    const m = base().manifest;
    expect(await failed(base({ manifest: { ...m, ports: { inputs: [], outputs: [{ ...m.ports.outputs[0], contract: 'Nope@1.0.0' }] } } }))).toMatch(/Nope@1.0.0 is not registered/);
  });
  it('command mutating its input', async () => {
    const bad = defineCommand<{ by: number }>({ type: 'probe.inc', schema: z.object({ by: z.number() }), update: (_c, parts) => { (parts['p.yaml'] as { n: number }).n++; return parts as never; }, describe: { pl: 'x', en: 'x' }, examples: () => [{ by: 1 }] });
    expect(await failed(base({ commands: [bad] }))).toMatch(/mutates input/);
  });
  it('command result failing the part schema', async () => {
    const bad = defineCommand<{ by: number }>({ type: 'probe.inc', schema: z.object({ by: z.number() }), update: (_c, parts) => withPart(parts, 'p.yaml', { n: 'x' }), describe: { pl: 'x', en: 'x' }, examples: () => [{ by: 1 }] });
    expect(await failed(base({ commands: [bad] }))).toMatch(/result fails part schemas/);
  });
  it('command without examples / not namespaced', async () => {
    const bad = defineCommand<{ by: number }>({ type: 'other.inc', schema: z.object({ by: z.number() }), update: (_c, parts) => ({ ...parts }), describe: { pl: 'x', en: 'x' } });
    const f = await failed(base({ commands: [bad] }));
    expect(f).toMatch(/no examples/); expect(f).toMatch(/namespaced/);
  });
  it('missing migration step', async () => {
    expect(await failed(base({ definition: { parts: { 'p.yaml': definePart(Part, 3, { 1: x => x }) }, create: () => ({ 'p.yaml': { n: 1 } }) } }))).toMatch(/missing migrate\[2\]/);
  });
  it('create() not matching the schema, undeclared output port, bad manifest', async () => {
    const f = await failed(base({
      manifest: { ...base().manifest, id: 'Probe', icon: '<svg/>' },
      definition: { parts: { 'p.yaml': definePart(Part) }, create: () => ({ 'p.yaml': { n: 'one' } }) },
      outputs: { ...base().outputs, ghost: { dependsOn: { parts: ['nope.yaml'] }, compute: () => ({}) } },
    }));
    expect(f).toMatch(/create/); expect(f).toMatch(/ghost: not declared/); expect(f).toMatch(/unknown part "nope.yaml"/); expect(f).toMatch(/manifest.id/); expect(f).toMatch(/manifest.icon/);
  });
  it('editor that throws on render', async () => {
    expect(await failed(base({ ui: { editor: async () => ({ default: () => { throw new Error('boom'); } }) } }))).toMatch(/editor render[\s\S]*boom/);
  });
});
