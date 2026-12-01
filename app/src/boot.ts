// Boot chunk: runtime, engine and the built-in component types (plugin compute/commands). Loaded with a dynamic
// import so the shell chunk stays small and the loading screen paints first (budgets: docs/dev/PERF.md).
import { createBrowserRuntime } from './runtime';
import { createEngine } from './engine';
import { createBuiltinRegistry } from './sdk/catalog';

/** Key of the shell's per-user preferences (shell/format.ts PREFS_KEY – kept equal by boot.test.ts; not imported
 *  so the boot chunk shares no module with the shell chunk). */
export const BOOT_PREFS_KEY = 'myhouse.shell.prefs';

/** The user's UI language preference (ux-v2: English by default; a stored Polish choice is kept). */
export function storedLocale(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): 'pl' | 'en' {
  try { const p = JSON.parse(storage?.getItem(BOOT_PREFS_KEY) ?? 'null'); return p?.locale === 'pl' ? 'pl' : 'en'; } catch { return 'en'; }
}

export async function boot(opts: { locale?: 'pl' | 'en' } = {}) {
  const registry = createBuiltinRegistry();
  const runtime = await createBrowserRuntime({ registry, engine: createEngine(), locale: opts.locale ?? storedLocale() });
  return { registry, runtime };
}
