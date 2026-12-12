// Shell context: runtime snapshot, registry, routing, locale, preferences and global overlays.
// The shell's ONLY data API is ProjectRuntime (core/runtime.ts); plugins are reached only through the TypeRegistry.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ComponentId, LoadedComponent, WorkspaceId } from '../core/model';
import type { ProjectRuntime, RuntimeSnapshot } from '../core/runtime';
import type { ComponentTypeManifest, Localized, TypeRegistry } from '../sdk/plugin';
import { makeT, type Locale, type T } from './i18n';
import { createPrefs, type Prefs, type PrefsStore } from './format';
import { formatRoute, parseRoute, type Route } from './router';
import { editMode } from './editMode';

export interface NewComponentPreset {
  ws?: WorkspaceId; type?: string; folder?: string;
  /** Pre-wired source (canvas quick-add / port drag): the new component's compatible input gets this source. */
  source?: { component: string; port: string; contract: string };
  /** Pre-wired consumer (editor "Create source…"): the new component's output feeds this input. */
  consumer?: { component: ComponentId; port: string; contract: string };
  onCreated?(id: ComponentId): void;
  open?: boolean;
}

export interface ShellCtx {
  runtime: ProjectRuntime; registry: TypeRegistry; snap: RuntimeSnapshot;
  locale: Locale; t: T; L(l: Localized | undefined, fallback?: string): string;
  prefs: PrefsStore; prefsState: Prefs;
  route: Route; navigate(r: Route | string, opts?: { replace?: boolean }): void;
  manifest(typeId: string): ComponentTypeManifest | undefined;
  typeName(typeId: string): string;
  isPhone: boolean;
  overlays: {
    palette: boolean; setPalette(v: boolean): void;
    problems: boolean; setProblems(v: boolean): void;
    /** Component the problems panel is filtered to when opened from a status chip (null = all). */
    problemsFor?: string | null; openProblemsFor?(component: string): void;
    newComponent: NewComponentPreset | null; openNew(p?: NewComponentPreset): void; closeNew(): void;
    save: boolean; setSave(v: boolean): void;
    newWorkspace: boolean; setNewWorkspace(v: boolean): void;
  };
  /** Workspace the shell considers active (route, else open, else last). */
  activeWs: WorkspaceId | undefined;
  liveComponents(): LoadedComponent[];
}

const Ctx = createContext<ShellCtx | null>(null);
export function useShell(): ShellCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useShell outside ShellProvider');
  return c;
}

function readHash() { return typeof location !== 'undefined' ? location.hash : '#/home'; }

export function ShellProvider({ runtime, registry, children, isPhone, prefs: prefsIn }: { runtime: ProjectRuntime; registry: TypeRegistry; children: ReactNode; isPhone: boolean; prefs?: PrefsStore }) {
  const snap = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
  const prefs = useMemo(() => prefsIn ?? createPrefs(), [prefsIn]);
  const prefsState = useSyncExternalStore(prefs.subscribe, prefs.get, prefs.get);
  const [hash, setHash] = useState(readHash);
  const hashRef = useRef(hash); hashRef.current = hash;
  // an item in Edit mode with unsaved changes may hold the user (Save / Don't save / Cancel, ./editMode): the address
  // goes back to the item until it lets go
  const blocked = (h: string) => h !== hashRef.current && !!editMode.leaveGuard && !editMode.leaveGuard(h);
  useEffect(() => {
    const on = () => { const h = readHash(); if (blocked(h)) { history.replaceState(null, '', hashRef.current); return; } setHash(h); };
    addEventListener('hashchange', on); return () => removeEventListener('hashchange', on);
  }, []);
  const parsed = useMemo(() => parseRoute(hash, { lastWorkspace: prefsState.lastWs ?? snap.current?.workspace.id }), [hash, prefsState.lastWs, snap.current?.workspace.id]);
  useEffect(() => {
    if (parsed.redirect && parsed.redirect !== hash) { history.replaceState(null, '', parsed.redirect); setHash(parsed.redirect); }
  }, [parsed.redirect, hash]);
  const route = parsed.route;
  const navigate = useCallback((r: Route | string, opts?: { replace?: boolean }) => {
    const h = typeof r === 'string' ? r : formatRoute(r);
    if (opts?.replace) { if (blocked(h)) return; history.replaceState(null, '', h); setHash(h); }
    else if (h !== location.hash) { if (blocked(h)) return; location.hash = h; }   // asked before the address changes
  }, []);

  const locale = prefsState.locale;
  const t = useMemo(() => makeT(locale), [locale]);
  const L = useCallback((l: Localized | undefined, fb = '') => (l ? l[locale] || l.en : fb), [locale]);
  const manifest = useCallback((id: string) => registry.get(id)?.manifest, [registry]);
  const typeName = useCallback((id: string) => { const m = registry.get(id)?.manifest; return m ? m.name[locale] || m.name.en : `${t('c.unknownType')} (${id})`; }, [registry, locale, t]);

  // open the route's workspace in the runtime
  const routeWs = route.page === 'workspace' || route.page === 'component' ? route.ws : route.page === 'create' ? route.ws : undefined;
  useEffect(() => {
    if (!routeWs) return;
    prefs.openWorkspace(routeWs);
    if (snap.current?.workspace.id !== routeWs || snap.error) void runtime.openWorkspace(routeWs);
  }, [routeWs]); // eslint-disable-line react-hooks/exhaustive-deps
  // restore the last workspace on first load of a hub page so Home/Create have context
  useEffect(() => {
    if (routeWs || snap.current || snap.loading) return;
    const last = prefsState.lastWs ?? snap.workspaces[0]?.id;
    if (last && snap.workspaces.some(w => w.id === last)) void runtime.openWorkspace(last);
  }, [snap.workspaces.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const [palette, setPalette] = useState(false);
  const [problems, setProblemsState] = useState(false);
  const [problemsFor, setProblemsFor] = useState<string | null>(null);
  const setProblems = (v: boolean) => { setProblemsState(v); if (!v) setProblemsFor(null); };
  const [newComponent, setNewComponent] = useState<NewComponentPreset | null>(null);
  const [save, setSave] = useState(false);
  const [newWorkspace, setNewWorkspace] = useState(false);
  const activeWs = routeWs ?? snap.current?.workspace.id ?? prefsState.lastWs;

  const value: ShellCtx = {
    runtime, registry, snap, locale, t, L, prefs, prefsState, route, navigate, manifest, typeName, isPhone, activeWs,
    liveComponents: () => Object.values(snap.current?.components ?? {}).filter(c => !c.component.lifecycle.deleted),
    overlays: {
      palette, setPalette, problems, setProblems, problemsFor, openProblemsFor: (c: string) => { setProblemsFor(c); setProblemsState(true); }, save, setSave, newWorkspace, setNewWorkspace,
      newComponent, openNew: p => setNewComponent({ ...p }), closeNew: () => setNewComponent(null),
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
