// Edit routing (E07-F01-S03 editor side, E16-F01-S03): an edit of a plan-owned element shown in 3D (walls, openings)
// is sent to the component that owns the element (URN '<ws>/<component>#<element>'), through EditorProps.dispatchTo – same bus, same undo
// stack. The payload shapes mirror the FROZEN catalogue app/src/types/floorplan/commands.api.ts (types may not
// import each other, so the subset the model editor sends is restated here; keep in sync – see INTERFACE_REQUESTS).
import type { ClaimInput, EditorProps, Json } from '../../../sdk';
import { ownerOfUrn } from './adapter';

export type Pt = [number, number];
export interface PlanCommands {
  'floorplan.moveWall': { wall: string; delta: number };
  'floorplan.setThickness': { wall: string; value: number; expression?: string };
  'floorplan.setWallHeights': { wall: string; base?: number; top?: number };
  'floorplan.moveOpening': { opening: string; delta: number };
  'floorplan.setRoom': { room: string; clearHeight?: number };
  'floorplan.setLevel': { elevation?: number; ceiling?: number; wallTop?: number; slab?: number };
}
export type PlanCommandType = keyof PlanCommands;

/** The model's own commands (types/model/commands.ts, agent B) used by the Slab/Roof/Stair tools – plain dispatch:
 *  slabs, roofs and stairs are owned by the building model (tech lead decision, E16-F01-S01). */
export interface ModelCommands {
  'model.putSlab': { id: string; level: string; thickness_mm: number; follow?: 'outer-core' | 'outer-finish'; loop?: Pt[]; room?: string; holes?: Pt[][] };
  'model.putRoof': { id: string; level: string; kind: 'gable' | 'hip' | 'mono' | 'flat'; pitchDeg: number; overhang_mm: number; ridgeAxis?: 'x' | 'y'; footprint?: Pt[]; edges?: { side: 'N' | 'E' | 'S' | 'W'; slope: boolean; pitchDeg: number; overhang_mm: number }[]; buildup_mm?: number; parapet_mm?: number };
  'model.putStair': { id: string; from: string; to: string; kind: 'straight' | 'L' | 'U'; path: Pt[]; width_mm: number; going_mm: number; risers?: number; railing?: 'auto' | 'both' | 'left' | 'right' | 'none' };
  'model.putRailing': { id: string; level: string; path: Pt[]; height_mm: number; infill: 'bars' | 'glass' | 'panel' };
  'model.putColumn': { id: string; level: string; at: Pt; shape: 'square' | 'round'; size_mm: number; material: 'timber' | 'steel' | 'concrete'; height_mm?: number };
  'model.putRoofWindow': { roof: string; id: string; side: 'N' | 'E' | 'S' | 'W' | 'top'; along_mm: number; up_mm: number; width_mm: number; height_mm: number };
  'model.removeRoofWindow': { roof: string; id: string };
  'model.removeElement': { kind: 'level' | 'slab' | 'roof' | 'stair' | 'railing' | 'column'; id: string };
  'model.setAutoSlabs': { on: boolean };
}

export type RouteBlock = 'no-dispatchTo' | 'no-owner' | 'not-upstream' | 'read-only';
export type RouteCheck = { ok: true; component: string } | { ok: false; reason: RouteBlock; component?: string };

const bare = (ref: string) => (ref.includes('/') ? ref.slice(ref.indexOf('/') + 1) : ref);

/** Components this model reads from directly (its upstream sources). */
export const upstreamOf = (props: Pick<EditorProps, 'component'>): Set<string> =>
  new Set(props.component.component.connectors.map(c => bare(String(c.source.component))));

/** Can an edit of `ownerComponent` be routed from this editor? (Pure – drives the disabled state + explanation.) */
export function canRoute(props: Pick<EditorProps, 'component' | 'dispatchTo'>, ownerComponent: string | null | undefined): RouteCheck {
  if (!ownerComponent) return { ok: false, reason: 'no-owner' };
  const component = bare(ownerComponent);
  if (component === props.component.component.id) return { ok: true, component };
  if (!upstreamOf(props).has(component)) return { ok: false, reason: 'not-upstream', component };
  if (typeof props.dispatchTo !== 'function') return { ok: false, reason: 'no-dispatchTo', component };
  return { ok: true, component };
}

/** Owner check for an element URN. */
export const canRouteUrn = (props: Pick<EditorProps, 'component' | 'dispatchTo'>, urn: string) => canRoute(props, ownerOfUrn(urn).owner);

/** Route a typed floor plan command to its owner. Returns the check so callers can explain a refusal. */
export function routeCommand<T extends PlanCommandType>(
  props: Pick<EditorProps, 'component' | 'dispatchTo'>, owner: string | null | undefined, type: T, payload: PlanCommands[T],
  opts?: { label?: string; claim?: ClaimInput },
): RouteCheck {
  const r = canRoute(props, owner);
  if (r.ok) props.dispatchTo!(r.component, type, payload as unknown as Json, opts);
  return r;
}

export function routeExplanation(r: RouteCheck, t: (pl: string, en: string) => string): string {
  if (r.ok) return '';
  switch (r.reason) {
    case 'no-dispatchTo': return t('Edycja w 3D wymaga przekazywania poleceń do składnika-właściciela (dispatchTo), którego ta wersja aplikacji jeszcze nie ma. Edytuj w rzucie.', 'Editing in 3D needs command routing to the owning component (dispatchTo), which this app version does not have yet. Edit in the floor plan.');
    case 'no-owner': return t('Nie wiadomo, który składnik jest właścicielem tego elementu.', 'The owning component of this element is unknown.');
    case 'not-upstream': return t('Właściciel elementu nie jest podłączony do wejścia tego modelu.', 'The element owner is not connected to an input of this model.');
    default: return t('Tylko do odczytu.', 'Read only.');
  }
}

/** Status of an owner's parameter read from its parts (read-only project state), so the 3D editor can show the
 *  protected-value decision BEFORE routing – the published geometry carries only the element's overall status.
 *  Structural read (types may not import each other): walls.yaml walls[].line, openings.yaml openings[].along. */
export function ownerParamStatus(project: EditorProps['project'] | undefined, owner: string | null, part: 'walls.yaml' | 'openings.yaml', id: string, key: 'line' | 'along'): string | null {
  if (!project || !owner) return null;
  const parts = project.components?.[bare(owner)]?.parts as Record<string, unknown> | undefined;
  const list = (parts?.[part] as { walls?: unknown[]; openings?: unknown[] } | undefined)?.[part === 'walls.yaml' ? 'walls' : 'openings'];
  const el = Array.isArray(list) ? (list as Record<string, unknown>[]).find(x => x.id === id) : undefined;
  const p = el?.[key] as { status?: unknown } | undefined;
  return typeof p?.status === 'string' ? p.status : null;
}
