// Project runtime – the facade the shell UI uses (FROZEN INTERFACE for R0; change only via the tech lead).
// Implemented in app/src/runtime/ by combining store (load/save), command bus (apply/undo/drafts),
// engine (statuses/outputs/impact) and the type registry.
import type {
  Author, Changeset, ClaimInput, CommandEnvelope, ComponentId, ComponentStatus, Connector, Json, LoadedComponent,
  PortName, Problem, ProjectState, RefreshPolicy, Urn, Workspace, WorkspaceId,
} from './model';

export interface ImpactItem {
  component: ComponentId;
  port?: PortName;
  policy?: RefreshPolicy;
  change: 'recomputed' | 'needs-update' | 'pinned-behind' | 'blocked' | 'unchanged';
  summary: string;                               // 'area 5.62 → 5.71 m²', '3 records changed'
  recordsChanged?: number;
}
export interface ImpactReport { items: ImpactItem[]; problemsAdded: Problem[]; problemsRemoved: Problem[] }

export interface ConnectRequest {
  target: { component: ComponentId; port: PortName };
  source: { component: ComponentId | `${WorkspaceId}/${ComponentId}`; port: PortName };
  policy?: RefreshPolicy;
  filter?: Connector['filter'];
}
/** reason: English (logs, errors); reasonPl: the Polish user-facing message (shell shows it when the UI is Polish). */
export interface ConnectCheck { ok: boolean; reason?: string; reasonPl?: string; cyclePath?: string[] }
/** The message for the user: Polish when the UI is Polish and the check carries one. */
/** A caught error's user-facing text: the Polish message (CommandError.messagePl) when the UI is Polish. */
export const errorText = (e: unknown, locale: 'pl' | 'en'): string => (locale === 'pl' && (e as { messagePl?: string })?.messagePl) || (e as Error)?.message || String(e);
export const connectReason = (c: Pick<ConnectCheck, 'reason' | 'reasonPl'>, locale: 'pl' | 'en'): string => (locale === 'pl' && c.reasonPl ? c.reasonPl : c.reason ?? '');

export interface WorkspaceSummary { id: WorkspaceId; name: string; kind: Workspace['kind']; components: number; attention: number }

export interface RuntimeSnapshot {
  workspaces: WorkspaceSummary[];
  current: ProjectState | null;                  // the open workspace
  statuses: Record<ComponentId, ComponentStatus>;
  outputs: Record<ComponentId, Record<PortName, unknown>>;
  problems: Problem[];
  undo: Changeset[];
  redo: Changeset[];
  dirty: boolean;                                // draft has unsaved changesets
  loading: boolean;
  error: string | null;
}

export interface ProjectRuntime {
  /** Subscribe for React (useSyncExternalStore). */
  subscribe(listener: () => void): () => void;
  getSnapshot(): RuntimeSnapshot;

  listWorkspaces(): Promise<WorkspaceSummary[]>;
  openWorkspace(id: WorkspaceId): Promise<void>;
  createWorkspace(input: { name: string; kind?: Workspace['kind']; description?: string }): Promise<WorkspaceId>;
  updateWorkspace(id: WorkspaceId, patch: Partial<Pick<Workspace, 'name' | 'description' | 'folders' | 'stage'>>): void;
  deleteWorkspace(id: WorkspaceId): Promise<void>;
  /** Another workspace as last saved, with its computed outputs (read only). */
  readWorkspace(id: WorkspaceId): Promise<{ state: ProjectState; outputs: Record<string, Record<string, unknown>> }>;
  /** Resolves when every queued computation has finished. */
  idle(): Promise<void>;

  /** Generic command entry (platform 'core.*' and plugin commands). Returns the changeset id. */
  dispatch(cmd: Omit<CommandEnvelope, 'id' | 'at' | 'author'> & { author?: Author }, opts?: { group?: string }): string;
  /** Several commands as one changeset / one undo step. */
  transact(label: string, cmds: Omit<CommandEnvelope, 'id' | 'at' | 'author'>[]): string;

  // platform conveniences (each = dispatch of a core.* command)
  createComponent(input: { type: string; name: string; folder?: string; settings?: Record<string, Json>; connect?: ConnectRequest[] }): ComponentId;
  renameComponent(id: ComponentId, name: string, description?: string): void;
  moveComponent(id: ComponentId, folder: string | undefined): void;
  deleteComponent(id: ComponentId): void;            // soft delete → recycle bin
  restoreComponent(id: ComponentId): void;
  purgeComponent(id: ComponentId): void;
  duplicateComponent(id: ComponentId, withInputs: boolean): ComponentId;
  canConnect(req: ConnectRequest): ConnectCheck;
  connect(req: ConnectRequest): string;              // returns connector id; throws if !canConnect
  /** ux-v2 S6e (additive): connect and – for an input that should be pinned – pin it in the SAME changeset, so one
   *  Undo removes the connection (connect() pins in a second changeset once the hash is known). Throws if !canConnect. */
  connectPinned?(req: ConnectRequest, label?: string): Promise<string>;
  updateConnector(target: ComponentId, connectorId: string, patch: Partial<Pick<Connector, 'policy' | 'filter' | 'mapping' | 'options'>>): void;
  disconnect(target: ComponentId, connectorId: string): void;
  refresh(target: ComponentId, connectorId?: string): void;   // accept current source hash(es) (undoable)
  pin(target: ComponentId, connectorId: string, label?: string): void;

  undo(): void;
  redo(): void;
  discardDraft(): void;

  impact(cmds: Omit<CommandEnvelope, 'id' | 'at' | 'author'>[]): Promise<ImpactReport>;

  /** Files uploaded in this browser before save. Returns the repo path the file will have. */
  stageFile(component: ComponentId, file: File): Promise<{ path: string; sha256: string; size: number }>;
  blobUrl(path: string): string;

  /** Save the draft as a new version in the project store (local-first; no GitHub, no token). */
  save(message?: string): Promise<{ version: string }>;
  history(limit?: number): Promise<{ id: string; message: string; at: string }[]>;
  /** .myhouse.json: every workspace (a full backup of this device), or with `workspace` that workspace only (#857). */
  exportBundle(opts?: { workspace?: string }): Promise<Blob>;
  /** Import a .myhouse.json; with `workspaces`, only those of the file (#857). */
  importBundle(file: File, opts?: { workspaces?: string[] }): Promise<{ workspaces: string[] }>;

  component(id: ComponentId): LoadedComponent | undefined;
  find(query: string): { kind: 'component' | 'element'; id: string; label: string; urn?: Urn }[];
}

export type { ClaimInput };
