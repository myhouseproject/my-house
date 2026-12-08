// Phone screens (spec §11, ux-v2 plan S6p): projects, project overview, 3D walkthrough (resolves the model part),
// comments and "Open on a computer to edit". One primary action per screen, at the bottom, full width (≥ 48 px).
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import '../css/phone.css';
import { Button, I, Icon, StateView } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { R, href, type Route } from '../router';
import { notify } from '../notify/notify';
import type { StringKey } from '../i18n';
import { PART_GROUPS, partGroup } from '../parts';
import { PartStatePill, stageLabelKey, useProjectSummary } from '../pages/project';
import { MODEL_TYPE, RPh, desktopOnlyWhat } from './routes';
import { PH_ICON } from './PhoneNav';

/** Share the project link: the system share sheet where the phone has one, else copy it. */
export function useShareProject() {
  const { t, snap } = useShell();
  return async (ws: string | undefined = snap.current?.workspace.id, okKey: StringKey = 'ph.share.copied') => {
    const url = location.href.split('#')[0] + (ws ? href(R.ws(ws)) : location.hash);
    const title = snap.workspaces.find(w => w.id === ws)?.name ?? document.title;
    const nav = navigator as Navigator & { share?(d: { title?: string; url?: string }): Promise<void> };
    if (nav.share) { try { await nav.share({ title, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); notify({ kind: 'transient', text: t(okKey) }); }
    catch { notify({ kind: 'transient', text: t('ph.share.failed') }); }
  };
}

/** The bottom action area of a screen: one primary (full width), optional secondaries under it. */
export function PhoneActions({ children }: { children: ReactNode }) {
  return <div className="sh-ph__actions">{children}</div>;
}

// ---------- projects ----------
const HouseUnlock = lazy(() => import('../owner/OwnerHouse').then(m => ({ default: m.HouseUnlock })));

export function ProjectsScreen() {
  const { t, snap, navigate } = useShell();
  const cur = snap.current?.workspace.id;
  const list = [...snap.workspaces].filter(w => w.kind !== 'library').sort((a, b) => Number(b.id === cur) - Number(a.id === cur) || a.name.localeCompare(b.name));
  return (
    <div className="sh-ph__screen">
      <Suspense fallback={null}><HouseUnlock /></Suspense>
      {list.length ? (
        <ul className="sh-ph__list" aria-label={t('ph.projects.list')}>
          {list.map(w => (
            <li key={w.id}>
              <a className="sh-ph__row" href={href(R.ws(w.id))} data-testid={`phone-project-${w.id}`}>
                <span className="sh-ph__rowmain">{w.name}</span>
                <span className="sh-ph__rowsub">{w.components === 1 ? t('ph.projects.onePart') : t('ph.projects.parts', { n: w.components })}{w.id === cur ? ` · ${t('ph.projects.current')}` : ''}</span>
                <Icon d={I.chevronRight} size={18} className="sh-ph__chev" />
              </a>
            </li>
          ))}
        </ul>
      ) : snap.loading ? <p className="sh-ph__hint" role="status">{t('ph.loading')}</p> : (
        <StateView kind="empty" icon={PH_ICON.project} title={t('ph.projects.none')} text={t('ph.projects.noneText')} />
      )}
      <PhoneActions>
        <Button variant="primary" icon={PH_ICON.measure} onClick={() => navigate(R.capture())} data-testid="phone-measure-cta">{t('ph.projects.measure')}</Button>
      </PhoneActions>
    </div>
  );
}

// ---------- project overview ----------
export function OverviewScreen({ ws }: { ws: string }) {
  const { t, snap, navigate, runtime } = useShell();
  const summary = useProjectSummary();
  const share = useShareProject();
  const exists = snap.workspaces.some(w => w.id === ws);
  // the project is not on this phone, or it cannot be opened: say so with a way back (never an endless spinner)
  if (!snap.loading && (!exists || (snap.error && snap.current?.workspace.id !== ws))) {
    return (
      <div className="sh-ph__screen" data-testid="phone-project-missing">
        <StateView kind={exists ? 'error' : 'empty'} icon={PH_ICON.project} title={exists ? t('ph.overview.loadError') : t('ph.overview.notFound')}
          text={exists ? t('ph.overview.loadErrorText') : t('ph.overview.notFoundText')} details={exists ? snap.error ?? undefined : undefined}
          primary={exists ? { label: t('ph.overview.retry'), onClick: () => void runtime.openWorkspace(ws) } : undefined} />
        <PhoneActions><Button variant="primary" onClick={() => navigate(R.projects())}>{t('ph.desk.projects')}</Button></PhoneActions>
      </div>
    );
  }
  if (!summary || summary.state.workspace.id !== ws) return <div className="sh-ph__screen"><p className="sh-ph__hint" role="status">{t('ph.loading')}</p></div>;
  const { current, stages, facts, live, partStates, starting } = summary;
  return (
    <div className="sh-ph__screen">
      <section className="sh-ph__card" aria-label={summary.state.workspace.name}>
        {current && <p className="sh-ph__stage">{t('ph.overview.stage', { i: current.index + 1, n: stages.length, name: t(stageLabelKey(starting, current.stage.id)) })}</p>}
        <div className="sh-ph__bar" aria-hidden="true">{stages.map(s => <span key={s.stage.id} className={s.state === 'done' ? 'is-done' : s === current ? 'is-now' : ''} />)}</div>
        <p className={facts.toFix ? 'sh-ph__warn' : 'sh-ph__ok'}><span aria-hidden="true">{facts.toFix ? '⚠ ' : '✓ '}</span>{facts.toFix ? t('ph.overview.toFix', { n: facts.toFix }) : t('ph.overview.noFix')}</p>
      </section>
      <p className="sh-ph__note" role="note">{t('ph.overview.edit')}</p>
      <h2 className="sh-ph__h2">{t('ph.overview.parts')}</h2>
      {!live.length && <p className="sh-ph__hint">{t('ph.overview.noParts')}</p>}
      {PART_GROUPS.map(g => {
        const parts = live.filter(c => partGroup(c.component.type.id) === g).sort((a, b) => a.component.name.localeCompare(b.component.name));
        if (!parts.length) return null;
        return (
          <section key={g} className="sh-ph__group" aria-label={t(`group.${g}` as StringKey)}>
            <h3 className="sh-ph__h3">{t(`group.${g}` as StringKey)}</h3>
            <ul className="sh-ph__list">
              {parts.map(c => (
                <li key={c.component.id}>
                  <a className="sh-ph__row" href={href(R.component(ws, c.component.id))} data-testid={`phone-part-${c.component.id}`}>
                    <span className="sh-ph__rowmain">{c.component.name}</span>
                    <span className="sh-ph__rowsub"><PartStatePill state={partStates[c.component.id]} /></span>
                    <Icon d={I.chevronRight} size={18} className="sh-ph__chev" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p><a className="sh-ph__link" href={href(R.projects())}>{t('ph.overview.allProjects')}</a></p>
      <PhoneActions>
        <Button variant="primary" icon={PH_ICON.measure} onClick={() => navigate(R.capture())} data-testid="phone-measure-cta">{t('ph.overview.measure')}</Button>
        <Button variant="ghost" icon={I.upload} onClick={() => void share(ws)} data-testid="phone-share">{t('ph.overview.share')}</Button>
      </PhoneActions>
    </div>
  );
}

// ---------- 3D walkthrough ----------
/** Opens the project's 3D model ("Massing and roof") in the phone viewer; says honestly when there is none. */
export function WalkScreen() {
  const { t, snap, navigate } = useShell();
  const cur = snap.current;
  const models = cur ? Object.values(cur.components).filter(c => c.component.type.id === MODEL_TYPE && !c.component.lifecycle.deleted) : [];
  const only = models.length === 1 ? models[0].component.id : undefined;
  useEffect(() => { if (cur && only) navigate(R.component(cur.workspace.id, only), { replace: true }); }, [cur?.workspace.id, only]); // eslint-disable-line react-hooks/exhaustive-deps
  if (snap.loading) return <div className="sh-ph__screen"><p className="sh-ph__hint" role="status">{t('ph.loading')}</p></div>;
  if (!cur) return <NoProject title={t('ph.walk.noProject')} text={t('ph.walk.noProjectText')} icon={PH_ICON.walk} />;
  if (only) return <div className="sh-ph__screen"><p className="sh-ph__hint" role="status">{t('ph.loading')}</p></div>;
  if (!models.length) {
    return (
      <div className="sh-ph__screen">
        <StateView kind="empty" icon={PH_ICON.walk} title={t('ph.walk.noModel')} text={t('ph.walk.noModelText')} />
        <PhoneActions><Button variant="primary" onClick={() => navigate(R.ws(cur.workspace.id))}>{t('ph.desk.view')}</Button></PhoneActions>
      </div>
    );
  }
  return (
    <div className="sh-ph__screen">
      <h2 className="sh-ph__h2">{t('ph.walk.pick')}</h2>
      <ul className="sh-ph__list">
        {models.map(c => <li key={c.component.id}><a className="sh-ph__row" href={href(R.component(cur.workspace.id, c.component.id))}><span className="sh-ph__rowmain">{c.component.name}</span><Icon d={I.chevronRight} size={18} className="sh-ph__chev" /></a></li>)}
      </ul>
    </div>
  );
}

function NoProject({ title, text, icon }: { title: string; text: string; icon: string }) {
  const { t, navigate } = useShell();
  return (
    <div className="sh-ph__screen">
      <StateView kind="empty" icon={icon} title={title} text={text} />
      <PhoneActions><Button variant="primary" onClick={() => navigate(R.projects())}>{t('ph.desk.projects')}</Button></PhoneActions>
    </div>
  );
}

// ---------- comments ----------
/** No comment model exists yet (plan risk 6): an honest empty state and Share, as the desktop Comments pane. */
export function CommentsScreen() {
  const { t, snap } = useShell();
  const share = useShareProject();
  if (!snap.current) return <NoProject title={t('ph.comments.noProject')} text={t('ph.comments.text')} icon={PH_ICON.comments} />;
  return (
    <div className="sh-ph__screen">
      <StateView kind="empty" icon={PH_ICON.comments} title={t('ph.comments.none')} text={t('ph.comments.text')} />
      <PhoneActions><Button variant="primary" icon={I.upload} onClick={() => void share()} data-testid="comments-share">{t('ph.share')}</Button></PhoneActions>
    </div>
  );
}

// ---------- open on a computer ----------
/** Every page the phone does not do (spec §11): say so, and offer what can be done here instead. */
export function DesktopOnlyScreen({ route }: { route: Route }) {
  const { t, snap, navigate } = useShell();
  const share = useShareProject();
  const ws = snap.current?.workspace.id;
  const what = t(desktopOnlyWhat(route) as StringKey);
  const go = (r: Route) => () => navigate(r);
  const instead: { id: string; label: string; icon: string; run(): void }[] = [
    { id: 'measure', label: t('ph.nav.measure'), icon: PH_ICON.measure, run: go(R.capture()) },
    { id: 'walk', label: t('ph.nav.walk'), icon: PH_ICON.walk, run: go(RPh.walk()) },
    { id: 'comments', label: t('ph.nav.comments'), icon: PH_ICON.comments, run: go(RPh.comments()) },
    { id: 'send', label: t('ph.desk.send'), icon: I.link, run: () => { void (async () => {
      const url = location.href;
      try { await navigator.clipboard.writeText(url); notify({ kind: 'transient', text: t('ph.desk.copied') }); } catch { void share(ws); }
    })(); } },
  ];
  return (
    <div className="sh-ph__screen" data-testid="phone-desktop-only">
      <div className="sh-ph__desk">
        <span className="sh-ph__deskicon" aria-hidden="true"><Icon d={I.layout} size={28} /></span>
        <h2 className="sh-ph__h2">{t('ph.desk.title')}</h2>
        <p className="sh-ph__text">{t('ph.desk.text', { what })}</p>
      </div>
      <h3 className="sh-ph__h3">{t('ph.desk.instead')}</h3>
      <ul className="sh-ph__list">
        {instead.map(x => (
          <li key={x.id}><button type="button" className="sh-ph__row" onClick={x.run} data-testid={`phone-instead-${x.id}`}>
            <Icon d={x.icon} size={20} /><span className="sh-ph__rowmain">{x.label}</span><Icon d={I.chevronRight} size={18} className="sh-ph__chev" />
          </button></li>
        ))}
      </ul>
      <PhoneActions>
        <Button variant="primary" onClick={go(ws ? R.ws(ws) : R.projects())} data-testid="phone-desktop-primary">{ws ? t('ph.desk.view') : t('ph.desk.projects')}</Button>
      </PhoneActions>
    </div>
  );
}

/** #/walk and #/comments on a computer (a phone link opened on the desktop): the same content inside a page. */
export function DesktopDestination({ route }: { route: Route }) {
  const { t } = useShell();
  return (
    <div className="sh-page sh-ph-desk">
      <h1 className="sh-ph__h2">{route.page === 'walk' ? t('ph.walk.title') : t('ph.comments.title')}</h1>
      {route.page === 'walk' ? <WalkScreen /> : <CommentsScreen />}
    </div>
  );
}
