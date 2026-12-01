// Shell chrome: Fabric-style left rail with workspaces flyout, 48 px top bar (breadcrumb, Ctrl K, problems,
// undo/redo, save-state pill) and the phone bottom navigation (ux.md §3).
import { useEffect, useRef, useState } from 'react';
import { Button, I, Icon, IconButton, Menu, Pill, Tooltip, cx, type MenuItem } from '../ds';
import { explorer } from './explorerHost';
import { useShell } from './context';
import { WsChip, folderPath } from './common';
import { R, href, type Route } from './router';
import { ext } from './rt';
import { captureOf } from '../sdk/capture';

function railActive(route: Route): string {
  switch (route.page) {
    case 'home': return 'home';
    case 'create': return 'create';
    case 'browse': return 'browse';
    case 'library': return 'library';
    case 'approvals': return 'approvals';
    case 'capture': return 'capture';
    case 'settings': return 'settings';
    case 'sources': return 'sources';
    case 'help': return 'help';
    case 'workspace': case 'component': return 'ws:' + route.ws;
    default: return '';
  }
}

export function Rail({ assistant, onAssistant }: { assistant: boolean; onAssistant(): void }) {
  const { t, route, snap, prefsState, overlays } = useShell();
  const [fly, setFly] = useState(false);
  const active = railActive(route);
  const approvals = Object.values(snap.statuses).filter(s => s.freshness === 'to_verify').length;
  const open = prefsState.openWs.map(id => snap.workspaces.find(w => w.id === id)).filter(Boolean).slice(0, 3);
  const item = (key: string, icon: string, label: string, to: string, badge?: number) => (
    <a key={key} href={to} className={cx('sh-rail__item', active === key && 'is-active')} aria-current={active === key ? 'page' : undefined}>
      <span className="sh-rail__icon"><Icon d={icon} size={20} />{badge ? <span className="ds-badge">{badge}</span> : null}</span>
      <span className="sh-rail__label">{label}</span>
    </a>
  );
  return (
    <nav className="sh-rail" aria-label={t('nav.main')}>
      {item('home', I.home, t('nav.homeShort'), href(R.home()))}
      {item('create', I.create, t('nav.create'), href(R.create()))}
      {item('browse', I.browse, t('nav.browse'), href(R.browse()))}
      <div className="sh-rail__fly">
        <button type="button" className={cx('sh-rail__item', (fly || active.startsWith('ws:')) && 'is-open')} aria-haspopup="dialog" aria-expanded={fly} onClick={() => setFly(f => !f)}>
          <span className="sh-rail__icon"><Icon d={I.workspaces} size={20} /></span><span className="sh-rail__label">{t('nav.workspacesShort')}</span>
        </button>
        {fly && <WorkspacesFlyout onClose={() => setFly(false)} onNew={() => { setFly(false); overlays.setNewWorkspace(true); }} />}
      </div>
      {item('library', I.library, t('nav.library'), href({ page: 'library' }))}
      {item('approvals', I.approvals, t('nav.approvalsShort'), href({ page: 'approvals' }), approvals)}
      {open.length > 0 && <div className="sh-rail__sep" role="separator" />}
      {open.map((w, i) => (
        <Tooltip key={w!.id} text={w!.name} side="right">
          <a href={href(R.ws(w!.id))} className={cx('sh-rail__item sh-rail__ws', active === 'ws:' + w!.id && 'is-active')} aria-current={active === 'ws:' + w!.id ? 'page' : undefined} aria-label={`${i + 1}. ${w!.name}`}>
            <WsChip name={w!.name} index={snap.workspaces.findIndex(x => x.id === w!.id)} number={i + 1} />
          </a>
        </Tooltip>
      ))}
      <div className="sh-rail__sep" role="separator" />
      <button type="button" className={cx('sh-rail__item', assistant && 'is-active')} aria-pressed={assistant} onClick={onAssistant}>
        <span className="sh-rail__icon"><Icon d={I.assistant} size={20} /></span><span className="sh-rail__label">{t('nav.assistant')}</span>
      </button>
      <span className="ds-grow" />
      {item('sources', I.plug, t('nav.sources'), href({ page: 'sources' }))}
      {item('settings', I.settings, t('nav.settings'), href({ page: 'settings' }))}
      {item('help', I.help, t('nav.help'), href({ page: 'help' }))}
    </nav>
  );
}

function WorkspacesFlyout({ onClose, onNew }: { onClose(): void; onNew(): void }) {
  const { t, snap, prefsState, prefs, navigate } = useShell();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('a,button')?.focus();
    const close = (e: MouseEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('mousedown', close); addEventListener('keydown', key);
    return () => { removeEventListener('mousedown', close); removeEventListener('keydown', key); };
  }, [onClose]);
  const row = (id: string) => {
    const w = snap.workspaces.find(x => x.id === id); if (!w) return null;
    const pinned = prefsState.pinnedWs.includes(id);
    return (
      <div key={id} className="sh-fly__row">
        <a href={href(R.ws(id))} onClick={onClose} className={cx(snap.current?.workspace.id === id && 'is-current')}>
          <WsChip name={w.name} index={snap.workspaces.indexOf(w)} />
          <span className="ds-grow"><span className="sh-fly__name">{w.name}</span><span className="sh-fly__meta">{t(`ws.kind.${w.kind}` as 'ws.kind.house')} · {t('ws.components', { n: w.components })}{w.attention ? ` · ⚠ ${w.attention}` : ''}</span></span>
        </a>
        <IconButton size="sm" icon={I.pin} label={pinned ? t('ws.unpin') : t('ws.pin')} active={pinned} onClick={() => prefs.togglePin(id)} />
      </div>
    );
  };
  const pinned = prefsState.pinnedWs.filter(id => snap.workspaces.some(w => w.id === id));
  const open = prefsState.openWs.filter(id => !pinned.includes(id) && snap.workspaces.some(w => w.id === id));
  const rest = snap.workspaces.map(w => w.id).filter(id => !pinned.includes(id) && !open.includes(id));
  return (
    <div ref={ref} className="sh-fly" role="dialog" aria-label={t('nav.workspaces')}>
      {pinned.length > 0 && <><p className="ds-caps">{t('ws.pinned')}</p>{pinned.map(row)}</>}
      {open.length > 0 && <><p className="ds-caps">{t('ws.open')}</p>{open.map(row)}</>}
      {rest.length > 0 && <><p className="ds-caps">{t('ws.all')}</p>{rest.map(row)}</>}
      <div className="sh-fly__foot">
        <Button variant="primary" icon={I.create} onClick={onNew}>{t('ws.new')}</Button>
        <Button variant="ghost" onClick={() => { onClose(); navigate(R.home()); }}>{t('home.seeAll')}</Button>
      </div>
    </div>
  );
}

// ---------- top bar ----------
export function TopBar({ onSwitcher }: { onSwitcher?(): void }) {
  const { t, snap, runtime, overlays, isPhone, route, navigate, locale } = useShell();
  const problems = snap.problems.filter(p => p.severity !== 'info').length;
  const title = usePageTitle();
  if (isPhone) {
    return (
      <header className="sh-top sh-top--phone">
        {route.page === 'component' || route.page === 'workspace' ? (
          <IconButton icon={I.chevronLeft} label={t('nav.back')} onClick={() => (history.length > 1 ? history.back() : navigate(R.home()))} />
        ) : <a className="sh-brand" href={href(R.home())} aria-label={t('app.name')}><Icon d={I.logo} size={22} /></a>}
        <h1 className="sh-top__title">{title}</h1>
        {onSwitcher && <IconButton icon={I.layout} label={t('tabs.switcher')} onClick={onSwitcher} />}
        <IconButton icon={I.search} label={t('top.searchShort')} onClick={() => overlays.setPalette(true)} />
        <SaveState compact />
        <Menu label={t('c.more')} items={[
          { id: 'undo', label: t('cmd.undo'), icon: I.undo, disabled: !snap.undo.length, onSelect: () => runtime.undo() },
          { id: 'redo', label: t('cmd.redo'), icon: I.redo, disabled: !snap.redo.length, onSelect: () => runtime.redo() },
          { id: 'problems', label: `${t('top.problems')} (${snap.problems.length})`, icon: I.problems, onSelect: () => overlays.setProblems(true) },
        ]} />
      </header>
    );
  }
  return (
    <header className="sh-top">
      <a className="sh-brand" href={href(R.home())}><Icon d={I.logo} size={22} /><span>my-house</span></a>
      <Breadcrumb />
      <span className="ds-grow" />
      <button type="button" className="sh-search" onClick={() => overlays.setPalette(true)} aria-keyshortcuts="Control+K">
        <Icon d={I.search} size={16} /><span className="ds-grow">{t('top.search')}</span><kbd className="ds-kbd">Ctrl K</kbd>
      </button>
      <span className="ds-grow" />
      <IconButton icon={I.browse} label={locale === 'pl' ? 'Eksplorator obiektów (Ctrl Shift E)' : 'Object explorer (Ctrl Shift E)'} onClick={() => explorer.toggle()} aria-keyshortcuts="Control+Shift+E" />
      <IconButton icon={I.problems} label={`${t('top.problems')} (${snap.problems.length})`} badge={problems || undefined} active={overlays.problems} onClick={() => overlays.setProblems(!overlays.problems)} />
      <IconButton icon={I.undo} label={t('top.undo')} disabled={!snap.undo.length} onClick={() => runtime.undo()} />
      <IconButton icon={I.redo} label={t('top.redo')} disabled={!snap.redo.length} onClick={() => runtime.redo()} />
      <SaveState />
    </header>
  );
}

function usePageTitle(): string {
  const { t, route, snap } = useShell();
  switch (route.page) {
    case 'home': return t('nav.home');
    case 'create': return t('nav.create');
    case 'browse': return t('nav.browse');
    case 'library': return t('nav.library');
    case 'approvals': return t('nav.approvals');
    case 'settings': return t('nav.settings');
    case 'sources': return t('nav.sources');
    case 'help': return t('nav.help');
    case 'workspace': return snap.workspaces.find(w => w.id === route.ws)?.name ?? route.ws;
    case 'component': return snap.current?.components[route.id]?.component.name ?? route.id;
    default: return 'my-house';
  }
}

function Breadcrumb() {
  const { t, route, snap, navigate } = useShell();
  const title = usePageTitle();
  if (route.page !== 'workspace' && route.page !== 'component') {
    return <nav className="sh-crumbs" aria-label={t('top.breadcrumb')}><span className="sh-crumb is-last" aria-current="page">{title}</span></nav>;
  }
  const ws = snap.workspaces.find(w => w.id === route.ws);
  const wsItems: MenuItem[] = snap.workspaces.map(w => ({ id: w.id, label: w.name, icon: I.workspaces, onSelect: () => navigate(R.ws(w.id)) }));
  const comp = route.page === 'component' ? snap.current?.components[route.id]?.component : undefined;
  const folders = snap.current?.workspace.folders ?? [];
  const siblings = comp ? Object.values(snap.current?.components ?? {}).filter(c => !c.component.lifecycle.deleted && c.component.folder === comp.folder) : [];
  const seg = (label: string, items: MenuItem[], last?: boolean) => (
    <Menu label={label} align="start" items={items} trigger={({ toggle, ref, open }) => (
      <button ref={ref} type="button" className={cx('sh-crumb', last && 'is-last')} aria-haspopup="menu" aria-expanded={open} aria-current={last ? 'page' : undefined} onClick={toggle}>
        <span>{label}</span><Icon d={I.chevronDown} size={14} />
      </button>
    )} />
  );
  return (
    <nav className="sh-crumbs" aria-label={t('top.breadcrumb')}>
      {seg(ws?.name ?? route.ws, wsItems, route.page === 'workspace')}
      {comp?.folder && <><span className="sh-crumb__sep" aria-hidden="true">›</span>
        <a className="sh-crumb sh-crumb--mid" href={href(R.ws(route.ws, { folder: comp.folder }))}>{folderPath(folders, comp.folder) || comp.folder}</a></>}
      {comp && <><span className="sh-crumb__sep" aria-hidden="true">›</span>
        {seg(comp.name, siblings.map(s => ({ id: s.component.id, label: s.component.name, onSelect: () => navigate(R.component(route.ws, s.component.id)) })), true)}</>}
    </nav>
  );
}

/** Save pill (E07-F03-S04): no Save button – autosave is continuous; clicking names a version (Ctrl S). */
export function SaveState({ compact }: { compact?: boolean }) {
  const { t, snap, overlays, runtime } = useShell();
  if (snap.loading) return <Pill tone="accent" glyph="◌">{t('save.loading')}</Pill>;
  if (!snap.current) return null;
  const conflicts = ext(runtime).conflicts?.().length ?? 0;
  const tone = snap.error || conflicts ? 'warning' : snap.dirty ? 'accent' : 'success';
  const glyph = snap.error || conflicts ? '⚠' : snap.dirty ? '●' : '✓';
  const label = conflicts ? t('save.conflicts', { n: conflicts }) : snap.dirty ? t('save.pending') : t('save.saved');
  return (
    <button type="button" className={cx('sh-savepill', `is-${tone}`)} onClick={() => overlays.setSave(true)} aria-keyshortcuts="Control+S"
      title={`${label} – ${t('ver.title')} (Ctrl S)`} aria-label={`${label}. ${t('ver.title')} (Ctrl S)`}>
      <span aria-hidden="true">{glyph}</span>{!compact && <span>{label}</span>}
    </button>
  );
}

// ---------- phone bottom navigation ----------
export function BottomNav() {
  const { t, route, overlays, snap, registry, navigate } = useShell();
  const hasCapture = registry.list().some(p => !!captureOf(p));
  const active = railActive(route);
  const approvals = Object.values(snap.statuses).filter(s => s.freshness === 'to_verify').length;
  const item = (key: string, icon: string, label: string, to: string, badge?: number) => (
    <a href={to} className={cx('sh-bnav__item', active === key && 'is-active')} aria-current={active === key ? 'page' : undefined}>
      <span className="sh-rail__icon"><Icon d={icon} size={22} />{badge ? <span className="ds-badge">{badge}</span> : null}</span><span>{label}</span>
    </a>
  );
  return (
    <nav className="sh-bnav" aria-label={t('nav.main')}>
      {item('home', I.home, t('nav.homeShort'), href(R.home()))}
      {item('browse', I.browse, t('nav.browse'), href(R.browse()))}
      <button type="button" className={cx('sh-bnav__item sh-bnav__capture', active === 'capture' && 'is-active')} onClick={() => (hasCapture ? navigate(R.capture()) : overlays.openNew({}))}>
        <span className="sh-bnav__plus"><Icon d={I.create} size={24} /></span><span>{t('nav.capture')}</span>
      </button>
      {item('approvals', I.approvals, t('nav.approvalsShort'), href({ page: 'approvals' }), approvals)}
      {item('settings', I.me, t('nav.me'), href({ page: 'settings' }))}
    </nav>
  );
}
