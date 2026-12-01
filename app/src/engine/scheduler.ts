// Compute scheduling (system-design.md §3.3, §3.5; backlog E06-F02-S02).
// The engine evaluates ports in topological order and hands each compute to a ComputeExecutor.
// R0 ships:
//   • InThreadExecutor – default everywhere (Node/vitest and browser).
//   • Worker adapter  – createWorkerExecutor() / serveComputeWorker(): a message protocol over any MessagePort-like
//     endpoint (a Web Worker, a MessageChannel port). Plugin code must be loaded inside the worker, so the worker
//     entry (`new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module' })`) belongs to whoever
//     owns the type registry module; it only needs to call serveComputeWorker(self, registry). Not wired by default.
// Cancellation: every run takes an AbortSignal; aborted runs reject with AbortError and their result is discarded.
import type { Parts, PortName } from '../core/model';
import type { ComponentTypePlugin, ComputeContext, ResolvedInputs, TypeRegistry } from '../sdk/plugin';

export interface ComputeTask {
  typeId: string;
  port: PortName;
  ctx: Omit<ComputeContext, 'log' | 'signal'>;
  parts: Parts;
  inputs: ResolvedInputs;
}

export interface ComputeResult { value: unknown; logs: string[] }

export interface ComputeExecutor {
  readonly kind: 'in-thread' | 'worker';
  run(task: ComputeTask, plugin: ComponentTypePlugin, signal?: AbortSignal): Promise<ComputeResult>;
  dispose?(): void;
}

export function abortError(): Error {
  const e = new Error('evaluation cancelled');
  e.name = 'AbortError';
  return e;
}
export const isAbort = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError';

function runCompute(plugin: ComponentTypePlugin, task: ComputeTask, signal?: AbortSignal): ComputeResult {
  const def = plugin.outputs[task.port];
  if (!def) throw new Error(`type ${plugin.manifest.id} declares output '${task.port}' but has no compute for it`);
  const logs: string[] = [];
  const value = def.compute({ ...task.ctx, log: m => logs.push(String(m)), signal }, task.parts, task.inputs);
  return { value, logs };
}

export class InThreadExecutor implements ComputeExecutor {
  readonly kind = 'in-thread' as const;
  async run(task: ComputeTask, plugin: ComponentTypePlugin, signal?: AbortSignal): Promise<ComputeResult> {
    if (signal?.aborted) throw abortError();
    const r = runCompute(plugin, task, signal);
    if (signal?.aborted) throw abortError();
    return r;
  }
}

// ---------- worker adapter ----------

export interface MessageEndpoint {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message', fn: (ev: { data: unknown }) => void): void;
  removeEventListener?(type: 'message', fn: (ev: { data: unknown }) => void): void;
  start?(): void;
}

type Req = { t: 'run'; id: number; task: ComputeTask } | { t: 'cancel'; id: number };
type Res = { t: 'done'; id: number; value: unknown; logs: string[] } | { t: 'fail'; id: number; message: string };

/** Main-thread side: forwards compute tasks to a worker that runs serveComputeWorker(). */
export function createWorkerExecutor(endpoint: MessageEndpoint): ComputeExecutor {
  let next = 1;
  const pending = new Map<number, { resolve: (r: ComputeResult) => void; reject: (e: Error) => void }>();
  const onMessage = (ev: { data: unknown }) => {
    const m = ev.data as Res;
    const p = pending.get(m.id);
    if (!p) return;                                  // cancelled: late result is dropped, never written
    pending.delete(m.id);
    if (m.t === 'done') p.resolve({ value: m.value, logs: m.logs });
    else p.reject(new Error(m.message));
  };
  endpoint.addEventListener('message', onMessage);
  endpoint.start?.();
  return {
    kind: 'worker',
    run(task, _plugin, signal) {
      if (signal?.aborted) return Promise.reject(abortError());
      const id = next++;
      return new Promise<ComputeResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        signal?.addEventListener('abort', () => {
          if (!pending.delete(id)) return;
          endpoint.postMessage({ t: 'cancel', id } satisfies Req);
          reject(abortError());
        }, { once: true });
        endpoint.postMessage({ t: 'run', id, task } satisfies Req);
      });
    },
    dispose() { endpoint.removeEventListener?.('message', onMessage); pending.clear(); },
  };
}

/** Worker side: serves compute tasks with the plugins of `registry` (call from the worker entry module). */
export function serveComputeWorker(endpoint: MessageEndpoint, registry: TypeRegistry): void {
  const cancelled = new Set<number>();
  endpoint.addEventListener('message', ev => {
    const m = ev.data as Req;
    if (m.t === 'cancel') { cancelled.add(m.id); return; }
    if (cancelled.delete(m.id)) return;
    let res: Res;
    try {
      const plugin = registry.get(m.task.typeId);
      if (!plugin) throw new Error(`unknown component type ${m.task.typeId} in worker`);
      const r = runCompute(plugin, m.task);
      res = { t: 'done', id: m.id, value: r.value, logs: r.logs };
    } catch (e) {
      res = { t: 'fail', id: m.id, message: e instanceof Error ? e.message : String(e) };
    }
    if (!cancelled.delete(m.id)) endpoint.postMessage(res);
  });
  endpoint.start?.();
}
