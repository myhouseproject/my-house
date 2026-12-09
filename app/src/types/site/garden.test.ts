// Land decision 2: the garden is drawn in Land – commands, picking and areas.
import { describe, expect, it } from 'vitest';
import { drawGarden, setGardenKind } from './commands';
import { gardenAreas, gardenAt, plotNumbers } from './garden';
import { SITE, gardenKindOf, type SitePart } from './model';
import { emptySite } from './model';

const ctx = { component: {} as never, at: '2026-12-09T12:00:00Z', author: 'owner', claim: { status: 'assumed', intent: 'change' } } as never;
const apply = (cmd: typeof drawGarden | typeof setGardenKind, parts: Record<string, unknown>, a: unknown) => (cmd as unknown as { apply(c: unknown, p: unknown, a: unknown): { parts: Record<string, unknown> } }).apply(ctx, parts, a).parts;

describe('garden in Land', () => {
  it('draws a lawn, a fence and a tree as drawn features with a surface; ids follow the kind', () => {
    let parts: Record<string, unknown> = { [SITE]: emptySite() };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'lawn', crs: 'EPSG:2180', coords: [[0, 0], [10, 0], [10, 5]] }) };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'fence', crs: 'EPSG:2180', coords: [[0, 0], [30, 0]] }) };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'tree', crs: 'EPSG:2180', coords: [[4, 4]] }) };
    const f = (parts[SITE] as SitePart).features;
    expect(f.map(x => [x.id, x.kind, x.geometry.type, x.attrs.surface])).toEqual([['lawn1', 'landuse', 'polygon', 'lawn'], ['fence2', 'fence', 'line', 'fence'], ['tree3', 'tree', 'point', 'tree']]);
    expect(f[0].source).toMatchObject({ connector: 'drawn', policy: 'drawn', at: '2026-12-09T12:00:00Z' });
    expect(() => apply(drawGarden, parts, { surface: 'terrace', crs: 'EPSG:2180', coords: [[0, 0], [1, 1]] })).toThrow(/3 points/);
    expect(() => apply(drawGarden, parts, { surface: 'lawn', crs: 'EPSG:2180', coords: [[1, 1], [1, 1], [1, 1]] })).toThrow(/no area/);
    expect(() => apply(drawGarden, parts, { surface: 'fence', crs: 'EPSG:2180', coords: [[1, 1], [1, 1]] })).toThrow(/no length/);
  });
  it('turns a lawn into a terrace, but not into a fence', () => {
    let parts: Record<string, unknown> = { [SITE]: emptySite() };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'lawn', crs: 'EPSG:2180', coords: [[0, 0], [10, 0], [10, 5]] }) };
    parts = { ...parts, ...apply(setGardenKind, parts, { id: 'lawn1', surface: 'terrace' }) };
    expect((parts[SITE] as SitePart).features[0]).toMatchObject({ kind: 'landuse', name: 'Terrace', attrs: { surface: 'terrace' } });
    expect(() => apply(setGardenKind, parts, { id: 'lawn1', surface: 'fence' })).toThrow();
  });
  it('reads older drawn hardstanding ("paved") as a driveway; imported context is not garden', () => {
    expect(gardenKindOf({ attrs: { surface: 'paved' } })).toBe('driveway');
    expect(gardenKindOf({ attrs: {} })).toBeNull();
    expect(gardenKindOf({ attrs: { surface: 'paved' }, source: { connector: 'osm.overpass', policy: 'import' } })).toBeNull();   // an OSM road
    expect(gardenKindOf({ attrs: { surface: 'paved' }, source: { connector: 'drawn', policy: 'drawn' } })).toBe('driveway');
    expect(gardenKindOf({ attrs: { surface: 'constructor' } })).toBeNull();
  });
  it('picks trees, then fences, then the smallest surface under the point', () => {
    const fs = [
      { id: 'lawn', surface: 'lawn', type: 'polygon', coords: [[0, 0], [20, 0], [20, 20], [0, 20]] as [number, number][] },
      { id: 'bed', surface: 'planting', type: 'polygon', coords: [[5, 5], [8, 5], [8, 8], [5, 8]] as [number, number][] },
      { id: 'fence', surface: 'fence', type: 'line', coords: [[0, 10], [20, 10]] as [number, number][] },
      { id: 'tree', surface: 'tree', type: 'point', coords: [[15, 15]] as [number, number][] },
      { id: 'osm', type: 'polygon', coords: [[0, 0], [50, 0], [50, 50]] as [number, number][] },
    ];
    expect(gardenAt(fs, [6, 6], 0.5)).toBe('bed');
    expect(gardenAt(fs, [2, 10.2], 0.5)).toBe('fence');
    expect(gardenAt(fs, [15.3, 15], 0.5)).toBe('tree');
    expect(gardenAt(fs, [2, 2], 0.5)).toBe('lawn');
    expect(gardenAt(fs, [40, 5], 0.5)).toBeNull();
  });
  it('sums paved and green areas', () => {
    const sq = (s: number): [number, number][] => [[0, 0], [s, 0], [s, s], [0, s]];
    expect(gardenAreas([{ kind: 'lawn', ring: sq(10000) }, { kind: 'terrace', ring: sq(5000) }, { kind: 'driveway', ring: sq(4000) }, { kind: 'fence', ring: sq(1000) }])).toEqual({ green: 100, paved: 41 });
  });
});

import { setLimits } from './commands';
import { limitProblems } from './checks';
describe('plot balance against the local plan (Land 4)', () => {
  const plot = { id: 'p1', crs: 'EPSG:2180' as const, outline: [[0, 0], [40, 0], [40, 25], [0, 25]] as [number, number][], role: 'own' as const, status: 'measured' as const };
  const base = { ...emptySite(), parcels: [plot] };
  it('counts drawn surfaces whose centre is on the own plot', () => {
    let parts: Record<string, unknown> = { [SITE]: base };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'lawn', crs: 'EPSG:2180', coords: [[0, 0], [20, 0], [20, 20], [0, 20]] }) };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'driveway', crs: 'EPSG:2180', coords: [[30, 0], [35, 0], [35, 10], [30, 10]] }) };
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'lawn', crs: 'EPSG:2180', coords: [[100, 0], [120, 0], [120, 20]] }) };   // off the plot
    expect(plotNumbers(parts[SITE] as SitePart)).toEqual({ plot_m2: 1000, green_m2: 400, paved_m2: 50, drawn: true });
  });
  it('remarks: built-up above the maximum, green below the minimum; none without limits or drawing', () => {
    const fp: [number, number][] = [[0, 0], [20000, 0], [20000, 20000], [0, 20000]];   // 400 m² = 40 %
    let parts: Record<string, unknown> = { [SITE]: base };
    expect(limitProblems(base, fp, 'site', 'w')).toEqual([]);
    parts = { ...parts, ...apply(setLimits as never, parts, { builtUpMax_pct: 30, greenMin_pct: 50 }) };
    let p = parts[SITE] as SitePart;
    expect(p.limits).toEqual({ builtUpMax_pct: 30, greenMin_pct: 50 });
    expect(limitProblems(p, fp, 'site', 'w').map(x => x.id)).toEqual(['site.limit.builtup']);   // nothing drawn: no green remark yet
    parts = { ...parts, ...apply(drawGarden, parts, { surface: 'lawn', crs: 'EPSG:2180', coords: [[0, 0], [20, 0], [20, 10], [0, 10]] }) };
    p = parts[SITE] as SitePart;
    expect(limitProblems(p, fp, 'site', 'w').map(x => [x.id, x.severity])).toEqual([['site.limit.builtup', 'warning'], ['site.limit.green', 'warning']]);
    parts = { ...parts, ...apply(setLimits as never, parts, { builtUpMax_pct: null, greenMin_pct: null }) };
    expect((parts[SITE] as SitePart).limits).toBeUndefined();
  });
});

import { setPad } from './commands';
import { MAX_PADS } from './model';
import { plotBalance } from './ui/balance';
describe('review fixes (Land 3/4)', () => {
  it('the balance divides by all own plots, like the Check remarks', () => {
    const ring: [number, number][] = [[0, 0], [20000, 0], [20000, 40000], [0, 40000]];   // the house plot alone: 800 m²
    const fp: [number, number][] = [[0, 0], [10000, 0], [10000, 10000], [0, 10000]];     // 100 m²
    const rows = plotBalance(ring, fp, [], { green_m2: 0, paved_m2: 0, drawn: false, plot_m2: 1000 }, { builtUpMax_pct: 11 });
    expect(rows.find(r => r.id === 'plot')!.value).toBe('1,000 m²');
    expect(rows.find(r => r.id === 'builtup')).toMatchObject({ value: '10%', tone: 'ok' });
  });
  it('setPad refuses more level areas than the schema allows', () => {
    const p = { ...emptySite(), pads: Array.from({ length: MAX_PADS }, (_, i) => ({ id: `pad${i + 1}`, on: 'building', z_mm: 0, margin_mm: 0, slope: 0.5 })) };
    expect(() => apply(setPad as never, { [SITE]: p }, { on: 'building', z_mm: -100, id: 'pad99' })).toThrow(/At most 20/);
  });
});
