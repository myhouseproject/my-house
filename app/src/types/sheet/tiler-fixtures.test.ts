// Tiler sheets draw and dimension the fixtures a FinishLayout 1.1 surface carries (synthetic room, no project data).
import { describe, expect, it } from 'vitest';
import { surfaceDrawing } from '../../sdk/drawing';
import { surfaceInputOf } from './render';

const ring = (w: number, h: number): [number, number][] => [[0, 0], [w, 0], [w, h], [0, h]];
const finish = (surface: string, w: number, h: number, fixtures: object[]) => ({
  surface, room: 'w/p#R1', option: 'A', outline: ring(w, h), holes: [], bands: [{ id: 'B1', kind: 'tiles', from_mm: -1e5, to_mm: 1e5, rotationDeg: 0 }],
  pieces: [], quantities: [], status: 'designed', fixtures,
}) as unknown as Parameters<typeof surfaceInputOf>[0];
const sources = { surfaces: new Map() } as unknown as Parameters<typeof surfaceInputOf>[1];

describe('tiler sheet fixtures', () => {
  it('turns the published fixtures into wall items with their tops in the height chain', () => {
    const si = surfaceInputOf(finish('w/p#R1.S1', 2000, 2600, [{ urn: 'w/f#vanity', label: 'Vanity', u0: 300, u1: 1500, v0: 500, v1: 1000, hung: true }]), sources);
    expect(si.items).toEqual([expect.objectContaining({ label: 'Vanity', u0: 300, u1: 1500, hung: true })]);
    const d = surfaceDrawing(si, { unit: 'cm', detail: 'tiler' });
    expect(d.items.some(i => i.layer === 'furniture' && i.kind === 'text' && i.text === 'Vanity')).toBe(true);
    const dims = d.items.filter(i => i.kind === 'dimension').flatMap(i => i.points.map(p => p[1]));
    expect(dims).toContain(1000);   // top of the vanity
    expect(dims).toContain(500);    // its bottom (hung), from the hung-height dimension
  });
  it('draws a turned floor footprint as its outline and dimensions it both ways', () => {
    const outline = [[100, 100], [900, 180], [880, 1880], [80, 1800]];
    const si = surfaceInputOf(finish('w/p#R1.F', 2000, 3000, [{ urn: 'w/f#tub', label: 'Tub', u0: 80, u1: 900, v0: 100, v1: 1880, hung: false, outline }]), sources);
    const d = surfaceDrawing(si, { unit: 'cm', detail: 'tiler' });
    expect(d.items.some(i => i.layer === 'furniture' && i.kind === 'polygon' && i.points.length === 4 && i.points[1][0] === 900)).toBe(true);
    const vs = d.items.filter(i => i.kind === 'dimension').flatMap(i => i.points.map(p => p[1]));
    expect(vs).toContain(1880);
  });
  it('draws the floor seen from above (v down, like the plan) only when asked; walls keep v up', () => {
    const fl = surfaceInputOf(finish('w/p#R1.F', 2000, 3000, []), sources), wall = surfaceInputOf(finish('w/p#R1.S1', 2000, 2600, []), sources);
    expect(surfaceDrawing(fl, { asPlan: true }).yUp).toBe(false);
    expect(surfaceDrawing(fl, {}).yUp).toBe(true);
    expect(surfaceDrawing(wall, { asPlan: true }).yUp).toBe(true);
  });
});

describe('#904: the quantity line on a tiler sheet adds up', () => {
  it('names the offcut reuse, so pieces = full + cut − from offcuts; cuts below minimum are part of the cut ones', async () => {
    const { quantityLine } = await import('./render');
    // Muse's wall S2 and floor F: 19 pcs (12 full, 8 cut) and 17 pcs (12 full, 8 cut)
    expect(quantityLine({ area_m2: 3.5, pieces: 19, fullPieces: 12, cutPieces: 8, smallCuts: 0 }, 'en')).toBe('Quantity: 3.50 m² · 19 pcs (12 full + 8 cut − 1 from offcuts)');
    expect(quantityLine({ area_m2: 5.5, pieces: 17, fullPieces: 12, cutPieces: 8, smallCuts: 2, boxes: 3 }, 'en')).toBe('Quantity: 5.50 m² · 17 pcs (12 full + 8 cut − 3 from offcuts; of the cut ones 2 below min.) · 3 boxes');
    expect(quantityLine({ area_m2: 5, pieces: 28, fullPieces: 28, cutPieces: 0, smallCuts: 0 }, 'pl')).toBe('Ilość: 5.00 m² · 28 szt. (28 całych + 0 docinanych)');
  });
});
