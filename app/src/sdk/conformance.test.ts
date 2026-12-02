import { describe, expect, it } from 'vitest';
import { createElement, useEffect } from 'react';
import { z } from 'zod';
import { BUILTIN_TYPES } from './catalog';
import { formatReport, runConformance, captureChrome, basicMainFields } from './conformance';
import { useEditorChrome } from './frame';
import { CHROME_LIMITS, chromeProblems, chromeCommandIds, defineChrome, type EditorChrome } from './chrome';
import type { EditorProps } from './types';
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
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ rows: 'nope' }) } } }))).toMatch(/does not match Table@1\.2\.0/);
    // the pre-integration private shape (column key + rows as plain records) is rejected by the real Table contract
    expect(await failed(base({ outputs: { table: { dependsOn: {}, compute: () => ({ columns: [{ key: 'n', label: { pl: 'n', en: 'n' }, type: 'number' }], rows: [{ n: 1 }] }) } } }))).toMatch(/does not match Table@1\.2\.0/);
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

// ---------- editor contract (ux-v2 S2) ----------
const icon = 'M4 4h16v16H4z';
const okChrome = (mode: 'basic' | 'pro' = 'basic', fields = 3): EditorChrome => defineChrome({
  tabs: [{ id: 'draw', label: 'Draw', commands: [
    { id: 'probe.select', label: 'Select', icon, kind: 'tool', shortcut: 'V', active: true, run: () => undefined },
    { id: 'probe.add', label: 'Add', icon, run: () => undefined },
    { id: 'probe.del', label: 'Delete', icon, disabled: { reason: 'Nothing is selected.' } },
  ] }],
  panes: { props: { render: ctx => createElement('section', { 'data-props-tier': 'main' },
    ...Array.from({ length: fields }, (_, i) => createElement('div', { key: i, className: 'ds-field' }, createElement('input', { 'aria-label': `f${i}` }))),
    ctx.mode === 'pro' ? createElement('div', { className: 'ds-field' }, 'tech') : null) } },
  status: { hint: 'Click to place.', facts: [{ id: 'x', text: 'x: 1', pro: true }] },
  canvasSummary: 'Probe drawing',
  ...(mode === 'pro' ? {} : {}),
});
function chromeEditor(make: (mode: 'basic' | 'pro') => EditorChrome) {
  return async () => ({ default: (props: EditorProps) => {
    const mode = (props as EditorProps & { frame?: { mode?: 'basic' | 'pro' } }).frame?.mode ?? 'basic';
    useEditorChrome(props, () => make(mode));
    return createElement('div', null, 'canvas');
  } });
}

describe('editor contract – limits and parity (sdk/chrome.ts + conformance)', () => {
  it('a valid declaration has no problems', () => { expect(chromeProblems(okChrome())).toEqual([]); });
  it('reports too many tabs / commands / object actions / view items and a missing canvas summary', () => {
    const cmd = (i: number) => ({ id: `p.c${i}`, label: `C${i}`, icon, run: () => undefined });
    const p = chromeProblems({
      ...okChrome(),
      tabs: [1, 2, 3, 4].map(i => ({ id: `t${i}`, label: `T${i}`, commands: i === 1 ? Array.from({ length: 8 }, (_, k) => cmd(k)) : [cmd(10 + i)] })),
      objectToolbar: { label: 'Actions for: X', anchor: { x: 0, y: 0, width: 1, height: 1 }, actions: [20, 21, 22, 23, 24].map(cmd) },
      viewBar: { items: [1, 2, 3, 4, 5].map(i => ({ type: 'toggle' as const, id: `v${i}`, label: `V${i}`, on: false, onChange: () => undefined })) },
      canvasSummary: '',
    }).join('\n');
    expect(p).toMatch(/4 tabs > 3/); expect(p).toMatch(/t1: 8 commands > 7/); expect(p).toMatch(/5 actions > 4/); expect(p).toMatch(/5 items > 4/); expect(p).toMatch(/canvasSummary: empty/);
  });
  it('a trailing "More tools" menu does not count against the 7 visible commands', () => {
    const cmds = Array.from({ length: 7 }, (_, k) => ({ id: `p.c${k}`, label: `C${k}`, icon, run: () => undefined }));
    const c = { ...okChrome(), tabs: [{ id: 't', label: 'T', commands: [...cmds, { id: 'p.more', label: 'More tools', icon, kind: 'menu' as const, items: [{ id: 'p.x', label: 'X', icon, run: () => undefined }] }] }] };
    expect(chromeProblems(c)).toEqual([]);
    expect(chromeCommandIds(c)).toContain('p.x');
  });
  it('disabled commands need a reason; labels and icons are required; tool shortcuts are one letter', () => {
    const p = chromeProblems({ ...okChrome(), tabs: [{ id: 't', label: 'T', commands: [
      { id: 'p.a', label: 'A', icon, disabled: { reason: '' } }, { id: 'p.b', label: '', icon: '<svg/>', run: () => undefined }, { id: 'p.c', label: 'C', icon, kind: 'tool', shortcut: 'Ctrl W', run: () => undefined },
    ] }] }).join('\n');
    expect(p).toMatch(/p.a: disabled without a reason/); expect(p).toMatch(/p.b: empty label/); expect(p).toMatch(/p.b: icon/); expect(p).toMatch(/p.c: shortcut must be one letter/);
    expect(chromeProblems({ ...okChrome(), tabs: [{ id: 't', label: 'T', commands: [{ id: 'p.f', label: 'Fit', icon, shortcut: 'F', run: () => undefined }] }] }).join()).toMatch(/F is reserved for focus mode/);
  });
  it('captures a declaration on the server and counts Basic main-tier fields', async () => {
    const mod = await chromeEditor(m => okChrome(m, 6))();
    const cap = await captureChrome(mod.default, { component: base().fixtures ? (await base().fixtures!()).cases[0].component : undefined } as unknown as EditorProps, 'basic');
    expect(cap.chrome?.canvasSummary).toBe('Probe drawing');
    expect(await basicMainFields(cap.chrome!)).toBe(6);
    expect(CHROME_LIMITS.basicFields).toBe(6);
  });
  it('accepts a migrated probe editor', async () => {
    const r = await runConformance(base({ ui: { editor: chromeEditor(m => okChrome(m)) } }));
    expect(r.ok, formatReport(r)).toBe(true);
    expect(r.results.find(x => x.check === 'editor contract')?.detail).toMatch(/declaration/);
  });
  it('fails more than 6 Basic fields, broken limits and Basic/Pro command differences', async () => {
    expect(await failed(base({ ui: { editor: chromeEditor(m => okChrome(m, 7)) } }))).toMatch(/7 fields in the Basic main tier > 6/);
    expect(await failed(base({ ui: { editor: chromeEditor(m => ({ ...okChrome(m), tabs: [...okChrome(m).tabs, ...(m === 'pro' ? [{ id: 'pro', label: 'Pro only', commands: [{ id: 'probe.pro', label: 'Pro', icon, run: () => undefined }] }] : [])] })) } }))).toMatch(/Basic and Pro expose different commands/);
    expect(await failed(base({ ui: { editor: chromeEditor(m => ({ ...okChrome(m), canvasSummary: '' })) } }))).toMatch(/canvasSummary: empty/);
  });
  it('reports legacy editors (setRibbon) without failing them', async () => {
    const legacy = async () => ({ default: (props: EditorProps) => {
      const frame = (props as EditorProps & { frame?: { setRibbon(t: unknown[], h: unknown[]): void } }).frame;
      useEffect(() => { frame?.setRibbon([{ id: 'x', label: 'X', groups: [{ id: 'g', label: 'G', commands: [{ id: 'a', label: 'A', icon, onClick: () => undefined }] }] }], []); }, [frame]);
      return createElement('div', null, 'legacy');
    } });
    const r = await runConformance(base({ ui: { editor: legacy } }));
    expect(r.ok, formatReport(r)).toBe(true);
    expect(r.results.find(x => x.check === 'editor contract')?.detail).toMatch(/legacy chrome/);
  });
});
