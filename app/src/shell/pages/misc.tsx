// Placeholder hubs (Library, Approvals, Help), Settings (language, data, design-system gallery) and Not found.
import { useEffect, useRef, useState } from 'react';
import {
  Banner, Button, Card, DATA_TYPES, CATEGORIES, Dialog, EmptyState, FRESHNESS, I, IconButton, Input, MaturityBadge, Menu, Pill, PortGlyph,
  Ribbon, SearchBox, Segmented, Select, Skeleton, StatusPill, Table, Tabs, useToast,
} from '../../ds';
import type { Freshness } from '../../core/model';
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
  const tab = section === 'ds' ? 'ds' : 'personal';
  return (
    <div className="sh-page">
      <header className="sh-pagehead"><h1 className="ds-h1">{t('set.title')}</h1></header>
      <Tabs label={t('set.title')} value={tab} onChange={v => navigate({ page: 'settings', section: v === 'personal' ? undefined : v }, { replace: true })}
        items={[{ id: 'personal', label: t('set.personal') }, { id: 'ds', label: t('set.ds') }]} />
      {tab === 'personal' && <>
        <section className="ds-card sh-section">
          <h2 className="ds-h3">{t('set.language')}</h2>
          <Segmented label={t('set.language')} value={locale} onChange={l => prefs.setLocale(l)} options={[{ value: 'pl', label: 'Polski' }, { value: 'en', label: 'English' }]} />
        </section>
        <PersonalDisplay />
        <section className="ds-card sh-section">
          <h2 className="ds-h3">{t('dev.title')}</h2>
          <label className="sh-check"><input type="checkbox" checked={!!prefsState.devMode} onChange={e => prefs.setDevMode(e.target.checked)} /> {t('dev.mode')}</label>
          <p className="ds-hint" style={{ margin: 0 }}>{t('dev.lead')}</p>
        </section>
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
      {tab === 'ds' && <DsGallery />}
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
        <Segmented label={t('set.units')} value={d.units} onChange={v => prefs.setDisplay({ units: v })} options={[{ value: 'mm', label: 'mm' }, { value: 'cm', label: 'cm' }, { value: 'm', label: 'm' }]} />
        <p className="ds-hint" style={{ margin: 0 }}>{t('set.unitsExample', { v: formatDisplayLength(2650, d.units, prefsState.locale) })}</p>
        <Segmented label={t('set.density')} value={d.density} onChange={v => prefs.setDisplay({ density: v })} options={[{ value: 'comfortable', label: t('set.comfortable') }, { value: 'compact', label: t('set.compact') }]} />
        <Segmented label={t('set.keyboard')} value={d.keyboard} onChange={v => prefs.setDisplay({ keyboard: v })} options={[{ value: 'default', label: t('set.kbDefault') }, { value: 'cad', label: t('set.kbCad') }]} />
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

/** Storybook-style gallery of the design-system components and their states (E36-F01-S02). */
function DsGallery() {
  const { t, locale } = useShell();
  const toast = useToast();
  const [dlg, setDlg] = useState(false);
  const [seg, setSeg] = useState('a');
  const [tab, setTab] = useState('one');
  const [q, setQ] = useState('');
  const fresh = Object.keys(FRESHNESS) as Freshness[];
  return (
    <div className="sh-gallery">
      <p className="ds-hint" style={{ margin: 0 }}>{t('set.dsLead')}</p>
      <Card><h3 className="ds-h3">Button</h3>
        <div className="ds-row"><Button variant="primary" icon={I.create}>Primary</Button><Button>Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger" icon={I.trash}>Danger</Button>
          <Button variant="primary" loading>Loading</Button><Button disabled>Disabled</Button><Button size="sm">Small</Button><Button size="lg" variant="primary">Large</Button></div>
        <div className="ds-row"><IconButton icon={I.undo} label="IconButton" /><IconButton icon={I.pin} label="Active" active /><IconButton icon={I.redo} label="Disabled" disabled /><IconButton icon={I.problems} label="Badge" badge={3} />
          <Menu label="Menu" items={[{ id: 'a', label: 'Otwórz', icon: I.open }, { id: 'b', label: 'Duplikuj', icon: I.copy }, { id: 's', label: '', separator: true }, { id: 'c', label: 'Usuń', icon: I.trash, danger: true }]} /></div>
      </Card>
      <Card><h3 className="ds-h3">StatusPill · Pill · Maturity</h3>
        <div className="ds-row">{fresh.map(f => <StatusPill key={f} freshness={f} locale={locale} />)}</div>
        <div className="ds-row"><Pill>Neutral</Pill><Pill tone="accent">Accent</Pill><Pill tone="success" glyph="✓">Success</Pill><Pill tone="warning" glyph="⚠">Warning</Pill><Pill tone="danger" glyph="✕">Danger</Pill><Pill onRemove={() => undefined}>Removable</Pill>
          <MaturityBadge maturity="ready" locale={locale} /><MaturityBadge maturity="basic" locale={locale} /><MaturityBadge maturity="preview" locale={locale} /><MaturityBadge maturity="planned" locale={locale} /></div>
      </Card>
      <Card><h3 className="ds-h3">Data types · port glyphs (filled / hollow / ring / error)</h3>
        <div className="sh-gallery__dt">{DATA_TYPES.map(d => (
          <div key={d.id} className="ds-row"><PortGlyph glyph={d.glyph} color={d.color} size={16} /><PortGlyph glyph={d.glyph} color={d.color} fill="hollow" size={16} /><PortGlyph glyph={d.glyph} color={d.color} fill="ring" size={16} /><PortGlyph glyph={d.glyph} color={d.color} fill="error" size={16} />
            <svg width="40" height="8" aria-hidden="true"><path d="M0 4h40" stroke={d.color} strokeWidth="2" /></svg><span>{d.label[locale]}</span><code>{d.cssVar}</code></div>
        ))}</div>
        <div className="ds-row">{CATEGORIES.map(c => <span key={c.id} className="sh-portlabel"><span className="sh-catdot" style={{ background: c.color }} />{c.label[locale]}</span>)}</div>
      </Card>
      <Card><h3 className="ds-h3">Inputs</h3>
        <div className="sh-gallery__inputs">
          <Input label="Input" placeholder="Placeholder" /><Input label="With unit" defaultValue="2680" suffix="mm" /><Input label="Error" defaultValue="12" error="Grubość musi mieć 50–600 mm" /><Input label="Disabled" disabled defaultValue="—" />
          <Select label="Select" value="a" onChange={() => undefined} options={[{ value: 'a', label: 'Opcja A' }, { value: 'b', label: 'Opcja B' }]} />
          <div className="ds-field"><span className="ds-label">SearchBox</span><SearchBox label="Szukaj" placeholder="Szukaj…" value={q} onChange={setQ} kbd="Ctrl K" /></div>
        </div>
        <div className="ds-row"><Segmented label="Segmented" value={seg} onChange={setSeg} options={[{ value: 'a', label: 'Na bieżąco' }, { value: 'b', label: 'Po przeglądzie' }, { value: 'c', label: 'Przypięte' }]} /></div>
        <Tabs label="Tabs" value={tab} onChange={setTab} items={[{ id: 'one', label: 'Składniki' }, { id: 'two', label: 'Połączenia', count: 4 }, { id: 'three', label: 'Zmiany' }]} />
      </Card>
      <Card><h3 className="ds-h3">Ribbon</h3>
        <Ribbon tabs={[{ id: 'h', label: 'Narzędzia główne' }, { id: 'i', label: 'Wstaw' }]} activeTab="h" groups={[
          { id: 'e', label: 'Edycja', commands: [{ id: 'u', label: 'Cofnij', icon: I.undo }, { id: 'r', label: 'Ponów', icon: I.redo, disabled: true }] },
          { id: 't', label: 'Narzędzia', commands: [{ id: 's', label: 'Zaznacz', icon: I.check, active: true }, { id: 'd', label: 'Rysuj', icon: I.edit }, { id: 'm', label: 'Przesuń', icon: I.move, size: 'small' }] },
        ]} />
      </Card>
      <Card><h3 className="ds-h3">Table · Skeleton · Banner · EmptyState</h3>
        <Table label="Tabela" rows={[{ id: '1', n: 'Rzut – parter', s: 'fresh' as Freshness }, { id: '2', n: 'Okładziny – P07', s: 'stale' as Freshness }]} rowKey={r => r.id} selected="2" onRowClick={() => undefined}
          columns={[{ key: 'n', header: 'Nazwa', render: r => r.n }, { key: 's', header: 'Stan', render: r => <StatusPill freshness={r.s} locale={locale} /> }, { key: 'a', header: 'Powierzchnia', align: 'right', render: () => <span className="ds-num">5,62 m²</span> }]} />
        <Skeleton rows={2} />
        <Banner tone="warning" glyph="⚠" action={<Button size="sm">Sprawdź</Button>}>Dwa składniki wymagają aktualizacji.</Banner>
        <EmptyState compact text="Jedno zdanie, co to jest, i jedna główna akcja." primary={<Button variant="primary">Akcja</Button>} />
      </Card>
      <Card><h3 className="ds-h3">Dialog · Toast</h3>
        <div className="ds-row"><Button onClick={() => setDlg(true)}>Dialog</Button><Button onClick={() => toast({ text: 'Usunięto 3 ściany', action: { label: 'Cofnij', onClick: () => undefined } })}>Toast</Button></div>
        <Dialog open={dlg} onClose={() => setDlg(false)} title="Dialog" footer={<><Button onClick={() => setDlg(false)}>Anuluj</Button><Button variant="primary" onClick={() => setDlg(false)}>Zapisz</Button></>}>
          <Input label="Nazwa" data-autofocus />
        </Dialog>
      </Card>
    </div>
  );
}
