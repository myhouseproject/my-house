// Project store interfaces (FROZEN INTERFACE for R0; change only via the tech lead). Design: system-design.md §5.
// Repository layout (target):
//   tenant.yaml
//   workspaces/<ws>/workspace.yaml
//   workspaces/<ws>/components/<id>/component.yaml + part files
//   workspaces/<ws>/.recycle/<id>/...            (soft-deleted, ≤ 30 days)
//   blobs/manifest.yaml                          (sha256 → size, mime, location, original name)
export type CommitId = string;

export interface ProjectStore {
  /** Human description for the UI ('GitHub myhouseproject/my-house@main', 'local folder'). */
  readonly label: string;
  head(branch: string): Promise<CommitId>;
  /** Read text files at a commit; missing paths are omitted from the result. */
  read(commit: CommitId, paths: string[]): Promise<Record<string, string>>;
  /** List file paths under a prefix at a commit (recursive). */
  list(commit: CommitId, prefix: string): Promise<string[]>;
  /** One atomic commit on `branch` (created from `base` if missing). null value = delete the file. Binary values as Uint8Array. */
  commit(branch: string, base: CommitId, files: Record<string, string | Uint8Array | null>, message: string): Promise<CommitId>;
  openProposal(branch: string, base: string, title: string, body: string): Promise<{ id: string; number: number; url: string }>;
}

export interface BlobRef { sha256: string; size: number; mime?: string; path: string }

export interface BlobStore {
  put(bytes: Blob, path: string): Promise<BlobRef>;
  get(path: string): Promise<Blob | undefined>;
  url(path: string): string;
  /** Local (unsaved) blobs to include in the next commit. */
  pending(): string[];
  clear(paths: string[]): Promise<void>;
}
