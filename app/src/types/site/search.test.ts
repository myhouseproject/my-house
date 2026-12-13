// Plot search heuristic and messages – synthetic ids, names and points only.
import { describe, expect, it } from 'vitest';
import type { GeocodeResult, ParcelRecord } from '../../contracts/external';
import { classifyPlotQuery, findPlot, type PlotLookups } from './search';

const P = (id: string): ParcelRecord => ({ id, crs: 'EPSG:2180', outline: [[500000, 459300], [500040, 459300], [500040, 459335]] });
const G = (precise = true): GeocodeResult => ({ label: 'ul. Przykładowa 1, Demowo', kind: 'address', crs: 'EPSG:2180', at: [500020, 459320], precise });

describe('plot search: query kind', () => {
  it('full id, obręb + numer, address', () => {
    expect(classifyPlotQuery('000000_0.0000.1')).toBe('id');
    expect(classifyPlotQuery(' 000000_0.0000.12/3 ')).toBe('id');
    expect(classifyPlotQuery('Demowo 12')).toBe('regionNumber');
    expect(classifyPlotQuery('Demowo 12/3')).toBe('regionNumber');
    expect(classifyPlotQuery('Demowo, Przykładowa 1')).toBe('address');
    expect(classifyPlotQuery('ul. Przykładowa 1 Demowo')).toBe('address');
    expect(classifyPlotQuery('Demowo')).toBe('address');
  });
});

describe('plot search: paths and fallbacks', () => {
  const base = (o: Partial<PlotLookups>): PlotLookups => ({ crs: 'EPSG:2180', ...o });
  it('id → ULDK by id only', async () => {
    const calls: string[] = [];
    const r = await findPlot('000000_0.0000.1', base({ byId: async q => { calls.push(`id:${q}`); return [P(q)]; }, geocode: async () => { calls.push('geo'); return []; } }));
    expect(r).toMatchObject({ ok: true, via: 'id' });
    expect(calls).toEqual(['id:000000_0.0000.1']);
  });
  it('id not found → message names what was tried, no geocoding', async () => {
    const r = await findPlot('000000_0.0000.9', base({ byId: async () => [], geocode: async () => { throw new Error('should not run'); } }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/ULDK – identyfikator działki: brak wyników/);
  });
  it('obręb + numer → ULDK first', async () => {
    const r = await findPlot('Demowo 12', base({ byId: async () => [P('000000_0.0000.12')], geocode: async () => [G()] }));
    expect(r).toMatchObject({ ok: true, via: 'regionNumber' });
  });
  it('obręb + numer empty in ULDK → geocode → parcel at the point', async () => {
    const pts: number[][] = [];
    const r = await findPlot('Demowo 12', base({ byId: async () => [], geocode: async () => [G()], byPoint: async p => { pts.push(p); return [P('000000_0.0000.7')]; } }));
    expect(r).toMatchObject({ ok: true, via: 'address', point: { at: [500020, 459320] } });
    expect(pts).toEqual([[500020, 459320]]);
    expect(r.tried[0]).toMatch(/obręb i numer działki: brak wyników/);
  });
  it('address → geocode → parcel; approximate hits are flagged', async () => {
    const r = await findPlot('Demowo, Przykładowa 1', base({ byId: async () => { throw new Error('should not run'); }, geocode: async () => [G(false)], byPoint: async () => [P('000000_0.0000.7')] }));
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/przybliżony/);
  });
  it('failures degrade to a message listing every step', async () => {
    const none = await findPlot('Demowo 12', base({ byId: async () => [], geocode: async () => [] }));
    expect(none.ok).toBe(false);
    expect(none.message).toMatch(/ULDK – obręb i numer działki: brak wyników; wyszukiwarka adresów \(UUG\): brak wyników/);
    const err = await findPlot('Demowo, Przykładowa 1', base({ geocode: async () => { throw new Error('CORS'); } }));
    expect(err.message).toMatch(/UUG\): błąd – CORS/);
    const noGeo = await findPlot('Demowo, Przykładowa 1', base({}));
    expect(noGeo.message).toMatch(/brak źródła/);
    const noParcel = await findPlot('Demowo, Przykładowa 1', base({ geocode: async () => [G()], byPoint: async () => [] }));
    expect(noParcel).toMatchObject({ ok: false, point: { label: 'ul. Przykładowa 1, Demowo' } });
    expect((await findPlot('  ', base({}))).ok).toBe(false);
  });
});

describe('address order (round 9)', () => {
  it('turns "street number, town" into the geocoder\'s "town, street number"', async () => {
    const { townFirst } = await import('./search');
    expect(townFirst('Floriańska 1, Kraków')).toBe('Kraków, Floriańska 1');
    expect(townFirst('Floriańska 1, 31-019 Kraków')).toBe('Kraków, Floriańska 1');
    expect(townFirst('Kraków, Floriańska 1')).toBeNull();
    expect(townFirst('Kraków')).toBeNull();
  });
});

