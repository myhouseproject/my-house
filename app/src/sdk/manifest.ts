// Manifest validation shared by the registry (on register) and the conformance kit.
import { z } from 'zod';
import type { ComponentTypeManifest, ComponentTypePlugin } from './types';

const Localized = z.object({ en: z.string().min(1), pl: z.string().min(1) });
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const CONTRACT_ID = /^[A-Z][A-Za-z0-9]*(\.[A-Z][A-Za-z0-9]*)*$/;            // 'Measurements', 'Geometry.Level'
const RANGE = /^(\*|\^\d+(\.\d+){0,2}|\d+\.\d+\.\d+)$/;
const PORT = /^[a-z][A-Za-z0-9]*$/;

export const CATEGORIES = ['sources', 'building', 'interiors', 'services', 'site', 'money', 'deliverables', 'assistant', 'library'] as const;

const contractRef = (kind: 'input' | 'output') => z.string().refine(ref => {
  const [id, range, extra] = ref.split('@');
  if (extra !== undefined || !id || !range || !CONTRACT_ID.test(id)) return false;
  return kind === 'output' ? SEMVER.test(range) : RANGE.test(range);
}, kind === 'output' ? 'output contract must be "<Contract>@x.y.z" (exact version produced)' : 'input contract must be "<Contract>@^x" or "<Contract>@x.y.z"');

export const ManifestSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$/, 'id must look like "myhouse.survey"'),
  version: z.string().regex(SEMVER, 'version must be semver'),
  name: Localized,
  description: Localized,
  category: z.enum(CATEGORIES),
  icon: z.string().min(1).regex(/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/, 'icon must be SVG path data'),
  ports: z.object({
    inputs: z.array(z.object({
      name: z.string().regex(PORT), contract: contractRef('input'),
      cardinality: z.enum(['1', '0..1', '1..n', '0..n']), filter: z.enum(['none', 'elements', 'query']).optional(),
      defaultPolicy: z.enum(['live', 'review', 'pinned']), required: z.boolean(), label: Localized,
    })),
    outputs: z.array(z.object({
      name: z.string().regex(PORT), contract: contractRef('output'), cost: z.enum(['cheap', 'heavy', 'job']), label: Localized,
    })),
  }),
  suggestedSources: z.array(z.object({ port: z.string(), fromType: z.string(), fromPort: z.string() })).optional(),
  capabilities: z.array(z.enum(['editor2d', 'editor3d', 'compute', 'import', 'export', 'ai'])),
  maturity: z.enum(['ready', 'basic', 'preview', 'planned']),
});

/** Structural problems of a manifest (empty = valid). */
export function manifestProblems(m: ComponentTypeManifest): string[] {
  const r = ManifestSchema.safeParse(m);
  const out = r.success ? [] : r.error.issues.map(i => `manifest.${i.path.join('.')}: ${i.message}`);
  const dup = (names: string[], what: string) => names.forEach((n, i) => { if (names.indexOf(n) !== i) out.push(`duplicate ${what} port "${n}"`); });
  dup(m.ports?.inputs?.map(p => p.name) ?? [], 'input');
  dup(m.ports?.outputs?.map(p => p.name) ?? [], 'output');
  for (const p of m.ports?.inputs ?? []) {
    if (p.required && (p.cardinality === '0..1' || p.cardinality === '0..n')) out.push(`input "${p.name}": required but cardinality ${p.cardinality}`);
    if (!p.required && (p.cardinality === '1' || p.cardinality === '1..n')) out.push(`input "${p.name}": cardinality ${p.cardinality} but not required`);
  }
  return out;
}

/** Cross-checks between manifest, definition, outputs and commands. */
export function pluginProblems(p: ComponentTypePlugin): string[] {
  const out = manifestProblems(p.manifest);
  const short = p.manifest.id.split('.').slice(1).join('.');
  const parts = Object.keys(p.definition?.parts ?? {});
  if (!parts.length) out.push('definition.parts: a type declares at least one part');
  for (const [path, d] of Object.entries(p.definition?.parts ?? {})) {
    if (!Number.isInteger(d.version) || d.version < 1) out.push(`part ${path}: version must be an integer ≥ 1`);
  }
  const outPorts = new Set(p.manifest.ports.outputs.map(o => o.name)), inPorts = new Set(p.manifest.ports.inputs.map(i => i.name));
  for (const [port, def] of Object.entries(p.outputs ?? {})) {
    if (!outPorts.has(port)) out.push(`outputs.${port}: not declared in manifest.ports.outputs`);
    for (const part of def.dependsOn.parts ?? []) if (!parts.includes(part)) out.push(`outputs.${port}.dependsOn: unknown part "${part}"`);
    for (const i of def.dependsOn.inputs ?? []) if (!inPorts.has(i)) out.push(`outputs.${port}.dependsOn: unknown input "${i}"`);
  }
  if (p.manifest.maturity !== 'planned') for (const port of outPorts) if (!p.outputs?.[port]) out.push(`outputs.${port}: declared port has no compute (only 'planned' types may omit it)`);
  const types = (p.commands ?? []).map(c => c.type);
  types.forEach((t, i) => {
    if (types.indexOf(t) !== i) out.push(`duplicate command ${t}`);
    if (!t.startsWith(short + '.')) out.push(`command ${t}: must be namespaced "${short}.<name>"`);
  });
  for (const s of p.manifest.suggestedSources ?? []) if (!inPorts.has(s.port)) out.push(`suggestedSources: unknown input "${s.port}"`);
  if (typeof p.ui?.editor !== 'function') out.push('ui.editor must be a lazy import function');
  return out;
}
