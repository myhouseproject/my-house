// Jednorazowa migracja: eksport document/1 (Python) → folder projektu document/2 (../project).
// Użycie: python scripts/export_document.py --output /tmp/v1.json && npx vite-node scripts/migrate.ts /tmp/v1.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { migrate, type V1Doc } from '../src/doc/migrate';
import { toFiles } from '../src/doc/yaml';

const input = process.argv[2] ?? '/tmp/v1.json', out = new URL('../../project/', import.meta.url);
const { doc, report } = migrate(JSON.parse(readFileSync(input, 'utf8')) as V1Doc);
mkdirSync(out, { recursive: true });
for (const [name, text] of Object.entries(toFiles(doc))) writeFileSync(new URL(name, out), text);
console.log(JSON.stringify(report, null, 1));
