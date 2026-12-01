// Importer registry (authoring mode "File", docs/design/AUTHORING-MODES.md): a type (or the platform) registers
//   { id, label, kinds: ['dxf','csv',…], types: ['myhouse.floorplan'] | ['*'], sniff(file) → 0..1, parse(file, ctx) }
// parse() returns a PREVIEW and the COMMANDS to apply as ONE changeset (the shell runs runtime.transact with mode
// 'file' and keeps the file as evidence in a Documents component). Pure functions apart from async decoding.
// Two generic importers ship with the platform:
//   - 'yaml-parts': a YAML/JSON bundle of parts ({ parts: { 'walls.yaml': … } } or { 'walls.yaml': … }) for ANY type –
//     validated against the type's part schemas, applied with core.replacePart;
//   - 'csv-table': CSV/TSV/XLSX → a Table@1 (typed columns, rows) handed to the type's `authoring.tableCommand`.
import { authoringDecl } from './authoring';
import type { ComponentTypePlugin, TypeRegistry } from './plugin';
import type { Json, ProjectState } from '../core/model';

export interface ImportFile { name: string; mime?: string; bytes: Uint8Array }
export interface ImportContext {
  state: ProjectState | null;
  registry: TypeRegistry;
  /** Existing target component (import INTO it) – or a type id for a new component. */
  target?: { component: string } | { type: string };
  locale: 'pl' | 'en';
}
export interface ImportPreview {
  summary: string;
  /** Optional table preview (first rows). */
  columns?: string[];
  rows?: (string | number | null)[][];
  warnings?: string[];
}
export interface ImportResult {
  preview: ImportPreview;
  commands: { type: string; target: string; payload: Json }[];
  /** Component to open afterwards. */
  focus?: string;
  /** Source reference for provenance ('plan.dxf', 'cennik.xlsx#Arkusz1'). */
  source: string;
}
export interface Importer {
  id: string;
  label: { pl: string; en: string };
  kinds: string[];                                   // file extensions without dot
  types: string[];                                   // target type ids, '*' = any type
  /** Confidence 0..1 that this importer reads the file (extension, MIME, first bytes). */
  sniff(file: ImportFile): number;
  parse(file: ImportFile, ctx: ImportContext): Promise<ImportResult>;
}

const registry = new Map<string, Importer>();
export function registerImporter(imp: Importer): void { registry.set(imp.id, imp); }
export const listImporters = (): Importer[] => [...registry.values()];
export const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');

/** Importers that can read `file` into components of `typeId` (or any type when omitted), best first. */
export function importersFor(file: ImportFile | null, typeId?: string, plugin?: ComponentTypePlugin): { importer: Importer; score: number }[] {
  const declared = new Set(authoringDecl(plugin?.manifest)?.importers ?? []);
  return listImporters()
    .filter(i => !typeId || i.types.includes('*') || i.types.includes(typeId) || declared.has(i.id))
    .filter(i => i.id !== 'csv-table' || !typeId || !!authoringDecl(plugin?.manifest)?.tableCommand)
    .map(i => ({ importer: i, score: file ? i.sniff(file) : 0.5 }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
}
/** Does any importer target this type (for the "z pliku" mode)? */
export const typeHasImporter = (typeId: string, plugin?: ComponentTypePlugin): boolean => importersFor(null, typeId, plugin).length > 0;

const dec = new TextDecoder();
const head = (f: ImportFile, n = 64) => dec.decode(f.bytes.slice(0, n));

// ---------------------------------------------------------------- YAML/JSON bundle of parts

function newId(state: ProjectState | null, base: string): string {
  const taken = new Set(Object.keys(state?.components ?? {}));
  const slug = base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'import';
  let id = slug, i = 2;
  while (taken.has(id)) id = `${slug}-${i++}`;
  return id;
}

export const yamlPartsImporter: Importer = {
  id: 'yaml-parts',
  label: { pl: 'Części składnika (YAML/JSON)', en: 'Component parts (YAML/JSON)' },
  kinds: ['yaml', 'yml', 'json'], types: ['*'],
  sniff: f => (['yaml', 'yml', 'json'].includes(extOf(f.name)) ? 0.9 : /^\s*[{[]|^[\w.-]+:\s/m.test(head(f)) ? 0.3 : 0),
  async parse(f, ctx) {
    const text = dec.decode(f.bytes);
    const doc = (extOf(f.name) === 'json' ? JSON.parse(text) : (await import('js-yaml')).load(text)) as Record<string, unknown> | null;
    if (!doc || typeof doc !== 'object') throw new Error(ctx.locale === 'pl' ? 'Plik nie zawiera obiektu YAML/JSON.' : 'The file holds no YAML/JSON object.');
    const typeId = 'component' in (ctx.target ?? {}) ? ctx.state?.components[(ctx.target as { component: string }).component]?.component.type.id
      : (ctx.target as { type?: string } | undefined)?.type ?? (typeof (doc as { type?: unknown }).type === 'string' ? (doc as { type: string }).type : (doc as { type?: { id?: string } }).type?.id);
    const plugin = typeId ? ctx.registry.get(typeId) : undefined;
    if (!plugin) throw new Error(ctx.locale === 'pl' ? 'Nieznany typ składnika – wskaż składnik albo podaj `type:` w pliku.' : 'Unknown component type – pick a component or give `type:` in the file.');
    const parts = (doc.parts && typeof doc.parts === 'object' ? doc.parts : doc) as Record<string, unknown>;
    const warnings: string[] = [], use: Record<string, Json> = {};
    for (const [path, decl] of Object.entries(plugin.definition.parts)) {
      if (!(path in parts)) continue;
      const r = decl.schema.safeParse(parts[path]);
      if (!r.success) throw new Error(`${path}: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);
      use[path] = r.data as Json;
    }
    for (const k of Object.keys(parts)) if (!(k in plugin.definition.parts) && k !== 'type' && k !== 'name') warnings.push(`${k}: ${ctx.locale === 'pl' ? 'nieznana część – pominięta' : 'unknown part – skipped'}`);
    if (!Object.keys(use).length) throw new Error(ctx.locale === 'pl' ? `Brak części typu ${plugin.manifest.id} w pliku.` : `No ${plugin.manifest.id} parts in the file.`);
    const ws = ctx.state?.workspace.id ?? '';
    let comp: string;
    const commands: ImportResult['commands'] = [];
    if (ctx.target && 'component' in ctx.target) comp = ctx.target.component;
    else {
      const name = typeof doc.name === 'string' ? doc.name : f.name.replace(/\.[^.]+$/, '');
      comp = newId(ctx.state, name);
      commands.push({ type: 'core.createComponent', target: `${ws}/` as string, payload: { id: comp, type: plugin.manifest.id, name } });
    }
    for (const [path, value] of Object.entries(use)) commands.push({ type: 'core.replacePart', target: `${ws}/${comp}`, payload: { path, value } });
    return { preview: { summary: `${plugin.manifest.name[ctx.locale]}: ${Object.keys(use).join(', ')}`, warnings }, commands, focus: comp, source: f.name };
  },
};

// ---------------------------------------------------------------- CSV / TSV / XLSX → Table@1

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const delim = (first.match(/\t/g)?.length ?? 0) > 0 ? '\t' : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** Minimal XLSX reader: first worksheet, shared strings, numbers and inline strings (no formulas evaluated). */
export async function parseXlsx(bytes: Uint8Array): Promise<string[][]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('XLSX: not a ZIP file');
  let p = v.getUint32(eocd + 16, true);
  const count = v.getUint16(eocd + 10, true);
  for (let n = 0; n < count; n++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.slice(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet1\.xml)$/.test(name)) continue;
    const lnl = v.getUint16(off + 26, true), lxl = v.getUint16(off + 28, true);
    const data = bytes.slice(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    files.set(name, method === 8 ? await inflateRaw(data) : data);
  }
  const unx = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const shared = [...dec.decode(files.get('xl/sharedStrings.xml') ?? new Uint8Array()).matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => unx([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  const sheet = dec.decode(files.get('xl/worksheets/sheet1.xml') ?? new Uint8Array());
  if (!sheet) throw new Error('XLSX: no first worksheet');
  const col = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] ?? '';
      const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1] ?? '';
      const tp = attrs.match(/t="(\w+)"/)?.[1];
      const val = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? body.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
      row[ref ? col(ref) : row.length] = tp === 's' ? shared[Number(val)] ?? '' : unx(val);
    }
    rows.push(Array.from(row, x => x ?? ''));
  }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

const num = (s: string): number | null => { const t = s.replace(/\s| /g, '').replace(/,(?=\d+$)/, '.'); return t !== '' && /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(t) ? Number(t) : null; };
const colId = (label: string, i: number, taken: Set<string>) => {
  let id = label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `c${i + 1}`;
  while (taken.has(id)) id += '_';
  taken.add(id); return id;
};

/** Rows (first = header) → Table@1 payload with typed columns. */
export function rowsToTable(rows: string[][], title?: string): { title?: string; columns: { id: string; label: string; type: 'string' | 'number' }[]; rows: { id: string; cells: Record<string, string | number | null> }[] } {
  const [hdr = [], ...body] = rows;
  const taken = new Set<string>();
  const width = Math.max(hdr.length, ...body.map(r => r.length));
  const columns = Array.from({ length: width }, (_, i) => {
    const label = (hdr[i] ?? '').trim() || `Kolumna ${i + 1}`;
    const vals = body.map(r => (r[i] ?? '').trim()).filter(Boolean);
    return { id: colId(label, i, taken), label, type: (vals.length && vals.every(x => num(x) !== null) ? 'number' : 'string') as 'string' | 'number' };
  });
  return {
    ...(title ? { title } : {}), columns,
    rows: body.map((r, n) => ({ id: `r${n + 1}`, cells: Object.fromEntries(columns.map((c, i) => { const raw = (r[i] ?? '').trim(); return [c.id, raw === '' ? null : c.type === 'number' ? num(raw) : raw]; })) })),
  };
}

export const csvTableImporter: Importer = {
  id: 'csv-table',
  label: { pl: 'Tabela (CSV/XLSX)', en: 'Table (CSV/XLSX)' },
  kinds: ['csv', 'tsv', 'txt', 'xlsx'], types: ['*'],
  sniff: f => { const e = extOf(f.name); return e === 'csv' || e === 'tsv' || e === 'xlsx' ? 0.9 : e === 'txt' && /[;,\t]/.test(head(f, 200)) ? 0.4 : 0; },
  async parse(f, ctx) {
    const rows = extOf(f.name) === 'xlsx' ? await parseXlsx(f.bytes) : parseCsv(dec.decode(f.bytes));
    if (rows.length < 1) throw new Error(ctx.locale === 'pl' ? 'Plik nie zawiera wierszy.' : 'The file has no rows.');
    const table = rowsToTable(rows, f.name.replace(/\.[^.]+$/, ''));
    const comp = ctx.target && 'component' in ctx.target ? ctx.target.component : undefined;
    const lc = comp ? ctx.state?.components[comp] : undefined;
    const plugin = lc ? ctx.registry.get(lc.component.type.id) : ctx.target && 'type' in ctx.target ? ctx.registry.get(ctx.target.type) : undefined;
    const cmd = authoringDecl(plugin?.manifest)?.tableCommand;
    const ws = ctx.state?.workspace.id ?? '';
    const preview: ImportPreview = { summary: `${table.rows.length} ${ctx.locale === 'pl' ? 'wierszy' : 'rows'}, ${table.columns.length} ${ctx.locale === 'pl' ? 'kolumn' : 'columns'}`, columns: table.columns.map(c => c.label), rows: table.rows.slice(0, 10).map(r => table.columns.map(c => r.cells[c.id] ?? null)) };
    if (!plugin || !cmd) return { preview: { ...preview, warnings: [ctx.locale === 'pl' ? 'Ten typ nie przyjmuje tabel – plik zostanie zachowany w Dokumentach.' : 'This type takes no tables – the file is kept in Documents.'] }, commands: [], source: f.name };
    const commands: ImportResult['commands'] = [];
    let target = comp;
    if (!target) {
      target = newId(ctx.state, table.title ?? 'tabela');
      commands.push({ type: 'core.createComponent', target: `${ws}/`, payload: { id: target, type: plugin.manifest.id, name: table.title ?? 'Tabela' } });
    }
    commands.push({ type: cmd, target: `${ws}/${target}`, payload: { table } as unknown as Json });
    return { preview, commands, focus: target, source: f.name };
  },
};

registerImporter(yamlPartsImporter);
registerImporter(csvTableImporter);
