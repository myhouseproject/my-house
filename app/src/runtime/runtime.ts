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
  applyChangeset, applyCommand, createEnvelopes, describeCommand, redoApplied, undoApplied, type Applied, type BusContext, type CommandInput,
} from '../commands/bus';
import { checkConnect } from '../commands/core';
import { checkRoute } from '../commands/route';
import { diff } from '../commands/patch';
import { MemoryDraftStore, replayDraft, type Draft, type DraftStore } from '../commands/drafts';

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
type EvalResult = EngineResult & { inputHashes?: Record<ComponentId, Record<string, string>> };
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

export interface Runtime extends ProjectRuntime {
  /** Resolves when the workspace list has been loaded. */
  readonly ready: Promise<void>;
  /** Changesets of the draft that no longer apply after a rebase (shown in a rebase panel). */
  conflicts(): { changeset: Changeset; error: string }[];
  /** Routed edit (EditorProps.dispatchTo, E07-F01-S03): the editor of `from` writes to `component`, which must be
   *  `from` itself or one of its upstream sources. Same bus, same undo stack. Throws a clear error otherwise. */
  dispatchTo(from: ComponentId, component: string, type: string, payload: Json, opts?: { label?: string; claim?: CommandEnvelope['claim']; group?: string }): string;
  /** Wait until pending engine evaluations and draft writes settle (tests, before export). */
  idle(): Promise<void>;
  dispose(): void;
}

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
      return r.ok ? { ok: true } : { ok: false, reason: `Connecting would create a cycle: ${(r.path ?? []).join(' → ')}`, cyclePath: r.path };
    },
  };

  let snap: RuntimeSnapshot = EMPTY_SNAPSHOT;
  let open: Open | null = null;
  let lastEval: { result: EvalResult; state: ProjectState } | null = null;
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
      dirty: !!o && o.undo.length > 0,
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

  function evaluate() {
    const o = open;
    if (!o) return;
    const seq = ++evalSeq, state = o.state;
    track(engine.evaluate(state, registry).then(result => {
      if (disposed || seq !== evalSeq || open?.state !== state) return;
      lastEval = { result, state };
      emit({ statuses: result.statuses, outputs: result.outputs, problems: result.problems, error: snap.error });
    }).catch(e => { if (!isAbort(e) && seq === evalSeq) fail(e); }));
  }

  function persistDraft() {
    const o = open;
    if (!o) return;
    const d: Draft = { workspace: o.ws, branch, baseVersion: o.baseCommit, changesets: o.undo.map(a => a.changeset), ...(o.conflicted.length ? { conflicted: o.conflicted } : {}), updatedAt: clock() };
    track((o.undo.length || o.conflicted.length ? drafts.save(d) : drafts.clear(o.ws, branch)).catch(fail));
  }

  function changed() { persistDraft(); emit({ error: null }); evaluate(); }

  function commitApplied(a: Applied, state: ProjectState) {
    const o = need();
    o.state = state; o.undo = [...o.undo, a]; o.redo = [];
    changed();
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

  async function readWorkspaceFiles(commit: CommitId, ws: WorkspaceId) {
    const paths = (await store.list(commit, workspaceDir(ws))).filter(p => p.endsWith('.yaml'));
    return store.read(commit, paths);
  }

  async function openWorkspace(id: WorkspaceId): Promise<void> {
    emit({ loading: true, error: null });
    try {
      const head = await store.head(branch);
      const files = await readWorkspaceFiles(head, id);
      const base = deserializeState(id, files);
      let state = base, undo: Applied[] = [], conflicted: Open['conflicted'] = [], error: string | null = null;
      const draft = await drafts.load(id, branch);
      if (draft) {
        const r = replayDraft(base, head, draft, bus);
        state = r.state; undo = r.applied; conflicted = r.conflicted;
        if (r.conflicted.length) error = `${r.conflicted.length} unsaved change(s) no longer apply to the saved version: ${r.conflicted.map(c => c.changeset.label).join(', ')}`;
      }
      evalSeq++; lastEval = null;
      open = { ws: id, baseCommit: head, baseFiles: files, base, state, undo, redo: [], conflicted };
      if (draft && (draft.baseVersion !== head || conflicted.length !== (draft.conflicted?.length ?? 0))) persistDraft();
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

  function dispatch(cmd: CommandInput, opts?: { group?: string }): string {
    const o = need();
    const e = env.envelope(cmd);
    const last = o.undo.at(-1);
    if (opts?.group && last?.group === opts.group) {
      // merge into the previous changeset (continuous drags = one undo step)
      const before = undoApplied(o.state, last);
      const after = applyCommand(o.state, e, bus);
      const changeset = { ...last.changeset, commands: [...last.changeset.commands, e] };
      o.state = after;
      o.undo = [...o.undo.slice(0, -1), { changeset, forward: diff(before, after), inverse: diff(after, before), group: opts.group }];
      o.redo = [];
      changed();
      return changeset.id;
    }
    const changeset: Changeset = { id: e.id, label: describeCommand(e, bus, o.state, locale), author: e.author, at: e.at, commands: [e] };
    const r = applyChangeset(o.state, changeset, bus);
    if (opts?.group) r.applied.group = opts.group;
    commitApplied(r.applied, r.state);
    return changeset.id;
  }

  function transact(label: string, cmds: CommandInput[]): string {
    const o = need();
    const cs = env.changeset(label, cmds);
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
    return { id, target: { port: req.target.port }, source: { component: req.source.component, port: req.source.port }, policy: req.policy ?? inPort?.defaultPolicy ?? 'review', ...(req.filter ? { filter: req.filter } : {}) };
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

  function pin(id: ComponentId, connectorId: string, label?: string) {
    const o = need(), k = o.state.components[id]?.component.connectors.find(x => x.id === connectorId);
    if (!k) throw new Error(`${id}: connector ${connectorId} does not exist`);
    withHashes(id, [k], h => dispatch({ type: 'core.pin', target: target(id), payload: { connectorId, outputHash: h[connectorId], commit: o.baseCommit, ...(label ? { label } : {}) } }));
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

  async function save(message?: string): Promise<{ version: string }> {
    const o = need();
    await Promise.all([...pending]);
    const at = clock();
    let head = await store.head(branch);
    if (head !== o.baseCommit) {
      // another workspace (or an import) moved the branch: fine as long as this workspace's files are untouched
      const now = await readWorkspaceFiles(head, o.ws);
      if (JSON.stringify(now) !== JSON.stringify(o.baseFiles)) throw new Error(`Workspace ${o.ws} was changed elsewhere since it was opened – reopen it to rebase the draft`);
      o.baseCommit = head;
    }
    const state = withEngineState(o.state, at);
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
    if (!Object.keys(files).length) return { version: o.baseCommit };
    const labels = o.undo.map(a => a.changeset.label);
    const msg = message ?? (labels.length ? `${labels[0]}${labels.length > 1 ? ` (+${labels.length - 1})` : ''}` : 'Save');
    const body = labels.length > 1 ? `${msg}\n\n${labels.map(l => `- ${l}`).join('\n')}` : msg;
    head = await store.commit(branch, o.baseCommit, files, body);
    if (open !== o) return { version: head };
    o.baseCommit = head; o.baseFiles = after; o.base = state; o.state = state; o.undo = []; o.redo = []; o.conflicted = [];
    if (lastEval) lastEval = { ...lastEval, state };
    await drafts.clear(o.ws, branch);
    await blobs.clear(staged);
    emit({ error: null });
    void listWorkspaces().catch(() => undefined);
    return { version: head };
  }

  async function exportBundle(): Promise<Blob> {
    const b = await exportStoreBundle(store, await store.head(branch), clock());
    return new Blob([stringifyBundle(b)], { type: 'application/json' });
  }

  async function importBundle(file: File): Promise<{ workspaces: string[] }> {
    const bundle = parseBundle(await file.text());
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
    dispatch, transact, createComponent,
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
      if (!check.ok) throw new Error(check.reason ?? 'Cannot connect');
      dispatch({ type: 'core.connect', target: target(req.target.component), payload: { connector: k as unknown as Json } });
      return k.id;
    },
    updateConnector: (t, connectorId, patch) => { dispatch({ type: 'core.updateConnector', target: target(t), payload: { connectorId, patch: patch as unknown as Json } }); },
    disconnect: (t, connectorId) => { dispatch({ type: 'core.disconnect', target: target(t), payload: { connectorId } }); },
    refresh, pin,
    undo() {
      const o = need(), a = o.undo.at(-1);
      if (!a) return;
      o.state = undoApplied(o.state, a); o.undo = o.undo.slice(0, -1); o.redo = [...o.redo, a];
      changed();
    },
    redo() {
      const o = need(), a = o.redo.at(-1);
      if (!a) return;
      o.state = redoApplied(o.state, a); o.redo = o.redo.slice(0, -1); o.undo = [...o.undo, a];
      changed();
    },
    discardDraft() {
      const o = need();
      o.state = o.base; o.undo = []; o.redo = []; o.conflicted = [];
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
    history: async limit => store.log(branch, limit),
    exportBundle, importBundle,
    component: (id): LoadedComponent | undefined => open?.state.components[id],
    find,
    conflicts: () => open?.conflicted ?? [],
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
