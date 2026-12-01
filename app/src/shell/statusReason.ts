// Why a component shows "Błąd" / "Zablokowany" in the components list: its first own problem (errors first), else the
// first problem of a source it reads from ("Wejście „Rzut”: …"), else a port error. Pure – the status chip uses it for
// its tooltip / accessible name and to open the problems panel filtered to the right component.
import type { ComponentId, ComponentStatus, Problem, ProjectState } from '../core/model';

export interface StatusReason { message: string; component: ComponentId }

const rank = { error: 0, warning: 1, info: 2 } as const;
const first = (ps: Problem[]) => [...ps].sort((a, b) => rank[a.severity] - rank[b.severity])[0];

export function statusReason(id: ComponentId, problems: readonly Problem[], state: Pick<ProjectState, 'components'> | null | undefined, status: ComponentStatus | undefined, locale: 'pl' | 'en' = 'pl'): StatusReason | undefined {
  const own = first(problems.filter(p => p.component === id));
  if (own) return { message: own.message, component: id };
  const lc = state?.components[id];
  for (const k of lc?.component.connectors ?? []) {
    const src = String(k.source.component).split('/').pop()!;
    const up = first(problems.filter(p => p.component === src && p.severity !== 'info'));
    if (up) {
      const name = state?.components[src]?.component.name ?? src;
      return { message: locale === 'pl' ? `Wejście „${name}”: ${up.message}` : `Input “${name}”: ${up.message}`, component: src };
    }
  }
  const port = status?.ports.find(p => p.error);
  return port?.error ? { message: port.error, component: id } : undefined;
}
