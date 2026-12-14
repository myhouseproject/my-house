// The semantic model (E11-F05-S01): entity tables over an assembled building; every row carries a status.
// URNs: `${urnPrefix(levelId)}#${elementId}` (rooms 'R07', surfaces 'R07.S2', walls 'P12.1', openings 'W05').
import type { BuildingSolution, Loop, PlanSolution, SemanticTables, SolvedWall, Status } from '../api';
import { weakestStatus } from '../building/cells';
import { area, clipConvex, clipHalfPlane, isConvex, round } from '../building/geom';
import type { SolvedRoofEx } from '../building/roof';
import type { SolvedStairEx } from '../building/stair';
import type { SemanticTablesEx } from './schema';
import { openSpaceKeys } from '../rules/building';
import { elementStage, wallLayerStages } from '../../contracts/stages';

/** PN-ISO 9836 attic rule thresholds (mm): ≥ 2.20 m counts fully, 1.40–2.20 m by half, < 1.40 m not at all. */
export const ATTIC = { full: 2200, half: 1400 } as const;

interface Plane { plan: Loop; eq: [number, number, number] }

/** Floor area of a room by clear-height zone under the roof planes (flat ceiling caps the height). */
export function heightZones(polygon: Loop, ffl: number, ceiling: number, planes: Plane[]): { h220: number; h140: number; h0: number } {
  const total = area(polygon);
  let a220 = 0, a140 = 0, covered = 0;
  const atLeast = (piece: Loop, eq: Plane['eq'], T: number) => {
    if (ceiling < T) return 0;
    // eq[0]·x + eq[1]·y + eq[2] − ffl ≥ T   ⇔   −eq[0]·x − eq[1]·y ≤ eq[2] − ffl − T
    return area(clipHalfPlane(piece, -eq[0], -eq[1], eq[2] - ffl - T));
  };
  for (const p of planes) {
    const piece = isConvex(p.plan) ? clipConvex(polygon, p.plan) : isConvex(polygon) ? clipConvex(p.plan, polygon) : [];
    if (!piece.length) continue;
    const a = area(piece);
    covered += a;
    const f = atLeast(piece, p.eq, ATTIC.full), h = atLeast(piece, p.eq, ATTIC.half);
    a220 += f; a140 += h - f;
  }
  const rest = Math.max(0, total - covered);
  if (ceiling >= ATTIC.full) a220 += rest; else if (ceiling >= ATTIC.half) a140 += rest;
  return { h220: a220 / 1e6, h140: a140 / 1e6, h0: Math.max(0, total - a220 - a140) / 1e6 };
}

function openingArea(w: SolvedWall, plan: PlanSolution): number {
  const base = w.base.v, top = w.top.v;
  return plan.openings.filter(o => o.host === w.id).reduce((s, o) => s + o.width.v * Math.max(0, Math.min(o.head.v, top) - Math.max(o.sill.v, base)), 0);
}

export function semanticEx(building: BuildingSolution, urnPrefix: (levelId: string) => string): SemanticTablesEx {
  const t: SemanticTablesEx = { Levels: [], Rooms: [], Walls: [], Surfaces: [], Openings: [], Slabs: [], Roofs: [], RoofPlanes: [], WallLayers: [], Stairs: [] };
  const roofPlanes: Plane[] = building.levels.flatMap(l => l.roofs.flatMap(r => ((r as SolvedRoofEx).planes ?? []).filter(p => Array.isArray((p as Plane).eq)) as Plane[]));
  for (const L of building.levels) {
    const lv = L.level, id = lv.id, P = urnPrefix(id), u = (e: string) => `${P}#${e}`;
    const ffl = lv.elevation.v;
    t.Levels.push({ id, name: lv.name, elevation_mm: ffl, ceiling_mm: lv.ceiling.v, wallTop_mm: lv.wallTop.v, slab_mm: lv.slab.v, status: weakestStatus([lv.elevation.status, lv.ceiling.status]) });
    const spaces = openSpaceKeys(L.rooms);
    for (const r of L.rooms) {
      const z = heightZones(r.polygon, ffl, r.clearHeight.v, roofPlanes.filter(p => Math.min(...p.plan.map(([x, y]) => p.eq[0] * x + p.eq[1] * y + p.eq[2])) < ffl + r.clearHeight.v && Math.max(...p.plan.map(([x, y]) => p.eq[0] * x + p.eq[1] * y + p.eq[2])) > ffl));
      t.Rooms.push({
        urn: u(r.id), id: r.id, number: r.number, name: r.name, level: id, area_m2: r.area_m2.v, perimeter_m: r.perimeter_m.v, clearHeight_mm: r.clearHeight.v, volume_m3: r.volume_m3.v,
        area_h220_m2: round(z.h220), area_h140_220_m2: round(z.h140), area_h0_140_m2: round(z.h0),
        // open-plan space (rebuild bug 6 follow-up): the daylight 1:8 is judged over the whole space
        ...(spaces.has(r.id) ? { space: `${id}:${spaces.get(r.id)}` } : {}),
        status: weakestStatus([r.status, r.area_m2.status, r.clearHeight.status]),
      });
    }
    for (const w of L.walls) {
      const height = Math.max(0, w.top.v - w.base.v), len = w.length.v, holes = openingArea(w, L);
      const gross = (len * height) / 1e6, net = Math.max(0, len * height - holes) / 1e6;
      let vol = 0;
      const stages = wallLayerStages(w);
      w.layers.forEach((ly, i) => {
        const v = (net * ly.thickness.v) / 1000;
        vol += v;
        t.WallLayers.push({ urn: u(`${w.id}.L${i + 1}`), wall: u(w.id), level: id, name: ly.name, material: ly.material, fn: ly.fn, thickness_mm: ly.thickness.v, length_m: round(len / 1000), height_m: round(height / 1000), area_m2: round(net, 4), volume_m3: round(v, 4), stage: stages[i], status: weakestStatus([w.status, ly.thickness.status]) });
      });
      if (!w.layers.length) vol = (net * w.thickness.v) / 1000;
      // '~' marks a wall with its layers mirrored: still the same wall type in a schedule (round 9: "ZW-CER25-EPS15~")
      t.Walls.push({ urn: u(w.id), id: w.id, group: w.group, level: id, type: w.type.replace(/~$/, ''), kind: w.kind, length_m: round(len / 1000), height_m: round(height / 1000), thickness_mm: w.thickness.v, grossArea_m2: round(gross, 4), netArea_m2: round(net, 4), volume_m3: round(vol, 4), stage: elementStage(w.kind, w.stage), status: weakestStatus([w.status, w.length.status, w.thickness.status]) });
    }
    for (const s of L.surfaces) {
      t.Surfaces.push({
        urn: u(s.urn), room: u(s.room), level: id, kind: s.kind, wall: s.face ? u(s.face.wall) : '', side: s.face?.side ?? 0,
        grossArea_m2: s.grossArea_m2.v, netArea_m2: s.netArea_m2.v, openingsArea_m2: s.openingsArea_m2.v, perimeter_m: s.perimeter_m.v, width_mm: s.width.v, height_mm: s.height.v, status: s.status,
      });
    }
    const hostKind = new Map(L.walls.map(w => [w.id, w.kind]));
    for (const o of L.openings) {
      const h = Math.max(0, o.head.v - o.sill.v);
      t.Openings.push({ urn: u(o.id), id: o.id, kind: o.kind, host: u(o.host), level: id, label: '', width_mm: o.width.v, height_mm: round(h, 1), sill_mm: o.sill.v, head_mm: o.head.v, area_m2: round((o.width.v * h) / 1e6, 4), rooms: o.rooms.map(u), stage: elementStage(o.kind, o.stage, hostKind.get(o.host)), status: o.status });
    }
    for (const s of L.slabs) t.Slabs.push({ urn: u(s.id), id: s.id, level: id, thickness_mm: s.thickness.v, holes: s.holes.length, area_m2: s.area_m2.v, volume_m3: s.volume_m3.v, stage: elementStage('slab', (s as { stage?: string }).stage), status: s.status });
    for (const r of L.roofs) {
      const planArea = ((r as SolvedRoofEx).planes ?? []).reduce((a, p) => a + area((p as Plane).plan ?? p.outline3d.map(v => [v[0], v[1]])), 0);
      t.Roofs.push({ urn: u(r.id), id: r.id, level: id, kind: (r as SolvedRoofEx).kind ?? '', area_m2: round(planArea / 1e6), slopeArea_m2: r.slopeArea_m2.v, pitchDeg: r.pitchDeg.v, ridge_mm: r.ridge.v, stage: elementStage('roof', (r as { stage?: string }).stage), status: r.status });
      // OUT-SCHED-008: one row per roof plane – plan area, sloped area and pitch from the plane equation
      // (z = a·x + b·y + c: pitch = atan(√(a² + b²)), sloped area = plan area · √(1 + a² + b²)); build-up where modelled
      const buildup = (r as SolvedRoofEx).buildup;
      ((r as SolvedRoofEx).planes ?? []).forEach((p, i) => {
        const eq = (p as Plane).eq ?? [0, 0, 0], g = Math.hypot(eq[0], eq[1]), pa = area((p as Plane).plan ?? p.outline3d.map(v => [v[0], v[1]]));
        const pid = `${r.id}.P${i + 1}`;
        t.RoofPlanes.push({ urn: u(pid), id: pid, roof: u(r.id), level: id, kind: (r as SolvedRoofEx).kind ?? '', area_m2: round(pa / 1e6), slopeArea_m2: round((pa * Math.sqrt(1 + g * g)) / 1e6), pitchDeg: round((Math.atan(g) * 180) / Math.PI, 1), buildup_mm: typeof buildup === 'number' ? buildup : 0, stage: elementStage('roof', (r as { stage?: string }).stage), status: r.status });
      });
    }
    for (const s of L.stairs) {
      const x = s as SolvedStairEx;
      t.Stairs.push({ urn: u(s.id), id: s.id, level: id, to: x.to ?? '', kind: x.kind ?? '', risers: s.risers, riser_mm: s.riser.v, going_mm: s.going.v, width_mm: x.width ?? 0, stage: elementStage('stair', (s as { stage?: string }).stage), status: s.status });
    }
  }
  return t;
}

/** Frozen entry point (Kernel.semantic). The returned object also carries the additive columns and tables. */
export const semantic = (building: BuildingSolution, urnPrefix: (levelId: string) => string): SemanticTables => semanticEx(building, urnPrefix);

/** Weakest status of a table (for payload summaries). */
export const tableStatus = (rows: { status: Status }[]): Status => weakestStatus(rows.map(r => r.status));
