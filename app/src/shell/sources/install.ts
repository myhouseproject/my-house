// Installs the external data-source service (app/src/external) into the port used by component types
// (contracts/external.ts). Import this module once at shell boot – agent F: `import './sources/install'` in
// shell/main.tsx (INTERFACE_REQUESTS "R2 – G site-context", G-01). Idempotent.
import { externalSources, installExternalSources } from '../../contracts/external';
import { createExternalSources, type SourceManager } from '../../external';

let manager: SourceManager | undefined;

/** The browser-local source manager (creates and installs it on first use). */
export function sourceManager(): SourceManager {
  if (!manager) {
    manager = createExternalSources({ openManager: () => { if (typeof location !== 'undefined') location.hash = '#/sources'; } });
    if (!externalSources()) installExternalSources(manager);
  }
  return manager;
}

sourceManager();
