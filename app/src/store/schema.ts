// zod schemas for the platform envelopes (validated on load). Shapes mirror app/src/core/model.ts (frozen).
import { z } from 'zod';
import type { Component, Json, Workspace } from '../core/model';

export const JsonValue: z.ZodType<Json> = z.lazy(() =>
  z.union([z.null(), z.boolean(), z.number(), z.string(), z.array(JsonValue), z.record(JsonValue)]));

const Author = z.string().min(1);
const Stamp = z.object({ at: z.string(), by: Author });
const Role = z.enum(['owner', 'editor', 'viewer', 'contractor', 'assistant']);
const Stage = z.enum(['concept', 'permit', 'construction', 'as_built']);
const Policy = z.enum(['live', 'review', 'pinned']);
export const SLUG = /^[a-z0-9][a-z0-9._-]*$/;

export const WorkspaceSchema = z.object({
  schema: z.literal('myhouse.workspace/1'),
  id: z.string().regex(SLUG),
  name: z.string(),
  description: z.string().optional(),
  kind: z.enum(['house', 'library', 'sandbox']),
  units: z.object({ length: z.literal('mm'), area: z.literal('m2'), currency: z.literal('PLN') }),
  geo: z.object({ crs: z.string(), origin: z.tuple([z.number(), z.number(), z.number()]), rotationDeg: z.number() }).optional(),
  stage: Stage.default('concept'),
  folders: z.array(z.object({ id: z.string(), name: z.string(), parent: z.string().optional() })).default([]),
  settings: z.record(JsonValue).default({}),
  roles: z.array(z.object({ user: z.string(), role: Role })).default([]),
}) as unknown as z.ZodType<Workspace>;

export const ConnectorSchema = z.object({
  id: z.string().min(1),
  target: z.object({ port: z.string() }),
  source: z.object({ component: z.string(), port: z.string() }),
  policy: Policy,
  pin: z.object({ outputHash: z.string(), commit: z.string().optional(), at: z.string(), label: z.string().optional() }).optional(),
  filter: z.union([
    z.object({ kind: z.literal('elements'), urns: z.array(z.string()) }),
    z.object({ kind: z.literal('query'), expr: z.string() }),
  ]).optional(),
  mapping: z.record(z.string()).optional(),
  options: z.record(JsonValue).optional(),
  accepted: z.object({ outputHash: z.string(), at: z.string(), by: Author }).optional(),
});

export const ComponentSchema = z.object({
  schema: z.literal('myhouse.component/1'),
  id: z.string().regex(SLUG),
  workspace: z.string().regex(SLUG),
  type: z.object({ id: z.string(), version: z.string() }),
  name: z.string(),
  description: z.string().optional(),
  folder: z.string().optional(),
  tags: z.array(z.string()).optional(),
  parts: z.array(z.object({ path: z.string(), schema: z.string(), hash: z.string().optional() })).default([]),
  settings: z.record(JsonValue).default({}),
  connectors: z.array(ConnectorSchema).default([]),
  evidence: z.array(z.object({ kind: z.enum(['blob', 'source']), id: z.string() })).optional(),
  lifecycle: z.object({
    created: Stamp, modified: Stamp,
    planned: z.boolean().optional(),
    deleted: Stamp.optional(),
    locked: z.object({ by: z.string(), reason: z.string(), stage: Stage.optional() }).optional(),
  }),
  state: z.object({
    definitionHash: z.string(),
    outputs: z.record(z.object({ hash: z.string(), computedWith: z.string(), at: z.string() })),
  }).optional(),
}) as unknown as z.ZodType<Component>;

export const BundleSchema = z.object({
  format: z.literal('myhouse.bundle/1'),
  exportedAt: z.string(),
  files: z.record(z.string()),
  blobs: z.record(z.object({ base64: z.string(), mime: z.string().optional() })),
});

/** Blob manifest (blobs/manifest.yaml): content-addressed binaries + legacy evidence ids (sources/manifest.yaml). */
export const BlobEntry = z.object({
  sha256: z.string(), path: z.string(), size: z.number(), mime: z.string().optional(), name: z.string().optional(),
});
export const SourceEntry = z.object({
  kind: z.string().optional(), availability: z.string().optional(), status: z.string().optional(),
  sha256: z.string().optional(), path: z.string().optional(), legacy_path: z.string().optional(),
  original_name: z.string().optional(), note: z.string().optional(),
}).passthrough();
export const BlobManifestSchema = z.object({
  schema: z.literal('myhouse.blobs/1'),
  blobs: z.array(BlobEntry).default([]),
  sources: z.record(SourceEntry).default({}),
});
export type BlobManifest = z.infer<typeof BlobManifestSchema>;
