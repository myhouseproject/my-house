import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import { runConformance, formatReport } from '../../sdk/conformance';
import { runFuzz, formatFuzzReport } from '../../sdk/fuzz';
import { PhotoSet } from '../../contracts';
import photos from './index';
import { PLAN, SAMPLE, photosComponent } from './fixtures';
import { readExif } from './exif';
import { roomAt } from './compute';
import { PhotosPart } from './model';

const c = () => photosComponent(photos, 'photos', SAMPLE);
const part = (p: Record<string, unknown>) => PhotosPart.parse(p['photos.yaml']);

/** Synthetic JPEG header: SOI, APP1 Exif (big-endian TIFF, IFD0 orientation + ExifIFD pointer → DateTimeOriginal), SOF0 640×480. */
function jpeg(): Uint8Array {
  const date = '2026:02:10 09:15:00\0';
  const tiff: number[] = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8];
  const u16 = (v: number) => [v >> 8, v & 255], u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  // IFD0 at 8: 2 entries
  tiff.push(...u16(2), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(6), 0, 0, ...u16(0x8769), ...u16(4), ...u32(1), ...u32(38), ...u32(0));
  // ExifIFD at 38: 1 entry, string at 56
  tiff.push(...u16(1), ...u16(0x9003), ...u16(2), ...u32(date.length), ...u32(56), ...u32(0));
  for (const ch of date) tiff.push(ch.charCodeAt(0));
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const sof = [0xff, 0xc0, ...u16(17), 8, ...u16(480), ...u16(640), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ...u16(app1.length + 2), ...app1, ...sof, 0xff, 0xda, 0, 2]);
}

describe('photos & scans (E12-F02-S01)', () => {
  it('reads EXIF orientation, DateTimeOriginal and size; hostile bytes give nothing', () => {
    expect(readExif(jpeg())).toEqual({ orientation: 6, takenAt: '2026-02-10T09:15:00', width: 640, height: 480 });
    expect(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]))).toEqual({});
    expect(readExif(new Uint8Array([1, 2, 3]))).toEqual({});
  });
  it('publishes PhotoSet with pins, direction, element links; measurement overlay makes it measured', () => {
    const out = computeOutput(photos, c(), 'pins') as { photos: { urn: string; elements: string[]; status?: string; annotations: number }[] };
    expect(PhotoSet.schema.safeParse(out).success).toBe(true);
    expect(out.photos[0]).toMatchObject({ urn: 'demo/photos#f1', elements: ['demo/plan-l0#R01'], status: 'measured', annotations: 2, pin: [1200, 4000], heading_deg: 90 });
  });
  it('pin, link, annotate; same bytes are not added twice; ids are deterministic', () => {
    const p1 = applyCommand(photos, c(), 'photos.setPin', { id: 'f2', pin: [6000.4, 2500.6], level: 'L0', heading_deg: -90 });
    expect(part(p1).photos[1]).toMatchObject({ pin: [6000, 2501], heading_deg: 270, level: 'L0' });
    const p2 = applyCommand(photos, { ...c(), parts: p1 }, 'photos.link', { id: 'f2', add: ['demo/plan-l0#R02', 'demo/plan-l0#W2'] });
    expect(part(p2).photos[1].elements).toEqual(['demo/plan-l0#R02', 'demo/plan-l0#W2']);
    const p3 = applyCommand(photos, { ...c(), parts: p2 }, 'photos.annotate', { id: 'f2', annotation: { kind: 'arrow', a: [0.1, 0.1], b: [0.2, 0.2] } });
    expect(part(p3).photos[1].annotations[0].id).toBe('a1');
    expect(() => applyCommand(photos, c(), 'photos.annotate', { id: 'f2', annotation: { kind: 'measure', a: [0.1, 0.1] } })).toThrow(/dwóch punktów/);
    const dup = applyCommand(photos, c(), 'photos.add', { photos: [{ path: 'x', name: 'x.jpg', mime: 'image/jpeg', size: 1, sha256: '5'.repeat(64) }] });
    expect(part(dup).photos).toHaveLength(2);
    const add = applyCommand(photos, c(), 'photos.add', { photos: [{ path: 'y', name: 'y.jpg', mime: 'image/jpeg', size: 1, sha256: '7'.repeat(64) }] }, { at: '2026-03-01T08:00:00Z' });
    expect(part(add).photos[2]).toMatchObject({ id: 'f3', takenAt: '2026-03-01T08:00:00' });
    const unpin = applyCommand(photos, c(), 'photos.setPin', { id: 'f1', pin: null });
    expect(part(unpin).photos[0].pin).toBeUndefined();
  });
  it('finds the room under a pin (auto-link)', () => {
    expect(roomAt(PLAN.rooms, [1000, 1000])).toBe('demo/plan-l0#R01');
    expect(roomAt(PLAN.rooms, [6000, 1000])).toBe('demo/plan-l0#R02');
    expect(roomAt(PLAN.rooms, [9000, 1000])).toBeUndefined();
  });
  it('passes the conformance kit', async () => {
    const r = await runConformance(photos);
    expect(r.ok, formatReport(r)).toBe(true);
  }, 30_000);
  it('300-step fuzz', async () => {
    const fx = (await photos.fixtures!()).cases[0];
    const r = runFuzz(photos, { fixture: { component: fx.component, inputs: fx.inputs }, steps: 300, seed: 5 });
    expect(r.ok, formatFuzzReport(r)).toBe(true);
    expect(r.applied).toBeGreaterThan(100);
  }, 60_000);
});

describe('camera location is removed before a photo is stored (ux-v2 S6c)', () => {
  /** Synthetic JPEG with an Exif GPS IFD (latitude rational triple) and an XMP block naming the location. */
  function jpegWithGps(): Uint8Array {
    const u16 = (v: number) => [v >> 8, v & 255], u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
    // TIFF (big endian): IFD0 at 8 with orientation + GPS pointer (→ 38); GPS IFD: 2 entries (LatitudeRef 'N', Latitude 3 rationals at 68)
    const tiff: number[] = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8];
    tiff.push(...u16(2), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(1), 0, 0, ...u16(0x8825), ...u16(4), ...u32(1), ...u32(38), ...u32(0));
    tiff.push(...u16(2), ...u16(1), ...u16(2), ...u32(2), 0x4e, 0, 0, 0, ...u16(2), ...u16(5), ...u32(3), ...u32(68), ...u32(0));
    tiff.push(...u32(52), ...u32(1), ...u32(13), ...u32(1), ...u32(37), ...u32(1));
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const xmpText = 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description exif:GPSLatitude="52,13.37N"/></x:xmpmeta>';
    const xmp = [...xmpText].map(c => c.charCodeAt(0));
    const sof = [0xff, 0xc0, ...u16(17), 8, ...u16(480), ...u16(640), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ...u16(app1.length + 2), ...app1, 0xff, 0xe1, ...u16(xmp.length + 2), ...xmp, ...sof, 0xff, 0xda, 0, 2, 0x12, 0x34]);
  }
  it('empties the GPS IFD in place, drops XMP, keeps orientation, size and image data', async () => {
    const { hasLocation, stripJpegLocation, readExif: rx } = await import('./exif');
    const src = jpegWithGps();
    expect(hasLocation(src)).toBe(true);
    const { bytes, removed } = stripJpegLocation(src);
    expect(removed).toBe(true);
    expect(hasLocation(bytes)).toBe(false);
    expect(String.fromCharCode(...bytes)).not.toMatch(/GPS|xap/);
    expect(rx(bytes)).toMatchObject({ orientation: 1, width: 640, height: 480 });
    expect([...bytes.slice(-2)]).toEqual([0x12, 0x34]);
    expect(hasLocation(src)).toBe(true);                    // the input buffer is not changed
  });
  it('leaves photos without location and non-JPEG bytes unchanged; hostile input never throws', async () => {
    const { stripJpegLocation } = await import('./exif');
    const plain = jpeg();
    expect(stripJpegLocation(plain).removed).toBe(false);
    expect([...stripJpegLocation(plain).bytes]).toEqual([...plain]);
    expect(stripJpegLocation(new Uint8Array([0x89, 0x50, 0x4e, 0x47])).removed).toBe(false);
    for (let n = 0; n < 50; n++) { const b = jpegWithGps(); b[20 + (n % 40)] = 0xff; expect(() => stripJpegLocation(b)).not.toThrow(); }
  });
});
