// ProjectRuntime implementation: store (load/save, versions, bundles) + command bus (apply, undo/redo, drafts)
// + engine (statuses, outputs, impact) + type registry, all injected:
//   createRuntime({ store, blobs, registry, engine })
// The shell talks only to this facade. Every write goes through the bus; save = one local version (no GitHub).
import type {
  Author, Changeset, CommandEnvelope, Component, ComponentId, Connector, Json, LoadedComponent, ProjectState, Role, Urn, UserId, Workspace, WorkspaceId,
} from '../core/model';
import type { ConnectCheck, ConnectRequest, ImpactReport, ProjectRuntime, RuntimeSnapshot, WorkspaceSummary } from '../core/runtime';
import type { Engine, EngineResult } from '../core/engine';
import type { TypeRegistry } from '../sdk/plugin';
import type { BlobStore, CommitId, ProjectStore } from '../store/types';
import {
  BLOB_MANIFEST, blobPath, deserializeState, diffFiles, listWorkspaceIds, referencedBlobs, serializeState, workspaceDir, workspaceFile,
} from '../store/layout';
import { BlobManifestSchema, SLUG, WorkspaceSchema, type BlobManifest } from '../store/schema';
import { parseYaml, toCanonicalYaml } from '../store/yaml';
import { sha256Hex } from '../store/bytes';
import { canReadBinary } from '../store/versioned';
import { exportBundle as exportStoreBundle, importBundle as importStoreBundle, parseBundle, stringifyBundle } from '../store/bundle';
import {
  applyChangeset, applyCommand, createEnvelopes, describeCommand, undoApplied, type Applied, type BusContext, type CommandInput,
} from '../commands/bus';
import { checkConnect } from '../commands/core';
import { checkRoute } from '../commands/route';
import { applyPatches, diff } from '../commands/patch';
import { MemoryDraftStore, replayDraft, type Draft, type DraftStore } from '../commands/drafts';
import { applyCommand as busApply } from '../commands/bus';
import { verifyDependsOn as verifyDeps, type DependsOnMismatch } from '../engine/verify';
import { createEngine, type ExternalProvider } from '../engine/engine';
import type { ChangeMode } from '../sdk/authoring';
import { upgradeComponent } from '../sdk/parts';
import { loadCommandBodies } from '../sdk/define';
import {
  changedElements, elementDiff, formatCommitMessage, parseCommitMessage, summarizeImpact, type CommitMeta, type ElementChange, type ImpactSummary,
} from './history';
import { checkRedo, checkUndo, clearRedoFor, owns, partsOf, redoOn, undoAt, type StepCheck, type StepTarget } from './partUndo';
export type { StepCheck, StepTarget } from './partUndo';

/**
 * Engine additions approved by the tech lead (to be merged into core/engine.ts at integration).
 * Typed as optional here: the runtime falls back to the frozen interface when an engine lacks them.
 */
export interface EngineExtras {
  evaluate(state: ProjectState, registry: TypeRegistry, opts?: { signal?: AbortSignal }): Promise<EngineResult>;
  /** Hash of a connector's current input (after filter) – what refresh/pin record. */
  inputHash(state: ProjectState, registry: TypeRegistry, target: ComponentId, connectorId: string): Promise<string>;
  /** Component.state to persist at save. */
  stateFor(result: EngineResult, id: ComponentId, at: string): Component['state'] | undefined;
}
export type RuntimeEngine = Omit<Engine, 'inputHash' | 'stateFor'> & Partial<EngineExtras>;
type EvalResult = EngineResult & { inputHashes?: Record<ComponentId, Record<string, string>>; timings?: EngineJob['timings']; totalMs?: number };
/** E38-F03-S04: one engine evaluation as seen by the dev panel. */
export interface EngineJob {
  seq: number; at: string; kind: 'full' | 'preview'; totalMs: number; ports: number; computed: number; memo: number; problems: number;
  timings: { component: ComponentId; port: string; ms: number; memo: boolean; freshness: string; logs: string[]; error?: string }[];
}
const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

export interface RuntimeDeps {
  store: ProjectStore;
  blobs: BlobStore;
  registry: TypeRegistry;
  engine: RuntimeEngine;
  drafts?: DraftStore;
  branch?: string;
  user?: UserId;
  role?: Role;
  clock?: () => string;
  ids?: () => string;
  locale?: 'pl' | 'en';
}

export interface SaveOptions { /** Ctrl S named version (E07-F03-S04). */ name?: string; /** Autosave (continuous). */ auto?: boolean; restoredFrom?: string }

export interface HistoryEntry {
  id: string; at: string; message: string; meta: CommitMeta;
  /** Components whose files this version wrote (from the store when it can tell, else the trailer). */
  components: ComponentId[];
}

export interface StaleConnector { component: ComponentId; connectorId: string; source: string; port: string }
export interface RefreshPlan {
  /** core.refresh commands in topological order (one changeset when applied). */
  commands: CommandInput[];
  /** Connectors that could not be refreshed (blocked/error upstream) – listed, independent branches still refresh. */
  failures: { component: ComponentId; connectorId: string; reason: string }[];
  impact: ImpactReport;
}

/** Snapshot additions (RuntimeSnapshot is frozen; extra keys are read through RuntimeSnapshotEx). */
export interface RuntimeSnapshotEx extends RuntimeSnapshot {
  lastSaved?: { version: string; at: string; name?: string };
  /** Number of `undo` entries already saved (undo survives autosave): unsaved = undo.slice(saved). */
  saved?: number;
}

export interface ShadowResult { component: ComponentId; items: ImpactReport['items']; problemsAdded: ImpactReport['problemsAdded']; text: string }
export interface LastImpact { changeset: Changeset; report: ImpactReport; summary: ImpactSummary; pinnedDependents: ComponentId[]; lockedChanged: ComponentId[]; costDelta: number; /** #901: other items this change left without the element they use (e.g. a deleted room) */ orphaned?: ComponentId[] }

/** Past version opened read-only (?at=, E08-F02-S02). */
export interface PastView { version: string; at?: string; message?: string; state: ProjectState; result: EngineResult }

export interface Runtime extends ProjectRuntime {
  /** Save with options; `save(message)` (frozen) = save(message, {}). */
  save(message?: string, opts?: SaveOptions): Promise<{ version: string }>;
  /** Ctrl S: name a version (saves pending edits in the same commit). */
  nameVersion(name: string): Promise<{ version: string }>;
  /** History of the open workspace, optionally only versions that changed one component (E08-F02-S01). */
  historyOf(opts?: { component?: ComponentId; limit?: number }): Promise<HistoryEntry[]>;
  /** Element-level diff of a component between a version and its parent (or another version). */
  versionDiff(version: string, component: ComponentId, against?: string): Promise<ElementChange[]>;
  /** Load the open workspace at a past version into a read-only engine evaluation. */
  loadAt(version: string): Promise<PastView>;
  /** Restore one component's definition from a past version as a new change (undoable; autosave commits it). */
  restoreFrom(version: string, component: ComponentId): Promise<void>;
  /** Rebase conflict resolution (E07-F03-S02): keep mine = re-apply the changeset on the current state; take theirs = drop it. */
  resolveConflict(changesetId: string, choice: 'mine' | 'theirs'): void;
  /** #870: apply the choices for several conflicts at once, oldest first (so keeping the change that creates an item
   *  comes before keeping the changes made in it). A kept change that still does not apply stays listed with its new
   *  reason; the failures are returned. Conflicts without a choice stay listed. */
  resolveConflicts(choices: Record<string, 'mine' | 'theirs'>): { id: string; error: string }[];
  /** Review connectors whose source moved since acceptance (needs update). */
  staleConnectors(): StaleConnector[];
  /** true while the open workspace was opened without its stored draft (nothing saved until a real edit). */
  draftSkipped(): boolean;
  /** Refresh all (E06-F02-S08): plan + consolidated impact; apply with applyRefreshAll(plan). */
  planRefreshAll(): Promise<RefreshPlan>;
  applyRefreshAll(plan: RefreshPlan, label?: string): string | undefined;
  /** E06-F02-S05: during a drag, evaluations are coalesced to animation frames and limited to the cheap live
   *  neighbourhood of `component`; endInteraction() runs the full evaluation (pointer-up). */
  beginInteraction(component: ComponentId): void;
  endInteraction(): void;
  /** E06-F02-S06: consequences of accepting a stale review connector, computed in shadow (never persisted). */
  shadow(component: ComponentId): Promise<ShadowResult>;
  /** E06-F03-S02: impact of the last changeset (before → after), for the status-bar line or the impact modal. */
  lastImpact(): Promise<LastImpact | null>;
  /** E04-F03-S01: components of other workspaces consuming a component of the open workspace. */
  externalConsumers(component: ComponentId): Promise<{ workspace: WorkspaceId; component: ComponentId; name: string; port: string; policy: string }[]>;
  /** Another workspace as last saved, with its computed outputs (read only: e.g. a room brought into the house). */
  readWorkspace(id: WorkspaceId): Promise<{ state: ProjectState; outputs: Record<string, Record<string, unknown>> }>;
  /** E04-F03-S01: pinned cross-workspace references whose source moved (Update available …, affects N). */
  externalUpdates(): { component: ComponentId; connectorId: string; source: string; port: string; from?: string; to: string; affects: ComponentId[]; outputHash: string }[];
  /** Loaded cross-workspace sources: name, type, commit and current output hashes (ghost cards, pickers). */
  externalComponents(): { ref: string; workspace: WorkspaceId; workspaceName: string; id: ComponentId; name: string; typeId: string; commit: string; label: string; hashes: Record<string, string> }[];
  /** Reload a referenced workspace (after it was saved elsewhere). */
  reloadExternal(ws: WorkspaceId): Promise<void>;
  /** Authoring-mode provenance: changesets created inside `fn` carry `meta: { mode, source }` (AUTHORING-MODES rule 2). */
  withMode<T>(mode: ChangeMode, fn: () => T): T;
  /** transact with an explicit authoring mode (file import, YAML apply, template…). */
  transact(label: string, cmds: Omit<CommandEnvelope, 'id' | 'at' | 'author'>[], mode?: ChangeMode): string;
  /** E38-F03-S04: the last engine evaluations (newest last, at most 50) with per-port timings and compute logs. */
  engineJobs(): EngineJob[];
  /** E38-F03-S02: dev mode – declared dependsOn verified against a full recompute of the current state. */
  verifyDependsOn(): Promise<DependsOnMismatch[]>;
  /** E36-F02-S05: open the last saved version without replaying the stored draft (when the draft breaks loading). */
  openSaved(id: WorkspaceId): Promise<void>;
  /** E02-F04-S02: the open workspace (current draft) as a ZIP of canonical YAML + its files; no engine cache. */
  exportWorkspaceZip(): Promise<Blob>;
  /** Import a workspace ZIP into an empty (or new) workspace with the same id – definition hashes are identical. */
  importWorkspaceZip(file: Blob): Promise<WorkspaceId>;
  /** Resolves when the workspace list has been loaded. */
  readonly ready: Promise<void>;
  /** Changesets of the draft that no longer apply after a rebase (shown in a rebase panel). */
  conflicts(): { changeset: Changeset; error: string }[];
  /** Routed edit (EditorProps.dispatchTo, E07-F01-S03): the editor of `from` writes to `component`, which must be
   *  `from` itself or one of its upstream sources. Same bus, same undo stack. Throws a clear error otherwise. */
  dispatchTo(from: ComponentId, component: string, type: string, payload: Json, opts?: { label?: string; claim?: CommandEnvelope['claim']; group?: string }): string;
  /** Register a changeset amender: called with the current state and the commands of every new changeset (transact,
   *  dispatch, createComponent …) just before it is applied; the commands it returns are appended to the SAME changeset
   *  (one undo step). Used by the shell to assign new components to workflow tasks. Returns an unregister function. */
  amendChangesets(fn: ChangesetAmender): () => void;
  /** Per-part undo (ux-v2, owner decision m-c): what Undo would revert for a part (`{ part }`), one changeset
   *  (`{ changeset }`) or the whole project (`{}`), and whether it may (partUndo.ts: blocked / invalid + by what). */
  canUndo(t?: StepTarget): StepCheck;
  canRedo(t?: StepTarget): StepCheck;
  /** Undo / redo for a part, a changeset or the project – validated on the current state; refuses (ok: false, state
   *  untouched) when blocked or when the inverse no longer applies. undo()/redo() = undoStep({})/redoStep({}). */
  undoStep(t?: StepTarget): StepCheck;
  redoStep(t?: StepTarget): StepCheck;
  /** Changesets created inside `fn` carry `meta.origin` = the part whose editor made them (routed edits of a façade
   *  count as that part's own; persisted with the draft). */
  withOrigin<T>(part: ComponentId, fn: () => T): T;
  /** True when the changeset is one of `part`'s own changes (it changed the part, or was made from its editor). */
  ownsChangeset(changesetId: string, part: ComponentId): boolean;
  /** Parts a changeset in the undo / redo list changed ('' = project settings). */
  changesetParts(changesetId: string): string[];
  /** Wait until pending engine evaluations and draft writes settle (tests, before export). */
  idle(): Promise<void>;
  dispose(): void;
}

/** See Runtime.amendChangesets. Must be pure and fast; a throwing amender is ignored. */
export type ChangesetAmender = (state: ProjectState, cmds: readonly CommandInput[]) => CommandInput[] | undefined | void;

export const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item';
export function uniqueId(base: string, taken: (id: string) => boolean): string {
  const s = slugify(base);
  if (!taken(s)) return s;
  for (let i = 2; ; i++) if (!taken(`${s}-${i}`)) return `${s}-${i}`;
}

interface Open {
  ws: WorkspaceId;
  baseCommit: CommitId;
  baseFiles: Record<string, string>;
  base: ProjectState;
  state: ProjectState;
  undo: Applied[];
  redo: Applied[];
  conflicted: { changeset: Changeset; error: string }[];
  /** Number of undo entries already saved in baseCommit (undo survives autosave, E07-F03-S04). */
  savedAt: number;
  /** State the unsaved changesets (undo.slice(savedAt)) start from; ≠ base after undoing past a saved version. */
  mid: ProjectState;
}

export const versionsFile = (ws: WorkspaceId) => `versions/${ws}.yaml`;

/** Why a draft changeset conflicts after a rebase: it touches elements that changed between the old base and head. */
export function upstreamConflict(oldBase: ProjectState, head: ProjectState, cs: Changeset, locale: 'pl' | 'en' = 'pl'): string | undefined {
  for (const cmd of cs.commands) {
    const id = cmd.target.split('/')[1];
    if (!id) continue;
    const a = oldBase.components[id], b = head.components[id];
    if (!a || !b || JSON.stringify(a.parts) === JSON.stringify(b.parts)) continue;
    const changed = changedElements(a, b);
    const touched = new Set<string>();
    const p = cmd.payload as Record<string, unknown> | null;
    // element ids named in the payload (id, key, wall, host, room …) – plugin `touches` would be more precise
    const walk = (v: unknown) => { if (typeof v === 'string') touched.add(v.split('#').pop()!); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(p);
    // a mirrored wall type is stored as '<code>~': people know it by its code, as in the wall schedule (#843)
    const hit = [...new Set([...touched].filter(x => changed.has(x)).map(x => x.replace(/~$/, '')))];
    if (hit.length) return locale === 'en'
      ? `Changed meanwhile in the saved version: ${id} › ${hit.slice(0, 5).join(', ')} – choose: keep mine / take theirs / edit by hand`
      : `Zmienione równolegle w zapisanej wersji: ${id} › ${hit.slice(0, 5).join(', ')} – wybierz: zachowaj moje / przyjmij zapisane / edytuj`;
  }
  return undefined;
}

/** The part of a draft that is not in `head` yet (#912). The draft was made on `oldBase`; if replaying its revert and
 *  first k changesets there gives exactly the head's definitions, those k were saved already: only the rest is
 *  replayed. The longest such prefix wins; when none matches, the whole draft is replayed as before. */
export function unsavedPart(draft: Draft, oldBase: ProjectState, head: ProjectState, ctx: BusContext): Draft {
  const defs = (st: ProjectState) => JSON.stringify(Object.keys(st.components).sort().map(id => [id, !!st.components[id].component.lifecycle.deleted, st.components[id].parts]));
  const target = defs(head);
  let st: ProjectState = oldBase;
  try { if (draft.revert?.length) st = applyPatches(oldBase, draft.revert); } catch { return draft; }
  const states: string[] = [defs(st)];
  for (const cs of draft.changesets) {
    try { st = applyChangeset(st, cs, ctx).state; } catch { break; }
    states.push(defs(st));
  }
  for (let k = states.length - 1; k >= 0; k--) {
    if (k === 0 && !draft.revert?.length) break;   // nothing of the draft is in the head
    if (states[k] === target) return { ...draft, revert: undefined, changesets: draft.changesets.slice(k) };
  }
  return draft;
}

const EMPTY_SNAPSHOT: RuntimeSnapshot = { workspaces: [], current: null, statuses: {}, outputs: {}, problems: [], undo: [], redo: [], dirty: false, loading: true, error: null };

export function createRuntime(deps: RuntimeDeps): Runtime {
  const branch = deps.branch ?? 'main', user = deps.user ?? 'owner', locale = deps.locale ?? 'pl';
  const clock = deps.clock ?? (() => new Date().toISOString());
  const drafts = deps.drafts ?? new MemoryDraftStore();
  const { store, blobs, registry, engine } = deps;
  const env = createEnvelopes({ author: user, clock, ids: deps.ids });
  const bus: BusContext = {
    registry, role: deps.role ?? 'owner',
    validateConnect: (st, target, k) => {
      const ref = String(k.source.component);
      if (ref.includes('/') && !ref.startsWith(st.workspace.id + '/')) return { ok: true };
      const r = engine.wouldCycle(st, registry, { component: ref.split('/').pop()!, port: k.source.port }, { component: target, port: k.target.port });
      return r.ok ? { ok: true } : { ok: false, reason: `Connecting would create a cycle: ${(r.path ?? []).join(' → ')}`, reasonPl: 'To połączenie utworzyłoby pętlę – dane wróciłyby do składnika, z którego wychodzą.', cyclePath: r.path };
    },
  };

  let snap: RuntimeSnapshotEx = EMPTY_SNAPSHOT;
  /** Opened as the last saved copy without its draft (E36-F02-S05): the stored draft must not be overwritten. */
  let readOnlySaved = false;
  let open: Open | null = null;
  let lastEval: { result: EvalResult; state: ProjectState } | null = null;
  const jobs: EngineJob[] = [];
  let jobSeq = 0;
  const recordJob = (result: EvalResult, kind: EngineJob['kind']) => {
    const timings = result.timings ?? [];
    jobs.push({ seq: ++jobSeq, at: new Date().toISOString(), kind, totalMs: result.totalMs ?? timings.reduce((a, x) => a + x.ms, 0), ports: timings.length,
      computed: timings.filter(x => !x.memo && x.freshness !== 'planned').length, memo: timings.filter(x => x.memo).length, problems: result.problems.length, timings });
    if (jobs.length > 50) jobs.splice(0, jobs.length - 50);
  };
  let evalSeq = 0, disposed = false;
  const pending = new Set<Promise<unknown>>();
  const listeners = new Set<() => void>();
  const track = <T>(p: Promise<T>) => { pending.add(p); p.finally(() => pending.delete(p)).catch(() => undefined); return p; };

  function emit(patch: Partial<RuntimeSnapshot> = {}) {
    const o = open;
    snap = {
      ...snap, ...patch,
      current: o?.state ?? null,
      undo: o?.undo.map(a => a.changeset) ?? [],
      redo: o?.redo.map(a => a.changeset) ?? [],
      dirty: !!o && (o.undo.length !== o.savedAt || o.state !== o.base || o.mid !== o.base || o.conflicted.length > 0),   // #910: never "Saved" while changes wait to be reconciled
      saved: o?.savedAt ?? 0,
    };
    listeners.forEach(l => l());
  }
  const fail = (e: unknown) => emit({ error: (e as Error).message ?? String(e), loading: false });

  // committed blobs are served from the store when not staged locally
  const fallbackHolder = blobs as BlobStore & { fallback?: (p: string) => Promise<Uint8Array | undefined>; subscribe?: (fn: () => void) => () => void };
  if ('fallback' in fallbackHolder || canReadBinary(store)) {
    fallbackHolder.fallback = async p => (canReadBinary(store) ? store.readBinary(open?.baseCommit ?? await store.head(branch), p) : undefined);
  }
  const unsubBlobs = fallbackHolder.subscribe?.(() => emit());

  function need(): Open {
    if (!open) throw new Error('No workspace is open');
    return open;
  }

  // ---------- evaluation and drafts ----------

  // ---------- interactions (drag preview) ----------
  let interaction: { component: ComponentId; frame: number | null } | null = null;
  const raf: (f: () => void) => number = typeof requestAnimationFrame === 'function' ? f => requestAnimationFrame(f) : f => setTimeout(f, 16) as unknown as number;
  const caf: (h: number) => void = typeof cancelAnimationFrame === 'function' ? h => cancelAnimationFrame(h) : h => clearTimeout(h);

  /** Focus + live downstream consumers whose outputs are all cheap (transitively) + their upstream closure. */
  function previewState(state: ProjectState, focus: ComponentId): { sub: ProjectState; scope: Set<ComponentId> } {
    const scope = new Set<ComponentId>([focus]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const { component: c } of Object.values(state.components)) {
        if (scope.has(c.id) || c.lifecycle.deleted) continue;
        const cheap = registry.get(c.type.id)?.manifest.ports.outputs.every(o => o.cost === 'cheap') ?? false;
        if (cheap && c.connectors.some(k => k.policy === 'live' && scope.has(String(k.source.component).split('/').pop()!))) { scope.add(c.id); grew = true; }
      }
    }
    const keep = new Set(scope);
    const stack = [...scope];
    while (stack.length) for (const k of state.components[stack.pop()!]?.component.connectors ?? []) {
      const src = String(k.source.component).split('/').pop()!;
      if (state.components[src] && !keep.has(src)) { keep.add(src); stack.push(src); }
    }
    return { sub: { ...state, components: Object.fromEntries([...keep].map(id => [id, state.components[id]])) }, scope };
  }

  function previewEvaluate() {
    const o = open, it = interaction;
    if (!o || !it) return;
    it.frame = null;
    const seq = ++evalSeq, state = o.state;
    const { sub, scope } = previewState(state, it.component);
    track(engine.evaluate(sub, registry).then(result => {
      recordJob(result, 'preview');
      if (disposed || seq !== evalSeq || open?.state !== state) return;
      const outputs = { ...snap.outputs }, statuses = { ...snap.statuses };
      for (const id of scope) { if (result.outputs[id]) outputs[id] = result.outputs[id]; if (result.statuses[id]) statuses[id] = result.statuses[id]; }
      emit({ outputs, statuses });
    }).catch(e => { if (!isAbort(e) && seq === evalSeq) fail(e); }));
  }

  function evaluate() {
    const o = open;
    if (!o) return;
    const missing = crossRefs(o.state).filter(w => !extWs.has(w));
    if (missing.length) { track(Promise.all(missing.map(w => loadExternal(w))).then(() => { if (!disposed && open === o) evaluate(); })); return; }
    if (interaction) { if (interaction.frame === null) interaction.frame = raf(previewEvaluate); return; }
    const seq = ++evalSeq, state = o.state;
    track(engine.evaluate(state, registry).then(result => {
      recordJob(result, 'full');
      if (disposed || seq !== evalSeq || open?.state !== state) return;
      lastEval = { result, state };
      emit({ statuses: result.statuses, outputs: result.outputs, problems: result.problems, error: snap.error });
    }).catch(e => { if (!isAbort(e) && seq === evalSeq) fail(e); }));
  }

  function persistDraft() {
    const o = open;
    if (!o || (readOnlySaved && !o.undo.length)) return;
    readOnlySaved = false;
    const changesets = o.undo.slice(o.savedAt).map(a => a.changeset);
    const revert = o.mid !== o.base ? diff(o.base, o.mid) : [];
    const d: Draft = { workspace: o.ws, branch, baseVersion: o.baseCommit, changesets, ...(revert.length ? { revert } : {}), ...(o.conflicted.length ? { conflicted: o.conflicted } : {}), updatedAt: clock() };
    track((changesets.length || revert.length || o.conflicted.length ? drafts.save(d) : drafts.clear(o.ws, branch)).catch(fail));
  }

  function changed() { persistDraft(); emit({ error: null }); evaluate(); }

  function commitApplied(a: Applied, state: ProjectState) {
    const o = need();
    // a changeset that creates pinned connectors gets a group, so their pins merge into it (one undo step)
    if (!a.group && pendingPins(a.changeset.commands).length) a = { ...a, group: `pin:${a.changeset.id}` };
    o.state = state; o.undo = [...o.undo, a]; o.redo = clearRedoFor(o.redo, a);
    changed();
    pinPending(a.changeset.commands, a.group);
  }
  function pendingPins(cmds: readonly { type: string; target: string; payload: unknown }[]) {
    return cmds.filter(c => { const k = c.type === 'core.connect' ? (c.payload as { connector?: Connector } | undefined)?.connector : undefined; return !!k && k.policy === 'pinned' && !k.pin; });
  }
  /** Connectors created 'pinned' without a pin (pin pending, see core checkConnect) get pinned at the source's current
   *  output right after their changeset commits – the same follow-up runtime.connect has always done. */
  function pinPending(cmds: readonly { type: string; target: string; payload: unknown }[], group?: string) {
    for (const c of cmds) {
      if (c.type !== 'core.connect') continue;
      const k = (c.payload as { connector?: Connector } | undefined)?.connector;
      if (!k || k.policy !== 'pinned' || k.pin) continue;
      const id = c.target.slice(c.target.indexOf('/') + 1);
      const ref = String(k.source.component);
      if (ref.includes('/') && !ref.startsWith(need().ws + '/')) continue;
      try { pin(id, k.id, undefined, group); } catch { /* stays pin-pending (engine uses the current output); the user can pin from the connection */ }
    }
  }

  // ---------- workspace list / open ----------

  async function listWorkspaces(): Promise<WorkspaceSummary[]> {
    const head = await store.head(branch);
    const out: WorkspaceSummary[] = [];
    for (const id of await listWorkspaceIds(store, head)) {
      const files = await store.read(head, [workspaceFile(id)]);
      let ws: Workspace;
      try { ws = WorkspaceSchema.parse(parseYaml(files[workspaceFile(id)])); } catch { continue; }
      const paths = await store.list(head, `${workspaceDir(id)}components/`);
      const attention = open?.ws === id ? Object.values(snap.statuses).filter(s => ['stale', 'error', 'blocked', 'to_verify', 'pinned-behind'].includes(s.freshness)).length : 0;
      out.push({ id, name: ws.name, kind: ws.kind, components: paths.filter(p => p.endsWith('/component.yaml')).length, attention });
    }
    emit({ workspaces: out });
    return out;
  }

  /** R1-A2: part migrations on load (older part versions, parts a type added later). */
  function upgradeState(state: ProjectState): ProjectState {
    let components: ProjectState['components'] | undefined;
    for (const [id, lc] of Object.entries(state.components)) {
      const plugin = registry.get(lc.component.type.id);
      if (!plugin) continue;
      const r = upgradeComponent(plugin, lc);   // also promotes components created while the type was a placeholder
      if (r.changed) (components ??= { ...state.components })[id] = r.loaded;
    }
    return components ? { ...state, components } : state;
  }

  /** Same files, whatever the key order (#843): the store lists paths sorted, serializeState writes workspace.yaml
   *  first, so after a save a byte-equal workspace compared unequal and every save after a foreign commit (another
   *  tab, another workspace) failed with a false "changed elsewhere". */
  function sameFiles(a: Record<string, string>, b: Record<string, string>) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every(p => p in b && a[p] === b[p]);
  }

  let saving: Promise<unknown> = Promise.resolve();   // the save chain (save() appends; openWorkspace waits for it)

  async function readWorkspaceFiles(commit: CommitId, ws: WorkspaceId) {
    const paths = (await store.list(commit, workspaceDir(ws))).filter(p => p.endsWith('.yaml'));
    return store.read(commit, paths);
  }

  async function openWorkspace(id: WorkspaceId, opts: { skipDraft?: boolean } = {}): Promise<void> {
    emit({ loading: true, error: null });
    try {
      // #843: a save in flight finishes first. Reading the head before its commit lands opened the workspace on the
      // old version with the saved edits replayed as a draft: the next save then saw its own commit as "changed
      // elsewhere" and refused, although the data was saved (shown after a reload).
      for (let chain = saving; ; chain = saving) { await chain; if (chain === saving) break; }   // until no save is queued
      const head = await store.head(branch);
      const files = await readWorkspaceFiles(head, id);
      const base = upgradeState(deserializeState(id, files));
      let state = base, mid = base, undo: Applied[] = [], conflicted: Open['conflicted'] = [], error: string | null = null;
      const draft = opts.skipDraft ? undefined : await drafts.load(id, branch);   // skipDraft: the draft stays stored, untouched
      // lazy command bodies (sdk/define.ts lazyCommandBodies): a stored draft replays commands, so wait for them then;
      // otherwise they load in the background while the workspace evaluates
      const bodies = loadCommandBodies(registry);
      if (draft?.changesets.length) await bodies; else bodies.catch(() => undefined);
      if (draft) {
        // E07-F03-S02: on a moved head, commands touching elements changed upstream (old base → head) are conflicted
        let oldBase: ProjectState | undefined;
        if (draft.baseVersion !== head) { try { oldBase = deserializeState(id, await readWorkspaceFiles(draft.baseVersion, id)); } catch { oldBase = undefined; } }
        // #912: a draft whose first changesets are already in the head (saved, but the draft was not updated – the
        // tab closed or storage failed right after the commit) must not apply them a second time
        const live = oldBase ? unsavedPart(draft, oldBase, base, bus) : draft;
        if (live !== draft) oldBase = base;   // the head is the draft's own saved prefix: nothing changed upstream of the rest
        const r = replayDraft(base, head, live, bus, { touchedChanged: cs => (oldBase ? upstreamConflict(oldBase, base, cs, locale) : undefined) });
        state = r.state; mid = r.mid; undo = r.applied; conflicted = r.conflicted;
        if (r.conflicted.length) error = `${r.conflicted.length} unsaved change(s) no longer apply to the saved version: ${r.conflicted.map(c => c.changeset.label).join(', ')}`;
      }
      evalSeq++; lastEval = null;
      open = { ws: id, baseCommit: head, baseFiles: files, base, state, undo, redo: [], conflicted, savedAt: 0, mid };
      if (draft && (draft.baseVersion !== head || conflicted.length !== (draft.conflicted?.length ?? 0))) persistDraft();
      readOnlySaved = !!opts.skipDraft;
      const statuses = await engine.quickStatus(state, registry).catch(() => ({}));
      emit({ loading: false, error, statuses, outputs: {}, problems: [] });
      evaluate();
      void listWorkspaces().catch(() => undefined);
    } catch (e) { open = null; fail(e); throw e; }
  }

  async function createWorkspace(input: { name: string; kind?: Workspace['kind']; description?: string }): Promise<WorkspaceId> {
    const head = await store.head(branch);
    const existing = new Set(await listWorkspaceIds(store, head));
    const id = uniqueId(input.name, x => existing.has(x));
    const ws: Workspace = {
      schema: 'myhouse.workspace/1', id, name: input.name, ...(input.description ? { description: input.description } : {}),
      kind: input.kind ?? 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {},
      roles: [{ user, role: 'owner' }],
    };
    await store.commit(branch, head, serializeState({ workspace: ws, components: {} }), `Create workspace ${input.name}`);
    await openWorkspace(id);
    return id;
  }

  async function deleteWorkspace(id: WorkspaceId): Promise<void> {
    const head = await store.head(branch);
    const files = Object.fromEntries((await store.list(head, workspaceDir(id))).map(p => [p, null]));
    if (Object.keys(files).length) await store.commit(branch, head, files, `Delete workspace ${id}`);
    await drafts.clear(id, branch);
    if (open?.ws === id) { open = null; evalSeq++; lastEval = null; emit({ statuses: {}, outputs: {}, problems: [] }); }
    await listWorkspaces();
  }

  // ---------- commands ----------

  // ---- changeset amenders (Runtime.amendChangesets) ----
  const amenders = new Set<ChangesetAmender>();
  function amended(state: ProjectState, cmds: CommandInput[]): CommandInput[] {
    if (!amenders.size) return cmds;
    let out = cmds;
    for (const a of amenders) {
      try { const extra = a(state, out); if (extra?.length) out = [...out, ...extra]; } catch { /* an amender never blocks a change */ }
    }
    return out;
  }

  function dispatch(cmd: CommandInput, opts?: { group?: string }): string {
    const o = need();
    if (!opts?.group && amenders.size) {
      const all = amended(o.state, [cmd]);
      if (all.length > 1) {
        const label = cmd.label ?? describeCommand(env.envelope(cmd), bus, o.state, locale);
        return transactRaw(label, all);
      }
    }
    const e = env.envelope(cmd);
    const last = o.undo.length > o.savedAt ? o.undo.at(-1) : undefined;   // never merge into a saved changeset
    if (opts?.group && last?.group === opts.group && !(savesInFlight > 0 && opts.group.startsWith('pin:'))) {
      // merge into the previous changeset (continuous drags = one undo step)
      const before = undoApplied(o.state, last);
      const after = applyCommand(o.state, e, bus);
      const changeset = { ...last.changeset, commands: [...last.changeset.commands, e] };
      o.state = after;
      const merged: Applied = { changeset, forward: diff(before, after), inverse: diff(after, before), group: opts.group };
      o.undo = [...o.undo.slice(0, -1), merged];
      o.redo = clearRedoFor(o.redo, merged);
      changed();
      return changeset.id;
    }
    const changeset: Changeset = withMeta({ id: e.id, label: describeCommand(e, bus, o.state, locale), author: e.author, at: e.at, commands: [e] });
    const r = applyChangeset(o.state, changeset, bus);
    if (opts?.group) r.applied.group = opts.group;
    commitApplied(r.applied, r.state);
    return changeset.id;
  }

  // ---- authoring mode provenance (docs/design/AUTHORING-MODES.md rule 2): every changeset carries `meta.mode`
  let modeCtx: ChangeMode | null = null;
  /** Run `fn` with an authoring mode: changesets created inside carry { mode, source } (default mode: 'form'). */
  function withMode<T>(mode: ChangeMode, fn: () => T): T {
    const prev = modeCtx; modeCtx = mode;
    try { return fn(); } finally { modeCtx = prev; }
  }
  let originCtx: ComponentId | null = null;
  function withOrigin<T>(part: ComponentId, fn: () => T): T {
    const prev = originCtx; originCtx = part;
    try { return fn(); } finally { originCtx = prev; }
  }
  const withMeta = (cs: Changeset): Changeset => ({ ...cs, meta: { ...(modeCtx ?? { mode: 'form' }), ...(originCtx ? { origin: originCtx } : {}) } } as Changeset);

  // ---- per-part undo / redo (partUndo.ts) ----
  function undoStep(t: StepTarget = {}): StepCheck {
    const o = open;
    if (!o) return { ok: false, code: 'empty' };
    const c = checkUndo(o.undo, t);
    if (!c.ok) return c;
    const r = undoAt(o.state, o.undo, c.index, bus, o.savedAt);
    if (!('state' in r)) return r;
    const a = o.undo[c.index];
    o.state = r.state; o.undo = r.undo; o.redo = [...o.redo, a];
    if (c.index < o.savedAt) { o.savedAt -= 1; o.mid = r.mid ?? o.state; }   // undo past a saved version: draft revert
    changed();
    return r.check;
  }
  function redoStep(t: StepTarget = {}): StepCheck {
    const o = open;
    if (!o) return { ok: false, code: 'empty' };
    const c = checkRedo(o.redo, t);
    if (!c.ok) return c;
    const r = redoOn(o.state, o.redo[c.index], bus);
    if (!('state' in r)) return r;
    o.state = r.state; o.redo = o.redo.filter((_, k) => k !== c.index); o.undo = [...o.undo, r.applied];
    changed();
    return r.check;
  }
  const findApplied = (id: string) => open?.undo.find(a => a.changeset.id === id) ?? open?.redo.find(a => a.changeset.id === id);

  function transact(label: string, cmds: CommandInput[], opts?: ChangeMode): string {
    if (opts) return withMode(opts, () => transact(label, cmds));
    return transactRaw(label, amended(need().state, cmds));
  }
  function transactRaw(label: string, cmds: CommandInput[]): string {
    const o = need();
    const cs = withMeta(env.changeset(label, cmds));
    const r = applyChangeset(o.state, cs, bus);
    commitApplied(r.applied, r.state);
    return cs.id;
  }

  const target = (id: ComponentId) => `${need().ws}/${id}` as const;
  const wsTarget = () => `${need().ws}/` as const;

  function connectorFor(state: ProjectState, req: ConnectRequest, taken: string[] = []): Connector {
    const c = state.components[req.target.component];
    const inPort = c && registry.get(c.component.type.id)?.manifest.ports.inputs.find(p => p.name === req.target.port);
    const used = new Set([...(c?.component.connectors.map(k => k.id) ?? []), ...taken]);
    const id = uniqueId(`c-${req.target.port}`, x => used.has(x));
    const ref = String(req.source.component);
    if (ref.includes('/') && !ref.startsWith(state.workspace.id + '/')) {
      // E04-F03-S01: cross-workspace references are read-only and default to PINNED at the source's current output
      const ext = externalProvider.output(ref, req.source.port);
      const hash = ext && !('error' in ext) ? ext.hash : undefined;
      const policy = req.policy ?? (hash ? 'pinned' : 'review');
      return { id, target: { port: req.target.port }, source: { component: ref, port: req.source.port }, policy,
        ...(policy === 'pinned' && hash ? { pin: { outputHash: hash, at: clock(), ...(ext && !('error' in ext) && ext.label ? { label: ext.label } : {}) } } : {}), ...(req.filter ? { filter: req.filter } : {}) };
    }
    // a 'pinned' input can't carry its pin before the source has been computed (e.g. a source created a moment ago):
    // connect as 'review' and pin right after (connect() → pin()), instead of refusing the connection
    const policy = req.policy ?? inPort?.defaultPolicy ?? 'review';
    return { id, target: { port: req.target.port }, source: { component: req.source.component, port: req.source.port }, policy: policy === 'pinned' ? 'review' : policy, ...(req.filter ? { filter: req.filter } : {}) };
  }
  /** Same-workspace connection that should end up pinned (input default or explicit request) but has no pin yet. */
  function wantsPin(state: ProjectState, req: ConnectRequest): boolean {
    if (String(req.source.component).includes('/')) return false;
    const c = state.components[req.target.component];
    const inPort = c && registry.get(c.component.type.id)?.manifest.ports.inputs.find(p => p.name === req.target.port);
    return (req.policy ?? inPort?.defaultPolicy) === 'pinned';
  }

  // ---------- E04-F03-S01: cross-workspace references (read-only) ----------
  interface ExtWs { state: ProjectState; outputs: Record<ComponentId, Record<string, unknown>>; hashes: EngineResult['hashes']; commit: string; at?: string; readable: boolean; label: string }
  const extWs = new Map<WorkspaceId, ExtWs | { error: string }>();
  const extLoading = new Map<WorkspaceId, Promise<void>>();
  const extEngine = createEngine({ purityCheck: false });
  const crossRefs = (state: ProjectState): WorkspaceId[] => [...new Set(Object.values(state.components).flatMap(c => c.component.connectors
    .map(k => String(k.source.component)).filter(r => r.includes('/')).map(r => r.slice(0, r.indexOf('/'))).filter(w => w !== state.workspace.id)))];
  const externalProvider: ExternalProvider = {
    output(ref: string, port: string) {
      const wsId = ref.slice(0, ref.indexOf('/')), id = ref.slice(ref.indexOf('/') + 1);
      const e = extWs.get(wsId);
      if (!e) return undefined;
      if ('error' in e) return { error: e.error };
      if (!e.readable) return { error: `no read permission on workspace ${wsId}` };
      const lc = e.state.components[id];
      if (!lc || lc.component.lifecycle.deleted) return { error: `component ${id} does not exist in ${wsId}` };
      const decl = registry.get(lc.component.type.id)?.manifest.ports.outputs.find(o => o.name === port);
      const hash = e.hashes[id]?.outputs[port], payload = e.outputs[id]?.[port];
      if (!decl || !hash || payload === undefined) return { error: `${ref}.${port} has no output` };
      return { payload, hash, contract: decl.contract, label: e.label };
    },
  };
  (engine as { setExternals?(p: unknown): void }).setExternals?.(externalProvider);

  /** Load (or reload after a save in the source) the referenced workspaces at the head version. */
  function loadExternal(wsId: WorkspaceId, force = false): Promise<void> {
    if (!force && extWs.has(wsId)) return Promise.resolve();
    const running = extLoading.get(wsId);
    if (running) return running;
    const p = (async () => {
      try {
        const head = await store.head(branch);
        const st = upgradeState(deserializeState(wsId, await readWorkspaceFiles(head, wsId)));
        const roles = st.workspace.roles ?? [];
        const readable = roles.length === 0 || roles.some(r => r.user === user);
        const result = await extEngine.evaluate(st, registry);
        const log = await store.log(branch, 200).catch(() => [] as { id: string; message: string; at: string }[]);
        extWs.set(wsId, { state: st, outputs: result.outputs, hashes: result.hashes, commit: head, at: log[0]?.at, readable, label: `${st.workspace.name} · ${(log[0]?.at ?? '').slice(0, 10) || head.slice(0, 7)}` });
      } catch (e) { extWs.set(wsId, { error: `cross-workspace source ${wsId} could not be loaded: ${(e as Error).message}` }); }
      finally { extLoading.delete(wsId); }
    })();
    extLoading.set(wsId, p);
    return p;
  }

  /** Components in OTHER workspaces that consume `component` of the open workspace (listed in impact analysis, never drawn). */
  async function externalConsumers(component: ComponentId): Promise<{ workspace: WorkspaceId; component: ComponentId; name: string; port: string; policy: string }[]> {
    const o = need(), head = await store.head(branch), out: { workspace: WorkspaceId; component: ComponentId; name: string; port: string; policy: string }[] = [];
    for (const wsId of await listWorkspaceIds(store, head)) {
      if (wsId === o.ws) continue;
      let st: ProjectState;
      try { st = deserializeState(wsId, await readWorkspaceFiles(head, wsId)); } catch { continue; }
      for (const c of Object.values(st.components)) for (const k of c.component.connectors)
        if (String(k.source.component) === `${o.ws}/${component}`) out.push({ workspace: wsId, component: c.component.id, name: c.component.name, port: k.target.port, policy: k.policy });
    }
    return out;
  }

  async function readWorkspace(wsId: WorkspaceId): Promise<{ state: ProjectState; outputs: Record<string, Record<string, unknown>> }> {
    const head = await store.head(branch);
    let st = upgradeState(deserializeState(wsId, await readWorkspaceFiles(head, wsId)));
    // the unsaved work counts too (a workspace edited but not saved has its rooms only in the draft)
    const draft = open?.ws === wsId ? undefined : await drafts.load(wsId, branch).catch(() => undefined);
    if (open?.ws === wsId) st = open.state;
    else if (draft?.changesets.length) { await loadCommandBodies(registry); st = replayDraft(st, head, draft, bus).state; }
    // an engine of its own: evaluate() aborts the run in progress on its engine, and extEngine loads the open workspace's sources
    const result = await createEngine({ purityCheck: false }).evaluate(st, registry);
    return { state: st, outputs: result.outputs as Record<string, Record<string, unknown>> };
  }

  /** Pinned cross-workspace connectors whose source moved: 'Update available …, affects N components'. */
  function externalUpdates(): { component: ComponentId; connectorId: string; source: string; port: string; from?: string; to: string; affects: ComponentId[]; outputHash: string }[] {
    const o = open; if (!o) return [];
    const out: ReturnType<typeof externalUpdates> = [];
    for (const c of Object.values(o.state.components)) for (const k of c.component.connectors) {
      const ref = String(k.source.component);
      if (!ref.includes('/') || ref.startsWith(o.ws + '/') || k.policy !== 'pinned') continue;
      const ext = externalProvider.output(ref, k.source.port);
      if (!ext || 'error' in ext || ext.hash === k.pin?.outputHash) continue;
      // affected: this component and everything downstream of it in the open workspace
      const affects = new Set<ComponentId>([c.component.id]);
      for (let grew = true; grew;) { grew = false; for (const d of Object.values(o.state.components)) if (!affects.has(d.component.id) && d.component.connectors.some(x => affects.has(String(x.source.component)))) { affects.add(d.component.id); grew = true; } }
      out.push({ component: c.component.id, connectorId: k.id, source: ref, port: k.source.port, ...(k.pin?.label ? { from: k.pin.label } : {}), to: ext.label ?? ext.hash.slice(7, 15), affects: [...affects], outputHash: ext.hash });
    }
    return out;
  }

  function canConnect(req: ConnectRequest): ConnectCheck {
    const o = need();
    return checkConnect(o.state, req.target.component, connectorFor(o.state, req), bus);
  }

  function createComponent(input: { type: string; name: string; folder?: string; settings?: Record<string, Json>; connect?: ConnectRequest[] }): ComponentId {
    const o = need();
    const id = uniqueId(input.name, x => !!o.state.components[x]);
    const cmds: CommandInput[] = [{ type: 'core.createComponent', target: wsTarget(), payload: { id, type: input.type, name: input.name, ...(input.folder ? { folder: input.folder } : {}), ...(input.settings ? { settings: input.settings } : {}) } }];
    const taken: string[] = [];
    for (const req of input.connect ?? []) {
      // connector ids are computed against the post-create state
      const k = connectorFor({ ...o.state, components: { ...o.state.components } }, { ...req, target: { ...req.target, component: id } }, taken);
      taken.push(k.id);
      cmds.push({ type: 'core.connect', target: target(id), payload: { connector: k as unknown as Json } });
    }
    transact(locale === 'pl' ? `Nowy komponent „${input.name}”` : `New component “${input.name}”`, cmds);
    return id;
  }

  /** Hash to record for a connector: the engine's input hash (after filter); raw source output hash on older engines. */
  function hashFor(state: ProjectState, id: ComponentId, k: Connector): string | undefined {
    if (!lastEval || lastEval.state !== state) return undefined;
    if (engine.inputHash) return lastEval.result.inputHashes?.[id]?.[k.id];
    const src = String(k.source.component).split('/').pop()!;
    return lastEval.result.hashes[src]?.outputs[k.source.port];
  }

  /** Resolve source output hashes (from the last evaluation, or ask the engine) then dispatch. */
  function withHashes(id: ComponentId, connectors: Connector[], then: (hashes: Record<string, string>) => void) {
    const o = need(), state = o.state;
    const hashes: Record<string, string> = {}, missing: Connector[] = [];
    for (const k of connectors) { const h = hashFor(state, id, k); if (h) hashes[k.id] = h; else missing.push(k); }
    if (!missing.length) { then(hashes); return; }
    track(Promise.all(missing.map(async k => {
      hashes[k.id] = engine.inputHash
        ? await engine.inputHash(state, registry, id, k.id)
        : await engine.outputHash(state, registry, { component: String(k.source.component).split('/').pop()!, port: k.source.port });
    })).then(() => { if (open === o && open.state.components[id]) then(hashes); }).catch(fail));
  }

  function refresh(id: ComponentId, connectorId?: string) {
    const c = need().state.components[id];
    if (!c) throw new Error(`Component ${id} does not exist`);
    const ks = c.component.connectors.filter(k => (connectorId ? k.id === connectorId : k.policy !== 'pinned'));
    if (connectorId && !ks.length) throw new Error(`${id}: connector ${connectorId} does not exist`);
    if (!ks.length) return;
    withHashes(id, ks, accepted => dispatch({ type: 'core.refresh', target: target(id), payload: { accepted } }));
  }

  function pin(id: ComponentId, connectorId: string, label?: string, group?: string) {
    const o = need(), k = o.state.components[id]?.component.connectors.find(x => x.id === connectorId);
    if (!k) throw new Error(`${id}: connector ${connectorId} does not exist`);
    withHashes(id, [k], h => dispatch({ type: 'core.pin', target: target(id), payload: { connectorId, outputHash: h[connectorId], commit: o.baseCommit, ...(label ? { label } : {}) } }, group ? { group } : undefined));
  }

  // ---------- save / history / bundles ----------

  /** Write the engine cache into Component.state where it changed (excluded from definitionHash; enables cold quickStatus). */
  function withEngineState(state: ProjectState, at: string): ProjectState {
    if (!lastEval || lastEval.state !== state) return state;
    const result = lastEval.result, components = { ...state.components };
    const same = (a: Component['state'], b: Component['state']) => !!a && !!b && a.definitionHash === b.definitionHash
      && JSON.stringify(Object.keys(a.outputs).sort().map(p => [p, a.outputs[p].hash, a.outputs[p].computedWith]))
      === JSON.stringify(Object.keys(b.outputs).sort().map(p => [p, b.outputs[p].hash, b.outputs[p].computedWith]));
    for (const id of Object.keys(components)) {
      const c = components[id];
      let next: Component['state'] | undefined;
      if (engine.stateFor) next = engine.stateFor(result, id, at);
      else if (result.hashes[id]) {
        // older engine: no input hash exposed – definitionHash stands in for computedWith
        const h = result.hashes[id];
        next = { definitionHash: h.definitionHash, outputs: Object.fromEntries(Object.entries(h.outputs).map(([p, hash]) => [p, { hash, computedWith: h.definitionHash, at }])) };
      }
      if (!next || same(c.component.state, next)) continue;   // unchanged hashes keep their old timestamps (no diff churn)
      components[id] = { ...c, component: { ...c.component, state: next } };
    }
    return { ...state, components };
  }

  /** Engine result at the last saved version (measure deltas for the impact trailer). */
  let baseEval: EvalResult | null = null;
  let savesInFlight = 0;   // a pin that arrives during a save is its own step (a merge would hide it from the draft)

  async function measureDeltas(state: ProjectState, beforeOutputs?: EngineResult['outputs']): Promise<ImpactSummary['measures']> {
    const out: ImpactSummary['measures'] = [];
    const after = lastEval?.state === state ? lastEval.result.outputs : undefined;
    if (!after) return out;
    for (const { component: c } of Object.values(state.components)) {
      const plugin = registry.get(c.type.id);
      for (const m of plugin?.measures ?? []) {
        const ev = (outs: Record<string, Record<string, unknown>> | undefined) => {
          const v = outs?.[c.id]?.[m.port];
          if (v === undefined) return null;
          try { const n = m.evaluate(v); return Number.isFinite(n) ? n : null; } catch { return null; }
        };
        out.push({ component: c.id, measure: m.id, label: m.label[locale] || m.label.en, unit: m.unit, before: ev(beforeOutputs ?? baseEval?.outputs), after: ev(after) });
      }
    }
    return out;
  }

  /** Save = one version in the project store. Keeps undo/redo (autosave must not cut the undo history). */
  function save(message?: string, opts: SaveOptions = {}): Promise<{ version: string }> {
    savesInFlight++;
    const run = saving.then(() => doSave(message, opts)).finally(() => { savesInFlight--; });
    saving = run.catch(() => undefined);
    return run;
  }

  async function doSave(message: string | undefined, opts: SaveOptions): Promise<{ version: string }> {
    const o = need();
    await Promise.all([...pending]);
    const at = clock();
    let head = await store.head(branch);
    if (head !== o.baseCommit) {
      // another workspace (or an import) moved the branch: fine as long as this workspace's files are untouched
      const now = await readWorkspaceFiles(head, o.ws);
      if (!sameFiles(now, o.baseFiles)) {
        // #925: nothing of this tab to write ("Don't save" put it back to its saved version) – not a failed save: the
        // tab follows the newer version; changes waiting to be reconciled stay as they are
        if (!opts.name && !diff(o.base, o.state).length) {
          const base = upgradeState(deserializeState(o.ws, now));
          Object.assign(o, { baseCommit: head, baseFiles: now, base, state: base, mid: base, undo: [], redo: [], savedAt: 0 });
          changed();
          return { version: head };
        }
        throw new Error(`Workspace ${o.ws} was changed elsewhere since it was opened – reopen it to rebase the draft`);
      }
      o.baseCommit = head;
    }
    const snapState = o.state, snapUndo = o.undo.length;
    const savedIds = o.undo.map(a => a.changeset.id);   // the changesets this commit contains, in order
    const state = withEngineState(snapState, at);
    const after = serializeState(state);
    const files: Record<string, string | Uint8Array | null> = diffFiles(o.baseFiles, after);
    const used = new Set(referencedBlobs(state));
    const staged = blobs.pending().filter(p => used.has(p));
    if (staged.length) {
      const manifestText = (await store.read(head, [BLOB_MANIFEST]))[BLOB_MANIFEST];
      const manifest: BlobManifest = manifestText ? BlobManifestSchema.parse(parseYaml(manifestText)) : { schema: 'myhouse.blobs/1', blobs: [], sources: {} };
      for (const p of staged) {
        const b = await blobs.get(p);
        if (!b) continue;
        const bytes = new Uint8Array(await b.arrayBuffer()), sha = await sha256Hex(bytes);
        files[p] = bytes;
        if (!manifest.blobs.some(x => x.path === p)) manifest.blobs.push({ sha256: sha, path: p, size: bytes.length, ...(b.type ? { mime: b.type } : {}), ...((b as File).name ? { name: (b as File).name } : {}) });
      }
      manifest.blobs.sort((a, b) => a.path.localeCompare(b.path));
      files[BLOB_MANIFEST] = toCanonicalYaml(manifest, { header: 'my-house blob manifest (myhouse.blobs/1) – canonical file written by the app.' });
    }
    const changedDefinition = Object.keys(files).some(p => p.startsWith(workspaceDir(o.ws)));
    if (opts.name) {
      // E07-F03-S04: a named version is a labelled marker; the names file guarantees the commit even without edits
      const vf = versionsFile(o.ws);
      const prev = (await store.read(head, [vf]))[vf];
      const doc = prev ? (parseYaml(prev) as { schema: string; workspace: string; versions: { name: string; at: string; by: string }[] }) : { schema: 'myhouse.versions/1', workspace: o.ws, versions: [] };
      doc.versions.push({ name: opts.name, at, by: user });
      files[vf] = toCanonicalYaml(doc, { header: 'my-house named versions (myhouse.versions/1) – canonical file written by the app.' });
    }
    if (!Object.keys(files).length) {
      // nothing to write (e.g. undo + redo back to the saved content): the draft is clean again
      if (o.state === snapState) { o.base = snapState; o.mid = snapState; o.savedAt = o.undo.length; persistDraft(); emit(); }
      return { version: o.baseCommit };
    }
    const labels = o.undo.slice(o.savedAt, snapUndo).map(a => a.changeset.label);
    const authors = [...new Set(o.undo.slice(o.savedAt, snapUndo).map(a => a.changeset.author))];
    let impact: ImpactSummary | undefined;
    if (changedDefinition) {
      try { impact = summarizeImpact(await engine.impact(o.base, state, registry), state, await measureDeltas(snapState)); } catch { impact = undefined; }
    }
    const title = opts.name ? `★ ${opts.name}` : message ?? (labels.length ? `${labels[0]}${labels.length > 1 ? ` (+${labels.length - 1})` : ''}` : opts.restoredFrom ? `Przywrócono z ${opts.restoredFrom}` : 'Zapis');
    // components whose DEFINITION changed (engine cache churn in Component.state is not a change of the component)
    const defOf = (lc: LoadedComponent | undefined) => (lc ? JSON.stringify({ ...lc.component, state: undefined, lifecycle: { ...lc.component.lifecycle, modified: undefined }, parts: lc.parts }) : '');
    const touched = [...new Set([...Object.keys(o.base.components), ...Object.keys(snapState.components)])].filter(id => defOf(o.base.components[id]) !== defOf(snapState.components[id])).sort();
    const body = formatCommitMessage({ title, body: labels, author: authors.length === 1 ? authors[0] : user, ...(authors.some(a => a.startsWith('agent:')) ? { onBehalf: `Asystent (dla ${user})` } : {}),
      ...(opts.name ? { versionName: opts.name } : {}), ...(opts.auto ? { auto: true } : {}), ...(opts.restoredFrom ? { restoredFrom: opts.restoredFrom } : {}), components: touched.length ? touched : undefined, workspace: o.ws, ...(impact ? { impact } : {}) });
    head = await store.commit(branch, o.baseCommit, files, body);
    if (open !== o) return { version: head };
    // #910: the changes waiting to be reconciled were not in this commit – they stay (Keep mine / Take theirs)
    o.baseCommit = head; o.baseFiles = after; o.base = state;
    if (o.state === snapState) { o.state = state; o.mid = state; o.savedAt = o.undo.length; }
    else {
      // edits / undos made while saving (per-part undo can remove a saved entry from the middle): the saved prefix is
      // the longest prefix of the undo list that still matches the committed changesets in order
      let k = 0;
      while (k < savedIds.length && k < o.undo.length && o.undo[k].changeset.id === savedIds[k]) k++;
      o.savedAt = k;
      if (k === savedIds.length) o.mid = state;                                     // all committed entries still applied
      else {
        // an entry of the commit was undone: the unsaved changesets start from the current state minus their effect
        let mid = o.state;
        for (let i = o.undo.length - 1; i >= k; i--) mid = undoApplied(mid, o.undo[i]);
        o.mid = mid;
      }
    }
    if (lastEval && lastEval.state === snapState) lastEval = { ...lastEval, state };
    if (lastEval) baseEval = lastEval.result;
    persistDraft();
    await blobs.clear(staged);
    emit({ error: null, lastSaved: { version: head, at, ...(opts.name ? { name: opts.name } : {}) } } as Partial<RuntimeSnapshot>);
    void listWorkspaces().catch(() => undefined);
    return { version: head };
  }

  async function exportBundle(opts: { workspace?: WorkspaceId } = {}): Promise<Blob> {
    const all = await exportStoreBundle(store, await store.head(branch), clock());
    const tr = await import('./transfer');   // lazy: off the boot chunk
    // #857: a workspace's export holds that workspace only (no other workspace, no other workspace's files)
    const b = opts.workspace ? tr.workspaceBundle(all, [opts.workspace]) : all;
    // LIB-SRC-007: files whose licence forbids sharing stay behind, as in a catalog export
    const { bundle } = await tr.shareableBundle(b, registry);
    return new Blob([stringifyBundle(bundle)], { type: 'application/json' });
  }

  async function importBundle(file: File, opts: { workspaces?: string[] } = {}): Promise<{ workspaces: string[] }> {
    const all = parseBundle(await file.text());
    // #857: a file with several workspaces imports only the ones the user picked
    const bundle = opts.workspaces ? (await import('./transfer')).workspaceBundle(all, opts.workspaces) : all;
    const r = await importStoreBundle(store, branch, bundle, { message: `Import ${file.name || 'bundle'}` });
    await listWorkspaces();
    if (open && r.workspaces.includes(open.ws)) await openWorkspace(open.ws);
    return { workspaces: r.workspaces };
  }

  // ---------- search ----------

  function find(query: string): { kind: 'component' | 'element'; id: string; label: string; urn?: Urn }[] {
    const o = open, q = query.trim().toLowerCase();
    if (!o || !q) return [];
    const out: { kind: 'component' | 'element'; id: string; label: string; urn?: Urn }[] = [];
    for (const { component: c, parts } of Object.values(o.state.components)) {
      if (c.lifecycle.deleted) continue;
      if (c.id.includes(q) || c.name.toLowerCase().includes(q)) out.push({ kind: 'component', id: c.id, label: c.name });
      const walk = (v: unknown) => {
        if (out.length >= 50) return;
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (!v || typeof v !== 'object') return;
        const r = v as Record<string, unknown>;
        if (typeof r.id === 'string') {
          const label = [r.id, r.name ?? r.label].filter(Boolean).join(' · ');
          if (label.toLowerCase().includes(q)) out.push({ kind: 'element', id: r.id, label: `${label} (${c.name})`, urn: `${o.ws}/${c.id}#${r.id}` });
        }
        Object.values(r).forEach(x => { if (x && typeof x === 'object') walk(x); });
      };
      walk(parts);
    }
    return out.slice(0, 50);
  }

  // ---------- history, past versions (E08-F02) ----------

  async function historyOf(opts: { component?: ComponentId; limit?: number } = {}): Promise<HistoryEntry[]> {
    const o = need();
    const log = await store.log(branch, opts.limit ? opts.limit * 4 : 200);
    const changesOf = (store as { changes?(c: string): Promise<string[]> }).changes?.bind(store);
    const out: HistoryEntry[] = [];
    for (const v of log) {
      const meta = parseCommitMessage(v.message);
      let comps = meta.components ?? [];
      let inWs = true;
      // #864: one store holds every workspace, and component ids are not unique across workspaces – a save belongs
      // here when it names this workspace, else when it wrote this workspace's files
      if (meta.workspace) inWs = meta.workspace === o.ws;
      else if (meta.components && !changesOf) inWs = true;
      else if (meta.components) inWs = (await changesOf!(v.id)).some(p => p.startsWith(workspaceDir(o.ws)) || p === versionsFile(o.ws));
      else if (changesOf) {
        const paths = await changesOf(v.id);
        inWs = paths.some(p => p.startsWith(workspaceDir(o.ws)) || p === versionsFile(o.ws));
        comps = [...new Set(paths.map(p => p.match(/^workspaces\/[^/]+\/(?:components|\.recycle)\/([^/]+)\//)?.[1]).filter((x): x is string => !!x))].sort();
      }
      if (!inWs) continue;
      if (opts.component && !comps.includes(opts.component)) continue;
      out.push({ id: v.id, at: v.at, message: v.message, meta, components: comps });
      if (opts.limit && out.length >= opts.limit) break;
    }
    return out;
  }

  async function componentAt(version: string, id: ComponentId): Promise<LoadedComponent | undefined> {
    const o = need();
    if (version === 'empty') return undefined;
    try { return deserializeState(o.ws, await readWorkspaceFiles(version, o.ws)).components[id]; } catch { return undefined; }
  }

  async function versionDiff(version: string, component: ComponentId, against?: string): Promise<ElementChange[]> {
    let base = against;
    if (!base) {
      const log = await store.log(branch, 500);
      const i = log.findIndex(v => v.id === version);
      base = i >= 0 ? log[i + 1]?.id ?? 'empty' : 'empty';
    }
    const [a, b] = await Promise.all([componentAt(base, component), componentAt(version, component)]);
    return elementDiff(a?.parts, b?.parts);
  }

  async function loadAt(version: string): Promise<PastView> {
    const o = need();
    const state = upgradeState(deserializeState(o.ws, await readWorkspaceFiles(version, o.ws)));
    const result = await engine.evaluate(state, registry);
    const entry = (await store.log(branch, 500)).find(v => v.id === version);
    return { version, state, result, ...(entry ? { at: entry.at, message: entry.message } : {}) };
  }

  async function restoreFrom(version: string, id: ComponentId): Promise<void> {
    const past = await componentAt(version, id);
    if (!past) throw new Error(`${id} did not exist in version ${version}`);
    const o = need();
    if (!o.state.components[id]) throw new Error(`${id} no longer exists – restore it from the recycle bin first`);
    dispatch({ type: 'core.replaceDefinition', target: target(id), payload: {
      parts: past.parts, partSchemas: Object.fromEntries(past.component.parts.map(r => [r.path, r.schema])), settings: past.component.settings, restoredFrom: version,
    } as unknown as Json });
  }

  function resolveConflict(changesetId: string, choice: 'mine' | 'theirs') {
    const o = need();
    const i = o.conflicted.findIndex(c => c.changeset.id === changesetId);
    if (i < 0) return;
    const { changeset } = o.conflicted[i];
    if (choice === 'mine' && changeset.commands.length) {
      const r = applyChangeset(o.state, changeset, bus);    // throws (and keeps the conflict) when it no longer applies
      o.state = r.state; o.undo = [...o.undo, r.applied]; o.redo = clearRedoFor(o.redo, r.applied);
    }
    o.conflicted = o.conflicted.filter((_, j) => j !== i);
    if (!o.conflicted.length) emit({ error: null });
    changed();
  }

  function resolveConflicts(choices: Record<string, 'mine' | 'theirs'>): { id: string; error: string }[] {
    const o = need();
    const sorted = [...o.conflicted].sort((a, b) => String(a.changeset.at).localeCompare(String(b.changeset.at)));
    const failures: { id: string; error: string }[] = [], left: Open['conflicted'] = [];
    for (const c of sorted) {
      const choice = choices[c.changeset.id];
      if (!choice) { left.push(c); continue; }
      if (choice === 'theirs' || !c.changeset.commands.length) continue;
      try {
        const r = applyChangeset(o.state, c.changeset, bus);
        o.state = r.state; o.undo = [...o.undo, r.applied]; o.redo = clearRedoFor(o.redo, r.applied);
      } catch (e) {
        const error = (e as Error)?.message ?? String(e);
        failures.push({ id: c.changeset.id, error }); left.push({ ...c, error });
      }
    }
    o.conflicted = o.conflicted.map(c => left.find(x => x.changeset.id === c.changeset.id)).filter((c): c is Open['conflicted'][number] => !!c);
    if (!o.conflicted.length) emit({ error: null });
    changed();
    return failures;
  }

  // ---------- refresh all (E06-F02-S08, E02-F02-S05) ----------

  function staleConnectors(): StaleConnector[] {
    const o = open;
    if (!o) return [];
    const out: StaleConnector[] = [];
    const ih = lastEval?.state === o.state ? lastEval.result.inputHashes : undefined;
    for (const { component: c } of Object.values(o.state.components)) {
      if (c.lifecycle.deleted) continue;
      for (const k of c.connectors) {
        if (k.policy !== 'review') continue;
        const cur = ih?.[c.id]?.[k.id];
        const stale = cur ? k.accepted?.outputHash !== cur : snap.statuses[c.id]?.freshness === 'stale';
        if (stale) out.push({ component: c.id, connectorId: k.id, source: String(k.source.component), port: k.source.port });
      }
    }
    return out;
  }

  /** Components in dependency order (sources first). */
  function topoOrder(state: ProjectState): ComponentId[] {
    const ids = Object.keys(state.components).sort(), seen = new Set<string>(), out: string[] = [];
    const visit = (id: string, path: Set<string>) => {
      if (seen.has(id) || path.has(id)) return;
      path.add(id);
      for (const k of state.components[id]?.component.connectors ?? []) { const s = String(k.source.component).split('/').pop()!; if (state.components[s]) visit(s, path); }
      path.delete(id); seen.add(id); out.push(id);
    };
    ids.forEach(id => visit(id, new Set()));
    return out;
  }

  async function planRefreshAll(): Promise<RefreshPlan> {
    const o = need();
    const stale = staleConnectors();
    const byComp = new Map<string, StaleConnector[]>();
    for (const s of stale) byComp.set(s.component, [...(byComp.get(s.component) ?? []), s]);
    let work = o.state;
    const commands: CommandInput[] = [], failures: RefreshPlan['failures'] = [];
    for (const id of topoOrder(work)) {
      const ks = byComp.get(id);
      if (!ks) continue;
      const accepted: Record<string, string> = {};
      for (const k of ks) {
        try {
          // hashes are taken from the working state: upstream refreshes earlier in topo order are already applied
          const h = engine.inputHash
            ? await engine.inputHash(work, registry, id, k.connectorId)
            : await engine.outputHash(work, registry, { component: k.source.split('/').pop()!, port: k.port });
          if (!h) throw new Error('no input');
          accepted[k.connectorId] = h;
        } catch (e) { failures.push({ component: id, connectorId: k.connectorId, reason: (e as Error).message }); }
      }
      if (!Object.keys(accepted).length) continue;
      const cmd: CommandInput = { type: 'core.refresh', target: target(id), payload: { accepted } };
      try { work = busApply(work, env.envelope(cmd), bus); commands.push(cmd); }
      catch (e) { failures.push({ component: id, connectorId: Object.keys(accepted).join(','), reason: (e as Error).message }); }
    }
    const impact = commands.length ? await engine.impact(o.state, work, registry) : { items: [], problemsAdded: [], problemsRemoved: [] };
    return { commands, failures, impact };
  }

  function applyRefreshAll(plan: RefreshPlan, label?: string): string | undefined {
    if (!plan.commands.length) return undefined;
    return transact(label ?? (locale === 'pl' ? `Aktualizuj wszystko (${plan.commands.length})` : `Update all (${plan.commands.length})`), plan.commands);
  }

  const ready = track(listWorkspaces().then(() => emit({ loading: false }), fail)) as Promise<void>;

  const runtime: Runtime = {
    ready,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    getSnapshot: () => snap,
    listWorkspaces, openWorkspace, createWorkspace, deleteWorkspace,
    updateWorkspace(id, patch) {
      if (need().ws !== id) throw new Error(`Workspace ${id} is not open`);
      dispatch({ type: 'core.updateWorkspace', target: wsTarget(), payload: { patch: patch as unknown as Json } });
    },
    dispatch, transact, createComponent, withMode,
    amendChangesets(fn) { amenders.add(fn); return () => { amenders.delete(fn); }; },
    renameComponent: (id, name, description) => { dispatch({ type: 'core.renameComponent', target: target(id), payload: { name, ...(description !== undefined ? { description } : {}) } }); },
    moveComponent: (id, folder) => { dispatch({ type: 'core.moveComponent', target: target(id), payload: { folder: folder ?? null } }); },
    deleteComponent: id => { dispatch({ type: 'core.deleteComponent', target: target(id), payload: {} }); },
    restoreComponent: id => { dispatch({ type: 'core.restoreComponent', target: target(id), payload: {} }); },
    purgeComponent: id => { dispatch({ type: 'core.purgeComponent', target: target(id), payload: {} }); },
    duplicateComponent(id, withInputs) {
      const o = need(), src = o.state.components[id];
      if (!src) throw new Error(`Component ${id} does not exist`);
      const newId = uniqueId(`${id}-copy`, x => !!o.state.components[x]);
      dispatch({ type: 'core.duplicateComponent', target: target(id), payload: { newId, withInputs } });
      return newId;
    },
    canConnect,
    connect(req) {
      const o = need(), k = connectorFor(o.state, req);
      const check = checkConnect(o.state, req.target.component, k, bus);
      if (!check.ok) throw Object.assign(new Error(check.reason ?? 'Cannot connect'), check.reasonPl ? { messagePl: check.reasonPl } : {});   // shell: errorText()
      dispatch({ type: 'core.connect', target: target(req.target.component), payload: { connector: k as unknown as Json } });
      if (wantsPin(o.state, req)) { try { pin(req.target.component, k.id); } catch { /* stays 'review' – the user can pin from the connection */ } }
      return k.id;
    },
    async connectPinned(req, label) {
      const o = need(), k = connectorFor(o.state, req);
      const check = checkConnect(o.state, req.target.component, k, bus);
      if (!check.ok) throw Object.assign(new Error(check.reason ?? 'Cannot connect'), check.reasonPl ? { messagePl: check.reasonPl } : {});
      const connectCmd: CommandInput = { type: 'core.connect', target: target(req.target.component), payload: { connector: k as unknown as Json } };
      if (!wantsPin(o.state, req)) { dispatch(connectCmd); return k.id; }
      // the pin hash of the connector as it will be: evaluate the state with the connection in shadow (never persisted)
      let hash: string | undefined;
      try {
        const shadowState = applyCommand(o.state, env.envelope(connectCmd), bus);
        hash = engine.inputHash
          ? await engine.inputHash(shadowState, registry, req.target.component, k.id)
          : await engine.outputHash(shadowState, registry, { component: String(req.source.component).split('/').pop()!, port: req.source.port });
      } catch { hash = undefined; }
      if (open !== o) throw new Error('The project was closed before the connection was made');
      // the state moved on meanwhile (connector id taken): fall back to the two-step connect
      if (o.state.components[req.target.component]?.component.connectors.some(x => x.id === k.id)) return this.connect(req);
      const cmds: CommandInput[] = [connectCmd, ...(hash ? [{ type: 'core.pin', target: target(req.target.component), payload: { connectorId: k.id, outputHash: hash, commit: o.baseCommit } as unknown as Json }] : [])];
      transact(label ?? describeCommand(env.envelope(connectCmd), bus, o.state, locale), cmds);
      return k.id;
    },
    updateConnector: (t, connectorId, patch) => { dispatch({ type: 'core.updateConnector', target: target(t), payload: { connectorId, patch: patch as unknown as Json } }); },
    disconnect: (t, connectorId) => { dispatch({ type: 'core.disconnect', target: target(t), payload: { connectorId } }); },
    refresh, pin,
    undo() { need(); const r = undoStep({}); if (!r.ok && r.code === 'invalid') emit({ error: r.reason ?? null }); },
    redo() { need(); const r = redoStep({}); if (!r.ok && r.code === 'invalid') emit({ error: r.reason ?? null }); },
    canUndo: (t = {}) => (open ? checkUndo(open.undo, t) : { ok: false, code: 'empty' }),
    canRedo: (t = {}) => (open ? checkRedo(open.redo, t) : { ok: false, code: 'empty' }),
    undoStep, redoStep, withOrigin,
    ownsChangeset: (id, part) => { const a = findApplied(id); return !!a && owns(a, part); },
    changesetParts: id => { const a = findApplied(id); return a ? [...partsOf(a)] : []; },
    discardDraft() {
      const o = need();
      o.state = o.base; o.mid = o.base; o.undo = []; o.redo = []; o.savedAt = 0; o.conflicted = [];
      changed();
    },
    async impact(cmds): Promise<ImpactReport> {
      const o = need();
      const cs = env.changeset('impact', cmds);
      const after = applyChangeset(o.state, cs, bus).state;
      return engine.impact(o.state, after, registry);
    },
    async stageFile(_component, file) {
      const bytes = new Uint8Array(await file.arrayBuffer()), sha = await sha256Hex(bytes);
      const path = blobPath(sha);
      await blobs.put(file, path);
      return { path, sha256: sha, size: bytes.length };
    },
    blobUrl: path => blobs.url(path),
    save,
    // #864: the open workspace's saves only (the store holds every workspace); with none open, the whole log
    history: async limit => (open ? (await historyOf({ ...(limit ? { limit } : {}) })).map(({ id, message, at }) => ({ id, message, at })) : store.log(branch, limit)),
    exportBundle, importBundle,
    component: (id): LoadedComponent | undefined => open?.state.components[id],
    find,
    conflicts: () => open?.conflicted ?? [],
    nameVersion: name => save(undefined, { name }),
    openSaved: id => openWorkspace(id, { skipDraft: true }),
    beginInteraction(component) { if (interaction?.frame != null) caf(interaction.frame); interaction = { component, frame: null }; },
    endInteraction() {
      if (!interaction) return;
      if (interaction.frame !== null) caf(interaction.frame);
      interaction = null;
      evaluate();                                   // pointer-up: full propagation
    },
    async shadow(component) {
      // The engine already computes review targets IN SHADOW with the current input (ENGINE_NOTES); what the user
      // needs is the consequence of accepting: outputs with the ACCEPTED input (fork with the connector pinned to the
      // accepted hash – the engine serves that payload from its cache) → outputs with the current input.
      const o = need();
      const c = o.state.components[component];
      const stale = new Set(staleConnectors().filter(k => k.component === component).map(k => k.connectorId));
      if (!c || !stale.size) return { component, items: [], problemsAdded: [], text: '' };
      const at = clock();
      const fork: ProjectState = { ...o.state, components: { ...o.state.components, [component]: { ...c, component: { ...c.component,
        connectors: c.component.connectors.map(k => (stale.has(k.id) && k.accepted ? { ...k, policy: 'pinned' as const, pin: { outputHash: k.accepted.outputHash, at } } : k)) } } } };
      const rep = await engine.impact(fork, o.state, registry);
      const items = rep.items.filter(i => i.change !== 'unchanged');
      const own = items.filter(i => i.component === component).map(i => i.summary).filter(Boolean);
      const others = new Set(items.filter(i => i.component !== component).map(i => i.component)).size;
      const L = locale === 'pl';
      const text = [own.join('; '), others ? (L ? `+${others} dalej` : `+${others} downstream`) : '', rep.problemsAdded.length ? (L ? `nowe problemy: ${rep.problemsAdded.length}` : `new problems: ${rep.problemsAdded.length}`) : '']
        .filter(Boolean).join(' · ');
      return { component, items, problemsAdded: rep.problemsAdded, text };
    },
    async lastImpact() {
      const o = open;
      const a = o?.undo.at(-1);
      if (!o || !a) return null;
      const before = undoApplied(o.state, a);
      const report = await engine.impact(before, o.state, registry);
      const touched = new Set(a.changeset.commands.map(c => c.target.split('/')[1]).filter(Boolean));
      const affected = new Set(report.items.filter(i => i.change !== 'unchanged').map(i => i.component));
      const pinnedDependents = [...new Set(report.items.filter(i => i.change === 'pinned-behind').map(i => i.component))];
      const lockedChanged = [...affected].filter(id => !touched.has(id) && !!o.state.components[id]?.component.lifecycle.locked);
      const hasMeasures = Object.values(o.state.components).some(c => registry.get(c.component.type.id)?.measures?.length);
      const beforeEval = hasMeasures ? await engine.evaluate(before, registry).catch(() => undefined) : undefined;
      const measures = hasMeasures ? await measureDeltas(o.state, beforeEval?.outputs ?? {}).catch(() => []) : [];
      // cost delta: measures in PLN / zł, before → after this changeset – of items it did not edit itself (typing a
      // price into the cost estimate is the change you meant, not a consequence)
      const costDelta = measures.filter(m => /PLN|zł/i.test(m.unit) && !touched.has(m.component)).reduce((s, m) => s + ((m.after ?? 0) - (m.before ?? 0)), 0);
      const orphaned = [...new Set(report.problemsAdded.filter(p => p.id.includes(':filter-empty:') && !touched.has(p.component)).map(p => p.component))];
      return { changeset: a.changeset, report, summary: summarizeImpact(report, o.state, measures), pinnedDependents, lockedChanged, costDelta, orphaned };
    },
    // ZIP of one workspace: export/import bodies are a lazy chunk (transfer.ts), off the boot chunk
    exportWorkspaceZip: async () => (await import('./transfer')).workspaceZip(need().state, { store, branch, blobs, registry }),
    importWorkspaceZip: async file => { const ws = await (await import('./transfer')).importZip(file, { store, branch, user }); await listWorkspaces(); return ws; },
    engineJobs: () => jobs.map(j => ({ ...j })),
    externalConsumers, externalUpdates, readWorkspace,
    externalComponents: () => [...extWs.entries()].flatMap(([w, e]) => ('error' in e || !e.readable ? [] : Object.values(e.state.components).filter(c => !c.component.lifecycle.deleted).map(c => ({
      ref: `${w}/${c.component.id}`, workspace: w, workspaceName: e.state.workspace.name, id: c.component.id, name: c.component.name, typeId: c.component.type.id, commit: e.commit, label: e.label,
      hashes: e.hashes[c.component.id]?.outputs ?? {} })))),
    reloadExternal: async (w: WorkspaceId) => { await loadExternal(w, true); evaluate(); },
    async verifyDependsOn() {
      const o = need();
      const res = lastEval?.state === o.state ? lastEval.result : await engine.evaluate(o.state, registry);
      return verifyDeps(o.state, registry, res);
    },
    historyOf, versionDiff, loadAt, restoreFrom, resolveConflict, resolveConflicts, staleConnectors, planRefreshAll, applyRefreshAll,
    draftSkipped: () => readOnlySaved,
    dispatchTo(from, component, type, payload, opts) {
      const o = need();
      const r = checkRoute(o.state, from, component);
      if (!r.ok) throw new Error(r.reason);
      return dispatch({ type, target: `${o.ws}/${r.target}`, payload, ...(opts?.label ? { label: opts.label } : {}), ...(opts?.claim ? { claim: opts.claim } : {}) }, opts?.group ? { group: opts.group } : undefined);
    },
    async idle() { while (pending.size) await Promise.all([...pending].map(p => p.catch(() => undefined))); },
    dispose() { disposed = true; listeners.clear(); unsubBlobs?.(); },
  };
  return runtime;
}

export type { Author, CommandEnvelope, SLUG };
