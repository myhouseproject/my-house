// Opening a shared link (feature 9): import the shared workspace as a copy once the runtime has loaded. A workspace
// with the same id already here is never replaced without asking. Lazy.
import { useEffect } from 'react';
import { notify } from '../notify/notify';
import { useShell } from '../context';
import { R } from '../router';
import type { ProjectRuntime } from '../../core/runtime';
import { parseBundle } from '../../store/bundle';
import { onShareLink, takeShareLink } from './link';
import { readShared } from './share';

const real = (rt: ProjectRuntime) => 'ready' in rt;

export function ShareOpenHost() {
  const { t, snap, runtime, navigate } = useShell();
  useEffect(() => {
    if (snap.loading || !real(runtime)) return;
    const load = async (text: string) => {
      const r = await runtime.importBundle(new File([text], 'shared.myhouse.json', { type: 'application/json' }));
      notify({ kind: 'result', text: t('slink.opened') });
      if (r.workspaces[0]) navigate(R.ws(r.workspaces[0]));
    };
    const run = async () => {
      const payload = takeShareLink(); if (!payload) return;
      try {
        const { text } = await readShared(payload);
        const b = parseBundle(text);
        const ws = Object.keys(b.files).find(p => /^workspaces\/[^/]+\/workspace\.yaml$/.test(p))?.split('/')[1];
        const here = ws ? runtime.getSnapshot().workspaces.find(w => w.id === ws) : undefined;
        if (here) notify({ kind: 'refreshed', text: t('slink.exists', { name: here.name }), action: { label: t('slink.replace'), run: () => void load(text).catch(e => notify({ kind: 'error', text: t('slink.failed'), details: (e as Error).message })) } });
        else await load(text);
      } catch (e) { notify({ kind: 'error', text: t('slink.failed'), details: (e as Error).message }); }
    };
    void run();
    return onShareLink(() => void run());
  }, [snap.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
