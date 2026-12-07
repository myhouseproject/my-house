import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent, type ProjectState } from '../../sdk';
import { runConformance, formatReport } from '../../sdk/conformance';
import { runFuzz, formatFuzzReport } from '../../sdk/fuzz';
import { FileSetV1_1 } from '../../contracts';
import documents from './index';
import { pdfPages } from './pdf/classic';
import { SAFE_DOC_OPTIONS, inventory } from './pdf/core';
import { planUseAs, suggest } from './useas';
import type { FilesPart, FileSet, PdfPageSet } from './model';

const enc = (s: string) => new TextEncoder().encode(s);
const cases = async () => (await documents.fixtures!()).cases;
const files = (p: Record<string, unknown>) => (p['files.yaml'] as FilesPart).files;

/** A PDF whose page objects live in an (uncompressed) object stream with a cross-reference STREAM – the structure
 *  of real architect PDFs that the classic text scan cannot read (D-12). Two pages: A4 portrait, A3 landscape. */
export function objStmPdf(): Uint8Array {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 6 0 R /Resources << >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Contents 6 0 R /Resources << >> >>'];
  let body = '', head = '';
  objs.forEach((o, i) => { head += `${i + 1} ${body.length} `; body += o + '\n'; });
  const stm = head + '\n' + body;
  const parts: Uint8Array[] = []; let len = 0;
  const push = (b: Uint8Array) => { parts.push(b); len += b.length; };
  const offs: Record<number, number> = {};
  push(enc('%PDF-1.7\n'));
  offs[5] = len; push(enc(`5 0 obj\n<< /Type /ObjStm /N 4 /First ${head.length + 1} /Length ${stm.length} >>\nstream\n${stm}\nendstream\nendobj\n`));
  const content = '0.5 w 100 100 m 400 100 l S';
  offs[6] = len; push(enc(`6 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`));
  offs[7] = len;
  const rows: number[][] = [[0, 0, 65535], [2, 5, 0], [2, 5, 1], [2, 5, 2], [2, 5, 3], [1, offs[5], 0], [1, offs[6], 0], [1, offs[7], 0]];
  const xref = new Uint8Array(rows.length * 7);
  rows.forEach((r, i) => { const dv = new DataView(xref.buffer, i * 7, 7); dv.setUint8(0, r[0]); dv.setUint32(1, r[1]); dv.setUint16(5, r[2]); });
  push(enc(`7 0 obj\n<< /Type /XRef /Size 8 /W [1 4 2] /Root 1 0 R /Length ${xref.length} >>\nstream\n`)); push(xref); push(enc(`\nendstream\nendobj\nstartxref\n${offs[7]}\n%%EOF\n`));
  const out = new Uint8Array(len); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}

describe('documents – page inventory (D-12)', () => {
  it('classic scan reads uncompressed PDFs (real ones use Flate-compressed object streams – pdf.js below)', () => {
    const pdf = '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 595.28 841.89] >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n4 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] >> endobj\ntrailer\n%%EOF';
    expect(pdfPages(enc(pdf))).toEqual([{ sizePt: [595.3, 841.9], vector: true }, { sizePt: [1190.6, 841.9], vector: true }]);
    expect(pdfPages(enc('not a pdf'))).toEqual([]);
  });
  it('pdf.js inventory (worker core) lists pages of an object-stream PDF with sizes and the vector hint', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: objStmPdf(), ...SAFE_DOC_OPTIONS, isOffscreenCanvasSupported: false, verbosity: 0 } as never).promise;
    expect(await inventory(pdfjs as never, doc)).toEqual([{ sizePt: [595.3, 841.9], vector: true }, { sizePt: [1190.6, 841.9], vector: true }]);
  });
});

describe('documents – version stack, tags, kind (E12-F01-S03)', () => {
  it('addFiles replaces a file with the same path and stamps the date from the command', async () => {
    const c = (await cases())[0].component;
    const parts = applyCommand(documents, c, 'documents.addFiles', { files: [{ path: 'blobs/demo/szkic-lazienki.jpg', name: 'szkic-v2.jpg', mime: 'image/jpeg', size: 10, sha256: 'c'.repeat(64) }] }, { at: '2026-02-03T10:00:00Z' });
    expect(files(parts)).toHaveLength(2);
    expect(files(parts)[1]).toMatchObject({ name: 'szkic-v2.jpg', added: '2026-02-03' });
  });
  it('uploading a file with the same name stacks a new version; restore and remove versions', async () => {
    const c = (await cases())[0].component;
    const p1 = applyCommand(documents, c, 'documents.setTags', { path: 'blobs/demo/rzut-parteru.pdf', tags: ['rev A', 'parter'] });
    const p2 = applyCommand(documents, { ...c, parts: p1 }, 'documents.addFiles', { files: [{ path: 'blobs/demo/rzut-v2.pdf', name: 'Rzut-Parteru.pdf', mime: 'application/pdf', size: 9, sha256: 'd'.repeat(64) }] }, { at: '2026-03-01T10:00:00Z' });
    const f = files(p2)[0];
    expect(files(p2)).toHaveLength(2);
    expect(f).toMatchObject({ path: 'blobs/demo/rzut-v2.pdf', name: 'Rzut-Parteru.pdf', added: '2026-03-01', tags: ['parter', 'rev A'] });
    expect(f.history!.map(h => h.path)).toEqual(['blobs/demo/rzut-parteru.pdf']);
    expect(f.pages).toBeUndefined();                                  // pages belong to the version
    // identical bytes: nothing new
    expect(applyCommand(documents, { ...c, parts: p2 }, 'documents.addFiles', { files: [{ path: 'blobs/x', name: 'rzut-parteru.pdf', mime: 'application/pdf', size: 9, sha256: 'd'.repeat(64) }] })).toEqual(p2);
    const out = computeOutput(documents, { ...c, parts: p2 }, 'files') as FileSet;
    expect(out.files[0]).toMatchObject({ blob: 'blobs/demo/rzut-v2.pdf', version: 2, versions: 2, tags: ['parter', 'rev A'] });
    expect(FileSetV1_1.schema.safeParse(out).success).toBe(true);
    const r = applyCommand(documents, { ...c, parts: p2 }, 'documents.restoreVersion', { path: 'blobs/demo/rzut-v2.pdf', version: 'blobs/demo/rzut-parteru.pdf' });
    expect(files(r)[0]).toMatchObject({ path: 'blobs/demo/rzut-parteru.pdf', pages: [{}, {}], history: [{ path: 'blobs/demo/rzut-v2.pdf' }] });
    const rm = applyCommand(documents, { ...c, parts: r }, 'documents.removeVersion', { path: 'blobs/demo/rzut-parteru.pdf', version: 'blobs/demo/rzut-v2.pdf' });
    expect(files(rm)[0].history).toBeUndefined();
  });
  it('publishes FileSet and PdfPageSet; setPages fills a PDF listed without pages', async () => {
    const c = (await cases())[0].component;
    expect((computeOutput(documents, c, 'files') as FileSet).files.map(f => f.pages)).toEqual([2, undefined]);
    expect((computeOutput(documents, c, 'pages') as PdfPageSet).pages).toHaveLength(2);
    const p = applyCommand(documents, c, 'documents.setPages', { path: 'blobs/demo/rzut-parteru.pdf', pages: [{ sizePt: [100, 100] }] });
    expect((computeOutput(documents, { ...c, parts: p }, 'pages') as PdfPageSet).pages).toEqual([{ blob: 'blobs/demo/rzut-parteru.pdf', page: 1, sizePt: [100, 100] }]);
  });
});

describe('documents – use as… (E12-F01-S04)', () => {
  const state = async (): Promise<ProjectState> => {
    const c = (await cases())[0].component;
    return {
      workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'D', kind: 'sandbox', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [{ user: 'owner', role: 'owner' }] },
      components: { docs: c },
    };
  };
  /** Minimal stand-in for the platform bus (types may not import commands/): applies the core commands the plan uses
   *  and records plugin commands; the real one-changeset application is covered by the runtime tests (transact). */
  const run = (s: ProjectState, plan: { commands: { type: string; target: string; payload: unknown }[] }): ProjectState => {
    const out: ProjectState = JSON.parse(JSON.stringify(s));
    for (const c of plan.commands) {
      const id = c.target.split('/')[1], p = c.payload as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (c.type === 'core.createComponent') { expect(out.components[p.id]).toBeUndefined(); out.components[p.id] = { component: { schema: 'myhouse.component/1', id: p.id, workspace: 'demo', type: { id: p.type, version: '1.0.0' }, name: p.name, parts: [], settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } } }, parts: { 'underlay.yaml': { pages: [] } } } as LoadedComponent; }
      else if (c.type === 'core.connect') { const k = out.components[id].component.connectors; expect(k.some(x => x.id === p.connector.id)).toBe(false); k.push(p.connector); }
      else if (c.type === 'core.updateConnector') { const k = out.components[id].component.connectors.find(x => x.id === p.connectorId)!; Object.assign(k, p.patch); }
      else if (c.type === 'underlay.addPage') { const u = out.components[id].parts['underlay.yaml'] as unknown as { pages: unknown[] }; u.pages.push({ id: `p${u.pages.length + 1}`, ...p }); }
      else throw new Error(c.type);
    }
    return out;
  };
  it('PDF → new underlay, connected to just this file\'s pages, pages added – one changeset', async () => {
    const s = await state(), f = files(s.components.docs.parts)[0];
    const plan = planUseAs(s, 'docs', f, 'underlay');
    expect(plan.commands.map(c => c.type)).toEqual(['core.createComponent', 'core.connect', 'underlay.addPage', 'underlay.addPage']);
    const next = run(s, plan);
    const u = next.components[plan.component];
    expect(u.component.type.id).toBe('myhouse.underlay');
    expect(u.component.connectors[0]).toMatchObject({ target: { port: 'source' }, source: { component: 'docs', port: 'pages' }, filter: { kind: 'elements', urns: ['blobs/demo/rzut-parteru.pdf#1', 'blobs/demo/rzut-parteru.pdf#2'] } });
    expect((u.parts['underlay.yaml'] as { pages: { source: { page: number } }[] }).pages.map(p => p.source.page)).toEqual([1, 2]);
    // again into the same underlay: no duplicate connector or pages
    const again = planUseAs(next, 'docs', f, 'underlay', { target: plan.component });
    expect(again.commands.map(c => c.type)).toEqual(['core.updateConnector']);
    // image → the underlay's image port
    const img = planUseAs(next, 'docs', files(s.components.docs.parts)[1], 'underlay', { target: plan.component });
    expect(img.commands[0]).toMatchObject({ type: 'core.connect', payload: { connector: { target: { port: 'files' }, source: { port: 'files' } } } });
    expect(run(next, img).components[plan.component].component.connectors).toHaveLength(2);
  });
  it('acceptance-5 A: one PDF journey – the template\'s connected underlay is reused; a new one is connected to the floor plan', async () => {
    const s = await state(), f = files(s.components.docs.parts)[0];
    const comp = (id: string, type: string, connectors: unknown[]) => ({ component: { schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: type, version: '1.0.0' }, name: id, parts: [], settings: {}, connectors, lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } } }, parts: type === 'myhouse.underlay' ? { 'underlay.yaml': { pages: [] } } : {} }) as unknown as LoadedComponent;
    // a floor plan without an underlay: a new underlay is created AND connected to it
    const s0: ProjectState = { ...s, components: { ...s.components, plan: comp('plan', 'myhouse.floorplan', []) } };
    const p0 = planUseAs(s0, 'docs', f, 'underlay');
    expect(p0.created).toBe(true);
    expect(p0.commands.find(c => c.type === 'core.connect' && c.target === 'demo/plan')?.payload).toMatchObject({ connector: { target: { port: 'underlay' }, source: { component: p0.component, port: 'underlay' } } });
    // the PDF template: docs → underlay (all pages) → plan – "Use as: PDF underlay" adds the pages to THAT underlay
    const s1: ProjectState = { ...s, components: { ...s.components,
      ul: comp('ul', 'myhouse.underlay', [{ id: 'c-source', target: { port: 'source' }, source: { component: 'docs', port: 'pages' }, policy: 'live' }]),
      plan: comp('plan', 'myhouse.floorplan', [{ id: 'c-underlay', target: { port: 'underlay' }, source: { component: 'ul', port: 'underlay' }, policy: 'live' }]) } };
    const p1 = planUseAs(s1, 'docs', f, 'underlay');
    expect(p1).toMatchObject({ component: 'ul', created: false });
    expect(p1.commands.map(c => c.type)).toEqual(['underlay.addPage', 'underlay.addPage']);
  });
  it('suggests kind and use from name, MIME and first bytes', () => {
    expect(suggest({ name: 'Projekt budowlany.pdf', mime: 'application/pdf' })).toEqual({ kind: 'drawing', uses: ['underlay'] });
    expect(suggest({ name: 'cennik-2026.pdf' }).uses).toEqual(['pricelist']);
    expect(suggest({ name: 'Wycena-łazienka.pdf' })).toEqual({ kind: 'offer', uses: ['quote', 'pricelist'] });
    expect(suggest({ name: 'IMG_0001.jpg', mime: 'image/jpeg' }).kind).toBe('photo');
    expect(suggest({ name: 'x.bin' }, enc('%PDF-1.7 /MediaBox [0 0 2384 1684]')).kind).toBe('drawing');
  });
});

describe('documents – conformance kit and 300-step fuzz', () => {
  it('passes the conformance kit', async () => {
    const r = await runConformance(documents);
    expect(r.ok, formatReport(r)).toBe(true);
  }, 30_000);
  it('300-step fuzz', async () => {
    const fx = (await cases())[0];
    const r = runFuzz(documents, { fixture: { component: fx.component, inputs: fx.inputs }, steps: 300, seed: 3 });
    expect(r.ok, formatFuzzReport(r)).toBe(true);
    expect(r.applied).toBeGreaterThan(100);
  }, 60_000);
});

describe('uploads are stored without camera location (ux-v2 S6c)', () => {
  const u16 = (v: number) => [v >> 8, v & 255];
  const seg = (m: number, p: number[]) => [0xff, m, ...u16(p.length + 2), ...p];
  const str = (s: string) => [...s].map(c => c.charCodeAt(0));
  const SOF = seg(0xc0, [8, 0, 10, 0, 10, 1, 1, 0x11, 0]), SCAN = [...seg(0xda, [1, 1, 0, 0, 63, 0]), 1, 2, 3], EOI = [0xff, 0xd9];
  it('an image goes through the shared cleaner (XMP / trailer removed); a PDF is stored as it is', async () => {
    const { prepareForStaging } = await import('./upload');
    const { hasLocation } = await import('../../sdk/image-clean');
    const photo = new File([new Uint8Array([0xff, 0xd8, ...seg(0xe1, str('http://ns.adobe.com/xap/1.0/\0GPS')), ...SOF, ...SCAN, ...EOI, 9, 9, 9]) as BlobPart], 'site.jpg', { type: 'image/jpeg' });
    const r = await prepareForStaging(photo);
    expect(r.cleaned).toBe(true);
    expect(hasLocation(new Uint8Array(await r.file.arrayBuffer()))).toBe(false);
    const pdf = new File(['%PDF-1.4'], 'plan.pdf', { type: 'application/pdf' });
    expect((await prepareForStaging(pdf)).file).toBe(pdf);
    await expect(prepareForStaging(new File([new Uint8Array([1, 2, 3]) as BlobPart], 'broken.png', { type: 'image/png' }))).rejects.toThrow();
  });
});
