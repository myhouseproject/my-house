// Upload hygiene for the underlay (E37-F02-S02): decide what bytes really are from their magic numbers, never from the
// name or the declared MIME. Only PDF and raster images (PNG, JPEG, WebP) are rendered – SVG, HTML and anything else is
// refused, and nothing is ever inserted into the DOM as markup (PDF → pdf.js canvas in a worker, images → ImageBitmap).
export type Sniffed = 'pdf' | 'png' | 'jpeg' | 'webp' | 'svg' | 'html' | 'unknown';

export function sniff(bytes: Uint8Array): Sniffed {
  const b = bytes, ascii = (from: number, n: number) => String.fromCharCode(...b.subarray(from, from + n));
  // PDF header may be preceded by up to 1024 bytes of junk (pdf.js accepts that too)
  const head = ascii(0, Math.min(1024, b.length));
  if (head.includes('%PDF-')) return 'pdf';
  if (b[0] === 0x89 && ascii(1, 3) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  const text = head.replace(/^﻿/, '').trimStart().toLowerCase();
  if (text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg'))) return 'svg';
  if (text.startsWith('<!doctype html') || text.startsWith('<html') || text.includes('<script')) return 'html';
  return 'unknown';
}

/** Throws unless the bytes are what the underlay expects for this page kind. */
export function assertRenderable(bytes: Uint8Array, kind: 'pdf' | 'image'): Sniffed {
  const s = sniff(bytes);
  if (kind === 'pdf' && s !== 'pdf') throw new Error(`Plik nie jest PDF (${s}) / not a PDF`);
  if (kind === 'image' && !(s === 'png' || s === 'jpeg' || s === 'webp')) throw new Error(`Nieobsługiwany obraz (${s}) – tylko PNG, JPEG, WebP / unsupported image`);
  return s;
}
