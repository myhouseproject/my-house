// Routed edits (E07-F01-S03, bus side): an editor of a consumer (e.g. the 3D model) may write to the component that
// owns an element (e.g. the floor plan owning a wall) through EditorProps.dispatchTo. The command goes through the
// same bus and the same undo stack as any other command; the only extra rule is that the target must be an upstream
// source of the editing component (directly or transitively, same workspace), so a view can never write sideways.
import type { ComponentId, ProjectState, Urn, WorkspaceId } from '../core/model';

/** Components that feed `id`, directly or transitively (same workspace, active components only). */
export function upstreamOf(state: ProjectState, id: ComponentId): Set<ComponentId> {
  const ws = state.workspace.id, out = new Set<ComponentId>(), stack = [id];
  while (stack.length) {
    const cur = state.components[stack.pop()!];
    if (!cur) continue;
    for (const k of cur.component.connectors) {
      const ref = String(k.source.component);
      if (ref.includes('/') && !ref.startsWith(ws + '/')) continue;   // other workspace: not writable from here
      const src = ref.split('/').pop()!;
      const s = state.components[src];
      if (!s || s.component.lifecycle.deleted || out.has(src) || src === id) continue;
      out.add(src); stack.push(src);
    }
  }
  return out;
}

/** Component id addressed by `component` ('plan-ground', 'ws/plan-ground' or an element URN 'ws/plan-ground#W12'). */
export function routeTargetId(component: string, ws: WorkspaceId): { workspace: WorkspaceId; id: ComponentId } {
  const head = component.split('#')[0];
  const i = head.indexOf('/');
  return i < 0 ? { workspace: ws, id: head } : { workspace: head.slice(0, i), id: head.slice(i + 1) };
}

export type RouteCheck = { ok: true; target: ComponentId } | { ok: false; reason: string };

/** May the editor of `from` route a command to `component`? (own component is always allowed). */
export function checkRoute(state: ProjectState, from: ComponentId, component: string): RouteCheck {
  const ws = state.workspace.id;
  const { workspace, id } = routeTargetId(component, ws);
  if (workspace !== ws) return { ok: false, reason: `dispatchTo: ${component} is in workspace ${workspace}; only components of the open workspace ${ws} can be edited from ${from}` };
  if (id === from) return { ok: true, target: id };
  const target = state.components[id];
  if (!target) return { ok: false, reason: `dispatchTo: component ${id} does not exist in ${ws}` };
  if (target.component.lifecycle.deleted) return { ok: false, reason: `dispatchTo: ${id} is in the recycle bin` };
  if (!upstreamOf(state, from).has(id)) return { ok: false, reason: `dispatchTo: ${id} is not an upstream source of ${from} – an editor may only write to itself or to components it reads from` };
  return { ok: true, target: id };
}

/** Owner component of an element URN ('ws/plan-ground#W12' → 'plan-ground'); undefined for malformed URNs. */
export function ownerOfUrn(urn: Urn): ComponentId | undefined {
  const head = urn.split('#')[0];
  const id = head.split('/').pop();
  return id || undefined;
}
