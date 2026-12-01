// Authoring modes framework (docs/design/AUTHORING-MODES.md): YAML tab helpers, core.replacePart, importer registry
// (yaml-parts, csv-table incl. XLSX), mode provenance on changesets, defaults of authoringOf.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { z } from 'zod';
import { createRuntime } from '../../runtime/runtime';
import { MemoryStore } from '../../store/versioned';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryDraftStore } from '../../commands/drafts';
import { createEngine } from '../../engine/engine';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { createRegistry, defineCommand, definePart, definePlugin, withPart } from '../../sdk/define';
import { BUILTIN_TYPES } from '../../sdk/catalog';
import { output } from '../../sdk/ports';
import { importersFor, parseCsv, parseXlsx, rowsToTable, yamlPartsImporter, csvTableImporter } from '../../sdk/importers';
import { authoringOf } from '../../sdk/authoring';
import { fieldDocs, keysAt, toJsonSchema } from '../../sdk/schemaDoc';
import { toCanonicalYaml } from '../../store/yaml';
import { textEntry, writeZip } from '../../store/zip';
import { lineDiff, pathAtCursor } from './YamlPanel';

const enc = new TextEncoder();
let t = 0;
const runtimeWith = async (registry = createBuiltinRegistry()) => {
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine({ purityCheck: false }), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 3, 1, 0, 0, t++)).toISOString() });
  await rt.ready; const ws = await rt.createWorkspace({ name: 'Auth' }); return { rt, ws, registry };
};

describe('YAML tab helpers', () => {
  it('JSON schema docs and key completion from zod', () => {
    const S = z.object({ walls: z.array(z.object({ id: z.string(), thickness: z.number().int().min(10), kind: z.enum(['a', 'b']).optional() })), name: z.string().default('x') });
    const js = toJsonSchema(S);
    expect(js.required).toEqual(['walls']);
    expect(fieldDocs(js).map(d => `${d.path}:${d.type}`)).toContain('walls[].kind:a | b');
    expect(keysAt(js, ['walls'])).toEqual(['id', 'thickness', 'kind']);
    const text = 'walls:\n  - id: W1\n    thick';
    expect(pathAtCursor(text, text.length)).toEqual(['walls']);
    expect(lineDiff('a\nb\nc', 'a\nB\nc').map(r => r.op).join('')).toBe(' -+ ');
  });
});

describe('core.replacePart + mode provenance', () => {
  it('replaces one part (validated), one undo step, changeset meta.mode = yaml', async () => {
    const { rt, ws } = await runtimeWith();
    const id = rt.createComponent({ type: 'myhouse.schedule', name: 'Zestawienie' });
    const part = Object.keys(rt.component(id)!.parts)[0];
    const value = { ...(rt.component(id)!.parts[part] as object), title: 'Nowy tytuł' };
    const rx = rt as unknown as { transact(l: string, c: unknown[], m?: unknown): string };
    rx.transact('YAML', [{ type: 'core.replacePart', target: `${ws}/${id}`, payload: { path: part, value } }], { mode: 'yaml', source: part });
    expect((rt.component(id)!.parts[part] as { title: string }).title).toBe('Nowy tytuł');
    expect((rt.getSnapshot().undo.at(-1) as unknown as { meta: unknown }).meta).toEqual({ mode: 'yaml', source: part });
    expect(() => rt.dispatch({ type: 'core.replacePart', target: `${ws}/${id}`, payload: { path: part, value: { title: 5 } } })).toThrow();
    rt.dispatch({ type: 'core.renameComponent', target: `${ws}/${id}`, payload: { name: 'X' } } as never);
    expect((rt.getSnapshot().undo.at(-1) as unknown as { meta: { mode: string } }).meta.mode).toBe('form');
    rt.withMode({ mode: 'draw' }, () => rt.renameComponent(id, 'Y'));
    expect((rt.getSnapshot().undo.at(-1) as unknown as { meta: { mode: string } }).meta.mode).toBe('draw');
  });
});

describe('importer registry', () => {
  it('yaml-parts: a parts bundle for any type → createComponent + replacePart, applied as one changeset', async () => {
    const { rt, ws, registry } = await runtimeWith();
    const tmp = rt.createComponent({ type: 'myhouse.schedule', name: 'T' });
    const parts = rt.component(tmp)!.parts;
    const file = { name: 'zestawienie.yaml', bytes: enc.encode(toCanonicalYaml({ type: 'myhouse.schedule', name: 'Z pliku', parts })) };
    expect(importersFor(file, 'myhouse.schedule', registry.get('myhouse.schedule'))[0].importer.id).toBe('yaml-parts');
    const r = await yamlPartsImporter.parse(file, { state: rt.getSnapshot().current, registry, locale: 'pl' });
    expect(r.commands[0].type).toBe('core.createComponent');
    const before = rt.getSnapshot().undo.length;
    rt.transact('Import', r.commands as never);
    expect(rt.getSnapshot().undo.length).toBe(before + 1);
    expect(rt.component(r.focus!)?.component.name).toBe('Z pliku');
    await expect(yamlPartsImporter.parse({ name: 'x.yaml', bytes: enc.encode('foo: 1') }, { state: rt.getSnapshot().current, registry, target: { component: tmp }, locale: 'en' })).rejects.toThrow(/No myhouse.schedule parts/);
    void ws;
  });

  it('csv-table: CSV (semicolon, comma decimals) and XLSX → typed Table, handed to the type\'s tableCommand', async () => {
    expect(parseCsv('Nazwa;Ilość\n"Płytka; 60";12,5\nKlej;3\n')).toEqual([['Nazwa', 'Ilość'], ['Płytka; 60', '12,5'], ['Klej', '3']]);
    const tbl = rowsToTable(parseCsv('Nazwa;Ilość\nA;12,5\nB;3'));
    expect(tbl.columns).toEqual([{ id: 'nazwa', label: 'Nazwa', type: 'string' }, { id: 'ilosc', label: 'Ilość', type: 'number' }]);
    expect(tbl.rows[0].cells.ilosc).toBe(12.5);
    const xlsx = writeZip([textEntry('xl/sharedStrings.xml', '<sst><si><t>Nazwa</t></si><si><t>Ilość</t></si><si><t>Fuga</t></si></sst>'),
      textEntry('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>4</v></c></row></sheetData></worksheet>')]);
    expect(await parseXlsx(xlsx)).toEqual([['Nazwa', 'Ilość'], ['Fuga', '4']]);
    // a probe type declaring authoring.tableCommand
    const P = z.object({ table: z.unknown().optional() });
    const probe = definePlugin({
      manifest: { id: 'myhouse.tblprobe', version: '1.0.0', name: { pl: 'T', en: 'T' }, description: { pl: 'x', en: 'x' }, category: 'money', icon: 'M4 4h16v16H4z', ports: { inputs: [], outputs: [output('t', 'Table', { pl: 'T', en: 'T' })] }, capabilities: [], maturity: 'basic', authoring: { modes: ['file', 'form'], tableCommand: 'tblprobe.setTable' } },
      definition: { parts: { 'p.yaml': definePart(P) }, create: () => ({ 'p.yaml': {} }) },
      outputs: { t: { dependsOn: {}, compute: (_c, parts) => (parts['p.yaml'] as { table?: unknown }).table ?? { columns: [{ id: 'x', label: 'x', type: 'string' }], rows: [] } } },
      commands: [defineCommand<{ table?: unknown }>({ type: 'tblprobe.setTable', schema: z.object({ table: z.unknown() }), update: (_c, parts, p) => withPart(parts, 'p.yaml', { table: p.table }), describe: { pl: 'Tabela', en: 'Table' } })],
      ui: { editor: async () => ({ default: () => createElement('div') }) },
    });
    const { rt, registry } = await runtimeWith(createRegistry([...BUILTIN_TYPES, probe]));
    const file = { name: 'cennik.xlsx', bytes: xlsx };
    expect(importersFor(file, 'myhouse.tblprobe', probe).map(x => x.importer.id)).toEqual(['csv-table']);
    expect(importersFor(file, 'myhouse.floorplan', registry.get('myhouse.floorplan')).map(x => x.importer.id)).toEqual([]);
    const r = await csvTableImporter.parse(file, { state: rt.getSnapshot().current, registry, target: { type: 'myhouse.tblprobe' }, locale: 'pl' });
    rt.transact('Import', r.commands as never);
    await rt.idle();
    expect((rt.getSnapshot().outputs[r.focus!].t as { rows: unknown[] }).rows).toHaveLength(1);
    expect(authoringOf(probe, true)).toEqual(['file', 'yaml', 'form']);
  });

  it('authoringOf defaults: YAML + form for all, drawing for editors', () => {
    const reg = createBuiltinRegistry();
    expect(authoringOf(reg.get('myhouse.floorplan')!)).toEqual(['yaml', 'draw', 'form']);
    for (const p of reg.list()) expect(authoringOf(p).length).toBeGreaterThanOrEqual(2);
  });
});
