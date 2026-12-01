// Engine interface (FROZEN INTERFACE for R0; implemented by app/src/engine/). Design: system-design.md §3.
// The engine owns hashing, the port graph, freshness, compute scheduling and impact dry-runs.
import type { Changeset, Component, ComponentId, ComponentStatus, Hash, PortName, Problem, ProjectState } from './model';
import type { TypeRegistry } from '../sdk/plugin';
import type { ImpactReport } from './runtime';

export interface PortKey { component: ComponentId; port: PortName }

export interface EngineResult {
  statuses: Record<ComponentId, ComponentStatus>;
  outputs: Record<ComponentId, Record<PortName, unknown>>;
  /** Output hash per component/port after this evaluation (written into Component.state at save). */
  hashes: Record<ComponentId, { definitionHash: Hash; outputs: Record<PortName, Hash> }>;
  problems: Problem[];
}

export interface CycleCheck { ok: boolean; path?: string[] }

export interface Engine {
  /** Full evaluation of a project state (live connectors recomputed; review/pinned evaluated for status only). */
  evaluate(state: ProjectState, registry: TypeRegistry, opts?: { signal?: AbortSignal }): Promise<EngineResult>;
  /** Statuses from stored Component.state hashes only – no compute (target < 100 ms). */
  quickStatus(state: ProjectState, registry: TypeRegistry): Promise<Record<ComponentId, ComponentStatus>>;
  /** Would adding an edge source→target create a cycle in the port graph? */
  wouldCycle(state: ProjectState, registry: TypeRegistry, source: PortKey, target: PortKey): CycleCheck;
  /** Dry-run: apply changesets to a fork of the state and diff outputs record-by-record. */
  impact(before: ProjectState, after: ProjectState, registry: TypeRegistry): Promise<ImpactReport>;
  /** Output hash of a port in a given state (used by refresh to record accepted hashes). */
  outputHash(state: ProjectState, registry: TypeRegistry, key: PortKey): Promise<Hash>;
  /** Hash of a connector's input after its filter (projected for element filters) – record in accepted/pin. */
  inputHash(state: ProjectState, registry: TypeRegistry, target: ComponentId, connectorId: string): Promise<Hash>;
  /** Component.state to persist at save (enables quickStatus on cold load). */
  stateFor(result: EngineResult, component: ComponentId, at: string): Component['state'];
  /** Canonical-JSON SHA-256 helper (prefix 'sha256:'). */
  hash(value: unknown): Promise<Hash>;
}

export type { Changeset };
