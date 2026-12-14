// v2 shell chrome (ux-v2 spec §3.1–3.2, plan S1b): the 48 px top bar (logo, breadcrumb with the part switcher,
// search / command field, save state, Notifications, Share, account) and the 72 px left rail (Home, Projects,
// Catalog · open project and its open parts · Help, Settings). One navigation system: no workspaces flyout, no tab
// strip. The phone has its own shell (shell/phone, S6p).
import { StageSlicer } from './stages/StageSlicer';
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
const ShareDialog = lazy(() => import('./share/ShareDialog'));   // feature 9: share a copy by link (lazy)
import { createPortal } from 'react-dom';
import { Button, Dialog, I, Icon, Table, cx, menuKey } from '../sdk/ui/kit';
import { useShell } from './context';
import { TypeIcon, useVerbs } from './common';
import { R, href, type Route } from './router';
import { ext } from './rt';
import { CommandSearch, shellActions } from './overlays';
import { NotificationsMenu } from './notify/NotificationsMenu';
import { notify, saveStatus } from './notify/notify';
import { editMode, hasUnsaved } from './editMode';
import { PART_GROUPS, partGroup, partState, PART_STATE_GLYPH, type PartStateInfo } from './parts';
import { useOpenParts, useSwitchPart } from './TabBar';
import type { Component } from '../core/model';
import { layerOf } from '../sdk/layers';
import { localeTag } from './format';
import type { StringKey } from './i18n';

/** Which rail item a route belongs to (aria-current). Extend when adding a page (router.ts header). */
export function railKey(route: Route): string {
  switch (route.page) {
    case 'home': case 'create': return 'home';
    case 'projects': return 'projects';
    case 'catalog': return 'catalog';
    case 'capture': return 'capture';
    case 'settings': return 'settings';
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

// ---------- left rail ----------
const RAIL_KEY = 'myhouse.railOpen';
const railSubs = new Set<() => void>();
type RailPref = boolean | null;
const readRail = (): RailPref => { try { const v = localStorage.getItem(RAIL_KEY); return v === '1' ? true : v === '0' ? false : null; } catch { return null; } };
let railPref = readRail();
const setRailPref = (v: boolean) => { railPref = v; try { localStorage.setItem(RAIL_KEY, v ? '1' : '0'); } catch { /* private mode */ } railSubs.forEach(f => f()); };
/** Sidebar expanded (labelled) or collapsed to icons. Until the user picks, pages show it expanded and editors
 *  collapsed (the canvas needs the room); once picked, the choice holds everywhere, kept on this device. */
export function useRailOpen(editor: boolean): [boolean, (v: boolean) => void] {
  const v = useSyncExternalStore(f => { railSubs.add(f); return () => railSubs.delete(f); }, () => railPref, () => null);
  // no choice yet: expanded on pages of a wide window (below 1024 px the compact rail as before), collapsed in editors
  const wide = typeof matchMedia === 'function' ? matchMedia('(min-width: 1024px)').matches : true;
  return [v === null ? !editor && wide : v, setRailPref];
}
/** The sidebar's one rule (usability round 1, 2026-12-11): it shows WHAT you work on – Home, Workspaces and, beneath
 *  Workspaces, the open workspace with ALL its items by name, in a stable order. It never adds, drops or reorders items
 *  by itself (the old "5 recently opened parts" list did, and first-time testers lost track). What you DO with an item
 *  lives in the editor's toolbar; properties of the selection live in the right panel. On pages the sidebar is wide and
 *  labelled; while an editor is open it is a 48 px icon strip (the canvas needs the room, host-canvas gate) whose
 *  first button opens the same labelled sidebar over the canvas. */
export function railItems(cur: { components: Record<string, { component: Component }> } | null | undefined): Component[] {
  if (!cur) return [];
  const order = (typeId: string) => PART_GROUPS.indexOf(partGroup(typeId));
  const sorted = Object.values(cur.components).map(c => c.component).filter(c => !c.lifecycle.deleted)
    .sort((a, b) => order(a.type.id) - order(b.type.id) || a.name.localeCompare(b.name));
  // members of a set (a bathroom set's tiles, furniture, lighting, plumbing) follow their set
  const own = railMembers(cur);
  const memberIds = new Set([...own.values()].flat());
  const out: Component[] = [];
  for (const c of sorted) {
    if (memberIds.has(c.id)) continue;
    out.push(c);
    for (const m of own.get(c.id) ?? []) { const mc = sorted.find(x => x.id === m); if (mc && !out.includes(mc)) out.push(mc); }
  }
  return out.concat(sorted.filter(c => !out.includes(c)));
}

/** Owner feedback 2026-12-12 ("several items show the same drawing"): an item whose data lists `members` (the
 *  bathroom set: tiles, furniture, lighting, plumbing – each its own item) is a SET. The sidebar shows its members
 *  folded beneath it, so the workspace reads as one bathroom set, not five near-identical plans. Generic: any part
 *  file with a `members` map of item ids. Returns set id → member ids (existing, not deleted, not the set itself). */
export function railMembers(cur: { components: Record<string, { component: Component; parts?: Record<string, unknown> }> }): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { component: c, parts } of Object.values(cur.components)) {
    if (c.lifecycle.deleted || !parts) continue;
    for (const p of Object.values(parts)) {
      const m = (p as { members?: unknown } | null)?.members;
      if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
      const ids = Object.values(m as Record<string, unknown>).filter((x): x is string => typeof x === 'string' && x !== c.id && !!cur.components[x] && !cur.components[x].component.lifecycle.deleted);
      if (ids.length) out.set(c.id, [...new Set([...(out.get(c.id) ?? []), ...ids])]);
    }
  }
  // one room = one item: a layer (sdk/layers.ts) folds under the room item it belongs to
  for (const { component: c } of Object.values(cur.components)) {
    const owner = layerOf(c.settings);
    if (c.lifecycle.deleted || !owner || owner === c.id || !cur.components[owner] || cur.components[owner].component.lifecycle.deleted) continue;
    out.set(owner, [...new Set([...(out.get(owner) ?? []), c.id])]);
  }
  // a member listed by two sets (two fit-outs sharing a room sheet) belongs to the first set only
  const taken = new Set<string>();
  for (const id of [...out.keys()].sort()) {
    const ms = out.get(id)!.filter(m => !taken.has(m) && !out.has(m));
    ms.forEach(m => taken.add(m));
    if (ms.length) out.set(id, ms); else out.delete(id);
  }
  return out;
}

/** SHL-NAV-004 (#698): in the compact (icon-only) rail every entry shows its label beside it on hover and on keyboard
 *  focus, within 150 ms – the native `title` tooltip took about a second and never showed on focus. The label stays the
 *  entry's accessible name (aria-label or the visually hidden text), so the tip itself is aria-hidden. Rendered fixed
 *  in a portal: the rail scrolls and would clip it. Nothing shows while the rail is expanded (the labels are visible). */
export const RAIL_TIP_MS = 150;
function useRailTip(nav: React.RefObject<HTMLElement>) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const hide = () => { clearTimeout(timer.current); setTip(null); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (e: React.SyntheticEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
    const rail = nav.current;
    if (!el || !rail || rail.classList.contains('is-peek') || rail.offsetWidth > 96) { hide(); return; }   // expanded: labels are on screen
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = el.getBoundingClientRect();
      setTip({ text: el.dataset.tip ?? '', x: rail.getBoundingClientRect().right + 6, y: r.top + r.height / 2 });
    }, RAIL_TIP_MS);
  };
  const handlers = { onMouseOver: show, onFocus: show, onMouseLeave: hide, onBlur: hide, onScroll: hide, onClick: hide };
  const el = tip ? createPortal(<div className="sh-railtip" aria-hidden="true" data-testid="rail-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>, document.body) : null;
  return [handlers, el] as const;
}

export function Rail() {
  const { t, route, snap, navigate } = useShell();
  const verbs = useVerbs();
  const active = railKey(route);
  const cur = snap.current;
  const items = railItems(cur);
  const members = cur ? railMembers(cur) : new Map<string, string[]>();
  // a set's members are folded; they unfold while one of them is open, and the fold button toggles them
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const openId = route.page === 'component' ? route.id : '';
  const openSets = new Set([...members.entries()].filter(([id, ms]) => folded[id] === false || (folded[id] === undefined && (ms.includes(openId))) ).map(([id]) => id));
  const ownerOf = (id: string) => [...members.entries()].find(([, ms]) => ms.includes(id))?.[0];
  // the rows on screen (folded members left out): Alt 1…5 and their hints count these
  const visible = items.filter(c => { const o = ownerOf(c.id); return !o || openSets.has(o); });
  const { switchTo, promptEl } = useOpenParts();
  const [ctx, setCtx] = useState<{ id: string; name: string; x: number; y: number; el: HTMLElement } | null>(null);
  const [peek, setPeek] = useRailOpen(route.page === 'component');
  const navRef = useRef<HTMLElement>(null);
  const [tipHandlers, tipEl] = useRailTip(navRef);
  const go = (id: string) => { if (cur) switchTo(cur.workspace.id, id, route.page === 'component' && route.params.pane ? { pane: route.params.pane } : {}); };

  // owner feedback 2026-12-12: the expanded sidebar STAYS expanded (it is docked beside the canvas, not over it) until
  // the collapse button is pressed – clicking an item, the canvas or navigating keeps it open. Kept on this device.
  // Alt 1…5 opens the first five items of the open workspace
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^[1-5]$/.test(e.key)) {
        const it = visible[Number(e.key) - 1];
        if (it) { e.preventDefault(); go(it.id); }
      }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });

  const item = (key: string, icon: ReactNode, label: string, to: string, testid: string, extra?: { sub?: boolean; member?: boolean; keys?: string; onClick?: (e: React.MouseEvent) => void; onContextMenu?: (e: React.MouseEvent<HTMLAnchorElement>) => void; badge?: ReactNode; sr?: string }) => (
    <a key={key} href={to} className={cx('sh-rail__item', extra?.sub && 'sh-rail__sub', extra?.member && 'sh-rail__member', active === key && 'is-active')} aria-current={active === key ? 'page' : undefined} data-testid={testid} data-tip={extra?.keys ? `${label}${extra.sr ?? ''} · ${extra.keys.replace('+', ' ')}` : `${label}${extra?.sr ?? ''}`} aria-keyshortcuts={extra?.keys}
      onClick={extra?.onClick} onContextMenu={extra?.onContextMenu}>
      <span className="sh-rail__icon">{icon}{extra?.badge}</span>
      <span className="sh-rail__label">{label}</span>
      {extra?.sr && <span className="sh-sr">{extra.sr}</span>}
    </a>
  );
  const plain = (e: React.MouseEvent) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  /** SHL-NAV-003 (#697): right-click on an item – Open (and beside the open one), then the same Rename, Duplicate and
   *  Delete as the item's ⋯ menu everywhere (shell/common.tsx, with Undo), and Details. */
  const railMenu = (id: string): PopGroup[] => {
    const lc = cur?.components[id];
    if (!cur || !lc) return [];
    const ws = cur.workspace.id;
    const verb = (vid: string): PopItem[] => verbs.items(lc).filter(v => v.id === vid).map(v => ({ id: `part-${vid}`, label: v.label, icon: v.icon && <Icon d={v.icon} size={14} />,
      onSelect: () => { v.onSelect?.(); if (vid === 'delete' && route.page === 'component' && route.id === id) navigate(R.ws(ws)); } }));
    return [
      { items: [
        { id: 'part-open', label: t('rail.openPart'), onSelect: () => go(id) },
        ...(route.page === 'component' && route.ws === ws && route.id !== id
          ? [{ id: 'part-beside', label: t('rail.openBeside'), onSelect: () => { if (route.page === 'component') navigate(R.component(route.ws, route.id, { ...route.params, split: id })); } }] : []),
      ] },
      { items: [...verb('rename'), ...verb('duplicate')] },
      { items: [
        { id: 'part-details', label: t('rail.details'), icon: <Icon d={I.info} size={14} />, onSelect: () => navigate(R.component(ws, id, { details: 'overview' })) },
        ...verb('delete'),
      ] },
    ];
  };
  return (
    <nav ref={navRef} className={cx('sh-rail', peek && 'is-peek')} aria-label={t('rail.main')} data-f6-region="rail" {...tipHandlers}>
      {/* an icon only (Fabric / Office style «), the words stay as the accessible name and tooltip */}
      <button type="button" className="sh-rail__item sh-rail__expand" data-testid="rail-expand" aria-expanded={peek}
        aria-label={peek ? t('rail.hideNames') : t('rail.showNames')} data-tip={peek ? t('rail.hideNames') : t('rail.showNames')} onClick={() => setPeek(!peek)}>
        <span className="sh-rail__icon"><Icon d={peek ? I.chevronLeft : I.list} size={20} /></span>
      </button>
      {item('home', <Icon d={I.home} size={20} />, t('shell.home'), href(R.home()), 'rail-home')}
      {item('projects', <Icon d={I.browse} size={20} />, t('shell.projects'), href(R.projects()), 'rail-projects')}
      {cur && (
        <div role="group" aria-label={t('rail.openProject', { name: cur.workspace.name })} className="sh-rail__group" data-testid="rail-project-group">
          {item('project', <Icon d={I.workspaces} size={20} />, cur.workspace.name, href(R.ws(cur.workspace.id)), 'rail-project', { sr: `, ${t('rail.project')}` })}
          {items.map(c => {
            const key = 'part:' + c.id;
            const setOf = ownerOf(c.id);
            if (setOf && !openSets.has(setOf)) return null;
            const ms = members.get(c.id);
            const st = partState(snap.statuses[c.id], snap.problems, c.id);
            const n = visible.indexOf(c) + 1;
            // a layer under its room item reads "Tiles", not "Bathroom · Tiles"
            const owner = setOf ? cur.components[setOf]?.component.name : undefined;
            const label = owner && c.name.startsWith(`${owner} · `) ? c.name.slice(owner.length + 3) : c.name;
            const link = item(key, <TypeIcon typeId={c.type.id} size={20} />, label, href(R.component(cur.workspace.id, c.id)), `rail-part-${c.id}`, {
              keys: n <= 5 ? `Alt+${n}` : undefined,
              sub: true,
              member: !!setOf,
              badge: st.state === 'to-fix' ? <span className="ds-badge" aria-hidden="true">{st.n}</span> : undefined,
              sr: st.state === 'to-fix' ? `, ${stateLabel(t, st)}` : undefined,
              onClick: e => { if (plain(e)) { e.preventDefault(); go(c.id); } },
              onContextMenu: e => {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setCtx({ id: c.id, name: c.name, x: e.clientX || r.right, y: e.clientY || r.top, el: e.currentTarget });
              },
            });
            if (!ms) return link;
            const open = openSets.has(c.id);
            return (
              <div key={key} className="sh-rail__set">
                {link}
                <button type="button" className="sh-rail__fold" data-testid={`rail-fold-${c.id}`} aria-expanded={open}
                  aria-label={t(open ? 'rail.hideParts' : 'rail.showParts', { name: c.name, n: ms.length })} data-tip={t(open ? 'rail.hideParts' : 'rail.showParts', { name: c.name, n: ms.length })}
                  onClick={() => setFolded(f => ({ ...f, [c.id]: open }))}>
                  <Icon d={open ? 'm6 9 6 6 6-6' : 'm9 6 6 6-6 6'} size={14} />
                </button>
              </div>
            );
          })}
          {item('new-item', <Icon d={I.create} size={20} />, t('rail.newItem'), href(R.create(cur.workspace.id)), 'rail-new-item', { sub: true })}
        </div>
      )}
      {item('catalog', <Icon d={I.library} size={20} />, t('shell.catalog'), href(R.catalog()), 'rail-catalog')}
      <span className="ds-grow" />
      {item('help', <Icon d={I.help} size={20} />, t('shell.help'), href(R.help()), 'rail-help')}
      {item('settings', <Icon d={I.settings} size={20} />, t('shell.settings'), href(R.settings()), 'rail-settings')}
      {ctx && cur && <PopupMenu label={t('rail.partMenu', { name: ctx.name })} at={{ x: ctx.x, y: ctx.y }} testid="rail-ctx"
        onClose={back => { const el = ctx.el; setCtx(null); if (back) el.focus(); }}
        groups={railMenu(ctx.id)} />}
      {promptEl}
      {tipEl}
    </nav>
  );
}

// ---------- top bar ----------
export function TopBar() {
  const { t, snap, route } = useShell();
  const inProject = !!snap.current && (route.page === 'workspace' || route.page === 'component');
  return (
    <header className="sh-top" data-f6-region="top-bar">
      <a className="sh-brand" href={href(R.home())} aria-label={t('top.homeLink')} data-testid="top-logo"><span className="sh-logo"><Icon d={I.logo} size={20} /></span></a>
      <Breadcrumb />
      <CommandSearch />
      <SaveState />
      <NotificationsMenu />
      {inProject && <StageSlicer ws={snap.current?.workspace.id ?? null} />}
      {inProject && <ShareButton />}
      <AccountMenu />
    </header>
  );
}

function usePageTitle(): string {
  const { t, route, snap } = useShell();
  switch (route.page) {
    case 'home': return t('shell.home');
    case 'projects': return t('shell.projects');
    case 'catalog': return t('shell.catalog');
    case 'create': return t('top.newPart');
    case 'capture': return t('top.measure');
    case 'settings': return route.section === 'sources' ? t('pal2.dataSources') : t('shell.settings');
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
  const editing = !!useSyncExternalStore(editMode.subscribe, editMode.get, editMode.get) && hasUnsaved(runtime);
  let text = '', glyph = '', tone = 'ok';
  if (snap.loading) { text = t('save2.loading'); glyph = '◌'; tone = 'busy'; }
  else if (snap.current) {
    const conflicts = ext(runtime).conflicts?.().length ?? 0;
    const time = save.savedAt ? new Intl.DateTimeFormat(localeTag(locale), { hour: '2-digit', minute: '2-digit' }).format(new Date(save.savedAt)) : '';
    if (conflicts) { text = t('save.conflicts', { n: conflicts }); glyph = '⚠'; tone = 'warn'; }
    else if (save.failures) { text = t('save2.retrying'); glyph = '⚠'; tone = 'warn'; }
    else if (editing) { text = t('save2.unsaved'); glyph = '●'; tone = 'warn'; }   // Edit mode: saved on Save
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
  const [copyLink, setCopyLink] = useState(false);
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
            <Button icon={I.link} variant="primary" data-testid="share-copy-link" onClick={() => { setOpen(false); setCopyLink(true); }}>{t('slink.btn')}</Button>
          </div>
        </div>}
      </Dialog>
      {copyLink && ws && <Suspense fallback={null}><ShareDialog ws={ws.id} onClose={() => setCopyLink(false)} /></Suspense>}
    </>
  );
}

/** Account (spec §3.1 item 7): settings, language, the Basic/Pro default. No sign-out until accounts exist. */
function AccountMenu() {
  const { t, prefs, prefsState, navigate } = useShell();
  return (
    <MenuButton className="sh-avatar" label={t('account.label')} ariaLabel={t('account.label')} testid="top-account" alignEnd groups={() => [
      { items: [{ id: 'acc-settings', label: t('account.settings'), onSelect: () => navigate(R.settings()) }] },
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
