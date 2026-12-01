// Merge several result JSON files into one: node merge.mjs out.json a.json b.json …
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [out, ...ins] = process.argv.slice(2);
const results = {};
for (const f of ins) if (existsSync(f)) Object.assign(results, JSON.parse(readFileSync(f, 'utf8')).results ?? {});
writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
