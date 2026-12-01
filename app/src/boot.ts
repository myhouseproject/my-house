// Boot chunk: runtime, engine and the built-in component types (plugin compute/commands). Loaded with a dynamic
// import so the shell chunk stays small and the loading screen paints first (budgets: docs/dev/PERF.md).
import { createBrowserRuntime } from './runtime';
import { createEngine } from './engine';
import { createBuiltinRegistry } from './sdk/catalog';

export async function boot() {
  const registry = createBuiltinRegistry();
  const runtime = await createBrowserRuntime({ registry, engine: createEngine(), locale: 'pl' });
  return { registry, runtime };
}
