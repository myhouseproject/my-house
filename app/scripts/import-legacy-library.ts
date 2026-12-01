// Seed a Library from the private legacy tree (E31-F01-S02). The repository never holds this data: the script
// reads the legacy checkout given as argument and writes a library part file OUTSIDE the repo, ready for
// "Importuj plik biblioteki" in the Library editor (or `library.import` in a command file).
//
//   npx vite-node scripts/import-legacy-library.ts -- <legacy-root> <out.json|out.yaml> [--prices prices.csv] [--formats 120x60,120x120,120x280] [--no-textures]
//
// Reads: modules/06_interior/extracts/calacatta-tiles-catalog.yaml (Calacatta shortlist: actual sizes, thickness,
// finishes), modules/06_interior/extracts/bathroom-fixtures-catalog.yaml (ordered fittings) and
// assets/textures/tiles/atlas-*.json (+ .jpg textures, copied next to the output under import/textures/).
// The legacy extracts carry no prices: pass an owner-maintained CSV `id;amount;unit;date;source[;supplier[;status]]`.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { legacyToLibrary, parsePriceCsv, type LegacyAtlas, type LegacyFixtures, type LegacyTileCatalog } from '../src/types/library/legacy';

function usage(msg?: string): never {
  if (msg) console.error(msg);
  console.error('Usage: vite-node scripts/import-legacy-library.ts -- <legacy-root> <out.json|out.yaml> [--prices file.csv] [--formats 120x60,120x120] [--no-textures]');
  process.exit(2);
}

const args = process.argv.slice(2).filter(a => a !== '--');
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const noTex = args.includes('--no-textures'); if (noTex) args.splice(args.indexOf('--no-textures'), 1);
const pricesFile = flag('--prices'), formats = flag('--formats');
const [rootArg, outArg] = args;
if (!rootArg || !outArg) usage();
const root = resolve(rootArg), out = resolve(outArg);
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
if (!relative(repo, out).startsWith('..')) usage(`Refusing to write inside the code repository (${repo}) – house data stays outside. Use e.g. /tmp/library.json`);

const read = <T>(rel: string): T | undefined => { const p = join(root, rel); return existsSync(p) ? (yaml.load(readFileSync(p, 'utf8')) as T) : undefined; };
const tiles = read<LegacyTileCatalog>('modules/06_interior/extracts/calacatta-tiles-catalog.yaml');
const fixtures = read<LegacyFixtures>('modules/06_interior/extracts/bathroom-fixtures-catalog.yaml');
if (!tiles && !fixtures) usage(`No catalogue extracts under ${root}/modules/06_interior/extracts`);
const texDir = join(root, 'assets/textures/tiles');
const atlases: LegacyAtlas[] = existsSync(texDir) ? readdirSync(texDir).filter(f => f.endsWith('.json')).map(f => {
  const j = JSON.parse(readFileSync(join(texDir, f), 'utf8')) as Omit<LegacyAtlas, 'file'>;
  return { ...j, file: f.replace(/\.json$/, '.jpg') };
}).filter(a => existsSync(join(texDir, a.file))) : [];

const { library, warnings } = legacyToLibrary({ tiles, fixtures, atlases: noTex ? [] : atlases }, {
  ...(formats ? { formats: formats.split(',') } : {}),
  ...(pricesFile ? { prices: parsePriceCsv(readFileSync(resolve(pricesFile), 'utf8')) } : {}),
});

mkdirSync(dirname(out), { recursive: true });
if (!noTex) {
  const used = new Set(library.products.flatMap(p => p.assets.filter(a => a.kind === 'texture').map(a => a.blob)));
  for (const blob of used) {
    const dest = join(dirname(out), blob);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(texDir, blob.split('/').pop()!), dest);
  }
  if (used.size) console.log(`${used.size} texture(s) copied to ${join(dirname(out), 'import/textures')} – upload them to the Library product (Dołącz plik → tekstura) or keep the paths when importing a bundle.`);
}
const doc = { schema: 'myhouse.library-import/1', source: 'legacy catalogue extracts', library };
writeFileSync(out, /\.ya?ml$/i.test(out) ? yaml.dump(doc, { lineWidth: 140, noRefs: true }) : JSON.stringify(doc, null, 2) + '\n');
const tilesN = library.products.filter(p => p.category === 'tile').length, fixN = library.products.filter(p => p.category === 'fixture').length;
console.log(`Wrote ${out}: ${library.products.length} products (${tilesN} tiles, ${fixN} fittings), ${library.templates.length} template(s).`);
for (const w of warnings) console.warn('  ! ' + w);
