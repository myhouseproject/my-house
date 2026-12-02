// Import boundary rules (system-design §6.3, R0-PLAN): what makes parallel plugin development safe.
//   types/<name>/**  may import: own folder, sdk/, contracts/, core/, and shared libraries (allowlist).
//                    never: another types/<other>, shell/, ui/, doc/, store/, engine/, runtime/, commands/, ds/.
//   kernel/**        pure TS: imports only kernel/, contracts/ and KERNEL_LIBS (no react/three/DOM); types may import kernel.
//   sdk/**           never imports shell/, ui/, doc/, store/, engine/, runtime/; only catalog.ts, pipeline.ts
//                    and tests may import types/* (the registry is how everybody else reaches types).
//   sdk/ui/kit/**    the one UI kit (ux-v2 S1a): imports nothing outside sdk/ and React (react, react-dom), so the
//                    shell and every component type can import it.
// Node-only helper (used by tests and scripts; not part of the browser bundle).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';
import ts from 'typescript';

export const SHARED_LIBS = ['react', 'react-dom', 'react/jsx-runtime', 'three', 'zod', 'js-yaml', 'pdfjs-dist'];
/** kernel/: pure TS. Geometry libraries are added here by the tech lead only. */
export const KERNEL_LIBS = ['zod'];
const TEST_LIBS = ['vitest', 'node:fs', 'node:path', 'node:url', 'node:os'];
const NODE_ONLY = new Set(['boundaries.ts', 'scaffold.ts']);   // node-side helpers (tests, scripts)
const FORBIDDEN_FOR_TYPES = ['shell', 'ui', 'doc', 'store', 'engine', 'runtime', 'commands', 'ds', 'migrate', 'App.tsx', 'main.tsx'];
const FORBIDDEN_FOR_SDK = ['shell', 'ui', 'doc', 'store', 'engine', 'runtime', 'commands', 'ds', 'migrate'];
/** Packages the UI kit may import (React only). */
export const KIT_LIBS = ['react', 'react-dom', 'react/jsx-runtime'];
const SDK_MAY_IMPORT_TYPES = new Set(['catalog.ts', 'pipeline.ts', 'scaffold.ts']);
/** Test-only sdk helpers that drive the real bus and canonical YAML (never exported from sdk/index.ts). */
const SDK_TEST_HELPERS = new Map([['fuzz.ts', ['commands', 'store']], ['cells.ts', ['engine']]]);   // cells.ts: re-export of pure engine/cells.ts

export interface Violation { file: string; spec: string; rule: string }

/** Every module specifier in a source file (static imports/exports, side-effect, dynamic import(), require()),
 *  using the TypeScript scanner so strings and comments never produce false positives. */
export function importsOf(source: string): string[] {
  return ts.preProcessFile(source, true, true).importedFiles.map(f => f.fileName);
}

/** Value (non-type) static imports and re-exports of a module file – what a bundler pulls in eagerly; dynamic
 *  import() and `import type` are left out (boot budget guard, sdk/bootgraph.test.ts). */
export function staticImports(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
  const out: string[] = [];
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) {
      const c = st.importClause;
      if (c?.isTypeOnly) continue;
      const named = c?.namedBindings;
      if (c && !c.name && named && ts.isNamedImports(named) && named.elements.length && named.elements.every(e => e.isTypeOnly)) continue;
      out.push((st.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && !st.isTypeOnly) out.push((st.moduleSpecifier as ts.StringLiteral).text);
  }
  return out;
}

const isTest = (f: string) => /\.test\.tsx?$/.test(f);
const pkgName = (spec: string) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

/** Check one file (path relative to app/src, '/'-separated) given its source. */
export function checkFile(file: string, source: string): Violation[] {
  const out: Violation[] = [];
  const parts = file.split('/');
  const area = parts[0];
  if (area !== 'types' && area !== 'sdk' && area !== 'kernel') return out;
  const kit = file.startsWith('sdk/ui/kit/');
  for (const spec of importsOf(source)) {
    if (kit) {
      if (!spec.startsWith('.')) {
        if (!(KIT_LIBS.includes(spec) || KIT_LIBS.includes(pkgName(spec)) || (isTest(file) && (TEST_LIBS.includes(spec) || TEST_LIBS.includes(pkgName(spec))))))
          out.push({ file, spec, rule: `sdk/ui/kit imports only React (${KIT_LIBS.join(', ')}) and sdk/ – package "${pkgName(spec)}" not allowed` });
      } else {
        const t = normalize(join(dirname(file), spec)).split(sep).join('/');
        if (!t.startsWith('sdk/')) out.push({ file, spec, rule: `sdk/ui/kit imports nothing outside sdk/ and React (got ${t.split('/')[0]}/)` });
      }
    }
    if (!spec.startsWith('.')) {
      const pkg = pkgName(spec);
      if (area === 'kernel') { if (!(KERNEL_LIBS.includes(pkg) || (isTest(file) && TEST_LIBS.includes(spec)))) out.push({ file, spec, rule: `kernel/ is pure TS: package "${pkg}" not allowed (allowed: ${KERNEL_LIBS.join(', ')})` }); continue; }
      const ok = SHARED_LIBS.includes(pkg) || SHARED_LIBS.includes(spec) || (isTest(file) && (TEST_LIBS.includes(spec) || TEST_LIBS.includes(pkg))) || (area === 'sdk' && NODE_ONLY.has(parts[1] ?? '') && (spec.startsWith('node:') || spec === 'typescript'));
      if (!ok) out.push({ file, spec, rule: `package "${pkg}" is not in the shared-library allowlist (${SHARED_LIBS.join(', ')})` });
      continue;
    }
    const target = normalize(join(dirname(file), spec)).split(sep).join('/');
    if (target.startsWith('..')) { out.push({ file, spec, rule: 'import leaves app/src' }); continue; }
    const tArea = target.split('/')[0];
    if (area === 'kernel') { if (!['kernel', 'contracts'].includes(tArea)) out.push({ file, spec, rule: `kernel/ may import only kernel/ and contracts/ (got ${tArea})` }); continue; }
    if (area === 'types') {
      const own = parts[1], tType = target.split('/')[1];
      if (tArea === 'types' && tType !== own) out.push({ file, spec, rule: `types/${own} must not import another type (types/${tType}) – couple through contracts` });
      else if (FORBIDDEN_FOR_TYPES.includes(tArea)) out.push({ file, spec, rule: `types/* must not import ${tArea}/ (allowed: sdk, contracts, core, shared libs)` });
      else if (tArea !== 'types' && !['sdk', 'contracts', 'core', 'kernel'].includes(tArea)) out.push({ file, spec, rule: `types/* may import only sdk, contracts, core (got ${tArea})` });
    } else {
      if (FORBIDDEN_FOR_SDK.includes(tArea) && !(SDK_TEST_HELPERS.get(parts[parts.length - 1])?.includes(tArea))) out.push({ file, spec, rule: `sdk/ must not import ${tArea}/` });
      if (tArea === 'types' && !SDK_MAY_IMPORT_TYPES.has(parts[parts.length - 1]) && !isTest(file)) out.push({ file, spec, rule: 'only sdk/catalog.ts (and pipeline/tests) may import types/* – everything else goes through the registry' });
    }
  }
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|mts)$/.test(n) ? [p] : []; });
}

/** Scan app/src/types and app/src/sdk. */
export function scanBoundaries(srcDir: string): Violation[] {
  return ['types', 'sdk', 'kernel'].flatMap(a => walk(join(srcDir, a))).filter(f => !f.endsWith('boundaries.test.ts')).flatMap(f => checkFile(relative(srcDir, f).split(sep).join('/'), readFileSync(f, 'utf8')));
}
