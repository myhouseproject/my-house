import { describe, expect, it } from 'vitest';
import { contracts, CHANGELOG, inputsStatus, payloadStatus, R1_STAGED, R1_STAGED_CHANGELOG, stampStatus, STATUS_ORDER } from './index';
import { demoHouse, demoHouseLatest } from './fixtures/demo-house';

describe('R1 staged contract versions are additive', () => {
  it('every registered payload of the same id validates against the staged version', () => {
    for (const c of Object.values(R1_STAGED)) {
      for (const payload of [demoHouse[c.id], demoHouseLatest[c.id]].filter(Boolean)) {
        const r = c.schema.safeParse(payload);
        expect(r.success, `${c.id}@${c.version}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 2))}`).toBe(true);
      }
      const current = contracts.get(c.id)!;
      expect(c.version > current.version, `${c.id}: staged ${c.version} > registered ${current.version}`).toBe(true);
      expect(c.version.split('.')[0]).toBe(current.version.split('.')[0]);
      expect(R1_STAGED_CHANGELOG[c.id].version).toBe(c.version);
      expect(CHANGELOG[c.id].some(e => e.version === c.version), 'staged versions are not in the live changelog yet').toBe(false);
    }
  });
  it('the staged versions check what they add', () => {
    const sm = { tables: { Rooms: [{ urn: 'a#R1', status: 'assumed' }] }, relationships: [{ from: 'Rooms', to: 'Surfaces', cardinality: '1:n', name: 'Surfaces', fromColumn: 'urn', toColumn: 'room' }], measures: [{ id: 'm', label: { pl: 'x', en: 'x' }, unit: '%', expr: 'sum(Rooms.area_m2)', grain: ['opening'] }] };
    expect(R1_STAGED.SemanticModelV1_1.schema.safeParse(sm).success).toBe(true);
    expect(contracts.get('SemanticModel')!.schema.safeParse(sm).success).toBe(false);          // why it is a new version
    expect(R1_STAGED.SemanticModelV1_1.statusOf!(sm as never)).toBe('assumed');
    const node = { id: 'n', geometry: { kind: 'extrusion', outline: [[0, 0], [1, 0], [1, 1]], z0: 0, z1: 1, holes: [[[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]]] }, element: 'w/p#W1', owner: 'p', level: 'L0', kind: 'wall', materials: ['brick'], status: 'measured' };
    expect(R1_STAGED.Scene3DV1_2.schema.safeParse({ units: 'm', nodes: [node], materials: [] }).success).toBe(true);
    expect(R1_STAGED.Scene3DV1_2.schema.safeParse({ units: 'm', nodes: [{ ...node, kind: 'spaceship' }], materials: [] }).success).toBe(false);
    expect(R1_STAGED.Scene3DV1_2.schema.safeParse({ units: 'm', nodes: [{ ...node, geometry: { kind: 'extrusion' } }], materials: [] }).success).toBe(false);
    const gl = demoHouseLatest['Geometry.Level'] ?? demoHouse['Geometry.Level'];
    expect(R1_STAGED.GeometryLevelV1_2.schema.safeParse({ ...(gl as object), solution: { level: { id: 'L0', name: 'P' }, walls: [], openings: [], rooms: [], surfaces: [], slabs: [], roofs: [], stairs: [], frozen: [] } }).success).toBe(true);
    expect(R1_STAGED.GeometryLevelV1_2.schema.safeParse({ ...(gl as object), solution: { level: { id: 'L0' } } }).success).toBe(false);
  });
});

describe('provenance convention (E04-F01-S04)', () => {
  it('weakest of own records and inputs; derived is neutral; to_verify is weakest', () => {
    expect(STATUS_ORDER[0]).toBe('to_verify');
    expect(stampStatus({ rows: [] }, ['measured', 'derived'], 'project')).toEqual({ rows: [], status: 'project' });
    expect(stampStatus({ rows: [], status: 'assumed' }, [])).toEqual({ rows: [] });
    expect(stampStatus({ x: 1 }, ['measured'], 'to_verify').status).toBe('to_verify');
  });
  it('payloadStatus uses the contract statusOf, falls back to the summary, never throws', () => {
    const RoomSet = contracts.get('RoomSet')!;
    expect(payloadStatus(RoomSet, { rooms: [{ status: 'measured' }, { status: 'assumed' }] })).toBe('assumed');
    expect(payloadStatus(undefined, { status: 'ordered' })).toBe('ordered');
    expect(payloadStatus(RoomSet, null)).toBeUndefined();
    expect(payloadStatus(contracts.get('SurfaceSet')!, { surfaces: 'garbage', status: 'project' })).toBe('project');
  });
  it('inputsStatus folds every connected input (engine status wins)', () => {
    expect(inputsStatus({ a: [{ payload: { status: 'measured' } }, { payload: {}, status: 'assumed' }], b: [{ payload: { status: 'ordered' } }] })).toBe('assumed');
    expect(inputsStatus({})).toBeUndefined();
  });
});
