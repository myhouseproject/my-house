// my-house entry: the R0 platform shell over the local-first runtime (browser store, engine, built-in types).
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShellApp } from './shell/main';
import type { Runtime } from './runtime';
import type { TypeRegistry } from './sdk/plugin';

function Boot() {
  const [app, setApp] = useState<{ runtime: Runtime; registry: TypeRegistry } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    import('./boot').then(m => m.boot()).then(setApp).catch(e => setError(String(e?.message ?? e)));
  }, []);
  if (error) return <div style={{ padding: 32, font: '14px Inter, sans-serif' }}>Nie udało się uruchomić aplikacji: {error}</div>;
  if (!app) return <div style={{ padding: 32, font: '14px Inter, sans-serif', color: '#6B7280' }}>Uruchamiam my-house…</div>;
  return <ShellApp runtime={app.runtime} registry={app.registry} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boot /></StrictMode>);
