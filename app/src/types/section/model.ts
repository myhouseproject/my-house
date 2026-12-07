// Section / elevation – owned part (cut definition, annotations, template) and the consumed Geometry.Building shape.
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';

export const SECTION = 'section.yaml';
export const ICON = 'M3 20h18M5 20V9l7-5 7 5v11M3 12h18';
const Pt = z.tuple([z.number(), z.number()]);

const Dir = z.enum(['N', 'E', 'S', 'W']);
export const SectionPart = z.object({
  /** Deprecated (acceptance-5 B, part v2): always 'section'. A part's section is never replaced by an elevation –
   *  elevations are added ALONGSIDE it (`elevations`), each its own drawing (outputs elevationN/E/S/W). */
  mode: z.enum(['section', 'elevation']).default('section'),
  name: z.string().default('A-A'),
  /** cut line on the plan (project mm, floor-plan orientation); the viewer looks to the LEFT of a→b unless flipped. */
  cut: z.object({ a: Pt, b: Pt }).nullable().default(null),
  flip: z.boolean().default(false),
  /** how far beyond the cut plane elements are drawn (mm); null = whole building. */
  depth_mm: z.number().positive().nullable().default(null),
  /** Deprecated (part v2): no longer read – see `elevations`. */
  direction: Dir.default('S'),
  /** Elevations added alongside the section (acceptance-5 B), in the order they were added. */
  elevations: z.array(Dir).default([]),
  /** Deprecated (B5): no longer read. The project north comes from the floor plan (Geometry.Level@1.4 `northDeg`,
   *  carried in the Geometry.Building levels) – one north for the plan arrow, the site and the elevation names. */
  northDeg: z.number().min(-360).max(360).default(0),
  template: z.enum(['permit', 'electrical', 'tiling', 'client']).default('permit'),
  units: z.enum(['cm', 'mm']).default('cm'),
  notes: z.array(z.object({ id: z.string(), at: Pt, text: z.string() })).default([]),
  /** terrain level relative to ±0,00 (mm; Polish practice: ground floor FFL 30–45 cm above the terrain). */
  terrain_mm: z.number().min(-5000).max(5000).default(-300),
  /** absolute height of ±0,00 (m above sea level, "m n.p.m."); null = relative marks only. */
  absolute_m: z.number().min(-500).max(9000).nullable().default(null),
  /** simplified strip foundation under the cut load-bearing walls: footing (ława) bottom `depth_mm` below the terrain,
   *  footing width and height; the foundation wall (ściana fundamentowa) takes the wall's thickness. */
  foundation: z.object({
    depth_mm: z.number().positive().max(5000).default(1000),
    width_mm: z.number().positive().max(3000).default(600),
    footing_mm: z.number().positive().max(2000).default(300),
  }).default({}),
  /** simplified roof build-up measured perpendicular to the slope (mm): covering (+ battens), rafters zone, insulation under it. */
  roofLayers: z.object({
    covering_mm: z.number().min(0).max(500).default(50),
    rafters_mm: z.number().min(0).max(600).default(180),
    insulation_mm: z.number().min(0).max(600).default(100),
  }).default({}),
});
export type SectionPart = z.infer<typeof SectionPart>;
export const SECTION_PART_VERSION = 2;
/** Part v1 → v2: a part the Elevation menu had turned into an elevation ("mode: elevation") gets its section back and
 *  keeps the chosen elevation as an added drawing – nothing is lost (the cut line, name and settings were kept). */
export function migrateSectionV1(old: unknown): Record<string, unknown> {
  const o = (old && typeof old === 'object' ? old : {}) as Record<string, unknown>;
  if (o.mode !== 'elevation') return { ...o };
  const dir = typeof o.direction === 'string' && ['N', 'E', 'S', 'W'].includes(o.direction) ? o.direction : 'S';
  const have = Array.isArray(o.elevations) ? o.elevations as string[] : [];
  return { ...o, mode: 'section', elevations: have.includes(dir) ? have : [...have, dir] };
}
export const defaultSection = (): SectionPart => SectionPart.parse({});

export type P2 = [number, number];
export interface BuildingIn {
  levels: {
    level: { id: string; name: string; elevation_mm: number; ceiling_mm: number; slab_mm: number; wall_top_mm?: number };
    walls: { urn: string; id?: string; kind: 'wall_core' | 'partition' | 'column'; footprint: P2[]; thickness_mm: number; z_bottom_mm: number; z_top_mm: number; status: ReadingStatus }[];
    openings: { urn: string; id?: string; type: 'window' | 'door' | 'passage'; host: string; footprint: P2[]; width_mm: number; sill_mm: number; head_mm: number; label?: string; status: ReadingStatus }[];
    rooms: { urn: string; polygon: P2[]; status: ReadingStatus; name?: string; id?: string; clearHeight_mm?: number }[];
    /** `top_mm` relative to the level FFL; `over` = the ceiling slab above the storey (from the building model). */
    slabs: { urn: string; outline: P2[]; thickness_mm: number; top_mm: number; status: ReadingStatus; over?: boolean }[];
    /** Geometry.Level@1.4: plan bearing of true north (deg clockwise from plan up) – the floor plan's north. */
    northDeg?: number;
  }[];
  /** Geometry.Building@1.1 adds kind, ridgeAxis, eave_mm and the planes (optional – roof.ts rebuilds what is missing). */
  roofs: { urn: string; outline: P2[]; pitchDeg: number; ridge_mm: number; status: ReadingStatus;
    kind?: 'gable' | 'hip' | 'mono' | 'flat'; ridgeAxis?: 'x' | 'y'; eave_mm?: number; planes?: { outline: P2[]; eq: [number, number, number] }[] }[];
  stairs?: { urn: string; outline: P2[]; risers: number }[];
  status?: ReadingStatus;
}
