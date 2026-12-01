// Helpers to run a plugin's pure functions outside the engine (tests, CLI, fixtures, conformance).
// The engine (app/src/engine) owns scheduling, hashing and caching; these helpers do none of that.
import type { ApplyContext, ClaimInput, ComponentTypePlugin, ComputeContext, Json, LoadedComponent, Parts, ResolvedInputs } from './types';

export function computeContext(plugin: ComponentTypePlugin, loaded: LoadedComponent, logs: string[] = []): ComputeContext {
  return {
    typeVersion: plugin.manifest.version, componentId: loaded.component.id, workspace: loaded.component.workspace,
    settings: loaded.component.settings, log: msg => { logs.push(msg); },
  };
}

export function computeOutput(plugin: ComponentTypePlugin, loaded: LoadedComponent, port: string, inputs: ResolvedInputs = {}): unknown {
  const def = plugin.outputs[port];
  if (!def) throw new Error(`${plugin.manifest.id} has no output ${port}`);
  return def.compute(computeContext(plugin, loaded), loaded.parts, inputs);
}

export function computeAll(plugin: ComponentTypePlugin, loaded: LoadedComponent, inputs: ResolvedInputs = {}): Record<string, unknown> {
  return Object.fromEntries(Object.keys(plugin.outputs).map(port => [port, computeOutput(plugin, loaded, port, inputs)]));
}

/** Apply a command by type (schema-checked) – a tiny stand-in for the command bus in tests. */
export function applyCommand(plugin: ComponentTypePlugin, loaded: LoadedComponent, type: string, payload: Json,
  opts: { at?: string; author?: ApplyContext['author']; claim?: ClaimInput } = {}): Parts {
  const cmd = plugin.commands.find(c => c.type === type);
  if (!cmd) throw new Error(`${plugin.manifest.id} has no command ${type}`);
  const p = cmd.schema.parse(payload);
  return cmd.apply({ component: loaded.component, at: opts.at ?? '2026-01-01T00:00:00Z', author: opts.author ?? 'owner', ...(opts.claim ? { claim: opts.claim } : {}) }, loaded.parts, p).parts;
}
