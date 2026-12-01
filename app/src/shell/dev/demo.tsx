// Shell demo entry (app/shell-demo.html): ShellApp on the fake in-memory runtime and registry. Synthetic data only.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ShellApp } from '../main';
import { createFakeRuntime } from './fakeRuntime';
import { createFakeRegistry } from './fakeRegistry';

const registry = createFakeRegistry();
const runtime = createFakeRuntime(registry);
if (!location.hash) location.hash = '#/home';
createRoot(document.getElementById('root')!).render(<StrictMode><ShellApp runtime={runtime} registry={registry} /></StrictMode>);
