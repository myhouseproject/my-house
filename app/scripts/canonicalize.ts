// Zapisuje folder projektu w postaci kanonicznej (po ręcznej edycji YAML) i stempluje świeżość elementów.
// Użycie: npx vite-node scripts/canonicalize.ts [--stamp]
import { readFileSync, writeFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { fromFiles, toFiles, PROJECT_FILES, type ProjectFiles } from '../src/doc/yaml';
import { stampRefresh, type Manifest } from '../src/doc/workspace';

const dir = new URL('../../project/', import.meta.url);
const files = Object.fromEntries(PROJECT_FILES.map(f => [f, readFileSync(new URL(f, dir), 'utf8')])) as ProjectFiles;
let doc = fromFiles(files);
if (process.argv.includes('--stamp')) {
  const manifest = (yaml.load(readFileSync(new URL('../../sources/manifest.yaml', import.meta.url), 'utf8')) as { sources: Manifest }).sources;
  doc = stampRefresh(doc, doc.items.map(i => i.id), manifest, new Date().toISOString().slice(0, 10));
}
for (const [name, text] of Object.entries(toFiles(doc))) writeFileSync(new URL(name, dir), text);
console.log('ok', doc.items.length, 'elementów,', doc.specs.length, 'specyfikacji');
