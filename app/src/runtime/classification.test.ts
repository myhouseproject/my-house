// R2 tech lead addendum: element classification defaults (IFC 4.3 / Uniclass 2015 / Uniformat II) from
// docs/design/standards/rules/classification.yaml – generated table, kind mapping, kernel + floor plan producers.
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  classificationKinds, defaultClassification, openingKind, placementKind, sceneNodeKind, servicePointKind, surfaceKind, wallKind,
  ROOF_KIND, ROOM_KIND, SLAB_KIND, STAIR_KIND, CLASSIFICATION_VERSION,
} from '../contracts/classification';
import { contracts } from '../contracts';
import { solvePlan } from '../kernel';
import { twoRoomPlan } from '../kernel/fixtures/plans';
import { createBuiltinRegistry } from '../sdk/catalog';
import { computeOutput } from '../sdk';
import { demoComponent } from '../types/floorplan/fixtures';

const doc = yaml.load(readFileSync(new URL('../../../docs/design/standards/rules/classification.yaml', import.meta.url), 'utf8')) as { classification: { version: string }; kinds: { kind: string; ifc: string; uniclass: string; uniformat: string }[] };

describe('classification defaults', () => {
  it('the generated table equals classification.yaml (run node scripts/gen-classification.mjs after a change)', () => {
    expect(CLASSIFICATION_VERSION).toBe(String(doc.classification.version));
    expect(classificationKinds()).toEqual(doc.kinds.map(k => k.kind));
    const w = doc.kinds.find(k => k.kind === 'wall.exterior')!;
    expect(defaultClassification('wall.exterior')).toEqual([{ system: 'ifc4x3', code: w.ifc }, { system: 'uniclass2015', code: w.uniclass }, { system: 'uniformat2', code: String(w.uniformat) }]);
    expect(defaultClassification('space.room')!.map(c => c.system)).toEqual(['ifc4x3', 'uniclass2015']);   // Uniformat '-' dropped
    expect(defaultClassification('no.such.kind')).toBeUndefined();
  });
  it('every platform element kind maps to a catalogue kind', () => {
    const kinds = new Set(classificationKinds());
    const mapped = [
      ...['exterior', 'structural', 'partition', 'column', 'wall_core'].map(wallKind),
      ...['window', 'passage', 'niche'].map(k => openingKind(k)), openingKind('door', 'exterior'), openingKind('door', 'partition'),
      ...['floor', 'wall', 'ceiling', 'reveal'].map(surfaceKind),
      ...['socket', 'data', 'switch', 'light', 'water', 'waste', 'drain', 'other'].map(servicePointKind),
      ...['WC', 'umywalka', 'wanna', 'shower', 'zlew', 'kitchen', 'appliance', 'lamp', undefined].map(placementKind),
      ...['wall', 'opening', 'glass', 'floor', 'slab', 'roof', 'gable', 'stair', 'landing', 'furniture', 'finish', 'fixture', 'frozen'].map(k => sceneNodeKind(k)!),
      ROOM_KIND, SLAB_KIND, ROOF_KIND, STAIR_KIND,
    ];
    for (const k of mapped) expect(kinds.has(k), k).toBe(true);
    expect(openingKind('door', 'exterior')).toBe('door.exterior');
    expect(openingKind('door', 'partition')).toBe('door.interior');
  });
  it('the kernel fills defaults per element kind; an authored classification wins', () => {
    const m = twoRoomPlan();
    m.walls[0] = { ...m.walls[0], classification: [{ system: 'uniclass2015', code: 'EF_25_10_25' }] };
    const s = solvePlan(m);
    expect(s.walls[0].classification).toEqual([{ system: 'uniclass2015', code: 'EF_25_10_25' }]);
    for (const w of s.walls.slice(1)) expect(w.classification, w.id).toEqual(defaultClassification(wallKind(w.kind)));
    for (const o of s.openings) expect(o.classification![0].system).toBe('ifc4x3');
    expect(s.openings.find(o => o.kind === 'window')!.classification![0].code).toBe('IfcWindow.WINDOW');
    for (const r of s.rooms) expect(r.classification).toEqual(defaultClassification('space.room'));
  });
  it('floor plan outputs (Geometry.Level 1.3, RoomSet 1.2) carry it and validate', () => {
    const fp = createBuiltinRegistry().get('myhouse.floorplan')!;
    const c = demoComponent(fp);
    const level = computeOutput(fp, c, 'level') as { walls: { classification?: unknown }[]; openings: { classification?: unknown }[]; rooms: { classification?: unknown }[] };
    const rooms = computeOutput(fp, c, 'rooms') as { rooms: { classification?: unknown; openings: { classification?: unknown }[] }[] };
    expect([...level.walls, ...level.openings, ...level.rooms].every(e => Array.isArray(e.classification))).toBe(true);
    expect(rooms.rooms.every(r => Array.isArray(r.classification) && r.openings.every(o => Array.isArray(o.classification)))).toBe(true);
    expect(contracts.get('Geometry.Level')!.version).toBe('1.4.0');
    expect(contracts.get('Geometry.Level')!.schema.safeParse(level).success).toBe(true);
    expect(contracts.get('RoomSet')!.schema.safeParse(rooms).success).toBe(true);
    // the new versions keep classification (not stripped) and reject a malformed one
    const parsed = contracts.get('RoomSet')!.schema.parse(rooms) as typeof rooms;
    expect(parsed.rooms[0].classification).toEqual(defaultClassification('space.room'));
    const bad = { ...rooms, rooms: [{ ...rooms.rooms[0], classification: [{ system: 'ifc4x3' }] }] };
    expect(contracts.get('RoomSet')!.schema.safeParse(bad).success).toBe(false);
  });
});
