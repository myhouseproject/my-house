// Element addresses: '<workspace>/<component>#<element>' (system-design §2.4, model.ts `Urn`).
import type { ComponentId, Urn, WorkspaceId } from '../core/model';

export const urnOf = (workspace: WorkspaceId, component: ComponentId, element: string): Urn => `${workspace}/${component}#${element}`;

export function parseUrn(urn: Urn): { workspace?: string; component?: string; element: string } {
  const hash = urn.indexOf('#');
  if (hash < 0) return { element: urn };
  const ref = urn.slice(0, hash), slash = ref.indexOf('/');
  return slash < 0 ? { component: ref, element: urn.slice(hash + 1) } : { workspace: ref.slice(0, slash), component: ref.slice(slash + 1), element: urn.slice(hash + 1) };
}

/** Element id part of a URN (or the string itself when it has no '#'). */
export const elementOf = (urn: Urn): string => parseUrn(urn).element;
