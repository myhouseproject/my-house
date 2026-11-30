// Kopiuje folder projektu (../project) do public/, skąd aplikacja wczytuje go w przeglądarce.
import { cpSync, rmSync } from 'node:fs';
const from = new URL('../../project/', import.meta.url), to = new URL('../public/project/', import.meta.url);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
// manifest źródeł (tylko do odczytu) – lista plików, sumy kontrolne, statusy
cpSync(new URL('../../sources/manifest.yaml', import.meta.url), new URL('_manifest.yaml', to));
console.log('project → public/project');
