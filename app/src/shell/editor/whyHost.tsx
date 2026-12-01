// "Why is this value what it is?" (E06-F02-S10) – the store editors call through the host `explain()` extra, and the
// host that loads the dialog (engine/why.ts + WhyDialog) on first use.
import { Suspense, lazy, useSyncExternalStore } from 'react';

type Req = { urn: string; field?: string } | null;
let current: Req = null;
const subs = new Set<() => void>();
export const whyStore = {
  open(r: { urn: string; field?: string }) { current = r; subs.forEach(f => f()); },
  close() { current = null; subs.forEach(f => f()); },
  get: () => current,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};

const WhyDialog = lazy(() => import('./WhyDialog').then(m => ({ default: m.WhyDialog })));

export function WhyDialogHost() {
  const req = useSyncExternalStore(whyStore.subscribe, whyStore.get);
  if (!req) return null;
  return <Suspense fallback={null}><WhyDialog req={req} /></Suspense>;
}
