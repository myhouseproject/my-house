// my-house entry: the R0 platform shell over the local-first runtime (browser store, engine, built-in types).
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShellApp } from './shell/main';
import { createBrowserRuntime, type Runtime } from './runtime';
import { createEngine } from './engine';
import { createBuiltinRegistry } from './sdk/catalog';

const registry = createBuiltinRegistry();

function Boot() {
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    createBrowserRuntime({ registry, engine: createEngine(), locale: 'pl' }).then(setRuntime).catch(e => setError(String(e?.message ?? e)));
  }, []);
  if (error) return <div style={{ padding: 32, font: '14px Inter, sans-serif' }}>Nie udało się uruchomić aplikacji: {error}</div>;
  if (!runtime) return <div style={{ padding: 32, font: '14px Inter, sans-serif', color: '#6B7280' }}>Uruchamiam my-house…</div>;
  return <ShellApp runtime={runtime} registry={registry} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boot /></StrictMode>);
