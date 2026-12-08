// "Źródła danych" – management of external data sources (authoring mode "External connector"), like data source
// connections in Power BI/Fabric: list, add from a connector catalogue, configure (endpoint, layers, CRS, API key),
// test the connection, read the provider's terms, attribution and caching policy. Sources and keys live only in
// this browser's local settings (never in project files). Route: #/sources (mounted by the shell, agent F).
import { useEffect, useMemo, useState } from 'react';
import { Banner, Button, EmptyState, Input, Select } from '../../sdk/ui/kit';
import { sourceManager } from './install';
import type { ConnectorDef, SourceConfig, TestResult } from '../../external';
import { capabilitiesUrl, parseWmsLayers } from '../../external/ogc';
import './sources.css';

const CAP_PL: Record<string, string> = {
  raster: 'mapa / obraz', tiles3d: 'kafelki 3D', parcels: 'działki', elevation: 'wysokości terenu', features: 'obiekty (budynki, drogi, drzewa)',
  featureInfo: 'informacje o miejscu', files: 'pliki', catalogue: 'katalog produktów', documents: 'dokumenty',
};
const PROVIDER_PL: Record<string, string> = { geoportal: 'Geoportal.gov.pl (GUGiK)', google: 'Google', osm: 'OpenStreetMap', file: 'Pliki', custom: 'Inne' };
const POLICY_PL = { import: 'Import (kopia w projekcie)', live: 'Na żywo (tylko podgląd)' };

export function SourcesPage({ locale = 'pl' }: { locale?: 'pl' | 'en' }) {
  const m = sourceManager();
  const [rev, setRev] = useState(0);
  useEffect(() => m.subscribe(() => setRev(r => r + 1)), [m]);
  const sources = useMemo(() => m.sources(), [m, rev]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | undefined>(sources[0]?.id);
  const [adding, setAdding] = useState(false);
  const cur = sources.find(s => s.id === sel);
  const groups = useMemo(() => {
    const g = new Map<string, SourceConfig[]>();
    for (const s of sources) { const c = m.connectors().find(x => x.id === s.connector); const k = c?.provider ?? 'custom'; g.set(k, [...(g.get(k) ?? []), s]); }
    return [...g.entries()];
  }, [sources]);   // eslint-disable-line react-hooks/exhaustive-deps
  void locale;
  return (
    <div className="src">
      <header className="src-head">
        <div>
          <h1>Źródła danych</h1>
          <p className="src-meta">Łączniki do Geoportalu, Google, OpenStreetMap i plików. Ustawienia i klucze API zostają tylko w tej przeglądarce – nie trafiają do projektu ani repozytorium.</p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>Dodaj źródło</Button>
      </header>
      <div className="src-body">
        <nav className="src-list" aria-label="Skonfigurowane źródła">
          {!sources.length && <EmptyState compact text="Brak źródeł. Dodaj pierwsze – np. ortofotomapę z Geoportalu." />}
          {groups.map(([prov, list]) => (
            <section key={prov}>
              <h2>{PROVIDER_PL[prov] ?? prov}</h2>
              <ul>{list.map(s => {
                const info = m.info(s.id);
                return (<li key={s.id}><button className="src-item" aria-current={s.id === sel} onClick={() => { setSel(s.id); setAdding(false); }}>
                  <span className="src-name">{s.name}</span>
                  <span className="src-meta">{info?.provides.map(c => CAP_PL[c] ?? c).join(', ')}</span>
                  <span className={`src-dot ${!s.enabled ? 'off' : !info?.ready ? 'warn' : s.lastTest ? (s.lastTest.ok ? 'ok' : 'bad') : ''}`} aria-label={!s.enabled ? 'wyłączone' : !info?.ready ? 'wymaga konfiguracji' : s.lastTest ? (s.lastTest.ok ? 'połączono' : 'błąd') : 'nie testowano'} />
                </button></li>);
              })}</ul>
            </section>
          ))}
        </nav>
        <main className="src-detail">
          {adding ? <AddSource onAdded={id => { setSel(id); setAdding(false); }} onCancel={() => setAdding(false)} />
            : cur ? <SourceDetail key={cur.id} source={cur} onRemoved={() => setSel(m.sources()[0]?.id)} />
              : <EmptyState text="Wybierz źródło z listy albo dodaj nowe." />}
        </main>
      </div>
    </div>
  );
}

function AddSource({ onAdded, onCancel }: { onAdded(id: string): void; onCancel(): void }) {
  const m = sourceManager();
  const [cap, setCap] = useState('');
  const list = m.connectors().filter(c => !cap || c.provides.includes(cap as never));
  return (
    <section aria-label="Dodaj źródło" className="src-add">
      <div className="src-row"><h2>Dodaj źródło</h2><span className="src-grow" /><Button variant="ghost" onClick={onCancel}>Anuluj</Button></div>
      <Select label="Rodzaj danych" value={cap} onChange={setCap} placeholder="wszystkie" options={Object.entries(CAP_PL).map(([value, label]) => ({ value, label }))} />
      <ul className="src-cards">{list.map(c => (
        <li key={c.id}><button className="src-card" onClick={() => onAdded(m.add(c.id).id)}>
          <span className="src-prov">{PROVIDER_PL[c.provider]}</span>
          <strong>{c.title}</strong>
          <span className="src-meta">{c.description}</span>
          <span className="src-tags">{c.provides.map(p => <span key={p} className="src-tag">{CAP_PL[p] ?? p}</span>)}{c.policies.map(p => <span key={p} className="src-tag pol">{POLICY_PL[p]}</span>)}</span>
        </button></li>))}</ul>
    </section>
  );
}

function SourceDetail({ source, onRemoved }: { source: SourceConfig; onRemoved(): void }) {
  const m = sourceManager();
  const c = m.connectors().find(x => x.id === source.connector) as ConnectorDef | undefined;
  const [name, setName] = useState(source.name);
  const [cfg, setCfg] = useState<Record<string, string>>(source.config);
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [layers, setLayers] = useState<{ name: string; title: string }[] | null>(null);
  if (!c) return <Banner tone="danger">Nieznany łącznik {source.connector}. Usuń to źródło.</Banner>;
  const dirty = name !== source.name || JSON.stringify(cfg) !== JSON.stringify(source.config) || Object.values(secret).some(Boolean);
  const save = () => {
    m.update(source.id, { name: name.trim() || c.title, config: cfg });
    for (const [k, v] of Object.entries(secret)) if (v) m.setSecret(source.id, k, v.trim());
    setSecret({});
  };
  const runTest = async () => { if (dirty) save(); setTesting(true); try { setTest(await m.test(source.id)); } finally { setTesting(false); } };
  const fetchLayers = async () => {
    try {
      const r = await fetch(capabilitiesUrl(cfg.url, 'WMS'), { mode: 'cors' });
      setLayers(parseWmsLayers(await r.text()));
    } catch { setLayers([]); setTest({ ok: false, message: 'Nie udało się pobrać listy warstw (CORS lub brak sieci). Wpisz nazwy ręcznie.' }); }
  };
  const info = m.info(source.id);
  return (
    <section aria-label={`Źródło ${source.name}`} className="src-form">
      <div className="src-row"><span className="src-prov">{PROVIDER_PL[c.provider]} · {c.title}</span></div>
      <p className="src-meta">{c.description}</p>
      <Input label="Nazwa źródła" value={name} onChange={e => setName(e.target.value)} />
      {c.fields.map(f => f.kind === 'secret' ? (
        <Input key={f.key} type="password" autoComplete="off" label={`${f.label}${m.hasSecret(source.id, f.key) ? ' (zapisany)' : ''}`} hint={f.help} value={secret[f.key] ?? ''} placeholder={m.hasSecret(source.id, f.key) ? '••••••••' : ''} onChange={e => setSecret(s => ({ ...s, [f.key]: e.target.value }))} />
      ) : f.kind === 'select' ? (
        <Select key={f.key} label={f.label} value={cfg[f.key] ?? ''} onChange={v => setCfg(x => ({ ...x, [f.key]: v }))} options={f.options ?? []} />
      ) : (
        <div key={f.key}>
          <Input label={f.label} hint={f.help} inputMode={f.kind === 'number' ? 'decimal' : undefined} value={cfg[f.key] ?? ''} onChange={e => setCfg(x => ({ ...x, [f.key]: e.target.value }))} />
          {f.key === 'layers' && cfg.url && <Button size="sm" variant="ghost" onClick={fetchLayers}>Pobierz listę warstw</Button>}
          {f.key === 'layers' && layers && !!layers.length && <div className="src-layers" role="group" aria-label="Warstwy usługi">{layers.slice(0, 80).map(l => {
            const on = (cfg.layers ?? '').split(',').map(s => s.trim()).includes(l.name);
            return <label key={l.name}><input type="checkbox" checked={on} onChange={e => setCfg(x => { const cur = (x.layers ?? '').split(',').map(s => s.trim()).filter(Boolean); return { ...x, layers: (e.target.checked ? [...cur, l.name] : cur.filter(n => n !== l.name)).join(',') }; })} />{l.title} <code>{l.name}</code></label>;
          })}</div>}
        </div>
      ))}
      {m.hasSecret(source.id, 'apiKey') && <Button size="sm" variant="ghost" onClick={() => m.setSecret(source.id, 'apiKey', null)}>Usuń zapisany klucz z tej przeglądarki</Button>}
      <div className="src-row">
        <Button variant="primary" onClick={save} disabled={!dirty}>Zapisz</Button>
        <Button onClick={runTest} loading={testing}>Testuj połączenie</Button>
        <label className="src-check"><input type="checkbox" checked={source.enabled} onChange={e => m.update(source.id, { enabled: e.target.checked })} />Włączone</label>
        <span className="src-grow" />
        <Button variant="danger" onClick={() => { m.remove(source.id); onRemoved(); }}>Usuń źródło</Button>
      </div>
      {(test ?? (source.lastTest ? { ok: source.lastTest.ok, message: `${source.lastTest.message} (${source.lastTest.at.slice(0, 16).replace('T', ' ')})` } : null)) && (
        <Banner tone={(test ?? source.lastTest)!.ok ? 'success' : 'danger'}>{(test ?? { message: `${source.lastTest!.message} (${source.lastTest!.at.slice(0, 16).replace('T', ' ')})` }).message}{test?.cors === 'blocked' ? ' Przeglądarka blokuje zapytania o dane (CORS) – użyj importu z pliku.' : ''}</Banner>
      )}
      <dl className="src-dl">
        <dt>Dostarcza</dt><dd>{c.provides.map(p => CAP_PL[p] ?? p).join(', ')}</dd>
        <dt>Tryby</dt><dd>{c.policies.map(p => POLICY_PL[p]).join(' · ')}</dd>
        <dt>Atrybucja</dt><dd>{info?.attribution || '—'}</dd>
        <dt>Licencja</dt><dd>{c.licence}</dd>
        <dt>Przechowywanie</dt><dd>{c.cache.note}</dd>
        <dt>Warunki</dt><dd>{c.terms} {c.termsUrl && <a href={c.termsUrl} target="_blank" rel="noreferrer">Pełne warunki</a>}</dd>
        {c.corsNote && <><dt>Dostęp z przeglądarki</dt><dd>{c.corsNote}</dd></>}
      </dl>
    </section>
  );
}

/** Compact picker of configured sources for a capability (for "Nowy składnik → ze źródła" and editors). */
export function SourcePicker({ capability, value, onChange, label = 'Źródło danych', readyOnly }: { capability: string; value: string; onChange(id: string): void; label?: string; readyOnly?: boolean }) {
  const m = sourceManager();
  const [rev, setRev] = useState(0);
  useEffect(() => m.subscribe(() => setRev(r => r + 1)), [m]);
  const list = useMemo(() => m.list(capability as never, readyOnly ? { readyOnly: true } : undefined), [m, rev, capability, readyOnly]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <Select label={label} value={value} onChange={onChange} placeholder="— wybierz —" options={list.map(s => ({ value: s.id, label: `${s.name}${s.ready ? '' : ' (wymaga konfiguracji)'}`, disabled: !s.ready }))} />;
}

export default SourcesPage;
