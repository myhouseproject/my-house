// Room sheet (ported from ui/editors.tsx RoomEditor): outline, walls with lengths, openings, floor/wall areas.
import type { OutputDef, Parts, ResolvedInputs } from '../../sdk';
import { elementOf, inputPayloads, readPart, weakest } from '../../sdk';
import { ROOM, type Measurements, type RoomPart, type RoomSet, type RoomSheet } from './model';

const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

export function pickRoom(rooms: RoomSet['rooms'], choice: string | null) {
  if (choice) { const hit = rooms.find(r => r.urn === choice || r.id === choice || r.id === elementOf(choice)); if (hit) return hit; }
  return rooms[0];
}

export function roomSheet(part: RoomPart, inputs: ResolvedInputs): RoomSheet {
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(rs => rs.rooms);
  const readings = inputPayloads<Measurements>(inputs, 'measurements').flatMap(m => m.readings.map(r => ({ key: r.key, label: r.label, value_mm: r.value_mm, status: r.status, ...(r.expression ? { expression: r.expression } : {}) })));
  const r = pickRoom(rooms, part.room);
  if (!r) return { room: null, walls: [], openings: [], readings };
  const p = r.polygon, h = r.clearHeight_mm;
  const walls = p.map((a, i) => { const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); return { index: i + 1, from: a, to: b, length_mm: Math.round(len * 10) / 10, gross_m2: round((len * h) / 1e6) }; });
  const gross = (r.perimeter_mm * h) / 1e6, open = r.openings.reduce((s, o) => s + o.width_mm * o.height_mm, 0) / 1e6;
  const status = weakest([r.status, ...readings.map(x => x.status)]);
  return {
    room: { urn: r.urn, id: r.id, number: r.number, name: r.name, level: r.level, polygon: p, area_m2: r.area_m2, perimeter_m: round(r.perimeter_mm / 1000), clearHeight_mm: h, grossWall_m2: round(gross), netWall_m2: round(gross - open) },
    walls, openings: r.openings, readings, ...(status ? { status } : {}),
  };
}

export const outputs: Record<string, OutputDef> = {
  room: { dependsOn: { parts: [ROOM], inputs: ['rooms', 'measurements'] }, compute: (_ctx, parts: Parts, inputs) => roomSheet(readPart<RoomPart>(parts, ROOM), inputs) },
};
