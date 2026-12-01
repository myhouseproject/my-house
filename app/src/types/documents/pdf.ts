// Best-effort PDF page inventory without pdf.js: page count, MediaBox in points and a vector hint.
// Works for classic (uncompressed xref) PDFs; returns [] when pages live in compressed object streams.
export interface PdfPageInfo { sizePt: [number, number]; vector?: boolean }

export function pdfPages(bytes: Uint8Array): PdfPageInfo[] {
  let text = '';
  const n = Math.min(bytes.length, 20_000_000);
  for (let i = 0; i < n; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, Math.min(n, i + 0x8000)));
  if (!text.startsWith('%PDF')) return [];
  const pageObjs = text.split(/\bendobj\b/).filter(o => /\/Type\s*\/Page(?![s\w])/.test(o));
  if (!pageObjs.length) return [];
  const box = (s: string) => {
    const m = s.match(/\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/);
    return m ? ([Math.round((+m[3] - +m[1]) * 10) / 10, Math.round((+m[4] - +m[2]) * 10) / 10] as [number, number]) : null;
  };
  const inherited = box(text.split(/\bendobj\b/).find(o => /\/Type\s*\/Pages\b/.test(o)) ?? '') ?? [595.3, 841.9] as [number, number];
  const hasImages = /\/Subtype\s*\/Image/.test(text);
  return pageObjs.map(o => ({ sizePt: box(o) ?? inherited, vector: !hasImages }));
}
