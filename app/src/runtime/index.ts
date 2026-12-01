// Runtime entry points. The app builds one runtime at startup:
//   const runtime = await createBrowserRuntime({ registry, engine });
//   <RuntimeProvider runtime={runtime}>…</RuntimeProvider>
// First run: snapshot.workspaces is empty → the shell offers "Import project bundle" (runtime.importBundle) or "New workspace".
import type { TypeRegistry } from '../sdk/plugin';
import { BrowserBlobStore, BrowserStore } from '../store/browser';
import { IdbDraftStore } from '../commands/drafts';
import { createRuntime, type Runtime, type RuntimeEngine } from './runtime';

export * from './runtime';
export * from './react';

export async function createBrowserRuntime(opts: { registry: TypeRegistry; engine: RuntimeEngine; dbName?: string; locale?: 'pl' | 'en' }): Promise<Runtime> {
  const store = new BrowserStore({ dbName: opts.dbName });
  const blobs = new BrowserBlobStore({ dbName: opts.dbName });
  await blobs.load().catch(() => undefined);
  const runtime = createRuntime({ store, blobs, registry: opts.registry, engine: opts.engine, drafts: new IdbDraftStore({ dbName: opts.dbName }), locale: opts.locale });
  await runtime.ready;
  return runtime;
}
