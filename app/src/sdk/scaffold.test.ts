import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkFile } from './boundaries';
import { formatReport, runConformance } from './conformance';
import { addToCatalog, generateTypeFiles } from './scaffold';
import type { ComponentTypePlugin } from './types';

const NAME = 'zzscaffoldprobe';
const dir = fileURLToPath(new URL(`../types/${NAME}/`, import.meta.url));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('plugin template (scripts/new-type.ts)', () => {
  it('generates a type that respects the import boundaries and passes the conformance kit', async () => {
    const files = generateTypeFiles(NAME, { pl: 'Sonda', en: 'Probe', category: 'services' });
    expect(Object.keys(files).sort()).toEqual(['commands.ts', 'compute.ts', 'editor.tsx', 'fixtures.ts', 'index.ts', 'model.ts', `${NAME}.test.ts`].sort());
    for (const [f, src] of Object.entries(files)) expect(checkFile(`types/${NAME}/${f}`, src), f).toEqual([]);
    mkdirSync(dir, { recursive: true });
    for (const [f, src] of Object.entries(files)) writeFileSync(dir + f, src);
    const plugin = (await import(/* @vite-ignore */ `../types/${NAME}/index.ts`)).default as ComponentTypePlugin;
    expect(plugin.manifest).toMatchObject({ id: `myhouse.${NAME}`, name: { pl: 'Sonda', en: 'Probe' }, category: 'services' });
    const report = await runConformance(plugin);
    expect(report.ok, formatReport(report)).toBe(true);
  });
  it('registers the type at the catalog markers', () => {
    const src = readFileSync(new URL('./catalog.ts', import.meta.url), 'utf8');
    const out = addToCatalog(src, 'heating');
    expect(out).toContain("import heatingType from '../types/heating';\n// @scaffold:imports");
    expect(out).toContain('  heatingType,\n  // @scaffold:plugins');
    expect(() => addToCatalog(out, 'heating')).toThrow(/already/);
  });
  it('validates names and categories', () => {
    expect(() => generateTypeFiles('Heating')).toThrow(/must match/);
    expect(() => generateTypeFiles('heating', { category: 'misc' as never })).toThrow(/Unknown category/);
  });
});
