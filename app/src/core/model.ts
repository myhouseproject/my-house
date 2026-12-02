// @myhouse/core – the platform data model (FROZEN INTERFACE for R0 parallel work; change only via the tech lead).
// Fabric analogy: Workspace = workspace, Component = item, ComponentType = item type / workload,
// Port = item input/output, Connector = shortcut / reference by id (owned by the consuming component).
// Design: docs/design/system-design.md §1–§4.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Hash = string;                       // 'sha256:<64 hex>'
export type WorkspaceId = string;                // slug: 'przykladowa-1'
export type ComponentId = string;                // slug, unique in workspace: 'plan-ground'
export type ComponentRef = `${WorkspaceId}/${ComponentId}`;
export type PortName = string;                   // 'measurements', 'rooms', 'surfaces'
export type UserId = string;                     // 'owner' until auth exists
export type Author = UserId | `agent:${string}`;
export type Urn = string;                        // element address: 'przykladowa-1/plan-ground#P12.1'

/** Provenance status of a value (kept from myhouse.document/2). */
export type Status = 'measured' | 'ordered' | 'project' | 'assumed' | 'derived';
export type ReadingStatus = Status | 'to_verify';

export interface Stamp { at: string; by: Author }
export interface TypeRef { id: string; version: string }          // { id: 'myhouse.survey', version: '1.0.0' }

export type Role = 'owner' | 'editor' | 'viewer' | 'contractor' | 'assistant';
export interface RoleBinding { user: UserId; role: Role }

export type StageId = 'concept' | 'permit' | 'construction' | 'as_built';

export interface Folder { id: string; name: string; parent?: string }

export interface Workspace {
  schema: 'myhouse.workspace/1';
  id: WorkspaceId;
  name: string;
  description?: string;
  kind: 'house' | 'library' | 'sandbox';
  units: { length: 'mm'; area: 'm2'; currency: 'PLN' };
  geo?: { crs: string; origin: [number, number, number]; rotationDeg: number };
  stage: StageId;
  folders: Folder[];
  settings: Record<string, Json>;
  roles: RoleBinding[];
}

/** A definition part: one file in the component folder, owned and validated by the component type. */
export interface PartRef { path: string; schema: string; hash?: Hash }

export type RefreshPolicy = 'live' | 'review' | 'pinned';

/** Consumer-owned typed link: source component's output port → this component's input port. */
export interface Connector {
  id: string;                                    // stable within the target component: 'c-measurements'
  target: { port: PortName };
  source: { component: ComponentId | ComponentRef; port: PortName };   // bare id = same workspace
  policy: RefreshPolicy;
  pin?: { outputHash: Hash; commit?: string; at: string; label?: string };
  filter?: { kind: 'elements'; urns: Urn[] } | { kind: 'query'; expr: string };
  mapping?: Record<string, string>;
  options?: Record<string, Json>;
  /** Source output hash the target last computed against / accepted (review policy). */
  accepted?: { outputHash: Hash; at: string; by: Author };
}

export interface Component {
  schema: 'myhouse.component/1';
  id: ComponentId;
  workspace: WorkspaceId;
  type: TypeRef;
  name: string;
  description?: string;
  folder?: string;
  tags?: string[];
  parts: PartRef[];
  settings: Record<string, Json>;
  connectors: Connector[];
  evidence?: { kind: 'blob' | 'source'; id: string }[];
  lifecycle: {
    created: Stamp;
    modified: Stamp;
    planned?: boolean;                           // placeholder: in lineage before it has a definition
    deleted?: Stamp;                             // soft delete → recycle bin (30 days)
    locked?: { by: UserId; reason: string; stage?: StageId };
  };
  /** Engine cache, excluded from definitionHash and merges; lets a cold load show staleness without compute. */
  state?: {
    definitionHash: Hash;
    outputs: Record<PortName, { hash: Hash; computedWith: Hash; at: string }>;
  };
}

/** Parsed contents of a component's parts, keyed by part path ('readings.yaml' → object). */
export type Parts = Record<string, Json>;

/** A component together with its loaded parts. */
export interface LoadedComponent { component: Component; parts: Parts }

export type Freshness =
  | 'fresh' | 'stale' | 'pinned-behind' | 'computing' | 'error' | 'blocked' | 'to_verify' | 'planned' | 'incomplete';

export interface PortStatus { port: PortName; freshness: Freshness; hash?: Hash; error?: string }
export interface ComponentStatus { component: ComponentId; freshness: Freshness; ports: PortStatus[]; problems: number }

export interface Problem {
  id: string;
  severity: 'error' | 'warning' | 'info';
  component: ComponentId;
  urn?: Urn;
  message: string;
  fix?: { label: string; command: CommandEnvelope };
  /** Additive (E40 rules): how to fix it, in words. */
  hint?: string;
  /** Additive (E40 rules): the rule behind the problem – citation ("WT 2026 §74 ust. 1–2 · wt26.openings.door-sanitary"), rule id, verify flag. */
  source?: { label: string; rule: string; verify?: boolean };
  /** Additive (ux-v2 S2): localisable message – the same shape as sdk `Text` (plain English or { en, pl? }). When
   *  present the Check pane shows it instead of `message`. */
  text?: string | { en: string; pl?: string };
  /** Additive (ux-v2 S2): what the remark rests on. regulation/print with error|warning → "To fix"; practice or info
   *  → "To consider". `label` is the "Basis:" line ("WT 2026 §53 ust. 2", "good practice, not a rule"). */
  basis?: { kind: 'regulation' | 'practice' | 'print'; label: string };
}

// ---------- commands ----------

export interface ClaimInput { status: Status; intent?: 'correction' | 'change' | 'unlock'; expression?: string; sourceId?: string; note?: string }

export interface CommandEnvelope<P = Json> {
  id: string;                                    // ULID
  type: string;                                  // 'core.connect', 'survey.addReading', 'floorplan.moveWall'
  target: ComponentRef | `${WorkspaceId}/`;      // owning component, or the workspace for platform commands
  payload: P;
  baseHash?: Hash;                               // definitionHash of target when created
  author: Author;
  at: string;                                    // ISO, supplied by caller → deterministic replay
  label?: string;
  claim?: ClaimInput;
}

/** JSON-patch-like change over the project state (components + parts), used for undo/redo and merges. */
export interface Patch { op: 'add' | 'remove' | 'replace'; path: (string | number)[]; value?: Json }

export interface Changeset {
  id: string;
  label: string;
  author: Author;
  at: string;
  commands: CommandEnvelope[];
}

/** The full in-memory project for one workspace (what the store loads and the bus mutates). */
export interface ProjectState {
  workspace: Workspace;
  components: Record<ComponentId, LoadedComponent>;
}

/** Address a component across workspaces. */
export const refOf = (ws: WorkspaceId, id: ComponentId): ComponentRef => `${ws}/${id}`;
export const splitRef = (ref: string, defaultWs: WorkspaceId): { workspace: WorkspaceId; id: ComponentId } => {
  const i = ref.indexOf('/');
  return i < 0 ? { workspace: defaultWs, id: ref } : { workspace: ref.slice(0, i), id: ref.slice(i + 1) };
};
