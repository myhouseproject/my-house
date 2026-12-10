// Sheet commands – bodies (update/apply) of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the editor imports it statically, the runtime loads it right after a workspace opens.
import { RevisionSchema, ViewportSchema, type SheetPart } from './model';
import { body } from '../../sdk';
import { bodies, read, write, sheetOf, mapSheet, withSeen, viewportOf, nextId } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'sheet.setProps': body<P<'setProps'>>({ update: (_c, parts, p) => write(parts, { ...read(parts), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) }) }),
  'sheet.addSheet': body<P<'addSheet'>>({ update: (_c, parts, p) => {
    const s = read(parts);
    const id = nextId('A', s.sheets.map(x => x.id));
    return write(parts, { ...s, sheets: [...s.sheets, { id, title: p.title || `Sheet ${id}`, ...(p.size ? { size: p.size } : {}), ...(p.orientation ? { orientation: p.orientation } : {}), viewports: [], tables: [] }] });
  } }),
  'sheet.updateSheet': body<P<'updateSheet'>>({ update: (_c, parts, p) => write(parts, mapSheet(read(parts), p.id, sh => {
    const n: SheetPart = { ...sh, ...(p.title ? { title: p.title } : {}) };
    if (p.size === null) delete n.size; else if (p.size) n.size = p.size;
    if (p.orientation === null) delete n.orientation; else if (p.orientation) n.orientation = p.orientation;
    return n;
  })) }),
  'sheet.removeSheet': body<P<'removeSheet'>>({ update: (_c, parts, p) => { const s = read(parts); sheetOf(s, p.id); return write(parts, { ...s, sheets: s.sheets.filter(x => x.id !== p.id) }); } }),
  'sheet.moveSheet': body<P<'moveSheet'>>({ update: (_c, parts, p) => {
    const s = read(parts); const sh = sheetOf(s, p.id);
    const rest = s.sheets.filter(x => x.id !== p.id);
    const to = Math.min(p.to, rest.length);
    return write(parts, { ...s, sheets: [...rest.slice(0, to), sh, ...rest.slice(to)] });
  } }),
  'sheet.placeView': body<P<'placeView'>>({ update: (_c, parts, p) => {
    const s = withSeen(read(parts), p.seen);
    if (p.newSheet) {
      const id = nextId('A', s.sheets.map(x => x.id));
      const sh: SheetPart = { id, title: p.sheetTitle || p.title || `Sheet ${id}`, ...(p.sheetSize && p.sheetSize !== s.size ? { size: p.sheetSize } : {}), viewports: [], tables: [] };
      return write(parts, { ...s, sheets: [...s.sheets, { ...sh, viewports: [viewportOf(sh, p)] }] });
    }
    return write(parts, mapSheet(s, p.sheet!, sh => ({ ...sh, viewports: [...sh.viewports, viewportOf(sh, p)] })));
  } }),
  'sheet.arrange': body<P<'arrange'>>({ update: (_c, parts, p) => {
    const s = withSeen(read(parts), p.seen);
    const sheets = [...s.sheets];
    for (const x of p.sheets) {
      const viewports = x.viewports.map((v, i) => ViewportSchema.parse({ ...v, id: `V${String(i + 1).padStart(2, '0')}` }));
      const at = sheets.findIndex(q => q.id === x.id);
      const size = x.size ? (x.size === s.size ? {} : { size: x.size }) : undefined;
      if (at >= 0) { const n: SheetPart = { ...sheets[at], ...(x.title ? { title: x.title } : {}), viewports }; if (size) { delete n.size; Object.assign(n, size); } sheets[at] = n; }
      else sheets.push({ id: x.id, title: x.title ?? `Sheet ${x.id}`, ...(size ?? {}), viewports, tables: [] });
    }
    return write(parts, { ...s, sheets });
  } }),
  'sheet.updateViewport': body<P<'updateViewport'>>({ update: (_c, parts, p) => write(parts, mapSheet(read(parts), p.sheet, sh => {
    if (!sh.viewports.some(v => v.id === p.id)) throw new Error(`View ${p.id} does not exist`);
    return { ...sh, viewports: sh.viewports.map(v => (v.id === p.id ? ViewportSchema.parse({ ...v, ...Object.fromEntries(Object.entries(p.patch).filter(([, x]) => x !== undefined)) }) : v)) };
  })) }),
  'sheet.removeViewport': body<P<'removeViewport'>>({ update: (_c, parts, p) => write(parts, mapSheet(read(parts), p.sheet, sh => {
    if (!sh.viewports.some(v => v.id === p.id)) throw new Error(`View ${p.id} does not exist`);
    return { ...sh, viewports: sh.viewports.filter(v => v.id !== p.id) };
  })) }),
  'sheet.placeTable': body<P<'placeTable'>>({ update: (_c, parts, p) => write(parts, mapSheet(read(parts), p.sheet, sh => ({ ...sh, tables: [...sh.tables, { id: nextId('T', sh.tables.map(t => t.id)), connector: p.connector, x: p.x, y: p.y, w: p.w }] }))) }),
  'sheet.removeTable': body<P<'removeTable'>>({ update: (_c, parts, p) => write(parts, mapSheet(read(parts), p.sheet, sh => {
    if (!sh.tables.some(t => t.id === p.id)) throw new Error(`Table ${p.id} does not exist`);
    return { ...sh, tables: sh.tables.filter(t => t.id !== p.id) };
  })) }),
  'sheet.setTiler': body<P<'setTiler'>>({ update: (_c, parts, p) => { const s = read(parts); return write(parts, { ...s, tiler: { ...s.tiler, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } }); } }),
  'sheet.issue': body<P<'issue'>>({ update: (ctx, parts, p) => {
    const s = read(parts);
    const n = s.revisions.length;
    const id = n < 26 ? String.fromCharCode(65 + n) : `R${n + 1}`;
    const rev = RevisionSchema.parse({ id, at: ctx.at, by: ctx.author, note: p.note ?? '', provisional: !!p.provisional, sources: p.sources, ...(p.pdf ? { pdf: p.pdf } : {}) });
    return write(parts, { ...s, revisions: [...s.revisions, rev] });
  } }),
  'sheet.markReviewed': body<P<'markReviewed'>>({ update: (_c, parts, p) => { const s = read(parts); return write(parts, { ...s, seen: { ...s.seen, ...p.seen } }); } }),
};

bodies.install(impl);
