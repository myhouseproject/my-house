// Manual plot drawing in metres (architect review: the hand-drawn plot became ~100 × 130 km).
import { describe, expect, it } from 'vitest';
import { addSides, draftSummary, largePlotQuestion, parseRectangle, parseSides, rectangle, ringArea, sideLengths } from './manual';
import { siteProblems } from './checks';
import { emptySite } from './model';

describe('typed sides and the rectangle form', () => {
  it('parses lengths in metres, decimal commas and an optional direction', () => {
    expect(parseSides('25')).toEqual([{ length_m: 25 }]);
    expect(parseSides('25,5 m')).toEqual([{ length_m: 25.5 }]);
    expect(parseSides('25 40;25@180')).toEqual([{ length_m: 25 }, { length_m: 40 }, { length_m: 25, angleDeg: 180 }]);
    expect(parseSides('abc')).toBeNull();
    expect(parseSides('0')).toBeNull();
    expect(parseSides('120000')).toBeNull();      // a 120 km side is not a plot
  });
  it('"25 ⏎ 40 ⏎ 25 ⏎" turns 90° each time and Finish closes a 25 × 40 m plot of 1 000 m²', () => {
    let d = addSides([], parseSides('25')!, [1000, 2000]);
    d = addSides(d, parseSides('40')!, [0, 0]);
    d = addSides(d, parseSides('25')!, [0, 0]);
    expect(d).toEqual([[1000, 2000], [1025, 2000], [1025, 2040], [1000, 2040]]);
    expect(ringArea(d)).toBeCloseTo(1000, 6);
    expect(sideLengths(d, true).map(v => Math.round(v * 100) / 100)).toEqual([25, 40, 25, 40]);
    expect(draftSummary(d)).toBe('Boki: 25,00 · 40,00 · 25,00 m · zamknięcie 40,00 m · pole 1000,0 m²'.replace('1000,0', (1000).toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })));
    // typing the fourth side back to the start closes the loop without a duplicate point
    expect(addSides(d, parseSides('40')!, [0, 0])).toHaveLength(4);
    // explicit directions
    expect(addSides([], [{ length_m: 10, angleDeg: 90 }], [0, 0])).toEqual([[0, 0], [0, 10]]);
  });
  it('rectangle form: centred on the house, width along x', () => {
    expect(parseRectangle('25 × 40')).toEqual([25, 40]);
    expect(parseRectangle('25x40 m')).toEqual([25, 40]);
    expect(parseRectangle('25,5 40')).toEqual([25.5, 40]);
    expect(parseRectangle('25')).toBeNull();
    const r = rectangle([100, 200], 25, 40);
    expect(r).toEqual([[87.5, 180], [112.5, 180], [112.5, 220], [87.5, 220]]);
    expect(ringArea(r)).toBe(1000);
  });
});

describe('sanity check: a residential plot over 5 ha', () => {
  const km = [[0, 0], [100000, 0], [100000, 130000], [0, 130000]] as [number, number][];
  it('asks for confirmation (the review case: ~100 × 130 km) and passes a normal plot', () => {
    expect(largePlotQuestion(km)).toMatch(/ha.*> 5 ha.*Sprawdź skalę/);
    expect(largePlotQuestion(rectangle([0, 0], 25, 40))).toBeNull();
    expect(largePlotQuestion(rectangle([0, 0], 200, 250))).toBeNull();     // exactly 5 ha
    expect(largePlotQuestion(rectangle([0, 0], 201, 250))).not.toBeNull();
  });
  it('a saved own parcel over 5 ha is a site warning', () => {
    const p = { ...emptySite(), parcels: [{ id: 'dz1', crs: 'EPSG:2180' as const, outline: km, role: 'own' as const, status: 'to_verify' as const }] };
    const w = siteProblems(p, 'site', undefined).find(x => x.id === 'site.large.dz1')!;
    expect(w.severity).toBe('warning');
    expect(w.message).toContain('over 5 ha');
    expect(typeof w.text === 'object' && w.text.en).toMatch(/Check the scale/);
    const ok = { ...p, parcels: [{ ...p.parcels[0], outline: rectangle([0, 0], 25, 40) }] };
    expect(siteProblems(ok, 'site', undefined).some(x => x.id.startsWith('site.large'))).toBe(false);
  });
});
