// Node helpers shared by build-bundle.ts and cli.ts: read a legacy my-house checkout (project/*.yaml + sources/manifest.yaml).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { PROJECT_FILES, type ProjectFiles } from '../src/doc/yaml';
import { migrateLegacy, type MigrationResult } from '../src/migrate/legacy';

export function readLegacy(root: string): { projectFiles: Partial<ProjectFiles>; manifestYaml?: string; readFile: (p: string) => Uint8Array | undefined } {
  const abs = resolve(root);
  const projectFiles: Partial<ProjectFiles> = {};
  for (const f of PROJECT_FILES) { const p = join(abs, 'project', f); if (existsSync(p)) projectFiles[f] = readFileSync(p, 'utf8'); }
  if (!projectFiles['project.yaml']) throw new Error(`${abs}: project/project.yaml not found – not a legacy my-house checkout`);
  const manifestPath = join(abs, 'sources', 'manifest.yaml');
  return {
    projectFiles,
    manifestYaml: existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : undefined,
    readFile(p: string) {
      const f = resolve(abs, p);
      if (relative(abs, f).startsWith('..') || f === abs) return undefined;      // never read outside the checkout
      return existsSync(f) && statSync(f).isFile() ? new Uint8Array(readFileSync(f)) : undefined;
    },
  };
}

export function migrateCheckout(root: string, opts: { at?: string; includeUnreferenced?: boolean } = {}): Promise<MigrationResult> {
  return migrateLegacy({ ...readLegacy(root), at: opts.at ?? new Date().toISOString(), includeUnreferenced: opts.includeUnreferenced });
}

/** True when `path` lies inside `dir` (used to refuse writing house data into a repository). */
export function isInside(path: string, dir: string): boolean {
  const r = relative(resolve(dir), resolve(path));
  return r === '' || (!r.startsWith('..') && !r.startsWith(sep) && !/^[A-Za-z]:/.test(r));
}

/** Walk up from `start` to the nearest git repository root (undefined when none). */
export function gitRoot(start: string): string | undefined {
  let d = resolve(start);
  for (;;) {
    if (existsSync(join(d, '.git'))) return d;
    const up = resolve(d, '..');
    if (up === d) return undefined;
    d = up;
  }
}
