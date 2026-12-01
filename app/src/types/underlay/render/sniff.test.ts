import { describe, expect, it } from 'vitest';
import { assertRenderable, sniff } from './sniff';

const enc = (s: string) => new TextEncoder().encode(s);
describe('upload sniffing (E37-F02-S02 malicious fixtures)', () => {
  it('recognises PDF and raster images by magic bytes', () => {
    expect(sniff(enc('%PDF-1.7\n...'))).toBe('pdf');
    expect(sniff(enc('garbage before %PDF-1.4'))).toBe('pdf');
    expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe('png');
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniff(enc('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
  });
  it('refuses SVG with script, HTML disguised as PDF/JPG and unknown bytes', () => {
    const svg = enc('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>');
    expect(sniff(svg)).toBe('svg');
    expect(() => assertRenderable(svg, 'image')).toThrow(/unsupported image/);
    const html = enc('<!DOCTYPE html><html><body><script>fetch("//evil")</script>');
    expect(() => assertRenderable(html, 'pdf')).toThrow(/not a PDF/);
    expect(() => assertRenderable(html, 'image')).toThrow(/unsupported/);
    expect(() => assertRenderable(enc('MZ\x90\0'), 'pdf')).toThrow(/not a PDF/);
    expect(assertRenderable(enc('%PDF-1.7'), 'pdf')).toBe('pdf');
  });
});
