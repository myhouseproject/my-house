// Drafts: unsaved changesets per workspace and branch, persisted on every command (IndexedDB in the browser).
// On load the draft is replayed on the stored version; if the version moved (rebase), every changeset is replayed
// on the new head and the ones that no longer apply are kept aside as conflicted (never silently dropped).
import type { Changeset, Patch, ProjectState, WorkspaceId } from '../core/model';
import type { CommitId } from '../store/types';
import { DEFAULT_DB, idbDelete, idbGet, idbKeys, idbPut, openDb, withDb } from '../store/idb';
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
  /** Every stored draft (TabDraftStore looks for drafts of closed tabs). */
  list?(): Promise<Draft[]>;
}

const key = (ws: string, branch: string) => `${ws}@${branch}`;

export class MemoryDraftStore implements DraftStore {
  drafts = new Map<string, Draft>();
  async load(ws: string, branch: string) { const d = this.drafts.get(key(ws, branch)); return d ? structuredClone(d) : undefined; }
  async save(d: Draft) { this.drafts.set(key(d.workspace, d.branch), structuredClone(d)); }
  async clear(ws: string, branch: string) { this.drafts.delete(key(ws, branch)); }
  async list() { return [...this.drafts.values()].map(d => structuredClone(d)); }
}

export class IdbDraftStore implements DraftStore {
  constructor(private opts: { dbName?: string; factory?: IDBFactory } = {}) {}
  private db() { return openDb(this.opts.dbName ?? DEFAULT_DB, this.opts.factory); }
  // a connection the browser closed is reopened once (#911)
  async load(ws: string, branch: string) { return withDb(() => this.db(), db => idbGet<Draft>(db, 'drafts', key(ws, branch))); }
  async save(d: Draft) { await withDb(() => this.db(), db => idbPut(db, 'drafts', key(d.workspace, d.branch), d)); }
  async clear(ws: string, branch: string) { await withDb(() => this.db(), db => idbDelete(db, 'drafts', key(ws, branch))); }
  async list() {
    return withDb(() => this.db(), async db => (await Promise.all((await idbKeys(db, 'drafts')).map(k => idbGet<Draft>(db, 'drafts', k)))).filter((d): d is Draft => !!d));
  }
}

/** #910: drafts are kept per browser tab. One draft per workspace shared by all tabs let a second tab load the first
 *  tab's unsaved changes, and its save or its next edit overwrote or cleared them – a reload of the first tab then
 *  showed the other tab's version as "Saved", the change gone without a word. Each tab now writes its own draft
 *  (`<branch>#<tab>`); a reload keeps the tab id, so it finds its own draft. A draft of a tab that is no longer open
 *  (closed, crashed; or written before this change) is taken over by the next tab that opens the workspace. */
export class TabDraftStore implements DraftStore {
  constructor(private inner: DraftStore & { list(): Promise<Draft[]> }, private tab: string, private alive: (tab: string) => Promise<boolean>) {}
  private own(branch: string) { return `${branch}#${this.tab}`; }
  async load(ws: string, branch: string): Promise<Draft | undefined> {
    const mine = await this.inner.load(ws, this.own(branch));
    if (mine) return { ...mine, branch };
    // a draft of a tab that is gone (newest first): it becomes this tab's
    const others = (await this.inner.list()).filter(d => d.workspace === ws && (d.branch === branch || d.branch.startsWith(`${branch}#`)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const d of others) {
      const tab = d.branch === branch ? undefined : d.branch.slice(branch.length + 1);
      if (tab && await this.alive(tab)) continue;
      await this.inner.save({ ...d, branch: this.own(branch) });
      await this.inner.clear(ws, d.branch);
      return { ...d, branch };
    }
    return undefined;
  }
  async save(d: Draft) { await this.inner.save({ ...d, branch: this.own(d.branch) }); }
  async clear(ws: string, branch: string) { await this.inner.clear(ws, this.own(branch)); }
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
