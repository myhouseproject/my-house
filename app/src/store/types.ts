// Project store interfaces (FROZEN INTERFACE for R0; change only via the tech lead). Design: system-design.md §5.
// OWNER DECISION 2026-12-01: the GitHub repository contains ONLY CODE. House data never goes to the repo or the
// public site. Primary store = BrowserStore (IndexedDB, local-first, version history on device); a project can be
// exported/imported as a bundle file (.myhouse.json); LocalFsStore serves the CLI and tests; a private cloud
// store (Cloudflare R2/D1 behind the Worker) comes with the backend in R3 for sync between devices.
// Project layout inside any store (paths are store-internal, same shape everywhere):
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
  /** Version history of a branch, newest first. */
  log(branch: string, limit?: number): Promise<{ id: CommitId; message: string; at: string }[]>;
}

/** Portable project bundle (export/import, seed from the legacy repo data). */
export interface ProjectBundle {
  format: 'myhouse.bundle/1';
  exportedAt: string;
  /** Text files by store path (workspace.yaml, component.yaml, parts). */
  files: Record<string, string>;
  /** Binary files by store path, base64. */
  blobs: Record<string, { base64: string; mime?: string }>;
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
