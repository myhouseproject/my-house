// Adapter: today's Scene3D output (and the additive fields agent B adds: per-node owner component, level id and
// material ids) → a normalised item list the composer diffs by node id. Owner component + element id come from the
// node fields when present, else from the pick URN '<workspace>/<component>#<element>'.
import { parseUrn } from '../../../sdk';
import type { P3 } from '../model';
import { geometryKey, type InlineGeometry } from './geometry';

export const CATEGORIES = ['structure', 'openings', 'finishes', 'furniture', 'services', 'site', 'annotation'] as const;
export type Category = typeof CATEGORIES[number];

export interface SceneItem {
  id: string;                     // node id (URN or URN-derived), the diff key
  pick: string;                   // element URN selected when this node is picked
  owner: string | null;           // owning component id (bare)
  element: string;                // element id inside the owner ('N', 'R01', 'D1')
  level: string | null;           // level id
  category: Category;
  material: string;
  geometry: InlineGeometry;
  key: string;                    // content key: geometry + material + category (changes ⇒ update)
}

export interface MaterialDef { id: string; color: string; roughness: number; metalness: number; opacity: number }
export interface LevelBand { id: string; elevation: number }   // metres

export interface NormalisedScene {
  items: SceneItem[];
  materials: Map<string, MaterialDef>;
  bounds: [P3, P3] | null;        // project metres
  cut: number | null;
  skipped: number;                // nodes with geometry the viewer cannot build (mesh buffers – later)
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isP3 = (v: unknown): v is P3 => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isOutline = (v: unknown): v is [number, number][] => Array.isArray(v) && v.length >= 3 && v.every(p => Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]));

function inlineGeometry(g: Record<string, unknown> | undefined): InlineGeometry | null {
  if (!g) return null;
  if (g.kind === 'box' && isP3(g.min) && isP3(g.max)) return { kind: 'box', min: g.min, max: g.max };
  if (g.kind === 'extrusion' && isOutline(g.outline) && isNum(g.z0) && isNum(g.z1)) return { kind: 'extrusion', outline: g.outline.map(p => [p[0], p[1]]), z0: g.z0, z1: g.z1 };
  if (g.kind === 'polygon' && isOutline(g.outline) && isNum(g.z)) return { kind: 'polygon', outline: g.outline.map(p => [p[0], p[1]]), z: g.z };
  return null;
}

const minZ = (g: InlineGeometry) => g.kind === 'box' ? Math.min(g.min[2], g.max[2]) : g.kind === 'extrusion' ? Math.min(g.z0, g.z1) : g.z;

/** Level of a node by its base height: the highest level whose elevation is ≤ base (+ 5 cm tolerance). */
export function levelAt(z: number, levels: LevelBand[]): string | null {
  let best: LevelBand | null = null;
  for (const l of levels) if (l.elevation <= z + 0.05 && (!best || l.elevation > best.elevation)) best = l;
  return best?.id ?? (levels.length ? [...levels].sort((a, b) => a.elevation - b.elevation)[0].id : null);
}

/** Owner component (bare id) and element of an element URN. */
export function ownerOfUrn(urn: string): { owner: string | null; element: string } {
  const p = parseUrn(urn);
  return { owner: p.component ?? null, element: p.element };
}

export function normaliseScene(raw: unknown, levels: LevelBand[] = []): NormalisedScene {
  const s = (raw ?? {}) as Record<string, unknown>;
  const nodes = Array.isArray(s.nodes) ? (s.nodes as Record<string, unknown>[]) : [];
  const materials = new Map<string, MaterialDef>();
  for (const m of Array.isArray(s.materials) ? (s.materials as Record<string, unknown>[]) : []) {
    if (typeof m.id !== 'string') continue;
    materials.set(m.id, {
      id: m.id, color: typeof m.color === 'string' ? m.color : '#dddddd', roughness: isNum(m.roughness) ? m.roughness : 0.9,
      metalness: isNum(m.metalness) ? m.metalness : 0, opacity: isNum(m.opacity) ? Math.min(1, Math.max(0, m.opacity)) : 1,
    });
  }
  const items: SceneItem[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const n of nodes) {
    const geometry = inlineGeometry(n.geometry as Record<string, unknown> | undefined);
    if (!geometry || typeof n.id !== 'string' || seen.has(n.id)) { skipped++; continue; }
    seen.add(n.id);
    const pick = typeof n.pick === 'string' ? n.pick : n.id;
    const fromUrn = ownerOfUrn(pick);
    // additive fields (B): ownerComponent / owner, level / levelId, materials[]
    const ownerField = typeof n.ownerComponent === 'string' ? n.ownerComponent : typeof n.owner === 'string' ? n.owner : null;
    const owner = ownerField ? (ownerField.includes('/') ? ownerField.slice(ownerField.indexOf('/') + 1) : ownerField) : fromUrn.owner;
    const levelField = typeof n.levelId === 'string' ? n.levelId : typeof n.level === 'string' ? n.level : null;
    const material = typeof n.material === 'string' ? n.material : Array.isArray(n.materials) && typeof n.materials[0] === 'string' ? n.materials[0] as string : 'default';
    const layer = typeof n.layer === 'string' ? n.layer : 'structure';
    const category: Category = (CATEGORIES as readonly string[]).includes(layer) ? layer as Category : 'structure';
    items.push({
      id: n.id, pick, owner, element: fromUrn.element, level: levelField ?? levelAt(minZ(geometry), levels), category, material, geometry,
      key: `${category}|${material}|${geometryKey(geometry)}`,
    });
  }
  const b = s.bounds as unknown;
  const bounds = Array.isArray(b) && b.length === 2 && isP3(b[0]) && isP3(b[1]) ? [b[0], b[1]] as [P3, P3] : null;
  return { items, materials, bounds, cut: isNum(s.cut) ? s.cut : null, skipped };
}
