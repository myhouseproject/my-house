// my-house entry: the R0 platform shell over the local-first runtime (browser store, engine, built-in types).
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShellApp } from './shell/main';
import type { Runtime } from './runtime';
import { reloadIfStale } from './shell/staleBuild';
import type { TypeRegistry } from './sdk/plugin';

function Boot() {
  const [app, setApp] = useState<{ runtime: Runtime; registry: TypeRegistry } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    import('./boot').then(m => m.boot()).then(setApp).catch(e => { if (!reloadIfStale(e)) setError(String(e?.message ?? e)); });
  }, []);
  if (error) return <div style={{ padding: 32, font: '14px Inter, sans-serif' }}>Nie udało się uruchomić aplikacji: {error}</div>;
  if (!app) return <div style={{ padding: 32, font: '14px Inter, sans-serif', color: '#6B7280' }}>Uruchamiam my-house…</div>;
  return <ShellApp runtime={app.runtime} registry={app.registry} />;
}

// a lazy chunk renamed by a newer release: load the new version instead of a blank page
window.addEventListener('vite:preloadError', e => { if (reloadIfStale((e as Event & { payload?: unknown }).payload)) e.preventDefault(); });

createRoot(document.getElementById('root')!).render(<StrictMode><Boot /></StrictMode>);
