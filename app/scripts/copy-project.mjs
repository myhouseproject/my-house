// Privacy (E37-F01-S01, owner decision 2026-12-01): the app no longer ships house data. It loads projects from the
// browser store (IndexedDB) or from an imported bundle (.myhouse.json). This script only removes a stale
// public/project/ left by older builds so it can never end up in dist/ again.
import { existsSync, rmSync } from 'node:fs';
const stale = new URL('../public/project/', import.meta.url);
if (existsSync(stale)) { rmSync(stale, { recursive: true, force: true }); console.log('removed stale public/project/ (house data is not part of the app)'); }
