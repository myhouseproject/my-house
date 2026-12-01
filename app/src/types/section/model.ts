// Section / elevation – owned part (cut definition, annotations, template) and the consumed Geometry.Building shape.
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';

export const SECTION = 'section.yaml';
export const ICON = 'M3 20h18M5 20V9l7-5 7 5v11M3 12h18';
const Pt = z.tuple([z.number(), z.number()]);

export const SectionPart = z.object({
  mode: z.enum(['section', 'elevation']).default('section'),
  name: z.string().default('A-A'),
  /** cut line on the plan (project mm, floor-plan orientation); the viewer looks to the LEFT of a→b unless flipped. */
  cut: z.object({ a: Pt, b: Pt }).nullable().default(null),
  flip: z.boolean().default(false),
  /** how far beyond the cut plane elements are drawn (mm); null = whole building. */
  depth_mm: z.number().positive().nullable().default(null),
  /** elevation shown on `view` in elevation mode. */
  direction: z.enum(['N', 'E', 'S', 'W']).default('S'),
  /** project north: angle (deg, clockwise) of geographic north from plan "up" (−y). */
  northDeg: z.number().min(-360).max(360).default(0),
  template: z.enum(['permit', 'electrical', 'tiling', 'client']).default('permit'),
  units: z.enum(['cm', 'mm']).default('cm'),
  notes: z.array(z.object({ id: z.string(), at: Pt, text: z.string() })).default([]),
});
export type SectionPart = z.infer<typeof SectionPart>;
export const defaultSection = (): SectionPart => SectionPart.parse({});

export type P2 = [number, number];
export interface BuildingIn {
  levels: {
    level: { id: string; name: string; elevation_mm: number; ceiling_mm: number; slab_mm: number; wall_top_mm?: number };
    walls: { urn: string; id?: string; kind: 'wall_core' | 'partition' | 'column'; footprint: P2[]; thickness_mm: number; z_bottom_mm: number; z_top_mm: number; status: ReadingStatus }[];
    openings: { urn: string; id?: string; type: 'window' | 'door' | 'passage'; host: string; footprint: P2[]; width_mm: number; sill_mm: number; head_mm: number; label?: string; status: ReadingStatus }[];
    rooms: { urn: string; polygon: P2[]; status: ReadingStatus; name?: string; id?: string }[];
    slabs: { urn: string; outline: P2[]; thickness_mm: number; top_mm: number; status: ReadingStatus }[];
  }[];
  roofs: { urn: string; outline: P2[]; pitchDeg: number; ridge_mm: number; status: ReadingStatus }[];
  stairs?: { urn: string; outline: P2[]; risers: number }[];
  status?: ReadingStatus;
}
