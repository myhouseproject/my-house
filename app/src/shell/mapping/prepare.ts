// Everything the mapping dialog computes from the runtime snapshot, as a pure function (testable without a DOM):
// source readings, plan index, rows, accepted set, the commands of ONE Apply changeset and its label.
import type { ComponentId, Connector, LoadedComponent, RefreshPolicy } from '../../core/model';
import type { RuntimeSnapshot } from '../../core/runtime';
import type { TypeRegistry } from '../../sdk/types';
import { autoMatch, buildCommands, contextRoomOf, dimensionIds, finishGaps, finishedRoomFaces, indexPlan, mappingOf, plasterCommands, type BuildResult, type Envelope, type MappingRow, type PlanIndex, type ReadingLike, type Rule } from './match';
import { isPlanLevel, type PlanLevelLike } from './plan';

export interface MappingState {
  tolerance_mm: number; rule: Rule; policy: RefreshPolicy;
  overrides: Record<string, string>;            // user-picked targets per reading key ('-' = ignore)
  toggles: Record<string, boolean>;             // user-changed apply checkboxes
  ignoreSaved: boolean;                         // "Auto-match" pressed: forget the stored mapping
  plaster_mm?: number;                          // assume this finish layer where finished faces have none (0/undefined = off)
}

export interface Prepared {
  plan?: LoadedComponent; source?: LoadedComponent; connector?: Connector; sourceId?: string;
  readings?: ReadingLike[]; level?: PlanLevelLike; idx?: PlanIndex;
  rows: MappingRow[]; accepted: Set<string>;
  build: (BuildResult & { all: Envelope[]; conflicts: string[]; gaps: { wall: string; side: -1 | 1 }[]; refreshed?: boolean }) | null;
  problem?: 'no-connector' | 'no-measurements' | 'no-geometry';
}

const isMeasurements = (v: unknown): v is { readings: ReadingLike[]; spec?: { note?: string } } => !!v && typeof v === 'object' && Array.isArray((v as { readings?: unknown }).readings);

function output<T>(snap: RuntimeSnapshot, registry: TypeRegistry | undefined, id: string | undefined, contract: string, test: (v: unknown) => v is T, port?: string): T | undefined {
  if (!id) return undefined;
  const outs = snap.outputs[id] ?? {};
  if (port && test(outs[port])) return outs[port] as T;
  const c = snap.current?.components[id], p = c ? registry?.get(c.component.type.id) : undefined;
  const named = p?.manifest.ports.outputs.find(o => o.contract.startsWith(contract + '@'))?.name;
  if (named && test(outs[named])) return outs[named] as T;
  return Object.values(outs).find(test) as T | undefined;
}

export const initialState = (connector: Connector | undefined): MappingState => {
  const o = connector?.options as { tolerance_mm?: unknown; rule?: unknown } | undefined;
  return {
    tolerance_mm: typeof o?.tolerance_mm === 'number' ? o.tolerance_mm : 5,
    rule: o?.rule === 'ask' || o?.rule === 'keep' ? o.rule : 'source',
    policy: connector?.policy ?? 'review', overrides: {}, toggles: {}, ignoreSaved: false,
  };
};

export function prepareMapping(snap: RuntimeSnapshot, target: ComponentId, connectorId: string, st: MappingState, registry?: TypeRegistry): Prepared {
  const ws = snap.current?.workspace.id ?? '';
  const plan = snap.current?.components[target];
  const connector = plan?.component.connectors.find(k => k.id === connectorId);
  if (!plan || !connector) return { rows: [], accepted: new Set(), build: null, problem: 'no-connector' };
  const sourceId = connector.source.component.slice(connector.source.component.indexOf('/') + 1);
  const source = snap.current?.components[sourceId];
  const m = output(snap, registry, sourceId, 'Measurements', isMeasurements, connector.source.port);
  const level = output(snap, registry, target, 'Geometry.Level', isPlanLevel, 'level') as PlanLevelLike | undefined;
  const base = { plan, source, connector, sourceId };
  if (!m) return { ...base, rows: [], accepted: new Set(), build: null, problem: 'no-measurements' };
  if (!level) return { ...base, readings: m.readings, rows: [], accepted: new Set(), build: null, problem: 'no-geometry' };
  const idx = indexPlan(level);
  const contextRoom = contextRoomOf(source?.component.name, source?.component.description, m.spec?.note);
  const rows = autoMatch(m.readings, idx, { ...(st.ignoreSaved ? {} : connector.mapping ?? {}), ...st.overrides }, { tolerance_mm: st.tolerance_mm, rule: st.rule, ...(contextRoom ? { contextRoom } : {}) });
  const accepted = new Set(rows.filter(r => (st.toggles[r.key] ?? r.apply) && r.targets.length && !r.ignored).map(r => r.key));
  const res = buildCommands(rows, accepted, idx, { workspace: ws, plan: target, survey: sourceId, existingDimensions: dimensionIds(plan.parts) });
  const conflicts = rows.filter(r => r.over && !accepted.has(r.key) && r.targets.length && !r.ignored).map(r => r.key);
  const patch = {
    mapping: mappingOf(rows.map(r => ({ ...r, apply: accepted.has(r.key) }))),
    options: { tolerance_mm: st.tolerance_mm, rule: st.rule, ...(conflicts.length ? { conflicts } : {}) },
    ...(st.policy !== connector.policy && st.policy !== 'pinned' ? { policy: st.policy } : {}),
  };
  const update: Envelope = { type: 'core.updateConnector', target: `${ws}/${target}`, payload: { connectorId, patch } as never };
  const gaps = finishGaps(plan.parts, res.commands, finishedRoomFaces(rows, accepted, idx));
  const plaster = st.plaster_mm && st.plaster_mm > 0 ? plasterCommands(gaps, st.plaster_mm, ws, target) : [];
  const commands = [...plaster, ...res.commands];
  // accept the reviewed source output in the same changeset (review policy → fresh), so Apply is ONE undo step
  const srcHash = snap.statuses[sourceId]?.ports.find(x => x.port === connector.source.port)?.hash;
  const refresh: Envelope[] = srcHash ? [{ type: 'core.refresh', target: `${ws}/${target}`, payload: { accepted: { [connectorId]: srcHash } } as never }] : [];
  return { ...base, readings: m.readings, level, idx, rows, accepted, build: { ...res, commands, all: [update, ...commands, ...refresh], conflicts, gaps, refreshed: refresh.length > 0 } };
}

export function applyLabel(p: Prepared, locale: 'pl' | 'en'): string {
  const n = p.build?.commands.length ?? 0, s = p.source?.component.name ?? p.sourceId ?? '?', t = p.plan?.component.name ?? '?';
  return locale === 'pl' ? `Mapowanie pomiarów ${s} → ${t}: ${n} ${n === 1 ? 'zmiana' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'zmiany' : 'zmian'}` : `Mapping ${s} → ${t}: ${n} change${n === 1 ? '' : 's'}`;
}
