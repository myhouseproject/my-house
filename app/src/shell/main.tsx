// Shell entry: export ShellApp({ runtime, registry }). The tech lead swaps the app entry during integration;
// app/src/App.tsx stays untouched. Demo: app/shell-demo.html → src/shell/dev/demo.tsx (fake runtime + registry).
import { useEffect, useRef, useState } from 'react';
import '../sdk/ui/kit/tokens.css';
import '../sdk/ui/kit/kit.css';
import './css/base.css';
import './css/chrome.css';
import './css/pages.css';
import './css/editor.css';
import type { ProjectRuntime } from '../core/runtime';
import type { TypeRegistry } from '../sdk/plugin';
import { ToastProvider, useMediaQuery } from '../sdk/ui/kit';
import { stepRoute } from './undoBind';
import { ShellProvider, useShell } from './context';
import { VerbsProvider } from './common';
import { Rail, TopBar, useRailOpen } from './chrome';
import { AssistantPane, ConflictBanner, ProblemsPanel, SaveDialog, shellActions, useAutosave } from './overlays';
import { NewWorkspaceHost, StartingPointRecorder, TypeUpgrades, WorkflowAutoAssign } from './flowsMount';   // S5: + StartingPointRecorder
import { useTabSync } from './TabBar';
import { classifyToast, notify } from './notify/notify';
import { ErrorNotice, MessageSlot } from './notify/NoticeHost';
import { notifier } from './notify/notify';
import type { Route } from './router';
import { ext } from './rt';
import { NewComponentSheet } from './NewComponentSheet';
import { CreatePage, HomePage, ProjectsPage } from './pages/hubs';   // S5: the Projects page
import { LibraryPage, NotFoundPage, SettingsPage } from './pages/misc';
import { SplitHost } from './editor/SplitHost';
import { registerMappingDialog } from './editor/mappingSlot';
import { EnginePanelHost } from './dev/EnginePanelHost';
import { watchHouseLink } from './owner/house';
import { watchShareLink } from './share/link';
import { WhyDialogHost } from './editor/whyHost';
import { ObjectExplorerHost } from './explorerHost';
import { ImportHost } from './import/importHost';
import { SourceBindingHost, registerExternalBindings } from './editor/sourceBridge';
import { editMode, hasUnsaved } from './editMode';
registerExternalBindings();   // G-01: "Nowy składnik → ze źródła" through F's source slot
import { lazy, Suspense, createElement } from 'react';
const CapturePage = lazy(() => import('./phone/MeasurePage').then(m => ({ default: m.MeasurePage })));   // S6p
// S6p: below 768 px the phone shell (Project · Measure · 3D walkthrough · Comments) replaces the desktop layout
const PhoneShell = lazy(() => import('./phone/PhoneShell'));
const HelpPage = lazy(() => import('./pages/help'));   // usability round 1
const PhoneDestination = lazy(() => import('./phone/screens').then(m => ({ default: m.DesktopDestination })));
// G-01: "Źródła danych" – the page and the external sources service load in their own chunks (boot budget)
const OwnerHouseHost = lazy(() => import('./owner/OwnerHouse').then(m => ({ default: m.OwnerHouseHost })));
const ShareOpenHost = lazy(() => import('./share/ShareOpenHost').then(m => ({ default: m.ShareOpenHost })));
const SourcesPage = lazy(() => import('./sources/SourcesPage').then(m => ({ default: m.SourcesPage })));
watchHouseLink();   // #/house/… private link: take it out of the address bar before the router reads it
watchShareLink();   // #/open/… shared workspace (feature 9), same idea
if (typeof window !== 'undefined') void import('./sources/install').catch(() => { /* offline first load: the Site editor shows its own notice */ });
const WorkspacePage = lazy(() => import('./pages/workspace').then(m => ({ default: m.WorkspacePage })));
import type { MappingDialogProps } from './editor/mappingSlot';

// D's mapping dialog (E05-F04-S02) behind F's slot (IR-F-03)
const LazyMapping = lazy(() => import('./mapping').then(m => ({ default: m.SlotMappingDialog })));
registerMappingDialog((p: MappingDialogProps) => createElement(Suspense, { fallback: null }, createElement(LazyMapping, p)));
import type { PrefsStore } from './format';

export interface ShellAppProps { runtime: ProjectRuntime; registry: TypeRegistry; prefs?: PrefsStore }

export function ShellApp({ runtime, registry, prefs }: ShellAppProps) {
  // phone layout below 768 px, and on landscape phones whose height leaves too little canvas (R1 C-09: 844×390)
  const isPhone = useMediaQuery('(max-width: 767px), (max-height: 519px) and (max-width: 1023px)');
  return (
    <ToastProvider sink={t => notify(classifyToast(t))}>
      <ShellProvider runtime={runtime} registry={registry} isPhone={isPhone} prefs={prefs}>
        <VerbsProvider>
          <Shell />
        </VerbsProvider>
      </ShellProvider>
    </ToastProvider>
  );
}

/** One entry per page (Route['page']): what renders and whether the page fills the main area (no scrolling).
 *  Extension point for S5 and later stages – see the header of router.ts. */
type PageEntry<P extends Route['page']> = (route: Extract<Route, { page: P }>, ctx: { t: ReturnType<typeof useShell>['t']; locale: ReturnType<typeof useShell>['locale'] }) => { el: JSX.Element; full?: boolean };
const lazyPage = (el: JSX.Element) => <Suspense fallback={<PageLoading />}>{el}</Suspense>;
export const PAGES: { [P in Route['page']]: PageEntry<P> } = {
  home: () => ({ el: <HomePage /> }),
  projects: () => ({ el: <ProjectsPage /> }),                          // S5: pages/hubs.tsx
  catalog: () => ({ el: <LibraryPage /> }),                            // the product library until the Catalog page (E01-F08-S01)
  create: () => ({ el: <CreatePage /> }),                              // S5: redirects to the project page with the New part sheet
  capture: r => ({ el: lazyPage(<CapturePage type={r.type} />) }),
  help: () => ({ el: lazyPage(<HelpPage />) }),
  settings: (r, { locale }) => ({ el: r.section === 'sources' ? lazyPage(<div className="sh-page"><SourcesPage locale={locale} /></div>) : <SettingsPage section={r.section} /> }),
  workspace: r => ({ el: lazyPage(<WorkspacePage route={r} />), full: r.tab === 'connections' }),
  // the editor host mounts the part's PartBanner itself (ux-v2 S2)
  component: r => ({ el: <SplitHost key={r.ws + '/' + r.id} ws={r.ws} id={r.id} params={r.params} />, full: true }),
  notfound: () => ({ el: <NotFoundPage /> }),
  // S6p phone destinations; on a computer #/walk opens the 3D model and #/comments shows the project's comments
  walk: r => ({ el: lazyPage(<PhoneDestination route={r} />) }),
  comments: r => ({ el: lazyPage(<PhoneDestination route={r} />) }),
};

function Shell() {
  const s = useShell();
  const { route, isPhone, overlays, runtime, snap, t, locale } = s;
  const [railOpen] = useRailOpen(route.page === 'component');
  const [assistant, setAssistant] = useState(false);
  useTabSync();
  useAutosave();
  useEffect(() => { shellActions.toggleAssistant = () => setAssistant(a => !a); return () => { shellActions.toggleAssistant = undefined; }; }, []);
  // E38-F03-S02 dev mode: localStorage.myhouseDevVerify = '1' verifies declared dependsOn after each evaluation
  useEffect(() => {
    let on = false; try { on = localStorage.getItem('myhouseDevVerify') === '1'; } catch { /* no storage */ }
    if (!on || !snap.current) return;
    const h = setTimeout(() => { void ext(runtime).verifyDependsOn?.().then(ms => ms.forEach(m => console.warn('[dependsOn]', m.message))); }, 500);
    return () => clearTimeout(h);
  }, [snap.outputs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const d = s.prefsState.display;
    document.documentElement.dataset.density = d.density;
    document.documentElement.dataset.touch = d.touch ? 'on' : 'off';
    document.documentElement.dataset.mode = s.prefsState.mode;
  }, [s.prefsState.display, s.prefsState.mode]);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  // closing the browser tab with unsaved changes in Edit mode: the browser's own "Leave site?" question
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (hasUnsaved(runtime)) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h);
  }, [runtime]);
  // a page error belongs to the page it happened on: it never follows the user to Projects, Settings or another part
  const pageKey = route.page === 'component' ? `${route.page}:${route.ws}/${route.id}` : route.page === 'workspace' ? `${route.page}:${route.ws}` : route.page;
  const shownPage = useRef(pageKey);
  useEffect(() => { if (shownPage.current !== pageKey) { shownPage.current = pageKey; notifier.dismissError(); } }, [pageKey]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=true]');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); overlays.setPalette(!overlays.palette); return; }
      // Ctrl S: Save in an item's Edit mode (./editMode); elsewhere it names a version
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (editMode.saveHandler) editMode.saveHandler(); else if (runtime.getSnapshot().current) overlays.setSave(true); return; }
      if (mod && e.key === 'j') { e.preventDefault(); setAssistant(a => !a); return; }
      if (typing) return;
      // S6p: parts are view-only on the phone – no undo/redo from the keyboard there (the viewer offers none either)
      if (isPhone && route.page === 'component' && mod && /^[zy]$/i.test(e.key)) { e.preventDefault(); return; }
      // an item in View mode changes nothing, Undo included
      if (route.page === 'component' && !editMode.isEditing(route.ws, route.id) && mod && /^[zy]$/i.test(e.key)) { e.preventDefault(); return; }
      const step = (dir: 'undo' | 'redo') => stepRoute(runtime, t, route as never, dir);
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); step(e.shiftKey ? 'redo' : 'undo'); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); step('redo'); return; }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, [overlays, runtime, route, t, isPhone]);

  const { el: page, full } = (PAGES[route.page] as PageEntry<Route['page']>)(route as never, { t, locale });

  if (isPhone) {
    return (
      <div className="ds-root sh-app is-phone">
        <Suspense fallback={<PageLoading />}><PhoneShell page={page} /></Suspense>
        <WhyDialogHost />
        <ImportHost />
        <MessageSlot />
        <SaveDialog />
        <WorkflowAutoAssign />
        <StartingPointRecorder />
        <TypeUpgrades />
        <Suspense fallback={null}><OwnerHouseHost /><ShareOpenHost /></Suspense>
      </div>
    );
  }

  return (
    <div className={'ds-root sh-app' + (full ? ' is-full' : '') + (route.page === 'component' ? ' is-editor' : '') + (railOpen ? ' is-rail-open' : ' is-rail-compact')}>
      <a className="sh-skip" href="#sh-main">{t('shell.skip')}</a>
      <TopBar />
      <EnginePanelHost />
      <WhyDialogHost />
      <ObjectExplorerHost />
      <ImportHost />
      <SourceBindingHost />
      <Rail />
      <div className="sh-mainwrap">
        <main id="sh-main" className="sh-main" tabIndex={-1}>
          <ConflictBanner />
          <ErrorNotice />
          {snap.error && route.page !== 'workspace' && route.page !== 'component' && <ErrorBanner error={snap.error} />}
          {page}
        </main>
        {overlays.problems && <ProblemsPanel />}
        {assistant && <AssistantPane onClose={() => setAssistant(false)} />}
      </div>
      <MessageSlot />
      <NewComponentSheet />
      <SaveDialog />
      <NewWorkspaceHost />
      <WorkflowAutoAssign />
      <StartingPointRecorder />{/* S5 */}
      <TypeUpgrades />
      <Suspense fallback={null}><OwnerHouseHost /><ShareOpenHost /></Suspense>
    </div>
  );
}

function PageLoading() {
  const { t } = useShell();
  return <div className="sh-page" role="status"><p className="ds-hint">{t('shell.loadingPage')}</p></div>;
}

/** E36-F02-S05: a banner (never a full page) that says what happened and what to do; the code goes in a details expander. */
function ErrorBanner({ error }: { error: string }) {
  const { t, runtime, snap } = useShell();
  return (
    <div className="sh-errbanner" role="alert">
      <strong>{t('err.title')}</strong> {t('err.what')}
      {snap.current && <button type="button" className="sh-link" onClick={() => void runtime.openWorkspace(snap.current!.workspace.id)}>{t('err.reload')}</button>}
      <details><summary>{t('err.details')}</summary><code>{error}</code></details>
    </div>
  );
}
