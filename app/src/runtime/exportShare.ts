// LIB-SRC-007: a full workspace export (.myhouse.json) leaves the project, so it follows the same licence rule as a
// catalog file: every component type may rewrite its parts for export (ComponentTypePlugin.forExport), and files that
// no exported text refers to any more – and that only the rewritten parts referred to – are left out of the bundle.
import type { ProjectBundle } from '../store/types';
import type { TypeRegistry } from '../sdk/plugin';
import { BLOB_MANIFEST, deserializeState, serializePart, componentDir } from '../store/layout';
import { bundleWorkspaces } from '../store/bundle';
import { BlobManifestSchema } from '../store/schema';
import { parseYaml, toCanonicalYaml } from '../store/yaml';

const BLOB_REF = /blobs\/[0-9a-f]{64}/g;
const refsIn = (texts: Iterable<string>) => { const s = new Set<string>(); for (const t of texts) for (const m of t.match(BLOB_REF) ?? []) s.add(m); return s; };

export async function shareableBundle(b: ProjectBundle, registry: TypeRegistry): Promise<{ bundle: ProjectBundle; withheld: number }> {
  const files = { ...b.files }, rewritten = new Set<string>();
  let withheld = 0;
  for (const ws of bundleWorkspaces(b)) {
    const state = deserializeState(ws, b.files);
    for (const { component, parts } of Object.values(state.components)) {
      const out = await registry.get(component.type.id)?.forExport?.(parts);
      if (!out?.withheld) continue;
      withheld += out.withheld;
      const dir = componentDir(ws, component.id, !!component.lifecycle.deleted);
      for (const ref of component.parts) {
        const text = serializePart(ref.schema, out.parts[ref.path]);
        if (text !== files[dir + ref.path]) { files[dir + ref.path] = text; rewritten.add(dir + ref.path); }
      }
    }
  }
  if (!withheld) return { bundle: b, withheld: 0 };
  const before = refsIn([...rewritten].map(p => b.files[p]!));
  const still = refsIn(Object.entries(files).filter(([p]) => p !== BLOB_MANIFEST).map(([, t]) => t));
  const drop = new Set([...before].filter(p => !still.has(p)));
  const blobs = Object.fromEntries(Object.entries(b.blobs).filter(([p]) => !drop.has(p)));
  if (files[BLOB_MANIFEST] && drop.size) {
    const m = BlobManifestSchema.parse(parseYaml(files[BLOB_MANIFEST]));
    files[BLOB_MANIFEST] = toCanonicalYaml({ ...m, blobs: m.blobs.filter(x => !drop.has(x.path)) }, { header: 'my-house blob manifest (myhouse.blobs/1) – canonical file written by the app.' });
  }
  return { bundle: { ...b, files, blobs }, withheld };
}
