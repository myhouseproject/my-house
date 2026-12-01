import type { OutputDef } from '../../sdk';
import { readPart } from '../../sdk';
import { FILES, versionCount, type FileSet, type FilesPart, type PdfPageSet } from './model';

export const isPdf = (f: { mime: string; name: string }) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isImage = (f: { mime?: string; name?: string; blob?: string }) => (f.mime ?? '').startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name ?? f.blob ?? '');

export function fileSet(part: FilesPart): FileSet {
  return {
    files: part.files.map(f => ({
      blob: f.path, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, ...(f.pages?.length ? { pages: f.pages.length } : {}),
      // FileSet 1.1 (staged): version stack, tags, kind
      version: versionCount(f), versions: versionCount(f), ...(f.tags?.length ? { tags: [...f.tags] } : {}), ...(f.kind ? { kind: f.kind } : {}),
      ...(f.added ? { added: f.added } : {}), ...(f.status ? { status: f.status } : {}),
    })),
  };
}

export function pdfPageSet(part: FilesPart): PdfPageSet {
  return {
    pages: part.files.filter(isPdf).flatMap(f => (f.pages ?? []).map((p, i) => ({ blob: f.path, page: i + 1, sizePt: p.sizePt, ...(p.vector !== undefined ? { vector: p.vector } : {}) }))),
  };
}

export const outputs: Record<string, OutputDef> = {
  files: { dependsOn: { parts: [FILES] }, compute: (_ctx, parts) => fileSet(readPart<FilesPart>(parts, FILES)) },
  pages: { dependsOn: { parts: [FILES] }, compute: (_ctx, parts) => pdfPageSet(readPart<FilesPart>(parts, FILES)) },
};
