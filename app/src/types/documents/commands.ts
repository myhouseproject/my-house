import { z } from 'zod';
import { defineCommand, readPart, withPart, type Parts } from '../../sdk';
import { FILES, FileEntry, KINDS, PdfPage, sameName, type FileVersion, type FilesPart, type Kind } from './model';

const files = (parts: Readonly<Parts>) => readPart<FilesPart>(parts, FILES).files;
const put = (parts: Readonly<Parts>, list: FileEntry[]) => withPart(parts, FILES, { files: list });
const need = (parts: Readonly<Parts>, path: string) => { const f = files(parts).find(x => x.path === path); if (!f) throw new Error(`Brak pliku ${path}`); return f; };
const edit = (parts: Readonly<Parts>, path: string, fn: (f: FileEntry) => FileEntry) => { need(parts, path); return put(parts, files(parts).map(f => (f.path === path ? fn(f) : f))); };
const drop = <T extends object>(o: T, ...keys: (keyof T)[]): T => { const c = { ...o }; for (const k of keys) delete c[k]; return c; };
const asVersion = (f: FileEntry): FileVersion => ({ path: f.path, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, ...(f.added ? { added: f.added } : {}), ...(f.pages ? { pages: f.pages } : {}), ...(f.note ? { note: f.note } : {}) });

/** Upload: a file with the same path replaces it; with the same NAME it stacks a new version on top (E12-F01-S03);
 *  re-uploading identical bytes (same sha256) changes nothing. Tags, kind and status stay with the stack. */
export const addFiles = defineCommand<{ files: FileEntry[] }>({
  type: 'documents.addFiles',
  schema: z.object({ files: z.array(FileEntry).min(1) }),
  update: (ctx, parts, p) => {
    let list = [...files(parts)];
    for (const raw of p.files) {
      const inc: FileEntry = { ...raw, added: raw.added ?? ctx.at.slice(0, 10) };
      const samePath = list.findIndex(f => f.path === inc.path);
      if (samePath >= 0) { list = [...list.slice(0, samePath), ...list.slice(samePath + 1), inc]; continue; }
      const i = list.findIndex(f => sameName(f.name, inc.name));
      if (i < 0) { list.push(inc); continue; }
      const cur = list[i];
      if (cur.sha256 === inc.sha256) continue;
      const history = [asVersion(cur), ...(cur.history ?? [])];
      const next: FileEntry = {
        ...drop(inc, 'history'), history,
        ...(inc.tags ?? cur.tags ? { tags: inc.tags ?? cur.tags } : {}), ...(inc.kind ?? cur.kind ? { kind: inc.kind ?? cur.kind } : {}),
        ...(inc.status ?? cur.status ? { status: inc.status ?? cur.status } : {}), ...(cur.source && !inc.source ? { source: cur.source } : {}),
      };
      list[i] = next;
    }
    return put(parts, list);
  },
  describe: (p, l) => (l === 'pl' ? 'Prześlij: ' : 'Upload: ') + p.files.map(f => f.name).join(', '),
  examples: parts => [
    { files: [{ path: 'blobs/example/rzut.pdf', name: 'rzut.pdf', mime: 'application/pdf', size: 1024, sha256: 'b'.repeat(64), pages: [{ sizePt: [1190.6, 841.9], vector: true }] }] },
    ...files(parts).slice(0, 1).map(f => ({ files: [{ path: f.path + '.v2', name: f.name, mime: f.mime, size: f.size + 1, sha256: 'e'.repeat(64) }] })),
  ],
  fuzz: (parts, rng) => {
    const fs = files(parts), n = rng.int(1, 999);
    const names = ['rzut.pdf', 'oferta.pdf', 'zdjecie.jpg', ...fs.map(f => f.name)];
    const hex = (k: number) => (k.toString(16).padStart(4, '0').repeat(16)).slice(0, 64);
    return [{ files: [{ path: `blobs/fuzz/${n}`, name: rng.pick(names), mime: rng.bool() ? 'application/pdf' : 'image/jpeg', size: n, sha256: hex(n), ...(rng.bool(0.3) ? { pages: [{ sizePt: [595.3, 841.9] as [number, number] }] } : {}) }] }];
  },
});

export const removeFile = defineCommand<{ path: string }>({
  type: 'documents.removeFile',
  schema: z.object({ path: z.string().min(1) }),
  update: (_ctx, parts, p) => { need(parts, p.path); return put(parts, files(parts).filter(f => f.path !== p.path)); },
  describe: (p, l) => (l === 'pl' ? 'Usuń plik ' : 'Remove file ') + p.path.split('/').pop(),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path })),
});

export const setFileNote = defineCommand<{ path: string; note: string }>({
  type: 'documents.setFileNote',
  schema: z.object({ path: z.string().min(1), note: z.string().max(2000) }),
  update: (_ctx, parts, p) => edit(parts, p.path, f => (p.note ? { ...f, note: p.note } : drop(f, 'note'))),
  describe: (p, l) => (l === 'pl' ? 'Opis pliku ' : 'File note ') + p.path.split('/').pop(),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path, note: 'Opis / note' })),
});

export const setTags = defineCommand<{ path: string; tags: string[] }>({
  type: 'documents.setTags',
  schema: z.object({ path: z.string().min(1), tags: z.array(z.string().trim().min(1).max(40)).max(30) }),
  update: (_ctx, parts, p) => { const tags = [...new Set(p.tags.map(t => t.trim()))].sort((a, b) => a.localeCompare(b, 'pl')); return edit(parts, p.path, f => (tags.length ? { ...f, tags } : drop(f, 'tags'))); },
  describe: (p, l) => (l === 'pl' ? `Tagi: ${p.tags.join(', ') || '–'}` : `Tags: ${p.tags.join(', ') || '–'}`),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path, tags: ['R07', 'rev B'] })),
});

export const setKind = defineCommand<{ path: string; kind: Kind | null }>({
  type: 'documents.setKind',
  schema: z.object({ path: z.string().min(1), kind: z.enum(KINDS).nullable() }),
  update: (_ctx, parts, p) => edit(parts, p.path, f => (p.kind ? { ...f, kind: p.kind } : drop(f, 'kind'))),
  describe: (p, l) => (l === 'pl' ? `Rodzaj pliku: ${p.kind ?? '–'}` : `File kind: ${p.kind ?? '–'}`),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path, kind: 'drawing' as const })),
});

/** Page inventory found later (pdf.js in the worker – D-12: compressed PDFs listed no pages before R2). */
export const setPages = defineCommand<{ path: string; pages: z.infer<typeof PdfPage>[] }>({
  type: 'documents.setPages',
  schema: z.object({ path: z.string().min(1), pages: z.array(PdfPage).min(1).max(5000) }),
  update: (_ctx, parts, p) => edit(parts, p.path, f => ({ ...f, pages: p.pages })),
  describe: (p, l) => (l === 'pl' ? `Strony PDF (${p.pages.length}) – ` : `PDF pages (${p.pages.length}) – `) + p.path.split('/').pop(),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path, pages: [{ sizePt: [841.9, 595.3] as [number, number], vector: true }] })),
});

/** Make an earlier version current again (the current one goes onto the stack). */
export const restoreVersion = defineCommand<{ path: string; version: string }>({
  type: 'documents.restoreVersion',
  schema: z.object({ path: z.string().min(1), version: z.string().min(1) }),
  update: (_ctx, parts, p) => edit(parts, p.path, f => {
    const v = f.history?.find(h => h.path === p.version);
    if (!v) throw new Error(`Brak wersji ${p.version}`);
    const history = [asVersion(f), ...(f.history ?? []).filter(h => h.path !== p.version)];
    const base = drop(f, 'note', 'pages', 'added');
    return { ...base, path: v.path, name: v.name, mime: v.mime, size: v.size, sha256: v.sha256, ...(v.added ? { added: v.added } : {}), ...(v.pages ? { pages: v.pages } : {}), ...(v.note ? { note: v.note } : {}), history };
  }),
  describe: (p, l) => (l === 'pl' ? 'Przywróć wersję ' : 'Restore version ') + p.version.split('/').pop(),
  examples: parts => files(parts).filter(f => f.history?.length).slice(0, 1).map(f => ({ path: f.path, version: f.history![0].path })),
});

export const removeVersion = defineCommand<{ path: string; version: string }>({
  type: 'documents.removeVersion',
  schema: z.object({ path: z.string().min(1), version: z.string().min(1) }),
  update: (_ctx, parts, p) => edit(parts, p.path, f => {
    if (!f.history?.some(h => h.path === p.version)) throw new Error(`Brak wersji ${p.version}`);
    const history = f.history.filter(h => h.path !== p.version);
    return history.length ? { ...f, history } : drop(f, 'history');
  }),
  describe: (p, l) => (l === 'pl' ? 'Usuń wersję ' : 'Remove version ') + p.version.split('/').pop(),
  examples: parts => files(parts).filter(f => f.history?.length).slice(0, 1).map(f => ({ path: f.path, version: f.history!.at(-1)!.path })),
});

export const commands = [addFiles, removeFile, setFileNote, setTags, setKind, setPages, restoreVersion, removeVersion];
