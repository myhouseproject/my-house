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

/** Command names of the member types this façade dispatches to. Furniture/plumbing/lighting are ours (agent D);
 *  the cladding names are agreed with agent A in INTERFACE_REQUESTS (D-R2-06) – pending confirmation. */
export const CMD = {
  furnishing: { place: 'furnishing.place', move: 'furnishing.move', setOffset: 'furnishing.setOffset', rotate: 'furnishing.rotate', remove: 'furnishing.remove', setHeight: 'furnishing.setHeight' },
  plumbing: { add: 'plumbing.addPoint', move: 'plumbing.movePoint', set: 'plumbing.setPoint', remove: 'plumbing.removePoint', resolve: 'plumbing.resolveRequest' },
  lighting: { add: 'lighting.addPoint', move: 'lighting.movePoint', set: 'lighting.setPoint', remove: 'lighting.removePoint', resolve: 'lighting.resolveRequest', connect: 'lighting.connectSwitch' },
  cladding: { assign: 'cladding.assignProduct', setOrigin: 'cladding.setOrigin' },
} as const;

/** Bathroom fixtures offered in the façade (generic type defaults of the Furniture component's catalogue). */
export const FIXTURES: { key: string; pl: string; en: string; w: number; d: number }[] = [
  { key: 'generic:wc', pl: 'WC', en: 'WC', w: 360, d: 540 }, { key: 'generic:basin', pl: 'Umywalka', en: 'Basin', w: 600, d: 450 },
  { key: 'generic:vanity', pl: 'Szafka z umywalką', en: 'Vanity', w: 800, d: 460 }, { key: 'generic:bath', pl: 'Wanna', en: 'Bathtub', w: 1700, d: 750 },
  { key: 'generic:shower', pl: 'Brodzik', en: 'Shower tray', w: 900, d: 900 }, { key: 'generic:washer', pl: 'Pralka', en: 'Washer', w: 600, d: 600 },
  { key: 'generic:mirror', pl: 'Lustro', en: 'Mirror', w: 800, d: 30 }, { key: 'generic:towel-rail', pl: 'Grzejnik łazienkowy', en: 'Towel radiator', w: 500, d: 100 },
];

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
/** Main product of a finish: the first band with a product, else the first quantity line. */
export const finishProduct = (f: FinishLoose | undefined): string | undefined => f?.bands?.find(b => b.product && b.kind !== 'none')?.product ?? f?.quantities?.[0]?.product;
