import { describe, expect, it } from 'vitest';
import { contracts } from '../../contracts';
import { rooms, surfaces } from '../../contracts/fixtures/demo-house';
import { checkQuery, collectionColumns, narrow } from './narrow';

const SurfaceSet = contracts.get('SurfaceSet')!, RoomSet = contracts.get('RoomSet')!;
const urns = (p: unknown) => (p as { surfaces: { urn: string }[] }).surfaces.map(s => s.urn.split('#')[1]);

describe('connector narrowing (E04-F02-S05)', () => {
  it('derives the record columns from the contract schema', () => {
    expect(collectionColumns(SurfaceSet)).toMatchObject({ urn: 'string', room: 'string', kind: 'string', netArea_m2: 'number', status: 'string' });
    expect(collectionColumns(RoomSet)).toMatchObject({ number: 'number', name: 'string', area_m2: 'number' });
    expect(collectionColumns(contracts.get('Decision')!)).toBeUndefined();
  });
  it("query: room = 'R03' and kind in ('wall', 'floor') – URN element matching, status summary recomputed", () => {
    const r = narrow({ ...surfaces, status: 'to_verify' }, SurfaceSet, { kind: 'query', expr: "room = 'R03' and kind in ('wall', 'floor') and netArea_m2 > 5" });
    expect(urns(r.payload)).toEqual(['R03.F', 'R03.S1', 'R03.S2', 'R03.S3']);
    expect((r.payload as { status: string }).status).toBe('measured');
    expect(r).toMatchObject({ matched: 4, total: 6, problems: [] });
    expect(SurfaceSet.schema.safeParse(r.payload).success).toBe(true);
  });
  it('query errors are checked against the collection schema and point at the token', () => {
    expect(checkQuery("kind = 'wall' and nope > 1", SurfaceSet)).toMatchObject({ ok: false, error: { at: 18 } });
    const r = narrow(surfaces, SurfaceSet, { kind: 'query', expr: 'netArea_m2 = ' });
    expect(r.problems[0]).toMatchObject({ severity: 'error', code: 'filter-query' });
    expect(urns(r.payload)).toEqual([]);
  });
  it('element filter: validated against the source, matches full URNs or element ids', () => {
    const r = narrow(surfaces, SurfaceSet, { kind: 'elements', urns: ['demo-house/model#R03.S2', 'R03.F', 'R99.S1'] });
    expect(urns(r.payload)).toEqual(['R03.F', 'R03.S2']);
    expect(r.problems).toEqual([expect.objectContaining({ code: 'filter-unknown-urn', urns: ['R99.S1'] })]);
  });
  it('list columns: openings of a room set are not a collection, but rooms can be narrowed by number', () => {
    const r = narrow(rooms, RoomSet, { kind: 'query', expr: 'number in (3, 4)' });
    expect((r.payload as typeof rooms).rooms.map(x => x.number)).toEqual([3, 4]);
    expect(narrow(rooms, RoomSet, undefined).payload).toBe(rooms);
    expect(narrow(rooms, RoomSet, { kind: 'query', expr: "name = 'Garage'" }).problems[0].code).toBe('filter-empty');
  });
});
