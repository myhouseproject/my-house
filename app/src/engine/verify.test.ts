import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { comp, plugin, project, registryOf } from './testkit';
import { verifyComponent, verifyDependsOn } from './verify';
import { BUILTIN_TYPES } from '../sdk/catalog';

describe('dev mode: verify declared dependsOn (E38-F03-S02)', () => {
  it('flags an output that reads an undeclared part / settings', async () => {
    const liar = plugin('test.liar', { outputs: [{ name: 'out', def: { dependsOn: { parts: ['a'], settings: false }, compute: (c, parts) => ({ columns: [], rows: [{ id: 'r', cells: { a: parts.a as number, b: parts.b as number, s: (c.settings.k as number) ?? 0 } }] }) } }] });
    const honest = plugin('test.honest', { outputs: [{ name: 'out', def: { dependsOn: { parts: ['a'] }, compute: (_c, parts) => ({ columns: [], rows: [{ id: 'r', cells: { a: parts.a as number } }] }) } }] });
    const reg = registryOf(liar, honest);
    const st = project(comp('l', 'test.liar', { parts: { a: 1, b: 2 }, settings: { k: 3 } }), comp('h', 'test.honest', { parts: { a: 1, b: 2 } }));
    const res = await createEngine().evaluate(st, reg);
    const m = verifyDependsOn(st, reg, res);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ component: 'l', plugin: 'test.liar', port: 'out', missing: ['part b', 'settings'] });
  });
  it('every built-in type declares its dependencies honestly on its fixtures', async () => {
    const problems: string[] = [];
    for (const p of BUILTIN_TYPES) {
      if (!p.fixtures) continue;
      for (const c of (await p.fixtures()).cases) problems.push(...verifyComponent(p, c.component, c.inputs).map(m => `${c.name}: ${m.message}`));
    }
    expect(problems).toEqual([]);
  });
});
