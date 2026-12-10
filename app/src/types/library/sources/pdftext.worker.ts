/// <reference lib="webworker" />
// Catalogue: text of a product sheet PDF (source 5, upload). Untrusted PDF bytes are parsed here, off the UI thread,
// with the CSP-safe pdf.js options (no eval, no embedded JavaScript); only the first pages' text is returned.
import * as pdfjs from 'pdfjs-dist';
import * as pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { PDF_DATA_OPTIONS } from '../../../sdk/pdfData';

(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfWorker;
const SAFE = { isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false } as const;
const isPdf = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, Math.min(1024, b.length))).includes('%PDF-');

self.onmessage = async (e: MessageEvent<{ bytes: ArrayBuffer; pages: number }>) => {
  const post = (m: { ok: boolean; text?: string; error?: string }) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
  try {
    const data = new Uint8Array(e.data.bytes);
    if (!isPdf(data)) throw new Error('This file is not a PDF.');
    const doc = await pdfjs.getDocument({ data, ...SAFE, ...PDF_DATA_OPTIONS } as never).promise;
    const lines: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, e.data.pages); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      let line = '';
      for (const it of tc.items as { str?: string; hasEOL?: boolean }[]) { line += it.str ?? ''; if (it.hasEOL) { lines.push(line); line = ''; } else line += ' '; }
      if (line.trim()) lines.push(line);
    }
    await doc.destroy();
    post({ ok: true, text: lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n') });
  } catch (err) { post({ ok: false, error: (err as Error).message ?? String(err) }); }
};
