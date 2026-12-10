// Plumbing – part schema (supply / drain / WC / shower points and risers on wall surfaces with heights).
import { z } from 'zod';

export const PART = 'plumbing.yaml';
export const TYPE_ID = 'myhouse.plumbing';
export const ICON = 'M5 4v6a4 4 0 0 0 4 4h6a4 4 0 0 1 4 4v2M3 4h4M17 20h4';

export const POINT_KINDS = ['cold', 'hot', 'drain', 'wc', 'shower', 'riser'] as const;
export type PointKind = typeof POINT_KINDS[number];
const nonneg = z.number().finite().nonnegative();
export const Status = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']);
// onWall: the floor plan wall ('Z03') – the stable reference; `wall` ('S2') is its room-local label
export const Host = z.object({ wall: z.string().min(1), u: nonneg, from: z.enum(['start', 'end']), onWall: z.string().min(1).optional() });
export type Host = z.infer<typeof Host>;
const Id = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/);

export const Point = z.object({
  id: Id, kind: z.enum(POINT_KINDS), room: z.string().min(1),
  host: Host.optional(),                                      // wall outlet: offset along the finished wall face
  at: z.tuple([z.number().finite(), z.number().finite()]).optional(),   // floor drain / riser: plan position
  height: nonneg.optional(),                                  // axis height above finished floor (mm)
  dn: z.number().int().positive().optional(),                 // nominal diameter (mm): 16/20 supply, 50/110 drain
  medium: z.enum(['cold', 'hot', 'circulation', 'waste']).optional(),   // risers
  label: z.string().max(80).optional(),
  resolves: z.string().optional(),
  status: Status,
});
export type Point = z.infer<typeof Point>;

export const PlumbingPart = z.object({ points: z.array(Point) }).superRefine((p, ctx) => {
  const ids = new Set<string>();
  p.points.forEach((x, i) => { if (ids.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate point ${x.id}`, path: ['points', i] }); ids.add(x.id); });
});
export type PlumbingPart = z.infer<typeof PlumbingPart>;
export const emptyPart = (): PlumbingPart => ({ points: [] });

export const DEFAULTS: Record<PointKind, { h: number; dn: number; prefix: string }> = {
  cold: { h: 550, dn: 16, prefix: 'ZW' }, hot: { h: 550, dn: 16, prefix: 'CW' }, drain: { h: 500, dn: 50, prefix: 'K' },
  wc: { h: 220, dn: 110, prefix: 'WC' }, shower: { h: 0, dn: 50, prefix: 'OP' }, riser: { h: 0, dn: 110, prefix: 'PION' },
};
/** English tag prefixes (acceptance-5): what drawings and lists show, and the prefix of ids the editors generate.
 *  DEFAULTS.prefix stays the id prefix of a command WITHOUT an id, so histories from before v2 replay unchanged. */
export const TAG_PREFIX: Record<PointKind, string> = { cold: 'CW', hot: 'HW', drain: 'W', wc: 'WC', shower: 'SD', riser: 'R' };
const numOf = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 0);
/** Next number of a kind: one more than any point of that kind, whatever its id prefix (legacy ZW1 or new CW2) – so no
 *  two points of a kind ever print the same tag. */
export const nextKindNumber = (points: readonly { id: string; kind: PointKind }[], kind: PointKind) => 1 + Math.max(0, ...points.filter(p => p.kind === kind).map(p => numOf(p.id)));
function freeId(points: readonly { id: string; kind: PointKind }[], kind: PointKind, prefix: string): string {
  const ids = new Set(points.map(p => p.id));
  let n = nextKindNumber(points, kind);
  while (ids.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}
/** Id an editor passes with plumbing.addPoint / resolveRequest (deterministic replay): English prefix, kind number. */
export const newPointId = (points: readonly { id: string; kind: PointKind }[], kind: PointKind) => freeId(points, kind, TAG_PREFIX[kind]);
/** Id of a command without one (older histories): the legacy prefix, numbered by kind. */
export const legacyPointId = (points: readonly { id: string; kind: PointKind }[], kind: PointKind) => freeId(points, kind, DEFAULTS[kind].prefix);
/** English tag shown on drawings and lists: kind prefix + the point's number (ZW1 → CW1 cold, CW1 → HW1 hot, K1 → W1). */
export const tagOf = (p: { id: string; kind: PointKind }) => `${TAG_PREFIX[p.kind]}${p.id.match(/(\d+)$/)?.[1] ?? ''}`;
export const TAG_LEGEND = 'CW cold water · HW hot water · W waste · WC WC drain · SD shower drain · R riser';
export const KIND_LABEL: Record<PointKind, { pl: string; en: string }> = {
  cold: { pl: 'Woda zimna (ZW)', en: 'Cold water (CW)' }, hot: { pl: 'Ciepła woda (CWU)', en: 'Hot water (HW)' }, drain: { pl: 'Odpływ kanalizacji', en: 'Drain' },
  wc: { pl: 'Odpływ WC', en: 'WC drain' }, shower: { pl: 'Odpływ prysznica', en: 'Shower drain' }, riser: { pl: 'Pion', en: 'Riser' },
};
export const CONTRACT_KIND: Record<PointKind, 'water_cold' | 'water_hot' | 'waste' | 'other'> = { cold: 'water_cold', hot: 'water_hot', drain: 'waste', wc: 'waste', shower: 'waste', riser: 'other' };

export function nextId(ids: string[], prefix: string): string {
  let n = 0;
  for (const id of ids) { const m = id.match(new RegExp(`^${prefix}(\\d+)$`)); if (m) n = Math.max(n, Number(m[1])); }
  return `${prefix}${n + 1}`;
}
export interface RequestLoose { urn: string; kind: string; room: string; surface?: string; position: [number, number]; height_mm: number; status?: string; for?: string; label?: string; u_mm?: number }
export interface PlacementLoose { urn: string; label?: string; footprint?: [number, number][]; room: string }
