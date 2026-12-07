// Privacy (ux-v2 S6c): images are stored without camera location or hidden extras. Synthetic JPEG samples only.
import { describe, expect, it } from 'vitest';
import { cleanJpeg, hasLocation, hiddenData, isImageFile, withoutLocation } from './image-clean';

const u16 = (v: number) => [v >> 8, v & 255], u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
const seg = (marker: number, payload: number[]) => [0xff, marker, ...u16(payload.length + 2), ...payload];
const str = (s: string) => [...s].map(c => c.charCodeAt(0));
/** Exif APP1 (big-endian TIFF): IFD0 orientation 1 + GPS pointer → GPS IFD with LatitudeRef 'N' and Latitude (3 rationals). */
const exifWithGps = () => {
  const t: number[] = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8];
  t.push(...u16(2), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(1), 0, 0, ...u16(0x8825), ...u16(4), ...u32(1), ...u32(38), ...u32(0));
  t.push(...u16(2), ...u16(1), ...u16(2), ...u32(2), 0x4e, 0, 0, 0, ...u16(2), ...u16(5), ...u32(3), ...u32(68), ...u32(0));
  t.push(...u32(52), ...u32(1), ...u32(13), ...u32(1), ...u32(37), ...u32(1));
  return seg(0xe1, [...str('Exif\0\0'), ...t]);
};
const SOF = seg(0xc0, [8, ...u16(480), ...u16(640), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const SCAN = [...seg(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];   // stuffing + RST inside the scan
const EOI = [0xff, 0xd9];
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat()]);
const XMP = seg(0xe1, str('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta exif:GPSLatitude="52,13N"/>'));
const XMP_EXT = seg(0xe1, str('http://ns.adobe.com/xmp/extension/\0' + '0'.repeat(32) + '<rdf GPSLongitude="21,0E"/>'));
const IPTC = seg(0xed, [...str('Photoshop 3.0'), 0, ...str('8BIM'), 4, 4, ...str(' City=Somewhere')]);
const MPF = seg(0xe2, [...str('MPF\0'), 0x4d, 0x4d, 0, 42, 0, 0, 0, 8]);
const SECOND = [0xff, 0xd8, ...SOF, ...SCAN, ...EOI];                                       // MPF secondary image
const MOTION = [...str('ftypmp42'), ...Array(64).fill(7)];                                  // motion-photo trailer

describe('cleanJpeg', () => {
  it('empties the GPS IFD in place, keeps orientation, size and the scan data', () => {
    const src = jpeg(exifWithGps(), SOF, SCAN, EOI);
    expect(hiddenData(src).gps).toBe(true);
    const r = cleanJpeg(src);
    expect(r).toMatchObject({ changed: true, reencode: false });
    expect(hasLocation(r.bytes)).toBe(false);
    expect([...r.bytes.slice(-10)]).toEqual([...SCAN.slice(-8), ...EOI]);
    const b = r.bytes, i = 2 + 4 + 6 + 8 + 2;                // APP1 header, Exif\0\0, TIFF header, IFD0 count
    expect([b[i], b[i + 1], b[i + 8], b[i + 9]]).toEqual([0x01, 0x12, 0, 1]);   // orientation tag and value kept
    expect(hasLocation(src)).toBe(true);                    // the input is not changed
  });
  it('drops XMP, extended XMP, APP13 (IPTC), MPF and everything after the main EOI', () => {
    const src = jpeg(exifWithGps(), XMP, XMP_EXT, IPTC, MPF, SOF, SCAN, EOI, SECOND, MOTION);
    expect(hiddenData(src)).toMatchObject({ gps: true, xmp: true, iptc: true, mpf: true, trailer: true });
    const r = cleanJpeg(src);
    expect(r.reencode).toBe(false);
    const h = hiddenData(r.bytes);
    expect(h).toMatchObject({ gps: false, xmp: false, iptc: false, mpf: false, trailer: false, unparsable: false });
    const text = String.fromCharCode(...r.bytes);
    for (const w of ['GPS', 'xap', 'xmp', 'Photoshop', 'MPF', 'ftyp', 'City']) expect(text).not.toContain(w);
    expect([...r.bytes.slice(-2)]).toEqual(EOI);
  });
  it('leaves a plain JPEG unchanged; asks for a re-encode when the main EOI cannot be found', () => {
    const plain = jpeg(SOF, SCAN, EOI);
    expect(cleanJpeg(plain)).toMatchObject({ changed: false, reencode: false });
    expect(cleanJpeg(jpeg(SOF, SCAN)).reencode).toBe(true);                 // truncated
    expect(cleanJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])).reencode).toBe(true);
  });
  it('never throws on hostile input', () => {
    for (let n = 0; n < 200; n++) {
      const b = jpeg(exifWithGps(), XMP, SOF, SCAN, EOI);
      b[(n * 7) % b.length] = (n * 31) & 255;
      expect(() => { cleanJpeg(b); hiddenData(b); }).not.toThrow();
    }
  });
});

describe('withoutLocation (File)', () => {
  it('a JPEG with a trailer or MPF comes back cleaned, never as the original File', async () => {
    const f = new File([jpeg(MPF, SOF, SCAN, EOI, SECOND) as BlobPart], 'IMG_1.jpg', { type: 'image/jpeg' });
    const r = await withoutLocation(f);
    expect(r.removed).toBe(true);
    expect(r.file).not.toBe(f);
    expect(hasLocation(new Uint8Array(await r.file.arrayBuffer()))).toBe(false);
  });
  it('a clean JPEG may come back as is; formats it cannot re-encode here are refused', async () => {
    const f = new File([jpeg(SOF, SCAN, EOI) as BlobPart], 'a.jpg', { type: 'image/jpeg' });
    expect((await withoutLocation(f)).file).toBe(f);
    await expect(withoutLocation(new File([new Uint8Array([0x89, 0x50]) as BlobPart], 'a.png', { type: 'image/png' }))).rejects.toThrow();
    await expect(withoutLocation(new File([jpeg(SOF, SCAN) as BlobPart], 'cut.jpg', { type: 'image/jpeg' }))).rejects.toThrow();
  });
  it('tells images from documents', () => {
    expect(isImageFile({ type: 'image/heic', name: 'x' })).toBe(true);
    expect(isImageFile({ type: '', name: 'scan.JPG' })).toBe(true);
    expect(isImageFile({ type: 'application/pdf', name: 'plan.pdf' })).toBe(false);
  });
});
