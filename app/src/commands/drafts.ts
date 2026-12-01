// Drafts: unsaved changesets per workspace and branch, persisted on every command (IndexedDB in the browser).
// On load the draft is replayed on the stored version; if the version moved (rebase), every changeset is replayed
// on the new head and the ones that no longer apply are kept aside as conflicted (never silently dropped).
import type { Changeset, ProjectState, WorkspaceId } from '../core/model';
import type { CommitId } from '../store/types';
import { DEFAULT_DB, idbDelete, idbGet, idbPut, openDb } from '../store/idb';
import { applyChangeset, type Applied, type BusContext } from './bus';

export interface Draft {
  workspace: WorkspaceId;
  branch: string;
  baseVersion: CommitId;
  changesets: Changeset[];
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
  async load(ws: string, branch: string) { return idbGet<Draft>(await this.db(), 'drafts', key(ws, branch)); }
  async save(d: Draft) { await idbPut(await this.db(), 'drafts', key(d.workspace, d.branch), d); }
  async clear(ws: string, branch: string) { await idbDelete(await this.db(), 'drafts', key(ws, branch)); }
}

export interface ReplayResult {
  state: ProjectState;
  applied: Applied[];
  conflicted: { changeset: Changeset; error: string }[];
  rebased: boolean;
}

/** Replay a draft on `base` loaded at `head`. Rebase = replay on a moved head; failures are marked conflicted. */
export function replayDraft(base: ProjectState, head: CommitId, draft: Draft, ctx: BusContext): ReplayResult {
  let state = base;
  const applied: Applied[] = [], conflicted = [...(draft.conflicted ?? [])];
  for (const cs of draft.changesets) {
    try { const r = applyChangeset(state, cs, ctx); state = r.state; applied.push(r.applied); }
    catch (e) { conflicted.push({ changeset: cs, error: (e as Error).message }); }
  }
  return { state, applied, conflicted, rebased: draft.baseVersion !== head };
}
