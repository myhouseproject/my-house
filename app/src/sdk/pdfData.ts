// pdf.js data files (acceptance-5 A): the 14 standard PDF fonts and the packed CMaps, bundled as hashed assets and
// fetched only when a PDF needs them. Without them, text set in a non-embedded standard font (Helvetica, Times…) is
// not drawn at all, because the workers render glyphs as paths (disableFontFace). Imported by the pdf.js workers
// only – never by the boot graph. Pass `PDF_DATA_OPTIONS` to pdfjs.getDocument.
const FONTS = import.meta.glob('/node_modules/pdfjs-dist/standard_fonts/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const CMAPS = import.meta.glob('/node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const byName = (m: Record<string, string>) => new Map(Object.entries(m).map(([k, v]) => [k.split('/').pop()!, v]));
const fonts = byName(FONTS), cmaps = byName(CMAPS);

async function bytes(url: string | undefined, what: string): Promise<Uint8Array> {
  if (!url) throw new Error(`no bundled pdf.js data for ${what}`);
  const res = await fetch(new URL(url, (globalThis as { location?: { href: string } }).location?.href ?? 'http://localhost/'));
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${what}`);
  return new Uint8Array(await res.arrayBuffer());
}

export class BundledStandardFontDataFactory {
  constructor(_o?: unknown) {}
  fetch({ filename }: { filename: string }): Promise<Uint8Array> { return bytes(fonts.get(filename), filename); }
}

export class BundledCMapReaderFactory {
  constructor(_o?: unknown) {}
  async fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array; isCompressed: boolean }> {
    return { cMapData: await bytes(cmaps.get(`${name}.bcmap`), name), isCompressed: true };
  }
}

/** getDocument options: data files through the bundled factories (pdf.js asks the display side for them). */
export const PDF_DATA_OPTIONS = { StandardFontDataFactory: BundledStandardFontDataFactory, CMapReaderFactory: BundledCMapReaderFactory, useWorkerFetch: false } as const;
export const PDF_DATA_COUNTS = { fonts: fonts.size, cmaps: cmaps.size };
