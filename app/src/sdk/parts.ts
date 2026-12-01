// Part load/migrate utilities: `PartRef.schema` is written as `${part}/${version}`; on load, `PartDecl.migrate`
// functions are applied n → n+1 until the current version, then the zod schema validates (backlog E03-F02-S05).
import type { ComponentTypePlugin, Json, LoadedComponent, PartDecl, PartRef, Parts } from './types';

export const partSchemaId = (path: string, version: number): string => `${path}/${version}`;

/** Version written in a PartRef.schema ('readings.yaml/2' → 2, 'myhouse.survey/readings@2' → 2); 1 when absent. */
export function partVersionOf(schema: string | undefined): number {
  const m = schema?.match(/[/@](\d+)$/);
  return m ? Number(m[1]) : 1;
}

/** Applies the migrate chain from `from` up to `decl.version`. Throws on a gap in the chain. */
export function migratePart(decl: PartDecl, value: Json, from: number, path = 'part'): Json {
  if (from > decl.version) throw new Error(`${path}: stored version ${from} is newer than the type supports (${decl.version})`);
  let out = value;
  for (let v = from; v < decl.version; v++) {
    const step = decl.migrate?.[v];
    if (!step) throw new Error(`${path}: no migration from version ${v} to ${v + 1}`);
    out = step(out);
  }
  return out;
}

/** Migrate + validate one part. */
export function loadPart(decl: PartDecl, value: Json, from: number, path = 'part'): Json {
  const migrated = migratePart(decl, value, from, path);
  const r = decl.schema.safeParse(migrated);
  if (!r.success) throw new Error(`${path}: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);
  return r.data as Json;
}

export interface LoadResult { parts: Parts; migrated: string[]; errors: string[] }

/** Load all parts of a component for its plugin: migrate old versions, validate, report missing parts. */
export function loadParts(plugin: ComponentTypePlugin, loaded: LoadedComponent): LoadResult {
  const refs = new Map(loaded.component.parts.map(r => [r.path, r] as [string, PartRef]));
  const parts: Parts = {}, migrated: string[] = [], errors: string[] = [];
  for (const [path, decl] of Object.entries(plugin.definition.parts)) {
    if (!(path in loaded.parts)) { errors.push(`${path}: missing`); continue; }
    const ref = refs.get(path);
    const from = ref ? partVersionOf(ref.schema) : decl.version;   // no PartRef = written by the current type
    try {
      parts[path] = loadPart(decl, loaded.parts[path], from, path);
      if (from !== decl.version) migrated.push(`${path}: ${from} → ${decl.version}`);
    } catch (e) { errors.push((e as Error).message); }
  }
  return { parts, migrated, errors };
}

/** PartRefs at the current versions (for a newly created component or after migration). */
export function partRefs(plugin: ComponentTypePlugin): PartRef[] {
  return Object.entries(plugin.definition.parts).map(([path, d]) => ({ path, schema: partSchemaId(path, d.version) }));
}

/** Validate parts against the current schemas (no migration). */
export function validateParts(plugin: ComponentTypePlugin, parts: Parts): string[] {
  const errors: string[] = [];
  for (const [path, decl] of Object.entries(plugin.definition.parts)) {
    if (!(path in parts)) { errors.push(`${path}: missing`); continue; }
    const r = decl.schema.safeParse(parts[path]);
    if (!r.success) errors.push(`${path}: ${r.error.issues.slice(0, 3).map(i => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);
  }
  return errors;
}
