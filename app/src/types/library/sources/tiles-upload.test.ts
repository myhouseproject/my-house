// Tile files: size from the file name, IFC / sheet sizes, photo + IFC of one model grouped (synthetic names).
import { describe, expect, it } from 'vitest';
import { ifcFacts, tileDrafts, tileFromSizes, tileSizeFromName } from './upload';

describe('tileSizeFromName', () => {
  it.each([
    ['Marble_120x120.jpg', { w: 1200, h: 1200 }],
    ['stone 60 x 120 cm.ifc', { w: 600, h: 1200 }],
    ['grey-59,8x119,8.png', { w: 598, h: 1198 }],
    ['wood 1197x597_mm.zip', { w: 1197, h: 597 }],
    ['tile 30X60x0.9.pdf', { w: 300, h: 600 }],
    ['plain 600x600.webp', { w: 600, h: 600 }],
  ])('%s', (n, want) => expect(tileSizeFromName(n)).toEqual(want));
  it('gives nothing without a size', () => {
    expect(tileSizeFromName('photo_2026.jpg')).toBeUndefined();
    expect(tileSizeFromName('v1x2.jpg')).toBeUndefined();
  });
});

describe('tile from sheet / IFC sizes', () => {
  it('uses the two largest sizes', () => expect(tileFromSizes({ w: 1200, d: 9, h: 600 })).toEqual({ w: 600, h: 1200 }));
  it('reads a covering element from IFC', () => {
    const step = [
      "#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);",
      "#2=IFCCOVERING('g',$,'Stone 60x120',$,$,$,$,$,.FLOORING.);",
      "#3=IFCQUANTITYLENGTH('Width',$,$,600.);",
      "#4=IFCQUANTITYLENGTH('Length',$,$,1200.);",
      "#5=IFCQUANTITYLENGTH('Depth',$,$,9.);",
    ].join('\n');
    const f = ifcFacts(step);
    expect(f.ifcClass).toBe('IFCCOVERING');
    expect(tileFromSizes(f.size_mm)).toEqual({ w: 600, h: 1200 });
  });
});

describe('tileDrafts', () => {
  it('groups a photo and its IFC by name and takes the size from the name', () => {
    const d = tileDrafts([{ name: 'Stone_60x120.jpg' }, { name: 'Stone_60x120.ifc', facts: { manufacturer: 'Maker', lengthUnit: 1 } }, { name: 'Stone_120x120.jpg' }, { name: 'readme.txt' }]);
    expect(d).toHaveLength(2);
    expect(d[0]).toMatchObject({ tile: { w: 600, h: 1200 }, manufacturer: 'Maker', files: [{ kind: 'photo' }, { kind: 'ifc' }] });
    expect(d[1].tile).toEqual({ w: 1200, h: 1200 });
  });
});
