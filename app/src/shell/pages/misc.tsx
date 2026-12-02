// Placeholder hubs (Library, Approvals, Help), Settings (language, data, design-system gallery) and Not found.
import { Suspense, lazy, useEffect, useRef } from 'react';
import { Button, EmptyState, I, Segmented, Skeleton, Tabs, useToast } from '../../ds';
import { useShell } from '../context';
import { formatDisplayLength } from '../../sdk/frame';
import { R } from '../router';
import { downloadBundle } from '../overlays';

export function PlaceholderPage({ title, text, icon }: { title: string; text: string; icon: string }) {
  const { t } = useShell();
  return (
    <div className="sh-page">
      <header className="sh-pagehead"><h1 className="ds-h1">{title}</h1></header>
      <EmptyState icon={icon} text={text} secondary={<span className="ds-hint">{t('c.placeholderPage')}</span>} />
    </div>
  );
}

export const LIBRARY_TYPE = 'myhouse.library';

/** Left-rail "Biblioteka": opens the open workspace's product library component (the only one directly, a choice when
 *  there are several), offers to create one when there is none, and points to Start when no workspace is open. */
export function LibraryPage() {
  const { t, snap, navigate, runtime, registry } = useShell();
  const toast = useToast();
  const ws = snap.current?.workspace;
  const libs = Object.values(snap.current?.components ?? {}).map(lc => lc.component).filter(c => c.type.id === LIBRARY_TYPE).sort((a, b) => a.name.localeCompare(b.name));
  const only = libs.length === 1 ? libs[0].id : undefined;
  useEffect(() => { if (ws && only) navigate(R.component(ws.id, only), { replace: true }); }, [ws?.id, only]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = () => {
    if (!ws) return;
    try {
      const id = runtime.createComponent({ type: LIBRARY_TYPE, name: t('lib.defaultName') });
      navigate(R.component(ws.id, id));
    } catch (e) { toast({ text: String((e as Error)?.message ?? e), tone: 'danger' }); }
  };
  const head = <header className="sh-pagehead"><h1 className="ds-h1">{t('nav.library')}</h1></header>;
  if (!ws) return <div className="sh-page">{head}<EmptyState icon={I.library} text={t('lib.noWorkspace')} primary={<Button variant="primary" onClick={() => navigate(R.home())}>{t('lib.toStart')}</Button>} /></div>;
  if (only) return <div className="sh-page">{head}<Skeleton rows={2} height={48} /></div>;
  if (!libs.length) return <div className="sh-page">{head}<EmptyState icon={I.library} text={t('lib.none', { ws: ws.name })}
    primary={registry.get(LIBRARY_TYPE) ? <Button variant="primary" onClick={create}>{t('lib.create')}</Button> : undefined} secondary={<span className="ds-hint">{t('lib.noneHint')}</span>} /></div>;
  return (
    <div className="sh-page">{head}
      <p className="ds-hint">{t('lib.pick')}</p>
      <ul className="sh-targetlist" aria-label={t('nav.library')}>{libs.map(c => <li key={c.id}><Button variant="ghost" icon={I.library} onClick={() => navigate(R.component(ws.id, c.id))}>{c.name}</Button></li>)}</ul>
    </div>
  );
}

export function NotFoundPage() {
  const { t, navigate } = useShell();
  return <div className="sh-page"><EmptyState icon={I.problems} text={t('ed.notFound')} primary={<Button variant="primary" onClick={() => navigate(R.home())}>{t('nav.home')}</Button>} /></div>;
}

export function SettingsPage({ section }: { section?: string }) {
  const { t, locale, prefs, prefsState, navigate, runtime } = useShell();
  const toast = useToast();
  // Developer tools (design system gallery, developer mode) are not user settings: a Developer tab, shown in Pro, in
  // developer mode or in a development build only
  const showDev = prefsState.mode === 'pro' || !!prefsState.devMode || !!import.meta.env?.DEV;
  const tab = section === 'ds' && showDev ? 'ds' : 'personal';
  return (
    <div className="sh-page">
      <header className="sh-pagehead"><h1 className="ds-h1">{t('set.title')}</h1></header>
      <Tabs label={t('set.title')} value={tab} onChange={v => navigate({ page: 'settings', section: v === 'personal' ? undefined : v }, { replace: true })}
        items={[{ id: 'personal', label: t('set.personal') }, ...(showDev ? [{ id: 'ds', label: t('dev.title') }] : [])]} />
      {tab === 'personal' && <>
        <section className="ds-card sh-section">
          <h2 className="ds-h3" id="set-h-language">{t('set.language')}</h2>
          <Segmented label={t('set.language')} value={locale} onChange={l => prefs.setLocale(l)} options={[{ value: 'pl', label: 'Polski' }, { value: 'en', label: 'English' }]} />
        </section>
        <PersonalDisplay />
        <section className="ds-card sh-section">
          <h2 className="ds-h3">{t('nav.sources')}</h2>
          <p className="ds-hint" style={{ margin: 0 }}>{t('set.sources')}</p>
          <div><Button icon={I.plug} onClick={() => navigate({ page: 'sources' })}>{t('nav.sources')}</Button></div>
        </section>
        <section className="ds-card sh-section">
          <h2 className="ds-h3">{t('set.data')}</h2>
          <p className="ds-hint" style={{ margin: 0 }}>{t('set.dataLead')}</p>
          <div><Button icon={I.download} onClick={() => void downloadBundle(runtime).then(() => toast({ text: t('wsp.exported') }))}>{t('wsp.export')}</Button></div>
        </section>
      </>}
      {tab === 'ds' && <>
        <section className="ds-card sh-section">
          <h2 className="ds-h3">{t('dev.mode')}</h2>
          <label className="sh-check"><input type="checkbox" checked={!!prefsState.devMode} onChange={e => prefs.setDevMode(e.target.checked)} /> {t('dev.mode')}</label>
          <p className="ds-hint" style={{ margin: 0 }}>{t('dev.lead')}</p>
        </section>
        <section className="ds-card sh-section">
          <h2 className="ds-h3">{t('set.ds')}</h2>
          <DsGallery />
        </section>
      </>}
    </div>
  );
}

/** E01-F06-S03: units (display only – storage stays mm quantised to 0.1 mm), density, keyboard scheme, touch mode. */
function PersonalDisplay() {
  const { t, prefs, prefsState } = useShell();
  const toast = useToast();
  const d = prefsState.display;
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <section className="ds-card sh-section">
      <h2 className="ds-h3">{t('set.display')}</h2>
      <p className="ds-hint" style={{ margin: 0 }}>{t('set.displayLead')}</p>
      <div className="sh-form">
        <span className="sh-seglabel" id="set-l-units">{t('set.units')}</span>
        <Segmented label={t('set.units')} value={d.units} onChange={v => prefs.setDisplay({ units: v })} options={[{ value: 'mm', label: 'mm' }, { value: 'cm', label: 'cm' }, { value: 'm', label: 'm' }]} />
        <p className="ds-hint" style={{ margin: 0 }}>{t('set.unitsExample', { v: formatDisplayLength(2650, d.units, prefsState.locale) })}</p>
        <span className="sh-seglabel" id="set-l-density">{t('set.density')}</span>
        <Segmented label={t('set.density')} value={d.density} onChange={v => prefs.setDisplay({ density: v })} options={[{ value: 'comfortable', label: t('set.comfortable') }, { value: 'compact', label: t('set.compact') }]} />
        <span className="sh-seglabel" id="set-l-keyboard">{t('set.keyboard')}</span>
        <Segmented label={t('set.keyboard')} value={d.keyboard} onChange={v => prefs.setDisplay({ keyboard: v })} options={[{ value: 'default', label: t('set.kbDefault') }, { value: 'cad', label: t('set.kbCad') }]} />
        <span className="sh-seglabel" id="set-l-touch">{t('set.touch')}</span>
        <Segmented label={t('set.touch')} value={d.touch ? 'on' : 'off'} onChange={v => prefs.setDisplay({ touch: v === 'on' })} options={[{ value: 'off', label: t('set.off') }, { value: 'on', label: t('set.on') }]} />
      </div>
      <p className="ds-hint" style={{ margin: 0 }}>{t('set.syncLead')}</p>
      <div className="ds-row">
        <Button icon={I.download} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([prefs.exportPrefs()], { type: 'application/json' })); a.download = 'my-house-ustawienia.json'; a.click(); }}>{t('set.exportPrefs')}</Button>
        <Button icon={I.upload} onClick={() => fileRef.current?.click()}>{t('set.importPrefs')}</Button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async e => {
          const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
          try { prefs.importPrefs(await f.text()); toast({ text: t('set.imported'), tone: 'success' }); } catch (err) { toast({ text: `${t('set.importBad')} ${(err as Error).message}`, tone: 'danger' }); }
        }} />
      </div>
    </section>
  );
}

/** Storybook-style gallery of the kit components and their states (E06-F01-S02): lives in the kit
 *  (sdk/ui/kit/Gallery.tsx) and loads lazily, so it never weighs on the shell or boot chunks. */
const KitGallery = lazy(() => import('../../sdk/ui/kit/Gallery'));
function DsGallery() {
  const { t, locale } = useShell();
  return <Suspense fallback={<Skeleton rows={6} />}><KitGallery locale={locale} lead={t('set.dsLead')} /></Suspense>;
}
