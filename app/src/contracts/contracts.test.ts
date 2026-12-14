import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1, CHANGELOG, SUPERSEDED_V1, contracts, labelText, measurementsFromSpec, polygonPerimeterMm, RoomSet, Measurements, Table, type RoomSet as RoomSetT } from './index';
import { demoHouse, demoHouseLatest, measurements, rooms, sceneV1_1, surfacesV1_1, tableV1_1 } from './fixtures/demo-house';
import { Doc, Spec, param } from '../doc/schema';
import { derive } from '../doc/derive';

const V1_IDS = ['FileSet', 'PdfPageSet', 'Measurements', 'ScaledUnderlay', 'LevelDefs', 'Geometry.Level', 'Geometry.Building', 'RoomSet',
  'SurfaceSet', 'SemanticModel', 'ProductRef', 'TypeLibrary', 'PatternLibrary', 'PlacementSet', 'ServicePointSet', 'Quantities', 'Budget',
  'Drawing2D', 'Table', 'Scene3D', 'VariantSet', 'Decision', 'Image', 'PdfDocument', 'RoomSheet', 'FinishLayout', 'PhotoSet',
  'SitePlacement', 'Terrain', 'MapBackground', 'SiteFeatures'];

describe('contract registry', () => {
  it('holds the whole v1 catalogue with semver, description and changelog', () => {
    expect([...new Set(contracts.list().map(c => c.id))].sort()).toEqual([...V1_IDS].sort());
    expect(CATALOGUE_V1.map(c => c.id).sort()).toEqual([...V1_IDS].sort());
    for (const c of [...CATALOGUE_V1, ...SUPERSEDED_V1]) {
      expect(c.version, c.id).toMatch(/^1\.\d+\.\d+$/);
      expect(c.description.length, c.id).toBeGreaterThan(5);
      expect(CHANGELOG[c.id]?.map(e => e.version), c.id).toContain(c.version);
      if (c.collection) expect(typeof c.key, `${c.id} has a collection but no key`).toBe('function');
    }
    for (const c of CATALOGUE_V1) expect(CHANGELOG[c.id].at(-1)!.version, `${c.id}: changelog ends at the latest version`).toBe(c.version);
  });
  it('resolves refs with caret, exact and bare ids', () => {
    expect(contracts.resolve('Measurements@^1')?.id).toBe('Measurements');
    expect(contracts.resolve('RoomSet@1.0.0')?.version).toBe('1.0.0');
    expect(contracts.resolve('FileSet')?.id).toBe('FileSet');
    expect(contracts.resolve('RoomSet@^2')).toBeUndefined();
    expect(contracts.resolve('Nope@^1')).toBeUndefined();
    expect(contracts.get('SurfaceSet')?.collection).toBe('surfaces');
  });
  it('keeps superseded versions resolvable next to the latest ones', () => {
    const latest: Record<string, string> = { Drawing2D: '1.2.0', 'Geometry.Level': '1.4.0', RoomSet: '1.3.0', Quantities: '1.1.0', SurfaceSet: '1.2.0', Table: '1.3.0', Scene3D: '1.5.0', SemanticModel: '1.1.0', ProductRef: '1.3.0', TypeLibrary: '1.2.0', ScaledUnderlay: '1.2.0', Measurements: '1.1.0', FileSet: '1.1.0', PlacementSet: '1.4.0', ServicePointSet: '1.2.0', Budget: '1.1.0' };
    for (const [id, v] of Object.entries(latest)) {
      expect(contracts.resolve(`${id}@1.0.0`)?.version, id).toBe('1.0.0');
      expect(contracts.resolve(`${id}@^1`)?.version, id).toBe(v);
      expect(contracts.get(id)?.version, id).toBe(v);
    }
    expect(contracts.resolve('Geometry.Level@1.1.0')?.version).toBe('1.1.0');
    expect(contracts.resolve('Scene3D@1.1.0')?.version).toBe('1.1.0');
  });
});

describe('demo-house fixtures', () => {
  const cases = [
    ...V1_IDS.map(id => ({ id, version: undefined as string | undefined, payload: demoHouse[id], what: '1.0 payload, latest contract (backwards compatible)' })),
    ...SUPERSEDED_V1.map(c => ({ id: c.id, version: c.version as string | undefined, payload: demoHouse[c.id], what: `1.0 payload, contract ${c.version}` })),
    ...Object.keys(demoHouseLatest).map(id => ({ id, version: undefined as string | undefined, payload: demoHouseLatest[id], what: '1.1 payload, latest contract' })),
  ];
  for (const { id, version, payload, what } of cases) {
    it(`${id} fixture validates (${what})`, () => {
      const c = contracts.get(id, version)!;
      const r = c.schema.safeParse(payload);
      expect(r.success, r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))).toBe(true);
      if (c.collection && c.key) {
        // a 1.0 payload may lack a collection introduced later (ProductRef.products, ScaledUnderlay.pages)
        const recs = (c.collection.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], payload) as unknown[] | undefined) ?? [];
        const keys = recs.map(c.key);
        expect(new Set(keys).size, `${id}: record keys must be unique`).toBe(keys.length);
        expect(keys.every(k => k.length > 0)).toBe(true);
      }
    });
  }
  it('contains no real-world data markers (anonymised)', () => {
    const text = JSON.stringify(demoHouse).toLowerCase();
    for (const banned of ['przykladowa', 'częstochowa', 'kołobrzeg', 'calacatta', 'porcelanosa']) expect(text).not.toContain(banned);
  });
  it('bathroom: 2 windows + door, width from the survey expression 75+100+90cm', () => {
    const r03 = rooms.rooms.find(r => r.urn.endsWith('#R03'))!;
    expect(r03.openings.filter(o => o.type === 'window')).toHaveLength(2);
    expect(r03.openings.filter(o => o.type === 'door')).toHaveLength(1);
    const w = measurements.readings.find(r => r.key === 'r03_width_mm')!;
    expect(w.expression).toBe('75+100+90cm');
    expect(w.value_mm).toBe(2650);
    expect(r03.area_m2).toBeCloseTo(6.36, 6);
  });
  it('statusOf summarises the weakest provenance', () => {
    expect(Measurements.statusOf!(measurements)).toBe('to_verify');
    expect(RoomSet.statusOf!(rooms)).toBe('project');
  });
  it('1.1 additions are checked, not just tolerated', () => {
    const contract = (id: string) => contracts.get(id)!.schema;
    expect(contract('Scene3D').safeParse({ ...sceneV1_1, units: 'mm' }).success).toBe(false);
    expect(contract('Scene3D').safeParse({ ...sceneV1_1, nodes: [{ id: 'x', geometry: { kind: 'polygon', outline: [[0, 0], [1, 0], [1, 1]] } }] }).success).toBe(false);
    expect(contract('Scene3D').safeParse({ ...sceneV1_1, nodes: [{ id: 'x', geometry: { kind: 'box' } }] }).success).toBe(false);
    expect(contract('SurfaceSet').safeParse({ surfaces: surfacesV1_1.surfaces.map(f => ({ ...f, openings: f.openings ?? [{ urn: 'x', x: 0, y: 0, w: 1, h: 1 }] })) }).success).toBe(false);
    expect(contract('Table').safeParse({ ...tableV1_1, totals: { nope: 1 } }).success).toBe(false);
    expect(labelText(tableV1_1.columns[0].label, 'pl')).toBe('Nr');
    expect(labelText(tableV1_1.columns[1].label, 'pl')).toBe('Room');
    expect(Table.statusOf!(tableV1_1)).toBe('project');
  });
  it('statusOf takes the top-level status summary into account (R0-IR-04)', () => {
    expect(RoomSet.statusOf!({ ...rooms, status: 'to_verify' })).toBe('to_verify');
    expect(contracts.get('SemanticModel')!.statusOf!({ tables: {}, relationships: [], measures: [], status: 'assumed' })).toBe('assumed');
    expect(contracts.get('FileSet')!.statusOf!({ files: [] })).toBeUndefined();
    expect(Measurements.schema.safeParse({ ...measurements, status: 'nope' }).success).toBe(false);
  });
  it('rejects invalid payloads', () => {
    expect(Measurements.schema.safeParse({ readings: [{ key: 'a', label: 'a', value_mm: 'x', status: 'measured' }] }).success).toBe(false);
    expect(Measurements.schema.safeParse({ readings: [
      { key: 'a', label: 'a', value_mm: 1, status: 'measured' }, { key: 'a', label: 'b', value_mm: 2, status: 'measured' }] }).success).toBe(false);
    expect(RoomSet.schema.safeParse({ rooms: [{ urn: 'x' }] }).success).toBe(false);
  });
});

describe('fit with today’s document model (doc/schema.ts, doc/derive.ts)', () => {
  it('a survey Spec converts to valid Measurements', () => {
    const spec = Spec.parse({ id: 'spec-x', source: 'sketch', measurements: [
      { key: 'w', label: 'Width', value: 2650, status: 'measured', expression: '75+100+90cm', pin: [10, 20] },
      { key: 'h', label: 'Height', value: 2550, status: 'to_verify', note: 'check' },
    ] });
    const m = measurementsFromSpec(spec);
    expect(Measurements.schema.safeParse(m).success).toBe(true);
    expect(m.readings[0]).toMatchObject({ key: 'w', value_mm: 2650, expression: '75+100+90cm', pin: [10, 20] });
  });

  it('rooms computed by derive.ts map onto RoomSet (polygon, area, perimeter, height, openings)', () => {
    const prov = { status: 'project' as const };
    const wall = (id: string, axis: 'x' | 'y', line: number, t: number, a: number, b: number) => ({
      id, group: id, kind: 'wall_core' as const, level: 'L0', axis, line: param(line, 'project'), thickness: param(t, 'project'),
      start: { at: a }, end: { at: b }, z_bottom_mm: 0, z_top_mm: 2800, provenance: prov,
    });
    const opening = (id: string, type: 'window' | 'door', host: string, along: number, width: number, sill: number, head: number) => ({
      id, type, level: 'L0', host, along: param(along, 'project'), width: param(width, 'project'), sill: param(sill, 'project'),
      head: param(head, 'project'), rooms: [3], provenance: prov,
    });
    const doc = Doc.parse({
      schema: 'myhouse.document/2', project: { id: 'demo', name: 'Demo', units: 'mm' },
      levels: [{ id: 'L0', name: 'Ground', elevation_mm: 0, ceiling_mm: 2550, wall_top_mm: 2800, slab_thickness_mm: 200 }],
      walls: [wall('WW', 'y', -150, 300, 3900, 6700), wall('WE', 'y', 2700, 100, 3900, 6500), wall('WS', 'x', 3950, 100, -300, 2750), wall('WN', 'x', 6550, 300, -300, 2750)],
      frozen_walls: [],
      openings: [opening('W01', 'window', 'WW', 4750, 900, 1200, 2100), opening('W02', 'window', 'WN', 1000, 600, 1500, 2100), opening('D01', 'door', 'WE', 4150, 800, 0, 2050)],
      rooms: [{ id: 'R03', number: 3, name: 'Bathroom', level: 'L0', clear_height_mm: 2550, provenance: prov,
        edges: [{ axis: 'x', c: 0, bind: { wall: 'WW', side: 1 } }, { axis: 'y', c: 4000, bind: { wall: 'WS', side: 1 } },
          { axis: 'x', c: 2650, bind: { wall: 'WE', side: -1 } }, { axis: 'y', c: 6400, bind: { wall: 'WN', side: -1 } }],
        vertices_mm: [[0, 6400], [0, 4000], [2650, 4000], [2650, 6400]] }],
      issues: [], workspaces: [{ id: 'demo-house', name: 'Demo' }], items: [], specs: [],
    });
    const d = derive(doc);
    const payload: RoomSetT = {
      rooms: doc.rooms.map(r => {
        const { polygon, area_m2 } = d.rooms.get(r.id)!;
        return {
          urn: `demo-house/model#${r.id}`, number: r.number, name: r.name, level: r.level, polygon, area_m2,
          perimeter_mm: polygonPerimeterMm(polygon), clearHeight_mm: r.clear_height_mm, status: r.provenance.status,
          openings: doc.openings.filter(o => o.rooms.includes(r.number)).map(o => ({
            urn: `demo-house/model#${o.id}`, type: o.type, host: o.host, width_mm: o.width.value, sill_mm: o.sill.value, head_mm: o.head.value })),
        };
      }),
    };
    expect(RoomSet.schema.safeParse(payload).success).toBe(true);
    expect(payload.rooms[0].area_m2).toBeCloseTo(6.36, 6);
    expect(payload.rooms[0].perimeter_mm).toBe(10100);
    expect(payload.rooms[0].openings).toHaveLength(3);
  });
});

describe('Drawing2D@1.2 (annotation groups, B4)', () => {
  const item = { id: 'd1', layer: 'dim', kind: 'dimension', points: [[0, 0], [1000, 0]], text: '100', offset: 8 };
  it('a 1.1 payload is valid 1.2; groups/roles/legend validate; 1.1 stays resolvable', () => {
    const c12 = contracts.resolve('Drawing2D@^1.2')!, c11 = contracts.get('Drawing2D', '1.1.0')!;
    expect(c12.version).toBe('1.2.0');
    expect(c12.schema.safeParse({ units: 'mm', layers: [], items: [item] }).success).toBe(true);
    const p12 = { units: 'mm', layers: [], items: [{ ...item, group: 'chain:N1', role: 'dimension-chain' }], legend: [{ hatch: 'masonry', label: 'mur' }] };
    expect(c12.schema.safeParse(p12).success).toBe(true);
    expect(c11.schema.safeParse(p12).success).toBe(true);                    // older readers ignore the new keys
    expect(c12.schema.safeParse({ ...p12, items: [{ ...item, role: 'nope' }] }).success).toBe(false);
  });
});
