// Integration on synthetic data (no house data): legacy document/2 → migration → real engine + built-in plugins.
// Mirrors what `build-bundle` + `myhouse compute` do with the real project: every plugin output must validate
// against its declared contract (no error/warning problems), legacy-fresh components stay fresh after
// rehashAccepted, planned items are planned.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { legacyFreshIds, migrateLegacy, rehashAccepted } from './legacy';
import { SYNTHETIC_FILES, syntheticManifest, syntheticProjectFiles } from './fixture';
import { createEngine } from '../engine';
import { createBuiltinRegistry } from '../sdk/catalog';

const sha = (p: string) => createHash('sha256').update(SYNTHETIC_FILES[p]).digest('hex');

describe('synthetic legacy project through the real engine and plugins', () => {
  it('computes without contract violations; legacy verdicts are kept after rehash', async () => {
    const projectFiles = syntheticProjectFiles(), manifestYaml = syntheticManifest(sha);
    const { states } = await migrateLegacy({ projectFiles, manifestYaml, readFile: p => SYNTHETIC_FILES[p], at: '2026-03-01T00:00:00.000Z' });
    const registry = createBuiltinRegistry(), engine = createEngine({ purityCheck: true });

    const before = await engine.evaluate(states[0], registry);
    // errors of any kind + 'contract not registered' warnings (plugin checks may warn, e.g. a reading awaiting verification);
    // building-rule findings (WT 2026, p.source) are design feedback on the synthetic house, not engine failures
    const serious = (r: typeof before) => r.problems.filter(p => (p.severity === 'error' && !p.source) || p.id.includes(':unknown-contract:')).map(p => `${p.severity} ${p.component}: ${p.message}`);
    expect(serious(before)).toEqual([]);

    const fresh = await legacyFreshIds(projectFiles, manifestYaml);
    const { state } = await rehashAccepted(states[0], fresh, engine, registry);
    const after = await engine.evaluate(state, registry);
    expect(serious(after)).toEqual([]);
    const verdicts = Object.fromEntries(Object.entries(after.statuses).map(([id, s]) => [id, s.freshness]));
    for (const id of fresh) expect(verdicts[id], id).toBe('fresh');
    expect(verdicts.site).toBe('planned');
    expect(verdicts.garden).toBe('planned');
    // every computed output carries a registered contract and validated (else it would be an error above)
    expect(Object.keys(after.outputs['model-house'] ?? {}).sort()).toEqual(['building', 'levelDefs', 'roofPlan', 'rooms', 'scene', 'semantic', 'surfaces']);
    expect((Object.keys(after.outputs['room-r1'] ?? {})).sort()).toEqual(['ceiling', 'finishes', 'floor', 'room', 'unfolding', 'view']);
  }, 60_000);
});
