// Drafts: unsaved changesets per workspace and branch, persisted on every command (IndexedDB in the browser).
// On load the draft is replayed on the stored version; if the version moved (rebase), every changeset is replayed
// on the new head and the ones that no longer apply are kept aside as conflicted (never silently dropped).
import type { Changeset, Patch, ProjectState, WorkspaceId } from '../core/model';
import type { CommitId } from '../store/types';
import { DEFAULT_DB, idbDelete, idbGet, idbPut, openDb, withDb } from '../store/idb';
import { applyChangeset, type Applied, type BusContext } from './bus';
import { applyPatches } from './patch';

export interface Draft {
  workspace: WorkspaceId;
  branch: string;
  baseVersion: CommitId;
  changesets: Changeset[];
  /** Patches applied to the base BEFORE the changesets: undo past an autosaved version (E07-F03-S04). */
  revert?: Patch[];
  /** Changesets that failed on a rebase, with the reason (shown in a rebase panel). */
  conflicted?: { changeset: Changeset; error: string }[];
  updatedAt: string;
}

export interface DraftStore {
  load(workspace: WorkspaceId, branch: string): Promise<Draft | undefined>;
  save(draft: Draft): Promise<void>;
  clear(workspace: WorkspaceId, branch: string): Promise<void>;
}

const key = (ws: string, branch: string) => `${ws}@${branch}`;

export class MemoryDraftStore implements DraftStore {
  drafts = new Map<string, Draft>();
  async load(ws: string, branch: string) { const d = this.drafts.get(key(ws, branch)); return d ? structuredClone(d) : undefined; }
  async save(d: Draft) { this.drafts.set(key(d.workspace, d.branch), structuredClone(d)); }
  async clear(ws: string, branch: string) { this.drafts.delete(key(ws, branch)); }
}

export class IdbDraftStore implements DraftStore {
  constructor(private opts: { dbName?: string; factory?: IDBFactory } = {}) {}
  private db() { return openDb(this.opts.dbName ?? DEFAULT_DB, this.opts.factory); }
  // a connection the browser closed is reopened once (#911)
  async load(ws: string, branch: string) { return withDb(() => this.db(), db => idbGet<Draft>(db, 'drafts', key(ws, branch))); }
  async save(d: Draft) { await withDb(() => this.db(), db => idbPut(db, 'drafts', key(d.workspace, d.branch), d)); }
  async clear(ws: string, branch: string) { await withDb(() => this.db(), db => idbDelete(db, 'drafts', key(ws, branch))); }
}

export interface ReplayResult {
  state: ProjectState;
  /** State after `revert` (the point the changesets start from). */
  mid: ProjectState;
  applied: Applied[];
  conflicted: { changeset: Changeset; error: string }[];
  rebased: boolean;
}

/** Replay a draft on `base` loaded at `head`. Rebase = replay on a moved head; failures are marked conflicted. */
export function replayDraft(base: ProjectState, head: CommitId, draft: Draft, ctx: BusContext, opts: { touchedChanged?: (cs: Changeset) => string | undefined } = {}): ReplayResult {
  let state = base;
  const applied: Applied[] = [], conflicted = [...(draft.conflicted ?? [])];
  if (draft.revert?.length) {
    try { state = applyPatches(base, draft.revert); }
    catch (e) { conflicted.push({ changeset: { id: 'revert', label: 'Cofnięcie zapisanej wersji', author: 'owner', at: draft.updatedAt, commands: [] }, error: (e as Error).message }); }
  }
  const mid = state;
  const rebased = draft.baseVersion !== head;
  for (const cs of draft.changesets) {
    // E07-F03-S02: on a rebase, commands touching elements that changed upstream are conflicted even if they apply
    const upstream = rebased ? opts.touchedChanged?.(cs) : undefined;
    if (upstream) { conflicted.push({ changeset: cs, error: upstream }); continue; }
    try { const r = applyChangeset(state, cs, ctx); state = r.state; applied.push(r.applied); }
    catch (e) { conflicted.push({ changeset: cs, error: (e as Error).message }); }
  }
  return { state, mid, applied, conflicted, rebased };
}
