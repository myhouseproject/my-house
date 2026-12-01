import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import documents from './index';
import { pdfPages } from './pdf';
import type { FilesPart, FileSet, PdfPageSet } from './model';

const enc = (s: string) => new TextEncoder().encode(s);

describe('documents', () => {
  it('reads page count and MediaBox from a classic PDF', () => {
    const pdf = '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 595.28 841.89] >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n4 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] >> endobj\ntrailer\n%%EOF';
    expect(pdfPages(enc(pdf))).toEqual([{ sizePt: [595.3, 841.9], vector: true }, { sizePt: [1190.6, 841.9], vector: true }]);
    expect(pdfPages(enc('not a pdf'))).toEqual([]);
  });
  it('addFiles replaces a file with the same path and stamps the date from the command', async () => {
    const c = (await documents.fixtures!()).cases[0].component;
    const parts = applyCommand(documents, c, 'documents.addFiles', { files: [{ path: 'blobs/demo/szkic-lazienki.jpg', name: 'szkic-v2.jpg', mime: 'image/jpeg', size: 10, sha256: 'c'.repeat(64) }] }, { at: '2026-02-03T10:00:00Z' });
    const files = (parts['files.yaml'] as FilesPart).files;
    expect(files).toHaveLength(2);
    expect(files[1]).toMatchObject({ name: 'szkic-v2.jpg', added: '2026-02-03' });
  });
  it('publishes FileSet and PdfPageSet', async () => {
    const c = (await documents.fixtures!()).cases[0].component;
    expect((computeOutput(documents, c, 'files') as FileSet).files.map(f => f.pages)).toEqual([2, undefined]);
    expect((computeOutput(documents, c, 'pages') as PdfPageSet).pages).toHaveLength(2);
  });
});
