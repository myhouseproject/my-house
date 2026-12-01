// Levels as the model editor sees them: the Geometry.Level inputs, each with the floor plan component that owns it
// (connector source), sorted by elevation. Used for the 2D side of the split view, level cutaways, wall normals in
// the 3D move gizmo and the owner of slab/roof/stair edits.
import type { Connector } from '../../../core/model';
import type { ResolvedInputs } from '../../../sdk';
import type { P2, Rect } from '../model';
import { ownerOfUrn } from './adapter';

export interface LevelWall { urn: string; id: string; kind: string; axis: 'x' | 'y'; rect: Rect; zBottom: number; zTop: number; thickness: number; length: number; status: string }
export interface LevelOpening { urn: string; id: string; type: string; host: string; rect: Rect; sill: number; head: number; width: number; status: string }
export interface LevelRoom { urn: string; id: string; number: number; name: string; polygon: P2[]; area: number; clearHeight: number | null }

export interface LevelInfo {
  id: string; name: string;
  elevation: number;               // mm
  ceiling: number;                 // mm (clear height)
  wallTop: number;                 // mm above the level
  slab: number;                    // mm
  owner: string | null;            // floor plan component id (bare)
  walls: LevelWall[]; openings: LevelOpening[]; rooms: LevelRoom[];
  frozen: { urn: string; footprint: P2[] }[];
  /** Optional detail a floor plan may publish later (R1 additive): existing slabs/roofs/stairs, read defensively. */
  extra: { slabs: unknown[]; roofs: unknown[]; stairs: unknown[] };
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v as Record<string, unknown>[] : []);
const bare = (ref: string) => (ref.includes('/') ? ref.slice(ref.indexOf('/') + 1) : ref);

function rectOf(o: Record<string, unknown>): Rect | null {
  const r = o.rect;
  if (Array.isArray(r) && r.length === 4 && r.every(v => typeof v === 'number')) return r as Rect;
  const fp = arr(o.footprint) as unknown as P2[];
  if (fp.length < 3) return null;
  const xs = fp.map(p => p[0]), ys = fp.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function levelsFromInputs(inputs: ResolvedInputs, connectors: Connector[] = []): LevelInfo[] {
  const byId = new Map(connectors.map(c => [c.id, c]));
  const out: LevelInfo[] = [];
  for (const entry of inputs.levels ?? []) {
    const p = entry.payload as Record<string, unknown> | undefined;
    if (!p || typeof p !== 'object' || !p.level) continue;
    const lv = p.level as Record<string, unknown>;
    const walls: LevelWall[] = [];
    for (const w of arr(p.walls)) {
      const rect = rectOf(w); if (!rect) continue;
      const urn = str(w.urn), axis = (w.axis === 'x' || w.axis === 'y') ? w.axis : (rect[2] - rect[0] >= rect[3] - rect[1] ? 'x' : 'y');
      walls.push({ urn, id: str(w.id, ownerOfUrn(urn).element), kind: str(w.kind, 'wall_core'), axis, rect, zBottom: num(w.z_bottom_mm), zTop: num(w.z_top_mm, 2700),
        thickness: num(w.thickness_mm, axis === 'x' ? rect[3] - rect[1] : rect[2] - rect[0]), length: num(w.length_mm, axis === 'x' ? rect[2] - rect[0] : rect[3] - rect[1]), status: str(w.status, 'project') });
    }
    const openings: LevelOpening[] = [];
    for (const o of arr(p.openings)) {
      const rect = rectOf(o); if (!rect) continue;
      const urn = str(o.urn);
      openings.push({ urn, id: str(o.id, ownerOfUrn(urn).element), type: str(o.type, 'door'), host: ownerOfUrn(str(o.host)).element, rect, sill: num(o.sill_mm), head: num(o.head_mm, 2000), width: num(o.width_mm), status: str(o.status, 'project') });
    }
    const rooms: LevelRoom[] = arr(p.rooms).map(r => {
      const urn = str(r.urn);
      return { urn, id: str(r.id, ownerOfUrn(urn).element), number: num(r.number), name: str(r.name), polygon: arr(r.polygon) as unknown as P2[], area: num(r.area_m2), clearHeight: typeof r.clearHeight_mm === 'number' ? r.clearHeight_mm : null };
    }).filter(r => r.polygon.length >= 3);
    const frozen = arr(p.frozen).map(f => ({ urn: str(f.urn), footprint: arr(f.footprint) as unknown as P2[] })).filter(f => f.footprint.length >= 3);
    const conn = byId.get(entry.connectorId);
    const owner = conn ? bare(String(conn.source.component)) : ownerOfUrn(walls[0]?.urn ?? rooms[0]?.urn ?? '').owner;
    out.push({
      id: str(lv.id, `L${out.length}`), name: str(lv.name, str(lv.id)), elevation: num(lv.elevation_mm), ceiling: num(lv.ceiling_mm, 2600),
      wallTop: num(lv.wall_top_mm, Math.max(0, ...walls.map(w => w.zTop)) || 2700), slab: num(lv.slab_mm, 250), owner,
      walls, openings, rooms, frozen, extra: { slabs: arr(p.slabs), roofs: arr(p.roofs), stairs: arr(p.stairs) },
    });
  }
  return out.sort((a, b) => a.elevation - b.elevation || a.id.localeCompare(b.id));
}

/** Plan extents of a level (mm) from walls, rooms and frozen footprints. */
export function levelExtent(l: LevelInfo): Rect | null {
  const xs: number[] = [], ys: number[] = [];
  for (const w of l.walls) { xs.push(w.rect[0], w.rect[2]); ys.push(w.rect[1], w.rect[3]); }
  for (const r of l.rooms) for (const p of r.polygon) { xs.push(p[0]); ys.push(p[1]); }
  for (const f of l.frozen) for (const p of f.footprint) { xs.push(p[0]); ys.push(p[1]); }
  return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null;
}

/** Height from this level to the next one (mm): next elevation, else wall top + slab. */
export function floorToFloor(levels: LevelInfo[], id: string): number {
  const i = levels.findIndex(l => l.id === id);
  if (i < 0) return 2900;
  const l = levels[i], next = levels[i + 1];
  return next ? next.elevation - l.elevation : l.wallTop + l.slab;
}

/** Effective storey values: the model's LevelDefs output (its own level definitions override the plans) and its own
 *  wall tops; levels defined only in the model are added without plan content (owner = null). */
export function applyLevelDefs(levels: LevelInfo[], defs: unknown, ownLevels: { id: string; name: string; wallTop_mm?: { value: number } }[] = []): LevelInfo[] {
  const list = Array.isArray((defs as { levels?: unknown } | undefined)?.levels) ? (defs as { levels: Record<string, unknown>[] }).levels : [];
  const out = levels.map(l => ({ ...l }));
  for (const d of list) {
    const id = str(d.id); if (!id) continue;
    let l = out.find(x => x.id === id);
    if (!l) { l = { id, name: str(d.name, id), elevation: 0, ceiling: 2600, wallTop: 2700, slab: 250, owner: null, walls: [], openings: [], rooms: [], frozen: [], extra: { slabs: [], roofs: [], stairs: [] } }; out.push(l); }
    l.name = str(d.name, l.name); l.elevation = num(d.elevation_mm, l.elevation); l.ceiling = num(d.ceiling_mm, l.ceiling); l.slab = num(d.slab_mm, l.slab);
  }
  for (const o of ownLevels) { const l = out.find(x => x.id === o.id); if (l && o.wallTop_mm) l.wallTop = o.wallTop_mm.value; }
  return out.sort((a, b) => a.elevation - b.elevation || a.id.localeCompare(b.id));
}
