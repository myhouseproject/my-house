// Project layout inside any ProjectStore (same shape in IndexedDB, memory, a local folder and a bundle):
//   tenant.yaml
//   workspaces/<ws>/workspace.yaml
//   workspaces/<ws>/components/<id>/component.yaml + part files
//   workspaces/<ws>/.recycle/<id>/component.yaml + part files      (lifecycle.deleted set; ≤ 30 days)
//   blobs/manifest.yaml                                             (sha256 → size, mime, path, name; legacy source ids)
//   blobs/<sha256>                                                  (binary files, content-addressed)
import type { Component, ComponentId, LoadedComponent, Parts, ProjectState, Workspace, WorkspaceId } from '../core/model';
import type { CommitId, ProjectStore } from './types';
import { ComponentSchema, WorkspaceSchema } from './schema';
import { parseYaml, toCanonicalYaml, type Quantize } from './yaml';

export const TENANT = 'tenant.yaml';
export const BLOB_MANIFEST = 'blobs/manifest.yaml';
export const BLOB_PREFIX = 'blobs/';
export const WS_PREFIX = 'workspaces/';

export const workspaceDir = (ws: WorkspaceId) => `${WS_PREFIX}${ws}/`;
export const workspaceFile = (ws: WorkspaceId) => `${workspaceDir(ws)}workspace.yaml`;
export const componentDir = (ws: WorkspaceId, id: ComponentId, deleted = false) => `${workspaceDir(ws)}${deleted ? '.recycle' : 'components'}/${id}/`;
export const blobPath = (sha256: string) => `${BLOB_PREFIX}${sha256.replace(/^sha256:/, '')}`;
export const isBlobPath = (p: string) => p.startsWith(BLOB_PREFIX) && p !== BLOB_MANIFEST;

/** Part schemas whose numbers are all millimetres (quantised to 0.1 everywhere, as in myhouse.document/2). */
const MM_PARTS = new Set(['walls', 'openings', 'rooms', 'levels', 'readings']);
export const quantizeFor = (partSchema: string): Quantize => (MM_PARTS.has(partSchema.split('/')[0]) ? 'all' : 'mm-keys');

const header = (what: string) => `my-house ${what} – canonical file written by the app; key order and number format are canonical.`;

export function serializeWorkspace(ws: Workspace): string {
  return toCanonicalYaml(ws, { header: header('myhouse.workspace/1') });
}
export function serializeComponent(c: Component): string {
  return toCanonicalYaml(c, { header: header('myhouse.component/1') });
}
export function serializePart(schema: string, value: unknown): string {
  return toCanonicalYaml(value, { quantize: quantizeFor(schema), header: header(schema) });
}

/** All files of one workspace (paths relative to the store root). Parts listed in the envelope only. */
export function serializeState(state: ProjectState): Record<string, string> {
  const ws = state.workspace.id;
  const out: Record<string, string> = { [workspaceFile(ws)]: serializeWorkspace(state.workspace) };
  for (const id of Object.keys(state.components).sort()) {
    const { component, parts } = state.components[id];
    const dir = componentDir(ws, id, !!component.lifecycle.deleted);
    out[`${dir}component.yaml`] = serializeComponent(component);
    for (const ref of component.parts) {
      if (!(ref.path in parts)) throw new Error(`${id}: part ${ref.path} listed in the envelope but not loaded`);
      out[dir + ref.path] = serializePart(ref.schema, parts[ref.path]);
    }
  }
  return out;
}

function checkPartPath(id: string, p: string) {
  if (!p || p.startsWith('/') || p.split('/').includes('..') || p === 'component.yaml') throw new Error(`${id}: invalid part path '${p}'`);
}

/** Parse the files of one workspace back into a ProjectState (envelopes validated by zod). */
export function deserializeState(ws: WorkspaceId, files: Record<string, string>): ProjectState {
  const wsText = files[workspaceFile(ws)];
  if (wsText === undefined) throw new Error(`Workspace ${ws}: workspace.yaml missing`);
  const workspace = WorkspaceSchema.parse(parseYaml(wsText));
  if (workspace.id !== ws) throw new Error(`Workspace folder ${ws} holds workspace id ${workspace.id}`);
  const components: Record<ComponentId, LoadedComponent> = {};
  const envelopes = Object.keys(files).filter(p => p.startsWith(workspaceDir(ws)) && /\/(components|\.recycle)\/[^/]+\/component\.yaml$/.test(p)).sort();
  for (const path of envelopes) {
    const dir = path.slice(0, -'component.yaml'.length);
    const parsed = ComponentSchema.safeParse(parseYaml(files[path]));
    if (!parsed.success) throw new Error(`${path}: ${parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    const component = parsed.data;
    const folderId = dir.split('/').at(-2);
    if (folderId !== component.id) throw new Error(`${path}: folder ${folderId} holds component id ${component.id}`);
    if (component.workspace !== ws) throw new Error(`${path}: workspace ${component.workspace} ≠ ${ws}`);
    if (dir.includes('/.recycle/') !== !!component.lifecycle.deleted) throw new Error(`${path}: recycle folder and lifecycle.deleted disagree`);
    if (components[component.id]) throw new Error(`Workspace ${ws}: duplicate component ${component.id}`);
    const parts: Parts = {};
    for (const ref of component.parts) {
      checkPartPath(component.id, ref.path);
      const text = files[dir + ref.path];
      if (text === undefined) throw new Error(`${component.id}: part ${ref.path} missing`);
      parts[ref.path] = parseYaml(text);
    }
    components[component.id] = { component, parts };
  }
  return { workspace, components };
}

export async function listWorkspaceIds(store: ProjectStore, commit: CommitId): Promise<WorkspaceId[]> {
  const paths = await store.list(commit, WS_PREFIX);
  return [...new Set(paths.filter(p => /^workspaces\/[^/]+\/workspace\.yaml$/.test(p)).map(p => p.split('/')[1]))].sort();
}

export async function loadWorkspace(store: ProjectStore, commit: CommitId, ws: WorkspaceId): Promise<ProjectState> {
  const paths = (await store.list(commit, workspaceDir(ws))).filter(p => p.endsWith('.yaml'));
  return deserializeState(ws, await store.read(commit, paths));
}

/** Files to write so that `before` becomes `after` (null = delete). Both are serialized file maps of one workspace. */
export function diffFiles(before: Record<string, string>, after: Record<string, string>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [p, t] of Object.entries(after)) if (before[p] !== t) out[p] = t;
  for (const p of Object.keys(before)) if (!(p in after)) out[p] = null;
  return out;
}

/** Every blob path referenced anywhere in a state (strings that look like blobs/<sha256>). */
export function referencedBlobs(state: ProjectState): string[] {
  const found = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === 'string') { if (/^blobs\/[0-9a-f]{64}$/.test(v)) found.add(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const c of Object.values(state.components)) { walk(c.parts); walk(c.component.settings); }
  return [...found].sort();
}
