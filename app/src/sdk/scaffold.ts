// Plugin template: generates a working trivial component type that passes the conformance kit
// (manifest, one part schema, one output on an existing contract, one command, lazy editor, fixtures, test).
// CLI: `cd app && npx vite-node scripts/new-type.ts <name> [--pl "Nazwa"] [--en "Name"] [--category library]`.
import type { Category } from './types';
import { CATEGORIES } from './manifest';

export interface ScaffoldOptions { pl?: string; en?: string; category?: Category; icon?: string }

export const NAME_RE = /^[a-z][a-z0-9]*$/;
const camel = (s: string) => s.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const pascal = (s: string) => camel(s).replace(/^./, c => c.toUpperCase());
const q = (s: string) => JSON.stringify(s);

/** Files of a new type, keyed by path relative to app/src/types/<name>/. */
export function generateTypeFiles(name: string, opts: ScaffoldOptions = {}): Record<string, string> {
  if (!NAME_RE.test(name)) throw new Error(`Type name must match ${NAME_RE} (e.g. "heating"), got "${name}"`);
  const category = opts.category ?? 'library';
  if (!(CATEGORIES as readonly string[]).includes(category)) throw new Error(`Unknown category ${category} (one of ${CATEGORIES.join(', ')})`);
  const P = pascal(name), part = `${name}.yaml`;
  const pl = opts.pl ?? P, en = opts.en ?? P, icon = opts.icon ?? 'M4 5h16v14H4zM8 9h8M8 13h5';
  return {
    'model.ts': `// ${en} – part schema; the published payload is the shared contract type (Table@1, app/src/contracts).
import { z } from 'zod';

export const PART = ${q(part)};
export const ICON = ${q(icon)};

export const Entry = z.object({ key: z.string().regex(/^[A-Za-z0-9_.-]+$/), label: z.string().min(1), value: z.number() });
export const ${P}Part = z.object({ title: z.string(), entries: z.array(Entry) });
export type ${P}Part = z.infer<typeof ${P}Part>;

/** Table@1 payload: typed columns, rows { id, cells }, totals keyed by column id. */
export type { Table } from '../../contracts';
`,
    'commands.ts': `import { z } from 'zod';
import { defineCommand, readPart, withPart } from '../../sdk';
import { PART, type ${P}Part } from './model';

/** Deterministic key: 'e<n>' with the first free n (no Date / random in commands). */
const nextKey = (p: ${P}Part) => { let n = p.entries.length + 1; while (p.entries.some(e => e.key === 'e' + n)) n++; return 'e' + n; };

export const addEntry = defineCommand<{ label: string; value: number }>({
  type: ${q(name + '.addEntry')},
  schema: z.object({ label: z.string().min(1), value: z.number().finite() }),
  update: (_ctx, parts, p) => {
    const cur = readPart<${P}Part>(parts, PART);
    return withPart(parts, PART, { ...cur, entries: [...cur.entries, { key: nextKey(cur), label: p.label.trim(), value: p.value }] });
  },
  describe: (p, l) => (l === 'pl' ? \`Dodaj „\${p.label}”\` : \`Add “\${p.label}”\`),
  examples: () => [{ label: 'Przykład / example', value: 42 }],
});

export const commands = [addEntry];
`,
    'compute.ts': `import type { OutputDef } from '../../sdk';
import { readPart } from '../../sdk';
import { PART, type ${P}Part, type Table } from './model';

/** Pure and deterministic: no Date, Math.random or network. */
export function table(p: ${P}Part): Table {
  return {
    title: p.title,
    columns: [
      { id: 'label', label: { pl: 'Pozycja', en: 'Item' }, type: 'string' },
      { id: 'value', label: { pl: 'Wartość', en: 'Value' }, type: 'number' },
    ],
    rows: p.entries.map(e => ({ id: e.key, cells: { label: e.label, value: e.value } })),
    totals: { label: '', value: p.entries.reduce((s, e) => s + e.value, 0) },
  };
}

export const outputs: Record<string, OutputDef> = {
  table: { dependsOn: { parts: [PART] }, compute: (_ctx, parts) => table(readPart<${P}Part>(parts, PART)) },
};
`,
    'fixtures.ts': `// Synthetic, anonymised fixtures (never real house data in the repository).
import type { ComponentTypePlugin, FixtureSet } from '../../sdk';
import { partRefs } from '../../sdk';

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [{
    name: 'two entries',
    component: {
      component: {
        schema: 'myhouse.component/1', id: ${q(name + '-demo')}, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: ${q(pl)},
        parts: partRefs(plugin), settings: {}, connectors: [],
        lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' } },
      },
      parts: { ${q(part)}: { title: 'Demo', entries: [{ key: 'e1', label: 'A', value: 1 }, { key: 'e2', label: 'B', value: 2.5 }] } },
    },
    inputs: {},
    expected: { table: {
      title: 'Demo',
      columns: [{ id: 'label', label: { pl: 'Pozycja', en: 'Item' }, type: 'string' }, { id: 'value', label: { pl: 'Wartość', en: 'Value' }, type: 'number' }],
      rows: [{ id: 'e1', cells: { label: 'A', value: 1 } }, { id: 'e2', cells: { label: 'B', value: 2.5 } }],
      totals: { label: '', value: 3.5 },
    } },
  }],
});
`,
    'editor.tsx': `// ${en} editor – loaded lazily. Reads parts/outputs from props; writes ONLY through dispatch.
import { useState } from 'react';
import type { EditorProps } from '../../sdk';
import { readPart } from '../../sdk';
import { L } from '../../sdk/ui';
import { PART, type ${P}Part, type Table } from './model';

export default function ${P}Editor({ component, outputs, locale, dispatch }: EditorProps) {
  const t = L(locale);
  const part = readPart<${P}Part>(component.parts, PART);
  const table = outputs.table as Table | undefined;
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  return (
    <div className="page"><section className="card">
      <h2>{part.title || ${q(pl)}}</h2>
      <table className="items"><tbody>{part.entries.map(e => <tr key={e.key}><td>{e.label}</td><td className="r num">{e.value}</td></tr>)}</tbody>
        {table?.totals && <tfoot><tr><td>{t('Razem', 'Total')}</td><td className="r num">{table.totals.value}</td></tr></tfoot>}</table>
      <form className="add-row" onSubmit={e => { e.preventDefault(); const v = Number(value.replace(',', '.')); if (label.trim() && Number.isFinite(v)) { dispatch(${q(name + '.addEntry')}, { label, value: v }); setLabel(''); setValue(''); } }}>
        <input value={label} onChange={e => setLabel(e.target.value)} placeholder={t('Pozycja', 'Item')} aria-label={t('Pozycja', 'Item')} />
        <input value={value} onChange={e => setValue(e.target.value)} placeholder={t('Wartość', 'Value')} aria-label={t('Wartość', 'Value')} inputMode="decimal" />
        <button className="btn sm primary">{t('Dodaj', 'Add')}</button>
      </form>
    </section></div>);
}
`,
    'index.ts': `import { definePart, definePlugin, output } from '../../sdk';
import { commands } from './commands';
import { outputs } from './compute';
import { ICON, PART, ${P}Part } from './model';

const plugin = definePlugin({
  manifest: {
    id: ${q('myhouse.' + name)}, version: '0.1.0',
    name: { pl: ${q(pl)}, en: ${q(en)} },
    description: { pl: ${q(`${pl} – opis typu (uzupełnij).`)}, en: ${q(`${en} – describe the type.`)} },
    category: ${q(category)}, icon: ICON,
    ports: {
      inputs: [],
      outputs: [output('table', 'Table', { pl: 'Tabela', en: 'Table' })],
    },
    capabilities: ['compute'], maturity: 'preview',
  },
  definition: {
    parts: { [PART]: definePart(${P}Part) },
    create: () => ({ [PART]: { title: '', entries: [] } }),
  },
  outputs,
  commands,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: keeps synthetic data out of the boot chunk (docs/dev/editor-contract.md, Boot budget)
});

export default plugin;
`,
    [`${name}.test.ts`]: `import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { formatReport, runConformance } from '../../sdk/conformance';
import plugin from './index';
import type { Table } from './model';

describe(${q('myhouse.' + name)}, () => {
  it('passes the conformance kit', async () => {
    const report = await runConformance(plugin);
    expect(report.ok, formatReport(report)).toBe(true);
  });
  it('addEntry appends a row to the table', async () => {
    const c = (await plugin.fixtures!()).cases[0].component;
    const parts = applyCommand(plugin, c, ${q(name + '.addEntry')}, { label: 'C', value: 4 });
    expect((computeOutput(plugin, { ...c, parts }, 'table') as Table).totals?.value).toBe(7.5);
  });
});
`,
  };
}

/** Insert the import and registration of a new type at the @scaffold markers of sdk/catalog.ts. */
export function addToCatalog(catalogSource: string, name: string): string {
  const ident = camel(name) + 'Type';
  if (catalogSource.includes(`'../types/${name}'`)) throw new Error(`catalog.ts already imports types/${name}`);
  if (!catalogSource.includes('// @scaffold:imports') || !catalogSource.includes('// @scaffold:plugins')) throw new Error('catalog.ts has no @scaffold markers');
  return catalogSource
    .replace('// @scaffold:imports', `import ${ident} from '../types/${name}';\n// @scaffold:imports`)
    .replace('  // @scaffold:plugins', `  ${ident},\n  // @scaffold:plugins`);
}
