// SHARED with types/render/scene/shared (byte-identical copy, drift test in render) – imports: three, sdk, ./ only.
// Adapter: today's Scene3D output (and the additive fields agent B adds: per-node owner component, level id and
// material ids) → a normalised item list the composer diffs by node id. Owner component + element id come from the
// node fields when present, else from the pick URN '<workspace>/<component>#<element>'.
import { parseUrn } from '../../../../sdk';
import { geometryKey, type InlineGeometry, type Mat4, type P3 } from './geometry';

/** Scene categories (display layers); equal to model.ts CATEGORIES (tested). */
export const CATEGORIES = ['structure', 'roof', 'openings', 'finishes', 'furniture', 'services', 'site', 'annotation'] as const;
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
  transform: Mat4 | null;         // Scene3D@1.2: column-major placement of local geometry (roof planes, gables)
  kind: string | null;            // Scene3D@1.2 element kind (wall, roof, stair, …)
  key: string;                    // content key: geometry + material + category (changes ⇒ update)
  option: { group: string; id: string } | null;   // R2: cladding option membership (A/B/C)
  model: string | null;           // R2: product GLB blob path (furniture)
  stage: string | null;           // Scene3D@1.5: construction stage of the element (null = the default of the kind)
}

/** Display material: Scene3D material + the R2 additive fields (lengths in metres). */
export interface MaterialDef {
  id: string; color: string; roughness: number; metalness: number; opacity: number;
  kind?: string;                                  // tile | board | paint | plaster | panel | joint | product
  map?: string;                                   // texture blob path (sRGB)
  tile?: [number, number];                        // tile size: UVs per tile
  texSize?: [number, number];                     // physical size of one texture repeat (default: the tile)
  joint?: { width: number; color: string };
  variation?: number;
  pattern?: { kind: 'grid' | 'brick'; offset: number; rotationDeg: number; origin: [number, number] };
  product?: string;
  productName?: string;
  procedural?: { kind: 'plaster' | 'microcement' | 'stone' | 'carpet' | 'linen' | 'wood'; scale: number; contrast: number };
  relief?: number;                                // pieces extruded by this depth (m)
  emissive?: string; emissiveIntensity?: number;
}
export interface OptionGroup { group: string; label: string; options: { id: string; name: string; active: boolean }[] }
export interface SceneCamera { id: string; name: string; position: P3; target: P3; fovDeg: number; lens_mm?: number; verticalCorrection?: boolean; options?: Record<string, string>; categories?: string[]; level?: string | null; section?: { min: P3; max: P3 } | null }
export interface LevelBand { id: string; elevation: number }   // metres

export interface NormalisedScene {
  items: SceneItem[];
  materials: Map<string, MaterialDef>;
  bounds: [P3, P3] | null;        // project metres
  cut: number | null;
  skipped: number;                // nodes with geometry the viewer cannot build (mesh buffers – later)
  options: OptionGroup[];         // R2: option groups of the finishes
  cameras: SceneCamera[];         // R2: saved cameras
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isP3 = (v: unknown): v is P3 => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isOutline = (v: unknown): v is [number, number][] => Array.isArray(v) && v.length >= 3 && v.every(p => Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]));

const holesOf = (h: unknown) => {
  const hs = Array.isArray(h) ? h.filter(isOutline).map(l => l.map(p => [p[0], p[1]] as [number, number])) : [];
  return hs.length ? { holes: hs } : {};
};
const piecesOf = (ps: unknown) => {
  if (!Array.isArray(ps)) return {};
  const out = ps.flatMap(p => { const q = p as { o?: unknown; s?: unknown; r?: unknown }; return isOutline(q?.o) ? [{ o: q.o.map(v => [v[0], v[1]] as [number, number]), s: isNum(q.s) ? q.s : 0, r: isNum(q.r) ? q.r : 0 }] : []; });
  return out.length ? { pieces: out } : {};
};
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
function materialExtras(m: Record<string, unknown>): Partial<MaterialDef> {
  const tile = Array.isArray(m.tile) && m.tile.length === 2 && m.tile.every(v => isNum(v) && v > 0) ? { tile: [m.tile[0], m.tile[1]] as [number, number] } : {};
  const texSize = Array.isArray(m.texSize) && m.texSize.length === 2 && m.texSize.every(v => isNum(v) && v > 0) ? { texSize: [m.texSize[0], m.texSize[1]] as [number, number] } : {};
  const j = m.joint as { width?: unknown; color?: unknown } | undefined;
  const joint = j && isNum(j.width) && isHex(j.color) ? { joint: { width: j.width, color: j.color } } : {};
  const p = m.pattern as { kind?: unknown; offset?: unknown; rotationDeg?: unknown; origin?: unknown } | undefined;
  const pattern = p && (p.kind === 'grid' || p.kind === 'brick') ? { pattern: { kind: p.kind as 'grid' | 'brick', offset: isNum(p.offset) ? p.offset : 0, rotationDeg: isNum(p.rotationDeg) ? p.rotationDeg : 0, origin: (Array.isArray(p.origin) && p.origin.length === 2 && p.origin.every(isNum) ? [p.origin[0], p.origin[1]] : [0, 0]) as [number, number] } } : {};
  const pr = m.procedural as { kind?: unknown; scale?: unknown; contrast?: unknown } | undefined;
  const PK = ['plaster', 'microcement', 'stone', 'carpet', 'linen', 'wood'];
  const proc = pr && typeof pr.kind === 'string' && PK.includes(pr.kind) ? { kind: pr.kind as NonNullable<MaterialDef['procedural']>['kind'], scale: isNum(pr.scale) ? pr.scale : 1, contrast: isNum(pr.contrast) ? Math.min(0.5, Math.max(0, pr.contrast)) : 0.1 } : undefined;
  return {
    ...(typeof m.kind === 'string' ? { kind: m.kind } : {}), ...(typeof m.map === 'string' && m.map ? { map: m.map } : {}),
    ...tile, ...texSize, ...joint, ...pattern, ...(isNum(m.variation) ? { variation: Math.min(0.5, Math.max(0, m.variation)) } : {}),
    ...(proc ? { procedural: proc } : {}), ...(isNum(m.relief) && m.relief > 0 ? { relief: Math.min(0.2, m.relief) } : {}),
    ...(isHex(m.emissive) ? { emissive: m.emissive, emissiveIntensity: isNum(m.emissiveIntensity) ? Math.min(10, Math.max(0, m.emissiveIntensity)) : 1 } : {}),
    ...(typeof m.product === 'string' ? { product: m.product } : {}), ...(typeof m.productName === 'string' ? { productName: m.productName } : {}),
  };
}

function inlineGeometry(g: Record<string, unknown> | undefined): InlineGeometry | null {
  if (!g) return null;
  if (g.kind === 'box' && isP3(g.min) && isP3(g.max)) return { kind: 'box', min: g.min, max: g.max };
  if (g.kind === 'extrusion' && isOutline(g.outline) && isNum(g.z0) && isNum(g.z1)) return { kind: 'extrusion', outline: g.outline.map(p => [p[0], p[1]]), z0: g.z0, z1: g.z1, ...holesOf(g.holes) };
  if (g.kind === 'polygon' && isOutline(g.outline) && isNum(g.z)) return { kind: 'polygon', outline: g.outline.map(p => [p[0], p[1]]), z: g.z, ...holesOf(g.holes), ...piecesOf(g.pieces) };
  return null;
}
const transformOf = (t: unknown): Mat4 | null => (Array.isArray(t) && t.length === 16 && t.every(isNum) ? t as Mat4 : null);

/** Lowest z of a node in project metres (transform applied). */
function baseZ(g: InlineGeometry, t: Mat4 | null): number {
  if (!t) return minZ(g);
  const pts: [number, number, number][] = g.kind === 'box' ? [g.min, g.max] : g.kind === 'polygon' ? g.outline.map(p => [p[0], p[1], g.z]) : g.outline.flatMap(p => [[p[0], p[1], g.z0], [p[0], p[1], g.z1]] as [number, number, number][]);
  return Math.min(...pts.map(p => t[2] * p[0] + t[6] * p[1] + t[10] * p[2] + t[14]));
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
      metalness: isNum(m.metalness) ? m.metalness : 0, opacity: isNum(m.opacity) ? Math.min(1, Math.max(0, m.opacity)) : 1, ...materialExtras(m),
    });
  }
  const items: SceneItem[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const n of nodes) {
    const geometry = inlineGeometry(n.geometry as Record<string, unknown> | undefined);
    if (!geometry || typeof n.id !== 'string' || seen.has(n.id)) { skipped++; continue; }
    seen.add(n.id);
    const pick = typeof n.pick === 'string' ? n.pick : typeof n.element === 'string' ? n.element : n.id;
    const transform = transformOf(n.transform);
    const fromUrn = ownerOfUrn(pick);
    // additive fields (B): ownerComponent / owner, level / levelId, materials[]
    const ownerField = typeof n.ownerComponent === 'string' ? n.ownerComponent : typeof n.owner === 'string' ? n.owner : null;
    const owner = ownerField ? (ownerField.includes('/') ? ownerField.slice(ownerField.indexOf('/') + 1) : ownerField) : fromUrn.owner;
    const levelField = typeof n.levelId === 'string' ? n.levelId : typeof n.level === 'string' ? n.level : null;
    const material = typeof n.material === 'string' ? n.material : Array.isArray(n.materials) && typeof n.materials[0] === 'string' ? n.materials[0] as string : 'default';
    const layer = typeof n.layer === 'string' ? n.layer : 'structure';
    const category: Category = (CATEGORIES as readonly string[]).includes(layer) ? layer as Category : 'structure';
    items.push({
      id: n.id, pick, owner, element: fromUrn.element, level: levelField ?? levelAt(baseZ(geometry, transform), levels), category, material, geometry, transform,
      kind: typeof n.kind === 'string' ? n.kind : null,
      option: optionOf(n.option),
      model: typeof n.model === 'string' && n.model ? n.model : null,
      stage: typeof n.stage === 'string' ? n.stage : null,
      key: `${category}|${material}|${geometryKey(geometry)}${transform ? '|t' + transform.map(v => Math.round(v * 1e6)).join(',') : ''}${typeof n.model === 'string' ? '|m' + n.model : ''}`,
    });
  }
  const b = s.bounds as unknown;
  const bounds = Array.isArray(b) && b.length === 2 && isP3(b[0]) && isP3(b[1]) ? [b[0], b[1]] as [P3, P3] : null;
  const options: OptionGroup[] = (Array.isArray(s.options) ? s.options as Record<string, unknown>[] : []).flatMap(g => typeof g?.group === 'string' && Array.isArray(g.options)
    ? [{ group: g.group, label: typeof g.label === 'string' ? g.label : g.group, options: (g.options as Record<string, unknown>[]).filter(o => typeof o?.id === 'string').map(o => ({ id: o.id as string, name: typeof o.name === 'string' ? o.name : o.id as string, active: !!o.active })) }] : []);
  const cameras: SceneCamera[] = (Array.isArray(s.cameras) ? s.cameras as Record<string, unknown>[] : []).flatMap(c => typeof c?.id === 'string' && isP3(c.position) && isP3(c.target) && isNum(c.fovDeg)
    ? [{ ...(c as unknown as SceneCamera), name: typeof c.name === 'string' ? c.name : c.id }] : []);
  return { items, materials, bounds, cut: isNum(s.cut) ? s.cut : null, skipped, options, cameras };
}

const optionOf = (o: unknown) => { const x = o as { group?: unknown; id?: unknown } | undefined; return x && typeof x.group === 'string' && typeof x.id === 'string' ? { group: x.group, id: x.id } : null; };

/** Option visibility: an item of an option group shows only when its option is the chosen one for the group. */
export function optionVisible(item: Pick<SceneItem, 'option'>, chosen: ReadonlyMap<string, string>): boolean {
  return !item.option || (chosen.get(item.option.group) ?? item.option.id) === item.option.id;
}
/** Default choice per group: the active option. */
export function defaultOptions(groups: OptionGroup[]): Map<string, string> {
  return new Map(groups.map(g => [g.group, (g.options.find(o => o.active) ?? g.options[0])?.id ?? 'A']));
}
