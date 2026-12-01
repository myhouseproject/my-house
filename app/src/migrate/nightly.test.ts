// Nightly validation over synthetic workspaces (E38-F03-S01, E38-F03-S02). Skipped unless MYHOUSE_NIGHTLY=1.
// Builds the synthetic workspaces into $MYHOUSE_SYNTH_ROOT (a LocalFsStore folder the workflow then checks with the
// myhouse CLI: `validate` and `compute`), recomputes everything and writes findings to $MYHOUSE_FINDINGS (JSON):
// schema/validation problems, errors, stale and broken connectors, and dependsOn declarations that lie.
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_TYPES, createBuiltinRegistry } from '../sdk/catalog';
import { createEngine } from '../engine/engine';
import { verifyDependsOn } from '../engine/verify';
import { LocalFsStore } from '../store/localfs';
import { loadWorkspace } from '../store/layout';
import { loadParts } from '../sdk/parts';
import { buildSyntheticWorkspaces } from './synthetic';

const ON = process.env.MYHOUSE_NIGHTLY === '1';
interface Finding { id: string; severity: 'error' | 'warning'; workspace: string; component?: string; message: string }

describe.skipIf(!ON)('nightly validation (synthetic workspaces)', () => {
  it('schemas, checks, staleness, broken connectors, dependsOn', async () => {
    const root = process.env.MYHOUSE_SYNTH_ROOT ?? mkdtempSync(join(tmpdir(), 'myhouse-synth-'));
    const store = new LocalFsStore(root);
    const ids = await buildSyntheticWorkspaces({ store, plugins: BUILTIN_TYPES, engine: createEngine() });
    const registry = createBuiltinRegistry();
    const head = await store.head('main');
    const findings: Finding[] = [];
    for (const ws of ids) {
      const st = await loadWorkspace(store, head, ws);
      for (const { component: c, parts } of Object.values(st.components)) {
        const plugin = registry.get(c.type.id);
        if (!plugin) { findings.push({ id: `unknown-type:${c.type.id}`, severity: 'error', workspace: ws, component: c.id, message: `unknown type ${c.type.id}` }); continue; }
        for (const e of loadParts(plugin, { component: c, parts }).errors) findings.push({ id: `schema:${c.type.id}:${e.split(':')[0]}`, severity: 'error', workspace: ws, component: c.id, message: `part schema: ${e}` });
      }
      const res = await createEngine().evaluate(st, registry);
      for (const p of res.problems.filter(p => p.severity === 'error')) findings.push({ id: `problem:${p.id.replace(/^[^:]+:/, '')}`, severity: 'error', workspace: ws, component: p.component, message: p.message });
      for (const [id, s] of Object.entries(res.statuses)) {
        if (s.freshness === 'stale' || s.freshness === 'pinned-behind') findings.push({ id: `stale:${st.components[id].component.type.id}`, severity: 'warning', workspace: ws, component: id, message: `${id} is ${s.freshness} right after Update all` });
        if (s.freshness === 'blocked' || s.freshness === 'error') findings.push({ id: `blocked:${st.components[id].component.type.id}`, severity: 'error', workspace: ws, component: id, message: `${id} is ${s.freshness}: ${s.ports.map(p => p.error).filter(Boolean).join('; ')}` });
      }
      for (const m of verifyDependsOn(st, registry, res)) findings.push({ id: `depends-on:${m.plugin}:${m.port}`, severity: 'error', workspace: ws, component: m.component, message: m.message });
    }
    if (process.env.MYHOUSE_FINDINGS) writeFileSync(process.env.MYHOUSE_FINDINGS, JSON.stringify({ root, workspaces: ids, findings }, null, 1));
    expect(findings.filter(f => f.severity === 'error'), JSON.stringify(findings, null, 1)).toEqual([]);
  }, 300_000);
});
