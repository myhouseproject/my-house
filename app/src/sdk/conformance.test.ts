import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { BUILTIN_TYPES } from './catalog';
import { formatReport, runConformance } from './conformance';
import { defineCommand, definePart, definePlugin, readPart, withPart } from './define';
import { output } from './ports';
import type { ComponentTypePlugin } from './types';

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
    outputs: { table: { dependsOn: { parts: ['p.yaml'] }, compute: (_c, parts) => ({ columns: [], rows: [{ n: readPart<{ n: number }>(parts, 'p.yaml').n }] }) } },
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
  it('output not matching the declared contract', async () => {
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ rows: 'nope' }) } } }))).toMatch(/does not match Table@1.0.0/);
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
