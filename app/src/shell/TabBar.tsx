// Open project parts (ux-v2 S1b, spec §3.2, E01-F02-S04). The v1 tab strip is gone from the layout: the rail's
// "open parts" group lists them (chrome.tsx). This module keeps the model in sync with the route, switches and closes
// parts with the tab lifecycle (E01-F01-S04: closing a part whose editor holds unfinished tool state prompts
// Save / Discard / Cancel), and offers the phone's recent-parts switcher (moves to S6p).
import { useEffect, useState } from 'react';
import { Button, Dialog, Sheet } from '../sdk/ui/kit';
import { useShell } from './context';
import { TypeIcon } from './common';
import { R, type EditorParams } from './router';
import { activateTab, closeTab, openTab, pruneTabs, tabKey, type Tab } from './tabs';
import { lifecycles } from './editor/lifecycle';
import { notify } from './notify/notify';

/** The LRU eviction is explained once per browser session; after that parts close silently. */
let evictionTold = false;
export function firstEvictionThisSession(): boolean {
  if (evictionTold) return false;
  evictionTold = true;
  try { if (sessionStorage.getItem('myhouseTabEvictionTold')) return false; sessionStorage.setItem('myhouseTabEvictionTold', '1'); } catch { /* no storage */ }
  return true;
}

/** Keeps the open-parts list in sync with the route (opening an editor opens/activates its entry). */
export function useTabSync() {
  const { route, snap, prefs, t } = useShell();
  const comp = route.page === 'component' && snap.current?.workspace.id === route.ws ? snap.current.components[route.id]?.component : undefined;
  useEffect(() => {
    if (!comp || route.page !== 'component') return;
    // a part whose editor holds unfinished work is never closed to make room
    const r = openTab(prefs.get().tabs, { ws: route.ws, id: comp.id, name: comp.name, type: comp.type.id }, Date.now(), k => lifecycles.needsPrompt(k));
    prefs.setTabs(r.state);
    if (r.refused) notify({ kind: 'transient', text: t('rail.refused', { name: comp.name }) });
    if (r.evicted) { lifecycles.forget(tabKey(r.evicted)); if (firstEvictionThisSession()) notify({ kind: 'transient', text: t('rail.evicted', { name: r.evicted.name }) }); }
  }, [route.page === 'component' ? `${route.ws}/${route.id}` : '', comp?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  // drop parts that were deleted
  useEffect(() => {
    const cur = snap.current;
    if (!cur) return;
    const next = pruneTabs(prefs.get().tabs, cur.workspace.id, id => !!cur.components[id] && !cur.components[id].component.lifecycle.deleted);
    if (next !== prefs.get().tabs) prefs.setTabs(next);
  }, [snap.current]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The one way to switch the editor to another part (rail, Alt 1…5, breadcrumb switcher, Ctrl K): refuses while the
 *  current editor cannot be left (lifecycles.canDeactivate – e.g. a drag in progress). Returns false when refused. */
export function useSwitchPart() {
  const { t, prefs, navigate, route } = useShell();
  return (ws: string, id: string, params: EditorParams = {}): boolean => {
    const activeKey = route.page === 'component' ? `${route.ws}/${route.id}` : undefined;
    const key = `${ws}/${id}`;
    if (activeKey && activeKey !== key && !lifecycles.canDeactivate(activeKey)) { notify({ kind: 'transient', text: t('rail.busy') }); return false; }
    if (prefs.get().tabs.tabs.some(x => tabKey(x) === key)) prefs.setTabs(activateTab(prefs.get().tabs, key, Date.now()));
    navigate(R.component(ws, id, params));
    return true;
  };
}

/** Switch to / close open parts, with the lifecycle checks. `promptEl` renders the Save / Discard prompt. */
export function useOpenParts() {
  const { prefs, navigate, route } = useShell();
  const switchTo = useSwitchPart();
  const [prompt, setPrompt] = useState<Tab | null>(null);
  const activeKey = route.page === 'component' ? `${route.ws}/${route.id}` : undefined;
  const go = (tab: Tab) => switchTo(tab.ws, tab.id, route.page === 'component' && route.params.pane ? { pane: route.params.pane } : {});
  const reallyClose = (tab: Tab) => {
    const key = tabKey(tab);
    const next = closeTab(prefs.get().tabs, key);
    prefs.setTabs(next);
    lifecycles.forget(key);
    if (key === activeKey) {
      const n = next.tabs.filter(x => x.ws === tab.ws).sort((a, b) => b.lastActive - a.lastActive)[0];
      navigate(n ? R.component(n.ws, n.id) : R.ws(tab.ws));
    }
  };
  const close = (tab: Tab) => { if (lifecycles.needsPrompt(tabKey(tab))) setPrompt(tab); else reallyClose(tab); };
  const promptEl = <ClosePrompt tab={prompt} onDone={() => setPrompt(null)} onClose={reallyClose} />;
  return { go, close, switchTo, activeKey, promptEl };
}

function ClosePrompt({ tab, onDone, onClose }: { tab: Tab | null; onDone(): void; onClose(t: Tab): void }) {
  const { t, navigate } = useShell();
  if (!tab) return null;
  const key = tabKey(tab);
  const mounted = lifecycles.isMounted(key);
  return (
    <Dialog open onClose={onDone} title={t('rail.promptTitle', { name: tab.name })} closeLabel={t('c.cancel')}
      footer={<>
        <Button onClick={onDone}>{t('c.cancel')}</Button>
        <Button variant="danger" onClick={() => { lifecycles.discard(key); onClose(tab); onDone(); }}>{t('tabs.discard')}</Button>
        <Button variant="primary" onClick={() => {
          if (mounted) { lifecycles.commit(key); onClose(tab); }
          else navigate(R.component(tab.ws, tab.id));          // reopen to finish: the editor restores its tool state
          onDone();
        }}>{mounted ? t('tabs.save') : t('tabs.reopen')}</Button>
      </>}>
      <p>{t('rail.promptBody')}</p>
    </Dialog>
  );
}

/** Phone: a recent-parts switcher (S6p replaces it with the phone navigation). */
export function PhoneSwitcher({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, prefsState, navigate, snap } = useShell();
  const items = [...prefsState.tabs.tabs].sort((a, b) => b.lastActive - a.lastActive);
  const recent = prefsState.recent.filter(r => !items.some(x => x.ws === r.ws && x.id === r.id)).slice(0, 8);
  const row = (ws: string, id: string, name: string, type: string) => (
    <button key={`${ws}/${id}`} type="button" className="sh-switch__row" onClick={() => { onClose(); navigate(R.component(ws, id)); }}>
      <TypeIcon typeId={type} size={20} /><span className="ds-grow">{name}</span><span className="ds-muted sh-small">{snap.workspaces.find(w => w.id === ws)?.name ?? ws}</span>
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} side="bottom" title={t('rail.recentParts')} closeLabel={t('c.close')}>
      <div className="sh-switch">
        {items.map(x => row(x.ws, x.id, x.name, x.type))}
        {recent.map(r => row(r.ws, r.id, r.name, r.type))}
        {!items.length && !recent.length && <p className="ds-hint">{t('home.noRecent')}</p>}
      </div>
    </Sheet>
  );
}
