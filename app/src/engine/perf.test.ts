// CI benchmarks on synthetic fixtures (E38-F02-S01). Skipped unless MYHOUSE_BENCH=1 (CI `bench` job); results are
// written to $MYHOUSE_BENCH_OUT (JSON) and compared with the main-branch baseline by docs/dev/perf/compare.mjs.
// Budgets (Must): pointer-up → areas < 150 ms, full recompute of the synthetic workspaces < 1 s, staleness < 100 ms,
// cell engine: a single wall move recomputes < 10 % of cells. Page timing (< 1.5 s) and bundle size are measured
// by docs/dev/perf/page-timing.mjs and docs/dev/perf/bundle-size.mjs in the same job.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { createCellDb } from './cells';
import { BUILTIN_TYPES, createBuiltinRegistry } from '../sdk/catalog';
import { createRuntime } from '../runtime/runtime';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { buildSyntheticWorkspaces } from '../migrate/synthetic';
import { loadWorkspace } from '../store/layout';
import { examplesOf } from '../sdk/define';

const ON = process.env.MYHOUSE_BENCH === '1';
const results: Record<string, { value: number; unit: string; budget: number }> = {};
const record = (k: string, value: number, unit: string, budget: number) => { results[k] = { value: Math.round(value * 100) / 100, unit, budget }; };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

describe.skipIf(!ON)('benchmarks (synthetic fixtures)', () => {
  it('pointer-up → areas < 150 ms (floor plan wall move, real engine)', async () => {
    const registry = createBuiltinRegistry();
    const plan = registry.get('myhouse.floorplan')!;
    const fx = (await plan.fixtures!()).cases[0];
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore() });
    await rt.ready;
    await rt.createWorkspace({ name: 'bench' });
    rt.transact('seed', [{ type: 'core.createComponent', target: 'bench/', payload: { id: 'plan', type: 'myhouse.floorplan', name: 'Plan', parts: fx.component.parts } },
      { type: 'core.createComponent', target: 'bench/', payload: { id: 'model', type: 'myhouse.model', name: 'Model' } },
      { type: 'core.connect', target: 'bench/model', payload: { connector: { id: 'c-levels', target: { port: 'levels' }, source: { component: 'plan', port: 'level' }, policy: 'live' } } }]);
    await rt.idle();
    const move = plan.commands.find(c => c.type === 'floorplan.moveWall')!;
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const ex = examplesOf(move)!(rt.component('plan')!.parts)[0] as Record<string, unknown>;
      const t0 = performance.now();
      rt.dispatch({ type: move.type, target: 'bench/plan', payload: { ...ex, ...(typeof ex.delta_mm === 'number' ? { delta_mm: (i % 2 ? 1 : -1) * 10 } : {}) } as never });
      await rt.idle();
      times.push(performance.now() - t0);
      expect(rt.getSnapshot().outputs.plan?.rooms).toBeDefined();
    }
    record('pointerUpToAreas_ms', median(times), 'ms', 150);
    expect(median(times)).toBeLessThan(150);
  }, 60_000);

  it('full recompute of the synthetic workspaces < 1 s; staleness < 100 ms', async () => {
    const store = new MemoryStore();
    const engine = createEngine();
    const ids = await buildSyntheticWorkspaces({ store, plugins: BUILTIN_TYPES, engine });
    const registry = createBuiltinRegistry();
    const head = await store.head('main');
    let full = 0, quick = 0;
    for (const id of ids) {
      const st = await loadWorkspace(store, head, id);
      const e2 = createEngine();                       // cold engine: no memo
      const t0 = performance.now(); await e2.evaluate(st, registry); full += performance.now() - t0;
      const t1 = performance.now(); await e2.quickStatus(st, registry); quick = Math.max(quick, performance.now() - t1);
    }
    record('fullRecompute_ms', full, 'ms', 1000);
    record('staleness_ms', quick, 'ms', 100);
    expect(full).toBeLessThan(1000);
    expect(quick).toBeLessThan(100);
  }, 120_000);

  it('cell engine: single wall move recomputes < 10 % of cells (20×20 synthetic grid)', () => {
    const n = 20, db = createCellDb(), w: Record<string, unknown> = {};
    for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) { w[`h:${r}:${c}`] = r * 3000; w[`v:${r}:${c}`] = c * 4000; }
    db.batch(w);
    const area = db.fn('area', (cx, id: string) => { const [r, c] = id.split(':').map(Number); return (cx.read<number>(`v:${r}:${c + 1}`) - cx.read<number>(`v:${r}:${c}`)) * (cx.read<number>(`h:${r + 1}:${c}`) - cx.read<number>(`h:${r}:${c}`)) / 1e6; });
    const ids = Array.from({ length: n * n }, (_, i) => `${Math.floor(i / n)}:${i % n}`);
    const total = db.fn('total', cx => ids.reduce((s, id) => s + cx.get(area, id), 0));
    db.get(total, null);
    const cells = db.stats().memos;
    db.resetStats();
    db.set('v:7:7', 7 * 4000 + 150);
    const t0 = performance.now(); db.get(total, null); const dt = performance.now() - t0;
    const ratio = db.stats().computed / cells;
    record('cellRecomputeRatio_pct', ratio * 100, '%', 10);
    record('cellWallMove_ms', dt, 'ms', 16);
    expect(ratio).toBeLessThan(0.1);
  });

  it('writes results', () => {
    const out = process.env.MYHOUSE_BENCH_OUT;
    if (out) writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
    expect(Object.keys(results).length).toBeGreaterThan(0);
  });
});
