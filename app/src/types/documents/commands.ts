import { z } from 'zod';
import { defineCommand, readPart, withPart, type Parts } from '../../sdk';
import { FILES, FileEntry, type FilesPart } from './model';

const files = (parts: Readonly<Parts>) => readPart<FilesPart>(parts, FILES).files;

export const addFiles = defineCommand<{ files: FileEntry[] }>({
  type: 'documents.addFiles',
  schema: z.object({ files: z.array(FileEntry).min(1) }),
  update: (ctx, parts, p) => {
    const incoming = p.files.map(f => ({ ...f, added: f.added ?? ctx.at.slice(0, 10) }));
    const kept = files(parts).filter(f => !incoming.some(n => n.path === f.path));
    return withPart(parts, FILES, { files: [...kept, ...incoming] });
  },
  describe: (p, l) => (l === 'pl' ? 'Prześlij: ' : 'Upload: ') + p.files.map(f => f.name).join(', '),
  examples: () => [{ files: [{ path: 'blobs/example/rzut.pdf', name: 'rzut.pdf', mime: 'application/pdf', size: 1024, sha256: 'b'.repeat(64), pages: [{ sizePt: [1190.6, 841.9], vector: true }] }] }],
});

export const removeFile = defineCommand<{ path: string }>({
  type: 'documents.removeFile',
  schema: z.object({ path: z.string().min(1) }),
  update: (_ctx, parts, p) => {
    if (!files(parts).some(f => f.path === p.path)) throw new Error(`No file ${p.path}`);
    return withPart(parts, FILES, { files: files(parts).filter(f => f.path !== p.path) });
  },
  describe: (p, l) => (l === 'pl' ? 'Usuń plik ' : 'Remove file ') + p.path.split('/').pop(),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path })),
});

export const setFileNote = defineCommand<{ path: string; note: string }>({
  type: 'documents.setFileNote',
  schema: z.object({ path: z.string().min(1), note: z.string().max(2000) }),
  update: (_ctx, parts, p) => {
    if (!files(parts).some(f => f.path === p.path)) throw new Error(`No file ${p.path}`);
    return withPart(parts, FILES, { files: files(parts).map(f => (f.path !== p.path ? f : p.note ? { ...f, note: p.note } : (({ note: _n, ...rest }) => rest)(f))) });
  },
  describe: (p, l) => (l === 'pl' ? 'Opis pliku ' : 'File note ') + p.path.split('/').pop(),
  examples: parts => files(parts).slice(0, 1).map(f => ({ path: f.path, note: 'Opis / note' })),
});

export const commands = [addFiles, removeFile, setFileNote];
