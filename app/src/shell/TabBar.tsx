// Open components as horizontal tabs (E01-F01-S03) with the tab lifecycle (E01-F01-S04):
// type icon · name · workspace number badge (when tabs of > 1 workspace are open) · close. Max 12 (LRU eviction with a
// toast). Reorder by drag or Alt Shift ←/→ (non-drag alternative), close by middle-click / × / Ctrl W, Alt 1…9 switches.
// Closing a tab whose editor holds uncommitted tool state prompts Save / Discard / Cancel.
// Phone: tabs are replaced by a recent-components switcher (PhoneSwitcher).
import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, I, Icon, IconButton, Menu, Sheet, cx, useToast } from '../ds';
import { useShell } from './context';
import { TypeIcon } from './common';
import { R } from './router';
import { activateTab, closeTab, moveTab, openTab, pruneTabs, tabKey, togglePinTab, workspaceBadges, type Tab } from './tabs';
import { lifecycles } from './editor/lifecycle';
import { TAB_MIME } from './editor/SplitHost';

/** The LRU eviction is explained once per browser session; after that tabs close silently (the toast appeared on
 *  almost every navigation once 12 tabs were open). */
let evictionTold = false;
export function firstEvictionThisSession(): boolean {
  if (evictionTold) return false;
  evictionTold = true;
  try { if (sessionStorage.getItem('myhouseTabEvictionTold')) return false; sessionStorage.setItem('myhouseTabEvictionTold', '1'); } catch { /* no storage */ }
  return true;
}

/** Keeps the tab list in sync with the route (opening an editor opens/activates its tab). */
export function useTabSync() {
  const { route, snap, prefs, t } = useShell();
  const toast = useToast();
  const comp = route.page === 'component' && snap.current?.workspace.id === route.ws ? snap.current.components[route.id]?.component : undefined;
  useEffect(() => {
    if (!comp || route.page !== 'component') return;
    const r = openTab(prefs.get().tabs, { ws: route.ws, id: comp.id, name: comp.name, type: comp.type.id }, Date.now());
    prefs.setTabs(r.state);
    if (r.evicted) { lifecycles.forget(tabKey(r.evicted)); if (firstEvictionThisSession()) toast({ text: t('tabs.evicted', { name: r.evicted.name }) }); }
  }, [route.page === 'component' ? `${route.ws}/${route.id}` : '', comp?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  // drop tabs of components that were deleted
  useEffect(() => {
    const cur = snap.current;
    if (!cur) return;
    const next = pruneTabs(prefs.get().tabs, cur.workspace.id, id => !!cur.components[id] && !cur.components[id].component.lifecycle.deleted);
    if (next !== prefs.get().tabs) prefs.setTabs(next);
  }, [snap.current]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function TabBar() {
  const { t, prefsState, prefs, navigate, route, isPhone } = useShell();
  const toast = useToast();
  const [prompt, setPrompt] = useState<Tab | null>(null);
  const drag = useRef<string | null>(null);
  const { tabs } = prefsState.tabs;
  const activeKey = route.page === 'component' ? `${route.ws}/${route.id}` : undefined;
  const badges = workspaceBadges(prefsState.tabs);
  const strip = useRef<HTMLDivElement>(null);
  // the current tab is always visible: scroll it into view when it changes or tabs are added
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('.sh-tab.is-active');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeKey, tabs.length]);

  const go = (tab: Tab) => {
    if (activeKey && activeKey !== tabKey(tab) && !lifecycles.canDeactivate(activeKey)) { toast({ text: t('tabs.busy'), tone: 'warning' }); return; }
    prefs.setTabs(activateTab(prefs.get().tabs, tabKey(tab), Date.now()));
    navigate(R.component(tab.ws, tab.id));
  };
  const reallyClose = (tab: Tab) => {
    const key = tabKey(tab);
    const next = closeTab(prefs.get().tabs, key);
    prefs.setTabs(next);
    lifecycles.forget(key);
    if (key === activeKey) {
      const n = next.tabs.find(x => tabKey(x) === next.active);
      navigate(n ? R.component(n.ws, n.id) : R.ws(tab.ws));
    }
  };
  const close = (tab: Tab) => { if (lifecycles.needsPrompt(tabKey(tab))) setPrompt(tab); else reallyClose(tab); };

  // Alt 1…9 switches, Ctrl W closes (where the browser lets us), Alt Shift ←/→ moves the active tab
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        const tab = e.key === '9' ? tabs[tabs.length - 1] : tabs[Number(e.key) - 1];
        if (tab) { e.preventDefault(); go(tab); }
      } else if (e.altKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && activeKey) {
        const i = tabs.findIndex(x => tabKey(x) === activeKey);
        if (i >= 0) { e.preventDefault(); prefs.setTabs(moveTab(prefs.get().tabs, activeKey, i + (e.key === 'ArrowLeft' ? -1 : 1))); }
      }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [tabs, activeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isPhone || !tabs.length) return <ClosePrompt tab={prompt} onDone={() => setPrompt(null)} onClose={reallyClose} />;
  return (
    <>
      <div className="sh-tabsbar">
      <div className="sh-tabs" role="tablist" aria-label={t('tabs.label')} ref={strip}>
        {tabs.map((tab, i) => {
          const key = tabKey(tab), active = key === activeKey;
          return (
            <div key={key} role="presentation" className={cx('sh-tab', active && 'is-active', tab.pinned && 'is-pinned')} draggable
              onDragStart={e => { drag.current = key; e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData(TAB_MIME, key); }}
              onDragOver={e => { if (drag.current && drag.current !== key) e.preventDefault(); }}
              onDrop={e => { e.preventDefault(); if (drag.current) prefs.setTabs(moveTab(prefs.get().tabs, drag.current, i)); drag.current = null; }}
              onAuxClick={e => { if (e.button === 1) { e.preventDefault(); close(tab); } }}
              onMouseDown={e => { if (e.button === 1) e.preventDefault(); }}>
              <button type="button" role="tab" aria-selected={active} className="sh-tab__main" onClick={() => go(tab)} title={`${tab.name}${i < 9 ? ` (Alt ${i + 1})` : ''}`}>
                <TypeIcon typeId={tab.type} size={16} />
                <span className="sh-tab__name">{tab.name}</span>
                {badges && <span className="sh-tab__ws" aria-label={t('tabs.wsBadge', { n: badges.get(tab.ws) ?? 0 })}>{badges.get(tab.ws)}</span>}
                {tab.pinned && <Icon d={I.pin} size={12} />}
              </button>
              <Menu size="sm" label={`${t('c.more')}: ${tab.name}`} items={[
                { id: 'pin', label: tab.pinned ? t('tabs.unpin') : t('tabs.pin'), icon: I.pin, onSelect: () => prefs.setTabs(togglePinTab(prefs.get().tabs, key)) },
                { id: 'left', label: t('tabs.left'), icon: I.chevronLeft, disabled: i === 0, onSelect: () => prefs.setTabs(moveTab(prefs.get().tabs, key, i - 1)) },
                { id: 'right', label: t('tabs.right'), icon: I.chevronRight, disabled: i === tabs.length - 1, onSelect: () => prefs.setTabs(moveTab(prefs.get().tabs, key, i + 1)) },
                { id: 'beside', label: t('tabs.openBeside'), icon: I.layout, disabled: route.page !== 'component' || route.ws !== tab.ws || route.id === tab.id,
                  onSelect: () => { if (route.page === 'component') navigate(R.component(route.ws, route.id, { ...route.params, split: tab.id })); } },
                { id: 'others', label: t('tabs.closeOthers'), icon: I.close, onSelect: () => tabs.filter(x => tabKey(x) !== key && !x.pinned).forEach(close) },
              ]} />
              <IconButton size="sm" icon={I.close} label={`${t('c.close')}: ${tab.name}`} onClick={() => close(tab)} />
            </div>
          );
        })}
      </div>
      {/* many tabs: the strip scrolls (names keep a readable minimum width); every tab is reachable from this menu */}
      <Menu size="sm" icon={I.chevronDown} align="end" label={t('tabs.all', { n: tabs.length })} items={tabs.map((tab, i) => ({
        id: tabKey(tab), label: `${tabKey(tab) === activeKey ? '● ' : ''}${tab.name}`, hint: i < 9 ? `Alt ${i + 1}` : undefined, onSelect: () => go(tab),
      }))} trigger={({ toggle, ref, open }) => (
        <button ref={ref} type="button" className="sh-tabs__all" aria-haspopup="menu" aria-expanded={open} onClick={toggle} title={t('tabs.all', { n: tabs.length })}>
          <Icon d={I.chevronDown} size={14} /><span>{tabs.length}</span>
        </button>)} />
      </div>
      <ClosePrompt tab={prompt} onDone={() => setPrompt(null)} onClose={reallyClose} />
    </>
  );
}

function ClosePrompt({ tab, onDone, onClose }: { tab: Tab | null; onDone(): void; onClose(t: Tab): void }) {
  const { t, navigate } = useShell();
  if (!tab) return null;
  const key = tabKey(tab);
  const mounted = lifecycles.isMounted(key);
  return (
    <Dialog open onClose={onDone} title={t('tabs.promptTitle', { name: tab.name })} closeLabel={t('c.cancel')}
      footer={<>
        <Button onClick={onDone}>{t('c.cancel')}</Button>
        <Button variant="danger" onClick={() => { lifecycles.discard(key); onClose(tab); onDone(); }}>{t('tabs.discard')}</Button>
        <Button variant="primary" onClick={() => {
          if (mounted) { lifecycles.commit(key); onClose(tab); }
          else navigate(R.component(tab.ws, tab.id));          // reopen to finish: the editor restores its tool state
          onDone();
        }}>{mounted ? t('tabs.save') : t('tabs.reopen')}</Button>
      </>}>
      <p>{t('tabs.promptBody')}</p>
    </Dialog>
  );
}

/** Phone: tabs replaced by a recent-components switcher. */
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
    <Sheet open={open} onClose={onClose} side="bottom" title={t('tabs.switcher')} closeLabel={t('c.close')}>
      <div className="sh-switch">
        {items.map(x => row(x.ws, x.id, x.name, x.type))}
        {recent.map(r => row(r.ws, r.id, r.name, r.type))}
        {!items.length && !recent.length && <p className="ds-hint">{t('home.noRecent')}</p>}
      </div>
    </Sheet>
  );
}
