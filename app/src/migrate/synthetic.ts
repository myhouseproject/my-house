// Synthetic workspaces for nightly validation (E38-F03-S01) and CI benchmarks (E38-F02-S01) – NO house data:
// every workspace is built from the Start-from templates, filled with the plugins' own synthetic fixture parts, then
// every review connector is accepted (Update all) and the result saved as one version.
import type { ComponentTypePlugin } from '../sdk/plugin';
import type { ProjectStore } from '../store/types';
import type { RuntimeEngine } from '../runtime/runtime';
import { createRuntime } from '../runtime/runtime';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { createRegistry, loadCommandBodies } from '../sdk/define';
import { TEMPLATES, planTemplate } from '../shell/templates';

export interface SyntheticOptions { store: ProjectStore; plugins: ComponentTypePlugin[]; engine: RuntimeEngine; clock?: () => string }

/** Build one synthetic workspace per template (ids 'synth-<template>'). Returns the workspace ids. */
export async function buildSyntheticWorkspaces(opts: SyntheticOptions): Promise<string[]> {
  const registry = createRegistry(opts.plugins);
  let n = 0;
  const clock = opts.clock ?? (() => new Date(Date.UTC(2026, 0, 1, 0, 0, n++)).toISOString());
  const rt = createRuntime({ store: opts.store, blobs: new MemoryBlobStore(), registry, engine: opts.engine, drafts: new MemoryDraftStore(), clock });
  await rt.ready;
  await loadCommandBodies(registry);   // the templates below apply commands synchronously
  const ids: string[] = [];
  for (const tpl of TEMPLATES) {
    const ws = await rt.createWorkspace({ name: `synth ${tpl.id}`, kind: 'sandbox', description: 'Synthetic workspace (no house data) for nightly validation and benchmarks' });
    const plan = planTemplate(tpl.id, rt.getSnapshot().current!, registry, 'en');
    // fill each created component with the first synthetic fixture of its type (when the type ships one)
    for (const c of plan.commands) {
      if (c.type !== 'core.createComponent') continue;
      const p = c.payload as { type: string; parts?: unknown };
      const plugin = registry.get(p.type);
      const fx = plugin?.fixtures ? (await plugin.fixtures()).cases[0] : undefined;
      if (fx && plugin!.manifest.maturity !== 'planned') p.parts = fx.component.parts;
    }
    rt.transact(plan.label, plan.commands as never);
    await rt.idle();
    const refresh = await rt.planRefreshAll();
    rt.applyRefreshAll(refresh);
    await rt.idle();
    await rt.save(`Synthetic ${tpl.id}`);
    ids.push(ws);
  }
  rt.dispose();
  return ids;
}
