// Room and level heights in the 3D editor (owner feedback, R2): what the ceiling height of a room is made of –
// level default (levels.yaml ceiling_mm of the owning floor plan), room override (rooms.yaml clear_height, a claim
// stack with status) and the effective value published in Geometry.Level – and the routed command that changes it:
// `floorplan.setRoom { room, clearHeight }` (override) or `floorplan.setLevel { ceiling }` (level default), both from
// the FROZEN floor plan catalogue. Structural reads only (types never import each other).
import type { EditorProps } from '../../../sdk';

export interface HeightInfo {
  level: number;                                     // level default ceiling (mm)
  override: { value: number; status: string; claims: number } | null;   // room override, if any
  effective: number;                                 // what the plan publishes for the room
  status: string;                                    // status of the value an edit would change (room: override's; level: 'project')
  measured: boolean;                                 // measured / ordered → the decision bar first
}

const bare = (ref: string) => (ref.includes('/') ? ref.slice(ref.indexOf('/') + 1) : ref);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Heights of a room as stored in its floor plan (read-only project state), with the published effective value. */
export function roomHeights(project: EditorProps['project'] | undefined, owner: string | null, roomId: string, published: { levelCeiling: number; clear: number | null }): HeightInfo {
  const parts = owner ? project?.components?.[bare(owner)]?.parts as Record<string, unknown> | undefined : undefined;
  const lv = (parts?.['levels.yaml'] as { levels?: { ceiling_mm?: unknown }[] } | undefined)?.levels?.[0];
  const level = num(lv?.ceiling_mm, published.levelCeiling);
  const rooms = (parts?.['rooms.yaml'] as { rooms?: Record<string, unknown>[] } | undefined)?.rooms ?? [];
  const ch = rooms.find(r => r.id === roomId)?.clear_height as { value?: unknown; status?: unknown; claims?: unknown[] } | undefined;
  const override = ch && typeof ch.value === 'number' ? { value: ch.value, status: typeof ch.status === 'string' ? ch.status : 'project', claims: Array.isArray(ch.claims) ? ch.claims.length : 1 } : null;
  const effective = published.clear ?? override?.value ?? level;
  const status = override?.status ?? 'project';
  return { level, override, effective, status, measured: status === 'measured' || status === 'ordered' };
}

/** Value box text → absolute height (mm): '2880', '2,88 m' (absolute), '+50' / '-20' (relative). Snapped to 10 mm. */
export function resolveHeight(parsed: { value: number; relative: boolean }, current: number, step = 10): number | null {
  const v = parsed.relative ? current + parsed.value : parsed.value;
  if (!Number.isFinite(v)) return null;
  const s = Math.round(v / step) * step;
  return s >= 1500 && s <= 6000 ? s : null;
}
export const snapHeight = (v: number, step = 10) => Math.round(v / step) * step;

export type HeightScope = 'room' | 'level';
export type HeightCommand =
  | { type: 'floorplan.setRoom'; payload: { room: string; clearHeight: number } }
  | { type: 'floorplan.setLevel'; payload: { ceiling: number } };
/** The routed command for a new height. */
export function heightCommand(scope: HeightScope, roomId: string, value: number): HeightCommand {
  return scope === 'room' ? { type: 'floorplan.setRoom', payload: { room: roomId, clearHeight: value } } : { type: 'floorplan.setLevel', payload: { ceiling: value } };
}
