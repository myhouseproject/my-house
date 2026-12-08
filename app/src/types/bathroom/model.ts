// Bathroom – a composite (façade) component: it owns NO new data (ux.md §2: "one way to place a washbasin").
// Its part holds only the scope (room) and optional explicit member component ids; furniture, plumbing, lighting
// and cladding stay in their own components and are edited through dispatchTo().
import { z } from 'zod';

export const PART = 'bathroom.yaml';
export const TYPE_ID = 'myhouse.bathroom';
export const ICON = 'M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5a2 2 0 0 1 4 0';

export const MEMBER_ROLES = ['furnishing', 'plumbing', 'lighting', 'cladding', 'room'] as const;
export type MemberRole = typeof MEMBER_ROLES[number];
export const MEMBER_TYPE: Record<MemberRole, string> = { furnishing: 'myhouse.furnishing', plumbing: 'myhouse.plumbing', lighting: 'myhouse.lighting', cladding: 'myhouse.cladding', room: 'myhouse.room' };

export const BathroomPart = z.object({
  room: z.string().nullable(),                                       // room id ('R07') or null = first room of the input
  members: z.object(Object.fromEntries(MEMBER_ROLES.map(r => [r, z.string().optional()])) as Record<MemberRole, z.ZodOptional<z.ZodString>>),
});
export type BathroomPart = z.infer<typeof BathroomPart>;
export const emptyPart = (): BathroomPart => ({ room: null, members: {} });

// consumed shapes (private)
export interface PlacementLoose { urn: string; product: string; room: string; label?: string; footprint?: [number, number][]; host?: { surface: string; u_mm: number; from: string; gap_mm?: number }; transform: { x_mm: number; y_mm: number; z_mm: number; rotDeg: number }; size_mm?: { w: number; d: number; h: number }; clearance_mm?: number; category?: string; mount?: string; services?: string[] }
export interface PointLoose { urn: string; kind: string; subtype?: string; room: string; surface?: string; position: [number, number]; height_mm: number; status?: string; request?: boolean; resolves?: string; label?: string; u_mm?: number; corner?: string; for?: string }
/** FinishLayout@1 as the bathroom reads it: one record per surface and option in `finishes`. */
export interface FinishLoose { surface: string; room?: string; option?: string; bands?: { kind: string; product?: string }[]; quantities?: { product: string }[] }
export interface FinishLayoutLoose { options?: { id: string; active?: boolean }[]; finishes?: FinishLoose[] }

/** Finishes of the active option (one per surface) that actually carry a finish (a band other than 'none'). */
export function activeFinishes(layout: FinishLayoutLoose | undefined): FinishLoose[] {
  const active = layout?.options?.find(o => o.active)?.id ?? layout?.options?.[0]?.id ?? 'A';
  const out = new Map<string, FinishLoose>();
  for (const f of layout?.finishes ?? []) {
    if ((f.option ?? 'A') !== active) continue;
    if (!(f.bands ?? []).some(b => b.kind !== 'none') && !(f.quantities ?? []).length) continue;
    out.set(f.surface, f);
  }
  return [...out.values()];
}
