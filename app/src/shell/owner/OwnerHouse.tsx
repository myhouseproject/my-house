// The owner's house from a private link: when the page is opened with `#/house/…` (taken out of the address bar by
// watchHouseLink before the router sees it), import it once the runtime has loaded the projects, then open it.
// Lazy: not part of the boot chunk. Skipped in the demo runtime (it cannot import real bundles).
import { useEffect } from 'react';
import { notify } from '../notify/notify';
import { useShell } from '../context';
import { R } from '../router';
import type { ProjectRuntime } from '../../core/runtime';
import { onHouseLink, openHouseLink, takeHouseLink, type HouseRuntime, type HouseState } from './house';

const real = (rt: ProjectRuntime) => 'ready' in rt;
const houseRuntime = (rt: ProjectRuntime): HouseRuntime => ({ importBundle: f => rt.importBundle(f), busy: () => rt.getSnapshot().dirty,
  has: ws => rt.getSnapshot().workspaces.some(w => w.id === ws) });

/** Runs once per page load, after the runtime has loaded the projects. */
export function OwnerHouseHost() {
  const { t, snap, runtime, navigate } = useShell();
  useEffect(() => {
    if (snap.loading || !real(runtime)) return;
    const report = (s: HouseState) => {
      if (s.kind === 'updated') { notify({ kind: 'result', text: t('house.updated') }); if (s.workspaces[0]) navigate(R.ws(s.workspaces[0])); }
      if (s.kind === 'current') { notify({ kind: 'result', text: t('house.current') }); if (s.workspaces[0]) navigate(R.ws(s.workspaces[0])); }
      if (s.kind === 'failed') notify({ kind: 'error', text: t('house.failed'), details: s.error });
      if (s.kind === 'waiting') notify({ kind: 'refreshed', text: t('house.waiting'), action: { label: t('house.loadNow'), run: () => void openHouseLink(houseRuntime(runtime), s.payload, true).then(report) } });
    };
    const run = () => { const payload = takeHouseLink(); if (payload) void openHouseLink(houseRuntime(runtime), payload).then(report).catch(() => undefined); };
    run();
    return onHouseLink(run);
  }, [snap.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
