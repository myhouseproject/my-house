// Dev mode: verify declared `dependsOn` (E38-F03-S02). The engine hashes an output only from the parts, settings and
// inputs it DECLARES; an undeclared read would show stale data as fresh. For every output we compute twice – with
// everything, and with only the declared dependencies (undeclared parts removed, settings emptied when not declared,
// undeclared inputs empty) – and compare canonical hashes. A mismatch names plugin, port and the missing dependency.
// Runs in tests/CI on full recomputes (nightly validation) and in the browser when `localStorage.myhouseDevVerify=1`.
import type { ComponentId, LoadedComponent, ProjectState } from '../core/model';
import type { ComponentTypePlugin, ResolvedInputs, TypeRegistry } from '../sdk/plugin';
import type { EngineResult } from '../core/engine';
import { canonicalJson } from './canonical';
import { splitRef } from '../core/model';

export interface DependsOnMismatch {
  component: ComponentId;
  plugin: string;
  port: string;
  /** What the output read without declaring it: 'part walls.yaml', 'settings', 'input rooms'. */
  missing: string[];
  message: string;
}

const safe = (f: () => unknown): string => { try { return canonicalJson(f() ?? null); } catch (e) { return `throws: ${(e as Error).message}`; } };

/** Inputs of a component built from an evaluation's outputs (filters/pins ignored: we test the plugin, not the wiring). */
function inputsOf(state: ProjectState, id: ComponentId, result: EngineResult): ResolvedInputs {
  const out: ResolvedInputs = {};
  for (const k of state.components[id].component.connectors) {
    const src = splitRef(String(k.source.component), state.workspace.id).id;
    const payload = result.outputs[src]?.[k.source.port];
    if (payload === undefined) continue;
    (out[k.target.port] ??= []).push({ connectorId: k.id, payload });
  }
  return out;
}

/** Verify one component's outputs given its resolved inputs. */
export function verifyComponent(plugin: ComponentTypePlugin, loaded: LoadedComponent, inputs: ResolvedInputs, workspace = loaded.component.workspace): DependsOnMismatch[] {
  const found: DependsOnMismatch[] = [];
  const { component: c, parts } = loaded, id = c.id;
  for (const [port, def] of Object.entries(plugin.outputs)) {
    const ctx = (settings: typeof c.settings) => ({ typeVersion: plugin.manifest.version, componentId: id, workspace, settings, log: () => undefined });
    const full = safe(() => def.compute(ctx(c.settings), parts, inputs));
    if (full.startsWith('throws:')) continue;                  // an error output is reported by the engine itself
    const dep = def.dependsOn;
    const keepParts = dep.parts ? Object.fromEntries(Object.entries(parts).filter(([p]) => dep.parts!.includes(p))) : parts;
    const keepInputs = dep.inputs ? Object.fromEntries(Object.entries(inputs).filter(([p]) => dep.inputs!.includes(p))) : inputs;
    const keepSettings = dep.settings === false ? {} : c.settings;
    const restricted = safe(() => def.compute(ctx(keepSettings), keepParts, keepInputs));
    if (restricted === full) continue;
    // narrow down which undeclared dependency was read
    const missing: string[] = [];
    for (const p of Object.keys(parts)) if (dep.parts && !dep.parts.includes(p)) {
      if (safe(() => def.compute(ctx(c.settings), Object.fromEntries(Object.entries(parts).filter(([q]) => q !== p)), inputs)) !== full) missing.push(`part ${p}`);
    }
    if (dep.settings === false && Object.keys(c.settings).length && safe(() => def.compute(ctx({}), parts, inputs)) !== full) missing.push('settings');
    for (const i of Object.keys(inputs)) if (dep.inputs && !dep.inputs.includes(i)) {
      if (safe(() => def.compute(ctx(c.settings), parts, Object.fromEntries(Object.entries(inputs).filter(([q]) => q !== i)))) !== full) missing.push(`input ${i}`);
    }
    if (!missing.length) missing.push('(combination of undeclared dependencies)');
    found.push({ component: id, plugin: plugin.manifest.id, port, missing,
      message: `${plugin.manifest.id} › ${port} (${id}): output depends on undeclared ${missing.join(', ')} – add it to dependsOn` });
  }
  return found;
}

/** Verify every component of an evaluated state (inputs taken from the evaluation's outputs). */
export function verifyDependsOn(state: ProjectState, registry: TypeRegistry, result: EngineResult): DependsOnMismatch[] {
  const found: DependsOnMismatch[] = [];
  for (const id of Object.keys(state.components).sort()) {
    const lc = state.components[id];
    if (lc.component.lifecycle.deleted || lc.component.lifecycle.planned) continue;
    const plugin = registry.get(lc.component.type.id);
    if (!plugin) continue;
    found.push(...verifyComponent(plugin, lc, inputsOf(state, id, result), state.workspace.id));
  }
  return found;
}
