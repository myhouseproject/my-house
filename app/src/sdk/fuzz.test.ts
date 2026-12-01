// 300-step command fuzz for every built-in type that has commands (R1 exit criterion 3).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { BUILTIN_TYPES } from './catalog';
import { createRng, formatFuzzReport, runFuzz } from './fuzz';
import { defineCommand, definePart, definePlugin, readPart, withPart } from './define';
import { output } from './ports';
import type { ComponentTypePlugin } from './types';

describe('300-step command fuzz – every built-in type', () => {
  for (const plugin of BUILTIN_TYPES) {
    if (!plugin.commands.length) continue;
    it(plugin.manifest.id, async () => {
      const cases = plugin.fixtures ? (await plugin.fixtures()).cases : [];
      const fixture = cases[0] ? { component: cases[0].component, inputs: cases[0].inputs } : undefined;
      // nightly runs pass a fresh seed (MYHOUSE_FUZZ_SEED); PR runs stay deterministic
      const report = runFuzz(plugin, { fixture, steps: 300, seed: Number(process.env.MYHOUSE_FUZZ_SEED ?? 7) });
      expect(report.ok, formatFuzzReport(report)).toBe(true);
      expect(report.applied, formatFuzzReport(report)).toBeGreaterThan(0);
    }, 60_000);
  }
});

// probe type: detects defects
const Part = z.object({ n: z.number(), xs: z.array(z.number()) });
function probe(apply?: (parts: { n: number; xs: number[] }, by: number) => { n: number; xs: number[] }): ComponentTypePlugin {
  return definePlugin({
    manifest: { id: 'myhouse.fuzzprobe', version: '1.0.0', name: { pl: 'Sonda', en: 'Probe' }, description: { pl: 'x', en: 'x' }, category: 'library', icon: 'M4 4h16v16H4z',
      ports: { inputs: [], outputs: [output('table', 'Table', { pl: 'T', en: 'T' })] }, capabilities: [], maturity: 'basic' },
    definition: { parts: { 'p.yaml': definePart(Part) }, create: () => ({ 'p.yaml': { n: 1, xs: [] } }) },
    outputs: { table: { dependsOn: { parts: ['p.yaml'] }, compute: (_c, parts) => ({ columns: [{ id: 'n', label: 'n', type: 'number' }], rows: [{ id: 'r1', cells: { n: readPart<{ n: number }>(parts, 'p.yaml').n } }] }) } },
    commands: [
      defineCommand<{ by: number }>({
        type: 'probe.push', schema: z.object({ by: z.number().int().min(0).max(5) }),
        update: (_c, parts, p) => { const v = readPart<{ n: number; xs: number[] }>(parts, 'p.yaml'); return withPart(parts, 'p.yaml', apply ? apply(v, p.by) : { n: v.n + p.by, xs: [...v.xs, p.by] }); },
        describe: { pl: 'Dodaj', en: 'Push' }, fuzz: (_parts, rng) => [{ by: rng.int(0, 5) }],
      }),
      defineCommand<{ i: number }>({
        type: 'probe.pop', schema: z.object({ i: z.number().int() }),
        update: (_c, parts, p) => { const v = readPart<{ n: number; xs: number[] }>(parts, 'p.yaml'); if (!(p.i in v.xs)) throw new Error('no such item'); return withPart(parts, 'p.yaml', { ...v, xs: v.xs.filter((_, j) => j !== p.i) }); },
        describe: { pl: 'Usuń', en: 'Pop' }, examples: parts => [{ i: Math.max(0, readPart<{ xs: number[] }>(parts, 'p.yaml').xs.length - 1) }],
      }),
    ],
    ui: { editor: async () => ({ default: () => createElement('div', null, 'probe') }) },
  });
}

describe('fuzz harness', () => {
  it('passes a well-behaved type and covers both commands (generator hook + examples)', () => {
    const r = runFuzz(probe(), { steps: 300, seed: 3 });
    expect(r.ok, formatFuzzReport(r)).toBe(true);
    expect(r.covered).toEqual(['probe.pop', 'probe.push']);
    expect(r.undos).toBeGreaterThan(10);
    expect(r.redos).toBeGreaterThan(3);
    expect(r.rejected).toBeGreaterThan(0);
  });
  it('detects schema-breaking results', () => {
    const r = runFuzz(probe((v, by) => ({ ...v, n: by > 3 ? (('x' as unknown) as number) : v.n })), { steps: 100, seed: 3 });
    expect(r.ok).toBe(false);
    expect(r.failures[0].invariant).toBe('parts validate');
  });
  it('detects non-determinism', () => {
    let k = 0;
    const r = runFuzz(probe((v, by) => ({ ...v, n: v.n + by + (k++ % 2) })), { steps: 50, seed: 3 });
    expect(r.failures.some(f => f.invariant === 'apply is deterministic')).toBe(true);
  });
  it('detects outputs that fail to compute', () => {
    const p = probe();
    const bad = { ...p, outputs: { table: { dependsOn: {}, compute: (_c: unknown, parts: Record<string, unknown>) => { if ((parts['p.yaml'] as { n: number }).n > 8) throw new Error('boom'); return { columns: [], rows: [] }; } } } } as ComponentTypePlugin;
    const r = runFuzz(bad, { steps: 200, seed: 3 });
    expect(r.failures.some(f => f.invariant === 'outputs compute' && /boom/.test(f.detail))).toBe(true);
  });
  it('rng is deterministic', () => {
    const a = createRng(5), b = createRng(5);
    expect([a.next(), a.int(0, 9), a.pick(['x', 'y'])]).toEqual([b.next(), b.int(0, 9), b.pick(['x', 'y'])]);
  });
});
