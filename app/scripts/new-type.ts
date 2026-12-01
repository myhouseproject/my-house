// Scaffold a new component type: `cd app && npx vite-node scripts/new-type.ts heating --pl "Ogrzewanie" --en "Heating" --category services`
// Writes app/src/types/<name>/ (manifest, part schema, output, command, lazy editor, fixtures, test) and registers
// it in app/src/sdk/catalog.ts. Then: `npx vitest run src/types/<name>` – the generated type passes conformance.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { addToCatalog, generateTypeFiles, type ScaffoldOptions } from '../src/sdk/scaffold';

const args = process.argv.slice(2);
const name = args.find(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'));
const flag = (k: string) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
if (!name) { console.error('usage: npx vite-node scripts/new-type.ts <name> [--pl "Nazwa"] [--en "Name"] [--category library] [--no-register]'); process.exit(1); }

const opts: ScaffoldOptions = { pl: flag('pl'), en: flag('en'), category: flag('category') as ScaffoldOptions['category'] };
const files = generateTypeFiles(name, opts);
const dir = new URL(`../src/types/${name}/`, import.meta.url);
if (existsSync(dir)) { console.error(`src/types/${name} already exists`); process.exit(1); }
mkdirSync(dir, { recursive: true });
for (const [path, content] of Object.entries(files)) writeFileSync(new URL(path, dir), content);
console.log(`created src/types/${name}/: ${Object.keys(files).join(', ')}`);

if (!args.includes('--no-register')) {
  const catalog = new URL('../src/sdk/catalog.ts', import.meta.url);
  writeFileSync(catalog, addToCatalog(readFileSync(catalog, 'utf8'), name));
  console.log('registered in src/sdk/catalog.ts');
}
console.log(`next: npx vitest run src/types/${name} && npx tsc -b`);
