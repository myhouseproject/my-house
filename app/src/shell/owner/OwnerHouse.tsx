// The owner's house (encrypted copy published with the app): the host checks once per page load and imports a newer
// version; Home (and the phone's project list) shows the one-time unlock card while this browser has no key.
// Lazy: not part of the boot chunk. Skipped in the demo runtime (it cannot import real bundles).
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Button, Input } from '../../sdk/ui/kit';
import { notify } from '../notify/notify';
import { useShell } from '../context';
import { R } from '../router';
import type { ProjectRuntime } from '../../core/runtime';
import { checkHouse, loadWaiting, unlockHouse, type HouseRuntime, type HouseState } from './house';

let state: HouseState = { kind: 'none' };
let started = false;
const subs = new Set<() => void>();
const set = (s: HouseState) => { state = s; subs.forEach(f => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snapshot = () => state;
const useHouse = () => useSyncExternalStore(subscribe, snapshot);

const real = (rt: ProjectRuntime) => 'ready' in rt;
const houseRuntime = (rt: ProjectRuntime): HouseRuntime => ({ importBundle: f => rt.importBundle(f), busy: () => rt.getSnapshot().dirty });

/** Runs once per page load, after the runtime has loaded the projects. */
export function OwnerHouseHost() {
  const { t, snap, runtime } = useShell();
  useEffect(() => {
    if (started || snap.loading || !real(runtime)) return;
    started = true;
    const report = (s: HouseState) => {
      set(s);
      if (s.kind === 'updated') notify({ kind: 'result', text: t('house.updated') });
      if (s.kind === 'failed') notify({ kind: 'error', text: t('house.failed'), details: s.error });
      if (s.kind === 'waiting') notify({ kind: 'refreshed', text: t('house.waiting'), action: { label: t('house.loadNow'), run: () => void loadWaiting(houseRuntime(runtime), s.sealed).then(report) } });
    };
    void checkHouse(houseRuntime(runtime)).then(report).catch(() => undefined);
  }, [snap.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** "Your house" with a passphrase field, until it is unlocked on this device. */
export function HouseUnlock() {
  const { t, runtime, navigate } = useShell();
  const s = useHouse();
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  if (s.kind !== 'locked') return null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pass.trim() || busy) return;
    setBusy(true); setWrong(false);
    try {
      const r = await unlockHouse(houseRuntime(runtime), s.sealed, pass);
      if (r === false) { setWrong(true); return; }
      set(r);
      if (r.kind === 'failed') { notify({ kind: 'error', text: t('house.failed'), details: r.error }); return; }
      notify({ kind: 'result', text: t('house.unlocked') });
      if (r.kind === 'updated' && r.workspaces[0]) navigate(R.ws(r.workspaces[0]));
    } catch (err) { notify({ kind: 'error', text: t('house.failed'), details: String(err) }); }
    finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="h-house" className="pj-stack" data-testid="home-house">
      <div><h2 id="h-house" className="pj-h2">{t('house.title')}</h2><p className="pj-sub">{t('house.lead')}</p></div>
      <form className="pj-stack" onSubmit={e => void submit(e)}>
        <Input label={t('house.pass')} type="password" autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)}
          error={wrong ? t('house.wrong') : undefined} hint={wrong ? undefined : t('house.hint')} />
        <div><Button type="submit" variant="primary" loading={busy} disabled={!pass.trim()}>{t('house.unlock')}</Button></div>
      </form>
    </section>
  );
}
