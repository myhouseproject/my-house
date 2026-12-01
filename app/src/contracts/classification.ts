// Element classification (tech lead addendum, R2): every element record may carry
//   classification: { system: 'ifc4x3' | 'uniclass2015' | 'uniformat2', code: string }[]
// Defaults per element kind come from docs/design/standards/rules/classification.yaml (generated into
// classification-data.ts). Producers fill the default when the authored element has none; an authored value wins.
// Pure (zod only) so kernel/ and types/ can import it.
import { z } from 'zod';
import { CLASSIFICATION_ROWS, CLASSIFICATION_VERSION } from './classification-data';

export { CLASSIFICATION_VERSION };
export const ClassificationSystem = z.enum(['ifc4x3', 'uniclass2015', 'uniformat2']);
export type ClassificationSystem = z.infer<typeof ClassificationSystem>;
export const ClassificationSchema = z.array(z.object({ system: z.union([ClassificationSystem, z.string().min(1)]), code: z.string().min(1) }));
export type Classification = { system: ClassificationSystem | (string & {}); code: string }[];

const TABLE = new Map<string, Classification>(CLASSIFICATION_ROWS.map(([kind, ifc, uniclass, uniformat]) => [kind, [
  ...(ifc && ifc !== '-' ? [{ system: 'ifc4x3' as const, code: ifc }] : []),
  ...(uniclass && uniclass !== '-' ? [{ system: 'uniclass2015' as const, code: uniclass }] : []),
  ...(uniformat && uniformat !== '-' ? [{ system: 'uniformat2' as const, code: uniformat }] : []),
]]));

/** Element kinds of the classification catalogue ('wall.exterior', 'door.interior', 'space.room', …). */
export const classificationKinds = (): string[] => [...TABLE.keys()];

/** Default classification of a catalogue kind (a fresh copy), or undefined for an unknown kind. */
export function defaultClassification(kind: string): Classification | undefined {
  const c = TABLE.get(kind);
  return c ? c.map(x => ({ ...x })) : undefined;
}

/** The authored classification when present, otherwise the default of `kind` (undefined when neither exists). */
export function classificationOr(authored: Classification | undefined, kind: string): Classification | undefined {
  return authored?.length ? authored : defaultClassification(kind);
}

// ───────── element kind of the platform records → catalogue kind ─────────
/** Plan walls (kernel KWall.kind / Geometry.Level wall kind). */
export function wallKind(kind: string): string {
  return ({ exterior: 'wall.exterior', structural: 'wall.load_bearing', partition: 'wall.partition', column: 'column', wall_core: 'wall.load_bearing' } as Record<string, string>)[kind] ?? 'wall.partition';
}
/** Plan openings; a door in an exterior wall is an exterior door. */
export function openingKind(kind: string, hostKind?: string): string {
  if (kind === 'door') return hostKind === 'exterior' ? 'door.exterior' : 'door.interior';
  return ({ window: 'window', passage: 'opening.passage', niche: 'opening.niche' } as Record<string, string>)[kind] ?? 'opening.passage';
}
/** Room surfaces (SurfaceSet kind). */
export function surfaceKind(kind: string): string {
  return ({ floor: 'finish.floor', ceiling: 'finish.ceiling', wall: 'finish.wall', reveal: 'finish.wall' } as Record<string, string>)[kind] ?? 'finish.wall';
}
/** Service points (ServicePointSet kind). */
export function servicePointKind(kind: string): string {
  return ({ socket: 'point.socket', data: 'point.data', switch: 'point.switch', light: 'luminaire', luminaire: 'luminaire', water: 'water_point', waste: 'water_point', drain: 'drain.floor', smoke: 'detector.smoke' } as Record<string, string>)[kind] ?? 'water_point';
}
/** Placements (PlacementSet category). */
export function placementKind(category: string | undefined): string {
  const c = (category ?? '').toLowerCase();
  if (/wc|toilet/.test(c)) return 'fixture.wc';
  if (/basin|umyw/.test(c)) return 'fixture.basin';
  if (/bath|wann/.test(c)) return 'fixture.bath';
  if (/shower|prysz/.test(c)) return 'fixture.shower';
  if (/sink|zlew/.test(c)) return 'fixture.sink';
  if (/kitchen|cabinet|szafk/.test(c)) return 'casework.cabinet';
  if (/appliance|agd/.test(c)) return 'appliance';
  if (/light|lamp|lumin/.test(c)) return 'luminaire';
  return 'furniture';
}
/** Scene3D node kind. */
export function sceneNodeKind(kind: string | undefined): string | undefined {
  return ({ wall: 'wall.load_bearing', opening: 'window', glass: 'window', floor: 'slab.floor', slab: 'slab.floor', roof: 'roof', gable: 'wall.exterior', stair: 'stair', landing: 'stair', furniture: 'furniture', finish: 'finish.wall', fixture: 'fixture.basin', frozen: 'wall.load_bearing' } as Record<string, string>)[kind ?? ''];
}
/** Other plan elements. */
export const ROOM_KIND = 'space.room', SLAB_KIND = 'slab.floor', ROOF_KIND = 'roof', STAIR_KIND = 'stair';
