// v2 shell chrome (ux-v2 spec §3.1–3.2, plan S1b): the 48 px top bar (logo, breadcrumb with the part switcher,
// search / command field, save state, Notifications, Share, account) and the 72 px left rail (Home, Projects,
// Catalog · open project and its open parts · Help, Settings). One navigation system: no workspaces flyout, no tab
// strip. The phone keeps a compact header and the bottom navigation until S6p.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, I, Icon, IconButton, Menu, Table, cx, menuKey } from '../sdk/ui/kit';
import { useShell } from './context';
import { TypeIcon } from './common';
import { R, href, type Route } from './router';
import { ext } from './rt';
import { captureOf } from '../sdk/capture';
import { CommandSearch, shellActions } from './overlays';
import { NotificationsMenu } from './notify/NotificationsMenu';
import { notify, saveStatus } from './notify/notify';
import { PART_GROUPS, partGroup, partShortKey, partState, PART_STATE_GLYPH, type PartStateInfo } from './parts';
import { openParts, tabKey, type Tab } from './tabs';
import { useOpenParts, useSwitchPart } from './TabBar';
import { TAB_MIME } from './editor/SplitHost';
import { localeTag } from './format';
import type { StringKey } from './i18n';

/** Which rail item a route belongs to (aria-current). Extend when adding a page (router.ts header). */
export function railKey(route: Route): string {
  switch (route.page) {
    case 'home': case 'create': case 'approvals': return 'home';
    case 'projects': case 'browse': return 'projects';
    case 'catalog': case 'library': return 'catalog';
    case 'capture': return 'capture';
    case 'settings': case 'sources': return 'settings';
    case 'help': return 'help';
    case 'workspace': return 'project';
    case 'component': return 'part:' + route.id;
    default: return '';
  }
}

// ---------- popup menu with groups, radio items and type-ahead (part switcher, account, rail context menu) ----------
export interface PopItem { id: string; label: string; hint?: string; onSelect(): void; checked?: boolean; disabled?: boolean; icon?: ReactNode }
export interface PopGroup { label?: string; items: PopItem[] }
export function PopupMenu({ label, groups, at, onClose, testid, trigger }: {
  label: string; groups: PopGroup[]; at: { x: number; y: number; alignEnd?: boolean }; onClose(focusBack: boolean): void; testid?: string;
  /** The button that opened the menu: a mousedown on it is not "outside" (its click toggles the menu itself). */
  trigger?: React.RefObject<HTMLElement>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: at.y, left: at.x });
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = at.alignEnd ? at.x - w : at.x; left = Math.max(8, Math.min(left, innerWidth - w - 8));
    let top = at.y; if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
    setPos({ top, left });
  }, [at.x, at.y, at.alignEnd]);
  useEffect(() => {
    const els = [...(ref.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not([disabled])') ?? [])];
    (els.find(e => e.getAttribute('aria-checked') === 'true') ?? els[0])?.focus();
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !trigger?.current?.contains(e.target as Node)) onClose(false); };
    addEventListener('mousedown', out); return () => removeEventListener('mousedown', out);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onKey = (e: React.KeyboardEvent) => {
    const els = [...(ref.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not([disabled])') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    const act = menuKey(e.key, i, els.length);
    if (act && 'focus' in act) { e.preventDefault(); els[act.focus]?.focus(); return; }
    if (act) { e.preventDefault(); onClose(true); return; }
    if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {      // type-ahead
      const k = e.key.toLowerCase();
      const order = [...els.slice(i + 1), ...els.slice(0, i + 1)];
      const hit = order.find(x => (x.dataset.label ?? '').toLowerCase().startsWith(k));
      if (hit) { e.preventDefault(); hit.focus(); }
    }
  };
  return createPortal(
    <div ref={ref} role="menu" aria-label={label} className="ds-menu sh-popmenu" style={pos} onKeyDown={onKey} data-testid={testid}>
      {groups.filter(g => g.items.length).map((g, gi) => (
        <div key={gi} role="group" aria-label={g.label} className="sh-popmenu__group">
          {g.label && <div className="sh-popmenu__caption" aria-hidden="true">{g.label}</div>}
          {g.items.map(it => (
            <button key={it.id} type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked} disabled={it.disabled}
              className={cx('ds-menu__item', it.checked && 'is-current')} data-label={it.label} data-testid={`menu-${it.id}`}
              onClick={() => { onClose(true); it.onSelect(); }}>
              <span className="sh-popmenu__mark" aria-hidden="true">{it.checked ? <Icon d={I.check} size={14} /> : it.icon}</span>
              <span className="ds-grow">{it.label}</span>
              {it.hint && <span className="ds-menu__hint">{it.hint}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>, document.body);
}

/** A button that opens a PopupMenu below it (menu button pattern). */
function MenuButton({ label, groups, className, children, ariaLabel, testid, alignEnd }: {
  label: string; groups: () => PopGroup[]; className?: string; children: ReactNode; ariaLabel?: string; testid?: string; alignEnd?: boolean;
}) {
  const [at, setAt] = useState<{ x: number; y: number; alignEnd?: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const open = () => { const r = btn.current!.getBoundingClientRect(); setAt({ x: alignEnd ? r.right : r.left, y: r.bottom + 4, alignEnd }); };
  return (
    <>
      <button ref={btn} type="button" className={className} aria-haspopup="menu" aria-expanded={!!at} aria-label={ariaLabel} data-testid={testid}
        onClick={() => (at ? setAt(null) : open())} onKeyDown={e => { if (e.key === 'ArrowDown' && !at) { e.preventDefault(); open(); } }}>{children}</button>
      {at && <PopupMenu label={label} groups={groups()} at={at} trigger={btn} onClose={back => { setAt(null); if (back) btn.current?.focus(); }} testid={testid && `${testid}-menu`} />}
    </>
  );
}

// ---------- shared helpers ----------
export function stateLabel(t: ReturnType<typeof useShell>['t'], s: PartStateInfo): string {
  return s.state === 'to-fix' ? t('state.toFix', { n: s.n }) : t(`state.${s.state}` as StringKey);
}
function shortLabel(t: ReturnType<typeof useShell>['t'], typeId: string, name: string): string {
  const k = partShortKey(typeId);
  return k ? t(k as StringKey) : name;
}

// ---------- left rail ----------
export function Rail() {
  const { t, route, snap, prefsState, navigate } = useShell();
  const active = railKey(route);
  const cur = snap.current;
  const parts = cur ? openParts(prefsState.tabs, cur.workspace.id).filter(p => cur.components[p.id] && !cur.components[p.id].component.lifecycle.deleted) : [];
  const { go, close, promptEl } = useOpenParts();
  const [ctx, setCtx] = useState<{ tab: Tab; x: number; y: number; el: HTMLElement } | null>(null);

  // Alt 1…5 switches between the open parts; Ctrl W closes the current one (where the browser lets us)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^[1-5]$/.test(e.key)) {
        const tab = parts[Number(e.key) - 1];
        if (tab) { e.preventDefault(); go(tab); }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'w' && route.page === 'component') {
        const tab = parts.find(p => p.id === route.id);
        if (tab) { e.preventDefault(); close(tab); }
      }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });

  const item = (key: string, icon: string, label: string, to: string, testid: string) => (
    <a key={key} href={to} className={cx('sh-rail__item', active === key && 'is-active')} aria-current={active === key ? 'page' : undefined} data-testid={testid}>
      <span className="sh-rail__icon"><Icon d={icon} size={20} /></span>
      <span className="sh-rail__label">{label}</span>
    </a>
  );
  return (
    <nav className="sh-rail" aria-label={t('rail.main')} data-f6-region="rail">
      {item('home', I.home, t('shell.home'), href(R.home()), 'rail-home')}
      {item('projects', I.browse, t('shell.projects'), href(R.projects()), 'rail-projects')}
      {item('catalog', I.library, t('shell.catalog'), href(R.catalog()), 'rail-catalog')}
      {cur && (
        <div role="group" aria-label={t('rail.openProject', { name: cur.workspace.name })} className="sh-rail__group" data-testid="rail-project-group">
          {item('project', I.workspaces, t('rail.project'), href(R.ws(cur.workspace.id)), 'rail-project')}
          {parts.map((p, i) => {
            const c = cur.components[p.id].component;
            const key = 'part:' + p.id;
            const st = partState(snap.statuses[p.id], snap.problems, p.id);
            const short = shortLabel(t, c.type.id, c.name);
            return (
              <a key={key} href={href(R.component(cur.workspace.id, p.id))} draggable
                className={cx('sh-rail__item sh-rail__part', active === key && 'is-active')} aria-current={active === key ? 'page' : undefined}
                title={`${c.name} (Alt ${i + 1})`} aria-keyshortcuts={`Alt+${i + 1}`} data-testid={`rail-part-${p.id}`}
                onClick={e => { if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); go(p); } }}
                onAuxClick={e => { if (e.button === 1) { e.preventDefault(); close(p); } }}
                onDragStart={e => { e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData(TAB_MIME, tabKey(p)); }}
                onContextMenu={e => {
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  setCtx({ tab: p, x: e.clientX || r.right, y: e.clientY || r.top, el: e.currentTarget });
                }}>
                <span className="sh-rail__icon"><TypeIcon typeId={c.type.id} size={20} />
                  {st.state === 'to-fix' && <span className="ds-badge" aria-hidden="true">{st.n}</span>}</span>
                <span className="sh-rail__label">{short}</span>
                <span className="sh-sr">{`, ${c.name}${st.state === 'to-fix' ? ', ' + stateLabel(t, st) : ''}`}</span>
              </a>
            );
          })}
        </div>
      )}
      <span className="ds-grow" />
      {item('help', I.help, t('shell.help'), href(R.help()), 'rail-help')}
      {item('settings', I.settings, t('shell.settings'), href(R.settings()), 'rail-settings')}
      {ctx && cur && <PopupMenu label={t('rail.partMenu', { name: cur.components[ctx.tab.id]?.component.name ?? ctx.tab.name })} at={{ x: ctx.x, y: ctx.y }} testid="rail-ctx"
        onClose={back => { const el = ctx.el; setCtx(null); if (back) el.focus(); }}
        groups={[{ items: [
          { id: 'part-open', label: t('rail.openPart'), onSelect: () => go(ctx.tab) },
          ...(route.page === 'component' && route.ws === ctx.tab.ws && route.id !== ctx.tab.id
            ? [{ id: 'part-beside', label: t('rail.openBeside'), onSelect: () => { if (route.page === 'component') navigate(R.component(route.ws, route.id, { ...route.params, split: ctx.tab.id })); } }] : []),
          { id: 'part-close', label: t('rail.closePart'), hint: route.page === 'component' && route.id === ctx.tab.id ? 'Ctrl W' : undefined, onSelect: () => close(ctx.tab) },
          { id: 'part-close-others', label: t('rail.closeOthers'), disabled: parts.length < 2, onSelect: () => parts.filter(x => x.id !== ctx.tab.id && !x.pinned).forEach(close) },
        ] }]} />}
      {promptEl}
    </nav>
  );
}

// ---------- top bar ----------
export function TopBar({ onSwitcher }: { onSwitcher?(): void }) {
  const { t, snap, runtime, overlays, isPhone, route, navigate } = useShell();
  const title = usePageTitle();
  const inProject = !!snap.current && (route.page === 'workspace' || route.page === 'component');
  if (isPhone) {
    return (
      <header className="sh-top sh-top--phone">
        {route.page === 'component' || route.page === 'workspace' ? (
          <IconButton icon={I.chevronLeft} label={t('nav.back')} onClick={() => (history.length > 1 ? history.back() : navigate(R.home()))} />
        ) : <a className="sh-brand" href={href(R.home())} aria-label={t('top.homeLink')}><span className="sh-logo"><Icon d={I.logo} size={18} /></span></a>}
        <h1 className="sh-top__title">{title}</h1>
        {onSwitcher && <IconButton icon={I.layout} label={t('rail.recentParts')} onClick={onSwitcher} />}
        <IconButton icon={I.search} label={t('search.label')} onClick={() => overlays.setPalette(true)} data-testid="top-search-phone" />
        <NotificationsMenu compact />
        <SaveState compact />
        <Menu label={t('c.more')} items={[
          { id: 'undo', label: t('cmd.undo'), icon: I.undo, disabled: !snap.undo.length, onSelect: () => runtime.undo() },
          { id: 'redo', label: t('cmd.redo'), icon: I.redo, disabled: !snap.redo.length, onSelect: () => runtime.redo() },
        ]} />
      </header>
    );
  }
  return (
    <header className="sh-top" data-f6-region="top-bar">
      <a className="sh-brand" href={href(R.home())} aria-label={t('top.homeLink')} data-testid="top-logo"><span className="sh-logo"><Icon d={I.logo} size={20} /></span></a>
      <Breadcrumb />
      <CommandSearch />
      <SaveState />
      <NotificationsMenu />
      {inProject && <ShareButton />}
      <AccountMenu />
    </header>
  );
}

function usePageTitle(): string {
  const { t, route, snap } = useShell();
  switch (route.page) {
    case 'home': case 'approvals': return t('shell.home');
    case 'projects': case 'browse': return t('shell.projects');
    case 'catalog': case 'library': return t('shell.catalog');
    case 'create': return t('top.newPart');
    case 'capture': return t('top.measure');
    case 'settings': case 'sources': return route.page === 'sources' || route.section === 'sources' ? t('pal2.dataSources') : t('shell.settings');
    case 'help': return t('shell.help');
    case 'workspace': return snap.workspaces.find(w => w.id === route.ws)?.name ?? route.ws;
    case 'component': return snap.current?.components[route.id]?.component.name ?? route.id;
    default: return t('top.notFound');
  }
}

/** Breadcrumb (spec §3.1 item 2): Projects / {project} / {part ▾}; the last crumb in an editor switches parts. */
function Breadcrumb() {
  const { t, route, snap, navigate } = useShell();
  const switchTo = useSwitchPart();
  const title = usePageTitle();
  const crumbs: ReactNode[] = [];
  const link = (key: string, to: string, label: string, current?: boolean) => (
    <li key={key}><a className={cx('sh-crumb', current && 'is-last')} href={to} aria-current={current ? 'page' : undefined}><span>{label}</span></a></li>
  );
  const sep = (key: string) => <li key={key} className="sh-crumb__sep" aria-hidden="true">/</li>;
  if (route.page === 'workspace' || route.page === 'component') {
    const ws = snap.workspaces.find(w => w.id === route.ws);
    crumbs.push(link('projects', href(R.projects()), t('shell.projects')), sep('s1'), link('ws', href(R.ws(route.ws)), ws?.name ?? route.ws, route.page === 'workspace'));
    const lc = route.page === 'component' ? snap.current?.components[route.id] : undefined;
    if (route.page === 'component') {
      crumbs.push(sep('s2'));
      const cur = snap.current;
      const name = lc?.component.name ?? route.id;
      crumbs.push(
        <li key="part">
          <MenuButton className="sh-crumb is-last sh-crumb--switch" label={t('crumb.parts')} ariaLabel={t('crumb.switch', { part: name })} testid="crumb-part"
            groups={() => {
              const live = Object.values(cur?.components ?? {}).filter(c => !c.component.lifecycle.deleted).sort((a, b) => a.component.name.localeCompare(b.component.name));
              const pane = route.params.pane;
              return [
                ...PART_GROUPS.map(g => ({
                  label: t(`group.${g}` as StringKey),
                  items: live.filter(c => partGroup(c.component.type.id) === g).map(c => {
                    const st = partState(snap.statuses[c.component.id], snap.problems, c.component.id);
                    return { id: `part-${c.component.id}`, label: c.component.name, hint: `${PART_STATE_GLYPH[st.state]} ${stateLabel(t, st)}`, checked: c.component.id === route.id,
                      onSelect: () => { if (c.component.id !== route.id) switchTo(route.ws, c.component.id, pane ? { pane } : {}); } };
                  }),
                })),
                { items: [{ id: 'all-parts', label: t('crumb.allParts'), onSelect: () => navigate(R.ws(route.ws)) }] },
              ];
            }}>
            <span>{name}</span><Icon d={I.chevronDown} size={14} />
          </MenuButton>
        </li>);
    }
  } else {
    crumbs.push(<li key="page"><span className="sh-crumb is-last" aria-current="page"><span>{title}</span></span></li>);
  }
  return <nav className="sh-crumbs" aria-label={t('crumb.label')}><ol>{crumbs}</ol></nav>;
}

/** Save state (spec §3.1 item 4, E01-F01-S02): text in a polite live region – "Saved 19:42" · "Saving…" ·
 *  "Not saved – retrying". No toast. Naming a version stays on Ctrl S and Ctrl K. */
export function SaveState({ compact }: { compact?: boolean }) {
  const { t, snap, runtime, locale } = useShell();
  const save = useSyncExternalStore(saveStatus.subscribe, saveStatus.get, saveStatus.get);
  let text = '', glyph = '', tone = 'ok';
  if (snap.loading) { text = t('save2.loading'); glyph = '◌'; tone = 'busy'; }
  else if (snap.current) {
    const conflicts = ext(runtime).conflicts?.().length ?? 0;
    const time = save.savedAt ? new Intl.DateTimeFormat(localeTag(locale), { hour: '2-digit', minute: '2-digit' }).format(new Date(save.savedAt)) : '';
    if (conflicts) { text = t('save.conflicts', { n: conflicts }); glyph = '⚠'; tone = 'warn'; }
    else if (save.failures) { text = t('save2.retrying'); glyph = '⚠'; tone = 'warn'; }
    else if (snap.dirty) { text = t('save2.saving'); glyph = '◌'; tone = 'busy'; }
    else { text = time ? t('save2.savedAt', { time }) : t('save2.saved'); glyph = '✓'; }
  }
  return (
    <span className={cx('sh-savestate', `is-${tone}`, compact && 'is-compact')} role="status" data-testid="save-state">
      {text && <><span className="sh-savestate__glyph" aria-hidden="true">{glyph}</span><span className={compact ? 'sh-sr' : undefined}>{text}</span></>}
    </span>
  );
}

/** Share (spec §3.1 item 6): people and roles of the project, and a view link. Inviting people needs accounts. */
function ShareButton() {
  const { t, snap } = useShell();
  const [open, setOpen] = useState(false);
  useEffect(() => { shellActions.share = () => setOpen(true); return () => { shellActions.share = undefined; }; }, []);
  const ws = snap.current?.workspace;
  return (
    <>
      <button type="button" className="sh-topbtn is-outline" onClick={() => setOpen(true)} data-testid="top-share"><Icon d={I.upload} size={16} /><span>{t('share.button')}</span></button>
      <Dialog open={open && !!ws} onClose={() => setOpen(false)} title={t('share.title', { name: ws?.name ?? '' })} closeLabel={t('c.close')}
        footer={<Button variant="primary" onClick={() => setOpen(false)}>{t('c.close')}</Button>}>
        {ws && <div className="sh-share">
          <p className="ds-hint">{t('share.lead')}</p>
          <Table label={t('share.people')} rows={ws.roles} rowKey={r => r.user} columns={[
            { key: 'u', header: t('share.person'), render: r => <span className="sh-strong">{r.user}</span> },
            { key: 'r', header: t('share.role'), render: r => <span>{t(`mem.role.${r.role}` as StringKey)}</span> },
          ]} />
          <div className="ds-row">
            <Button icon={I.link} onClick={() => {
              const url = location.href.split('#')[0] + href(R.ws(ws.id));
              void navigator.clipboard?.writeText(url).then(() => notify({ kind: 'transient', text: t('share.copied') }), () => notify({ kind: 'transient', text: t('share.copyFailed') }));
            }}>{t('share.copyLink')}</Button>
          </div>
        </div>}
      </Dialog>
    </>
  );
}

/** Account (spec §3.1 item 7): settings, language, the Basic/Pro default. No sign-out until accounts exist. */
function AccountMenu() {
  const { t, prefs, prefsState, locale, navigate } = useShell();
  return (
    <MenuButton className="sh-avatar" label={t('account.label')} ariaLabel={t('account.label')} testid="top-account" alignEnd groups={() => [
      { items: [{ id: 'acc-settings', label: t('account.settings'), onSelect: () => navigate(R.settings()) }] },
      { label: t('account.language'), items: [
        { id: 'lang-en', label: 'English', checked: locale === 'en', onSelect: () => prefs.setLocale('en') },
        { id: 'lang-pl', label: 'Polski', checked: locale === 'pl', onSelect: () => prefs.setLocale('pl') },
      ] },
      { label: t('account.density'), items: [
        { id: 'mode-basic', label: t('mode.basic'), checked: prefsState.mode === 'basic', onSelect: () => prefs.setMode('basic') },
        { id: 'mode-pro', label: t('mode.pro'), checked: prefsState.mode === 'pro', onSelect: () => prefs.setMode('pro') },
      ] },
      { items: [{ id: 'acc-help', label: t('account.help'), onSelect: () => navigate(R.help()) }] },
    ]}>
      <Icon d={I.me} size={18} />
    </MenuButton>
  );
}

// ---------- phone bottom navigation (S6p replaces it with Project · Measure · 3D walkthrough · Comments) ----------
export function BottomNav() {
  const { t, route, overlays, registry, navigate } = useShell();
  const hasCapture = registry.list().some(p => !!captureOf(p));
  const active = railKey(route);
  const item = (key: string, icon: string, label: string, to: string) => (
    <a href={to} className={cx('sh-bnav__item', active === key && 'is-active')} aria-current={active === key ? 'page' : undefined}>
      <span className="sh-rail__icon"><Icon d={icon} size={22} /></span><span>{label}</span>
    </a>
  );
  return (
    <nav className="sh-bnav" aria-label={t('rail.main')}>
      {item('home', I.home, t('shell.home'), href(R.home()))}
      {item('projects', I.browse, t('shell.projects'), href(R.projects()))}
      <button type="button" className={cx('sh-bnav__item sh-bnav__capture', active === 'capture' && 'is-active')} onClick={() => (hasCapture ? navigate(R.capture()) : overlays.openNew({}))}>
        <span className="sh-bnav__plus"><Icon d={I.create} size={24} /></span><span>{t('top.measure')}</span>
      </button>
      {item('catalog', I.library, t('shell.catalog'), href(R.catalog()))}
      {item('settings', I.settings, t('shell.settings'), href(R.settings()))}
    </nav>
  );
}

