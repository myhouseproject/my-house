// zod → JSON Schema (draft-07 subset) for the YAML tab: validation is done with zod itself; this document drives
// hover docs, key completion and the published per-part schema (authoring mode YAML).
import type { z } from 'zod';

export interface JsonSchema {
  type?: string | string[]; description?: string; enum?: unknown[]; const?: unknown;
  properties?: Record<string, JsonSchema>; required?: string[]; items?: JsonSchema; additionalProperties?: JsonSchema | boolean;
  anyOf?: JsonSchema[]; minimum?: number; maximum?: number; default?: unknown;
}
type Def = { typeName?: string; [k: string]: unknown };
const def = (s: z.ZodTypeAny) => (s as unknown as { _def: Def })._def;

export function toJsonSchema(s: z.ZodTypeAny, depth = 0): JsonSchema {
  if (depth > 12) return {};
  const d = def(s), desc = s.description ? { description: s.description } : {};
  switch (d.typeName) {
    case 'ZodString': return { type: 'string', ...desc };
    case 'ZodNumber': {
      const checks = (d.checks as { kind: string; value?: number }[] | undefined) ?? [];
      const int = checks.some(c => c.kind === 'int');
      const min = checks.find(c => c.kind === 'min')?.value, max = checks.find(c => c.kind === 'max')?.value;
      return { type: int ? 'integer' : 'number', ...(min !== undefined ? { minimum: min } : {}), ...(max !== undefined ? { maximum: max } : {}), ...desc };
    }
    case 'ZodBoolean': return { type: 'boolean', ...desc };
    case 'ZodLiteral': return { const: d.value, ...desc };
    case 'ZodEnum': return { type: 'string', enum: d.values as unknown[], ...desc };
    case 'ZodNull': return { type: 'null' };
    case 'ZodArray': return { type: 'array', items: toJsonSchema(d.type as z.ZodTypeAny, depth + 1), ...desc };
    case 'ZodTuple': return { type: 'array', items: { anyOf: (d.items as z.ZodTypeAny[]).map(i => toJsonSchema(i, depth + 1)) }, ...desc };
    case 'ZodRecord': return { type: 'object', additionalProperties: toJsonSchema(d.valueType as z.ZodTypeAny, depth + 1), ...desc };
    case 'ZodUnion': case 'ZodDiscriminatedUnion': {
      const opts = (d.options instanceof Map ? [...(d.options as Map<unknown, z.ZodTypeAny>).values()] : d.options) as z.ZodTypeAny[];
      return { anyOf: opts.map(o => toJsonSchema(o, depth + 1)), ...desc };
    }
    case 'ZodOptional': case 'ZodNullable': return toJsonSchema(d.innerType as z.ZodTypeAny, depth + 1);
    case 'ZodDefault': return { ...toJsonSchema(d.innerType as z.ZodTypeAny, depth + 1), default: (d.defaultValue as () => unknown)() };
    case 'ZodEffects': return toJsonSchema(d.schema as z.ZodTypeAny, depth + 1);
    case 'ZodLazy': return toJsonSchema((d.getter as () => z.ZodTypeAny)(), depth + 1);
    case 'ZodBranded': case 'ZodReadonly': case 'ZodCatch': return toJsonSchema((d.type ?? d.innerType) as z.ZodTypeAny, depth + 1);
    case 'ZodObject': {
      const shapeRaw = d.shape as (() => Record<string, z.ZodTypeAny>) | Record<string, z.ZodTypeAny>;
      const shape = typeof shapeRaw === 'function' ? shapeRaw() : shapeRaw;
      const properties: Record<string, JsonSchema> = {}, required: string[] = [];
      for (const [k, v] of Object.entries(shape)) {
        properties[k] = toJsonSchema(v, depth + 1);
        const tn = def(v).typeName;
        if (tn !== 'ZodOptional' && tn !== 'ZodDefault') required.push(k);
      }
      return { type: 'object', properties, ...(required.length ? { required } : {}), ...desc };
    }
    default: return { ...desc };
  }
}

const typeText = (s: JsonSchema): string =>
  s.enum ? s.enum.map(String).join(' | ') : s.const !== undefined ? JSON.stringify(s.const) : s.anyOf ? s.anyOf.map(typeText).join(' | ')
    : s.type === 'array' ? `${s.items ? typeText(s.items) : 'any'}[]` : Array.isArray(s.type) ? s.type.join(' | ') : s.type ?? 'any';

/** Flat list of documented fields: path ('walls[].thickness'), type text, required. */
export function fieldDocs(s: JsonSchema, prefix = '', out: { path: string; type: string; required: boolean; description?: string }[] = [], depth = 0): typeof out {
  if (depth > 6) return out;
  if (s.properties) for (const [k, v] of Object.entries(s.properties)) {
    const path = prefix ? `${prefix}.${k}` : k;
    out.push({ path, type: typeText(v), required: !!s.required?.includes(k), ...(v.description ? { description: v.description } : {}) });
    fieldDocs(v, path, out, depth + 1);
  }
  if (s.type === 'array' && s.items) fieldDocs(s.items, `${prefix}[]`, out, depth + 1);
  return out;
}

/** Keys allowed at a YAML path of keys (array indexes skipped), for completion. */
export function keysAt(s: JsonSchema, keys: string[]): string[] {
  let cur: JsonSchema | undefined = s;
  for (const k of keys) {
    while (cur && cur.type === 'array' && cur.items) cur = cur.items;
    cur = cur?.properties?.[k] ?? (typeof cur?.additionalProperties === 'object' ? cur.additionalProperties : undefined);
  }
  while (cur && cur.type === 'array' && cur.items) cur = cur.items;
  return Object.keys(cur?.properties ?? {});
}
