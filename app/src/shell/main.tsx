// Shell entry: export ShellApp({ runtime, registry }). The tech lead swaps the app entry during integration;
// app/src/App.tsx stays untouched. Demo: app/shell-demo.html → src/shell/dev/demo.tsx (fake runtime + registry).
import { useEffect, useState } from 'react';
import '../ds/tokens.css';
import '../ds/ds.css';
import './css/base.css';
import './css/chrome.css';
import './css/pages.css';
import './css/editor.css';
import './css/phone.css';
import type { ProjectRuntime } from '../core/runtime';
import type { TypeRegistry } from '../sdk/plugin';
import { ToastProvider, useMediaQuery, useToast } from '../ds';
import { OUT_OF_SCOPE_EN, OUT_OF_SCOPE_PL, scopedStep } from './undoScope';
import { ShellProvider, useShell } from './context';
import { VerbsProvider } from './common';
import { BottomNav, Rail, TopBar } from './chrome';
import { AssistantPane, CommandPalette, ConflictBanner, ProblemsPanel, SaveDialog, useAutosave } from './overlays';
import { NewWorkspaceHost, WorkflowAutoAssign } from './flowsMount';
import { PhoneSwitcher, TabBar, useTabSync } from './TabBar';
import { ext } from './rt';
import { NewComponentSheet } from './NewComponentSheet';
import { BrowsePage, CreatePage, HomePage } from './pages/hubs';
import { LibraryPage, NotFoundPage, PlaceholderPage, SettingsPage } from './pages/misc';
import { SplitHost } from './editor/SplitHost';
import { registerMappingDialog } from './editor/mappingSlot';
import { EnginePanelHost } from './dev/EnginePanelHost';
import { WhyDialogHost } from './editor/whyHost';
import { ObjectExplorerHost } from './explorerHost';
import { ImportHost } from './import/importHost';
import { SourceBindingHost, registerExternalBindings } from './editor/sourceBridge';
registerExternalBindings();   // G-01: "Nowy składnik → ze źródła" through F's source slot
import { lazy, Suspense, createElement } from 'react';
const CapturePage = lazy(() => import('./pages/capture').then(m => ({ default: m.CapturePage })));
// G-01: "Źródła danych" – the page and the external sources service load in their own chunks (boot budget)
const SourcesPage = lazy(() => import('./sources/SourcesPage').then(m => ({ default: m.SourcesPage })));
if (typeof window !== 'undefined') void import('./sources/install').catch(() => { /* offline first load: the Site editor shows its own notice */ });
const WorkspacePage = lazy(() => import('./pages/workspace').then(m => ({ default: m.WorkspacePage })));
import type { MappingDialogProps } from './editor/mappingSlot';

// D's mapping dialog (E05-F04-S02) behind F's slot (IR-F-03)
const LazyMapping = lazy(() => import('./mapping').then(m => ({ default: m.SlotMappingDialog })));
registerMappingDialog((p: MappingDialogProps) => createElement(Suspense, { fallback: null }, createElement(LazyMapping, p)));
import type { PrefsStore } from './format';
import { I } from '../ds';

export interface ShellAppProps { runtime: ProjectRuntime; registry: TypeRegistry; prefs?: PrefsStore }

export function ShellApp({ runtime, registry, prefs }: ShellAppProps) {
  // phone layout below 768 px, and on landscape phones whose height leaves too little canvas (R1 C-09: 844×390)
  const isPhone = useMediaQuery('(max-width: 767px), (max-height: 519px) and (max-width: 1023px)');
  return (
    <ToastProvider>
      <ShellProvider runtime={runtime} registry={registry} isPhone={isPhone} prefs={prefs}>
        <VerbsProvider>
          <Shell />
        </VerbsProvider>
      </ShellProvider>
    </ToastProvider>
  );
}

function Shell() {
  const s = useShell();
  const { route, isPhone, overlays, runtime, snap, t, locale } = s;
  const toast = useToast();
  const [assistant, setAssistant] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  useTabSync();
  useAutosave();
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
  }, [s.prefsState.display]);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=true]');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); overlays.setPalette(!overlays.palette); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (runtime.getSnapshot().current) overlays.setSave(true); return; }
      if (typing) return;
      const step = (dir: 'undo' | 'redo') => { if (!scopedStep(runtime, route as never, dir)) toast({ text: locale === 'pl' ? OUT_OF_SCOPE_PL : OUT_OF_SCOPE_EN, tone: 'warning' }); };
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); step(e.shiftKey ? 'redo' : 'undo'); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); step('redo'); return; }
      if (mod && e.key === 'j') { e.preventDefault(); setAssistant(a => !a); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, [overlays, runtime, route, locale, toast]);

  let page: JSX.Element;
  let full = false;
  switch (route.page) {
    case 'home': page = <HomePage />; break;
    case 'create': page = <CreatePage />; break;
    case 'browse': page = <BrowsePage />; break;
    case 'library': page = <LibraryPage />; break;
    case 'approvals': page = <PlaceholderPage title={t('nav.approvals')} text={t('appr.lead')} icon={I.approvals} />; break;
    case 'capture': page = <Suspense fallback={null}><CapturePage type={route.type} /></Suspense>; break;
    case 'help': page = <PlaceholderPage title={t('nav.help')} text={t('help.lead')} icon={I.help} />; break;
    case 'settings': page = <SettingsPage section={route.section} />; break;
    case 'sources': page = <Suspense fallback={null}><div className="sh-page"><SourcesPage locale={locale} /></div></Suspense>; break;
    case 'workspace': page = <Suspense fallback={null}><WorkspacePage route={route} /></Suspense>; full = route.tab === 'connections'; break;
    case 'component': page = <SplitHost key={route.ws + '/' + route.id} ws={route.ws} id={route.id} params={route.params} />; full = true; break;
    default: page = <NotFoundPage />;
  }

  return (
    <div className={'ds-root sh-app' + (isPhone ? ' is-phone' : '') + (full ? ' is-full' : '')}>
      <a className="sh-skip" href="#sh-main">{locale === 'pl' ? 'Przejdź do treści' : 'Skip to content'}</a>
      <TopBar onSwitcher={() => setSwitcher(true)} />
      <EnginePanelHost />
      <WhyDialogHost />
      <ObjectExplorerHost />
      <ImportHost />
      <SourceBindingHost />
      {!isPhone && <Rail assistant={assistant} onAssistant={() => setAssistant(a => !a)} />}
      <div className="sh-mainwrap">
        <main id="sh-main" className="sh-main" tabIndex={-1}>
          {!isPhone && <TabBar />}
          <ConflictBanner />
          {snap.error && route.page !== 'workspace' && route.page !== 'component' && <ErrorBanner error={snap.error} />}
          {page}
        </main>
        {overlays.problems && !isPhone && <ProblemsPanel />}
        {assistant && !isPhone && <AssistantPane onClose={() => setAssistant(false)} />}
      </div>
      {isPhone && overlays.problems && <ProblemsPanel />}
      {isPhone && route.page !== 'component' && <BottomNav />}
      {isPhone && <PhoneSwitcher open={switcher} onClose={() => setSwitcher(false)} />}
      {isPhone && <TabBar />}
      <CommandPalette />
      <NewComponentSheet />
      <SaveDialog />
      <NewWorkspaceHost />
      <WorkflowAutoAssign />
    </div>
  );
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
