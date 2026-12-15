// Project bundle (.myhouse.json): every text file and binary of a store at one version, for export/import
// between devices and as the hand-over format of the legacy migration. House data travels only in bundles
// the owner holds – never in the repository or on the public site.
import type { CommitId, ProjectBundle, ProjectStore } from './types';
import { BundleSchema, BlobManifestSchema } from './schema';
import { BLOB_MANIFEST, isBlobPath, WS_PREFIX } from './layout';
import { canReadBinary, checkPath } from './versioned';
import { fromBase64, mimeOf, toBase64 } from './bytes';
import { parseYaml, toCanonicalYaml } from './yaml';

const MANIFEST_HEADER = 'my-house blob manifest (myhouse.blobs/1) – canonical file written by the app.';

export const BUNDLE_EXT = '.myhouse.json';

/** `<name>.myhouse.json` with a filesystem-safe name. */
export function bundleFileName(name: string): string {
  const s = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';
  return s + BUNDLE_EXT;
}

export async function exportBundle(store: ProjectStore, commit: CommitId, at = new Date().toISOString()): Promise<ProjectBundle> {
  const paths = await store.list(commit, '');
  const textPaths = paths.filter(p => !isBlobPath(p)), binPaths = paths.filter(isBlobPath);
  const files = await store.read(commit, textPaths);
  const blobs: ProjectBundle['blobs'] = {};
  if (binPaths.length) {
    if (!canReadBinary(store)) throw new Error(`${store.label}: cannot read binary files for export`);
    const manifest = files[BLOB_MANIFEST] ? BlobManifestSchema.parse(parseYaml(files[BLOB_MANIFEST])) : undefined;
    const mimes = new Map(manifest?.blobs.map(b => [b.path, b.mime ?? (b.name ? mimeOf(b.name) : undefined)]) ?? []);
    for (const p of binPaths) {
      const bytes = await store.readBinary(commit, p);
      if (bytes) blobs[p] = { base64: toBase64(bytes), ...(mimes.get(p) ? { mime: mimes.get(p)! } : {}) };
    }
  }
  return sortBundle({ format: 'myhouse.bundle/1', exportedAt: at, files, blobs });
}

const sortObj = <T>(o: Record<string, T>) => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
const sortBundle = (b: ProjectBundle): ProjectBundle => ({ ...b, files: sortObj(b.files), blobs: sortObj(b.blobs) });

/** Serialize a bundle (stable key order; one file per line for readability of small bundles). */
export function stringifyBundle(b: ProjectBundle): string {
  return JSON.stringify(sortBundle(b), null, 1) + '\n';
}

export function parseBundle(text: string): ProjectBundle {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('Not a my-house bundle: the file is not JSON'); }
  const parsed = BundleSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Not a my-house bundle: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
  const b = parsed.data as ProjectBundle;
  for (const p of [...Object.keys(b.files), ...Object.keys(b.blobs)]) checkPath(p);
  for (const p of Object.keys(b.files)) if (isBlobPath(p)) throw new Error(`Bundle: ${p} must be in blobs, not files`);
  for (const p of Object.keys(b.blobs)) if (!isBlobPath(p)) throw new Error(`Bundle: binary ${p} must live under blobs/`);
  return b;
}

/** ONE workspace out of a full bundle (#857: an export never carries the other workspaces of this browser): the files
 *  under that workspace, only the binary files those files refer to, and the blob manifest cut down to them. */
export function workspaceBundle(all: ProjectBundle, ws: string): ProjectBundle {
  const dir = `${WS_PREFIX}${ws}/`;
  const files: Record<string, string> = {};
  for (const [p, text] of Object.entries(all.files)) if (p.startsWith(dir)) files[p] = text;
  if (!files[`${dir}workspace.yaml`]) throw new Error(`Workspace ${ws} is not in this store`);
  const used = new Set<string>();
  for (const text of Object.values(files)) for (const m of text.match(/blobs\/[0-9a-f]{64}/g) ?? []) used.add(m);
  const blobs = Object.fromEntries(Object.entries(all.blobs).filter(([p]) => used.has(p)));
  if (all.files[BLOB_MANIFEST]) {
    const m = BlobManifestSchema.parse(parseYaml(all.files[BLOB_MANIFEST]));
    const keep = m.blobs.filter(b => used.has(b.path));
    const paths = new Set(keep.map(b => b.path));
    const sources = Object.fromEntries(Object.entries(m.sources).filter(([, v]) => !!v.path && paths.has(v.path)));
    if (keep.length) files[BLOB_MANIFEST] = toCanonicalYaml({ ...m, blobs: keep, sources }, { header: MANIFEST_HEADER });
  }
  return sortBundle({ format: all.format, exportedAt: all.exportedAt, files, blobs });
}

export const bundleWorkspaces = (b: ProjectBundle) =>
  [...new Set(Object.keys(b.files).filter(p => /^workspaces\/[^/]+\/workspace\.yaml$/.test(p)).map(p => p.split('/')[1]))].sort();

export interface ImportOptions {
  /** 'replace-workspaces' (default): workspaces in the bundle replace same-id workspaces in the store; others stay. */
  mode?: 'replace-workspaces' | 'merge';
  message?: string;
}

/** Import a bundle as one commit on `branch`. Returns the new commit and the imported workspace ids. */
export async function importBundle(store: ProjectStore, branch: string, bundle: ProjectBundle, opts: ImportOptions = {}): Promise<{ commit: CommitId; workspaces: string[] }> {
  const workspaces = bundleWorkspaces(bundle);
  const base = await store.head(branch);
  const files: Record<string, string | Uint8Array | null> = {};
  if ((opts.mode ?? 'replace-workspaces') === 'replace-workspaces')
    for (const ws of workspaces) for (const p of await store.list(base, `${WS_PREFIX}${ws}/`)) files[p] = null;
  for (const [p, t] of Object.entries(bundle.files)) files[p] = t;
  for (const [p, b] of Object.entries(bundle.blobs)) files[p] = fromBase64(b.base64);
  const commit = await store.commit(branch, base, files, opts.message ?? `Import bundle (${workspaces.join(', ') || 'no workspaces'})`);
  return { commit, workspaces };
}
