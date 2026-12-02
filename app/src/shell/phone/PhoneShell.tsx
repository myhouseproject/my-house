// Phone shell (ux-v2 plan S6p, spec §11, Phone.dc.html): below 768 px the product does four things – the project
// overview, Measure, the 3D walkthrough and Comments – behind a four-item bottom navigation. Parts open view-only
// (PartViewer); every other page shows "Open on a computer to edit" with what can be done instead. No ribbon, pane
// switcher or drawing tool is rendered here. Loaded on demand (main.tsx), so the desktop boot does not carry it.
import type { ReactNode } from 'react';
import { I, IconButton } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R, type Route } from '../router';
import { SaveState } from '../chrome';
import { ConflictBanner } from '../overlays';
import { ErrorNotice } from '../notify/NoticeHost';
import { PhoneNav } from './PhoneNav';
import { desktopOnlyWhat, phoneScreen } from './routes';
import type { StringKey } from '../i18n';
import { CommentsScreen, DesktopOnlyScreen, OverviewScreen, ProjectsScreen, WalkScreen } from './screens';
import '../css/phone.css';

export default function PhoneShell({ page }: { page: JSX.Element }) {
  const { t, route, snap, navigate } = useShell();
  const screen = phoneScreen(route);
  const wsName = (ws: string) => snap.workspaces.find(w => w.id === ws)?.name ?? ws;
  const back = (to: Route, label: string) => ({ label, run: () => navigate(to) });
  let title = '', body: ReactNode = page, up: { label: string; run(): void } | undefined, header = true;
  switch (screen) {
    case 'projects': title = t('ph.projects.title'); body = <ProjectsScreen />; break;
    case 'overview': {
      const ws = (route as Extract<Route, { page: 'workspace' }>).ws;
      title = wsName(ws); body = <OverviewScreen ws={ws} />; up = back(R.projects(), t('ph.projects.title'));
      break;
    }
    case 'viewer': {
      const r = route as Extract<Route, { page: 'component' }>;
      title = snap.current?.components[r.id]?.component.name ?? r.id;
      up = back(R.ws(r.ws), t('ph.backTo', { name: wsName(r.ws) }));
      break;
    }
    case 'measure': header = false; break;   // the Measure screen has its own header (measuring state)
    case 'walk': title = t('ph.walk.title'); body = <WalkScreen />; break;
    case 'comments': title = t('ph.comments.title'); body = <CommentsScreen />; break;
    case 'desktop-only': {
      title = t(desktopOnlyWhat(route) as StringKey); body = <DesktopOnlyScreen route={route} />;
      const ws = snap.current?.workspace.id;
      up = ws ? back(R.ws(ws), t('ph.backTo', { name: wsName(ws) })) : back(R.projects(), t('ph.projects.title'));
      break;
    }
    default: title = route.page === 'help' ? t('shell.help') : ''; up = back(R.projects(), t('ph.projects.title'));
  }
  return (
    <div className={`sh-ph sh-ph--${screen}`} data-testid="phone-shell" data-screen={screen}>
      <a className="sh-skip" href="#sh-main">{t('shell.skip')}</a>
      {header && (
        <header className="sh-ph__top">
          {up ? <IconButton icon={I.chevronLeft} label={up.label} onClick={up.run} data-testid="phone-back" /> : <span className="sh-ph__topgap" />}
          <h1 className="sh-ph__title">{title}</h1>
          <SaveState compact />
        </header>
      )}
      <main id="sh-main" className="sh-ph__main" tabIndex={-1}>
        <ConflictBanner />
        <ErrorNotice />
        {body}
      </main>
      <PhoneNav />
    </div>
  );
}
