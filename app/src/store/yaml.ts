// Canonical YAML for the component layout (workspace.yaml, component.yaml, part files).
// Same value → same bytes on every device: stable key order, numbers quantised, dates and ambiguous strings quoted,
// short scalar lists inline. Derived from app/src/doc/yaml.ts (myhouse.document/2) and extended for envelopes.
import yaml from 'js-yaml';
import type { Json } from '../core/model';

/**
 * Number policy.
 * - 'all': every number rounded to 0.1 (geometry parts whose numbers are millimetres: walls, openings, rooms, readings).
 * - 'mm-keys' (default): numbers under a key ending in `_mm` (or inside such a value) → 0.1; all others are
 *   rounded to 6 decimals to remove float noise while keeping m², PLN and ratios exact.
 */
export type Quantize = 'all' | 'mm-keys';
export interface CanonicalOptions { quantize?: Quantize; header?: string }

// Key order: listed keys first (envelope, then legacy document/2 order), the rest alphabetically.
const ORDER = [
  // envelopes
  'path', 'schema', 'format', 'id', 'workspace', 'type', 'version', 'group', 'name', 'number', 'kind', 'description', 'folder', 'parent', 'tags',
  'units', 'length', 'area', 'currency', 'geo', 'crs', 'origin', 'rotationDeg', 'stage', 'folders',
  'parts', 'settings', 'connectors', 'target', 'source', 'component', 'port', 'policy', 'pin', 'filter', 'urns', 'expr',
  'mapping', 'options', 'accepted', 'outputHash', 'commit', 'evidence', 'lifecycle', 'created', 'modified', 'planned',
  'deleted', 'locked', 'reason', 'roles', 'user', 'role', 'state', 'definitionHash', 'outputs', 'computedWith',
  // blobs / files
  'sha256', 'size', 'mime', 'added', 'availability', 'original_name', 'legacy_path',
  // legacy document/2 order (doc/yaml.ts)
  'workspaces', 'items', 'files', 'sources', 'inputs', 'refreshed', 'measurements', 'readings', 'key', 'level', 'axis', 'host', 'label',
  'value', 'value_mm', 'status', 'datum', 'intent', 'expression', 'source_id', 'hash', 'at', 'by', 'on', 'note', 'claims',
  'line', 'thickness', 'start', 'end', 'attach', 'wall', 'side', 'along', 'width', 'sill', 'head',
  'c', 'bind', 'edges', 'vertices_mm', 'footprint_mm', 'rooms', 'reported_area_m2', 'clear_height_mm',
  'z_bottom_mm', 'z_top_mm', 'elevation_mm', 'ceiling_mm', 'wall_top_mm', 'slab_thickness_mm',
  'topic', 'priority', 'observation', 'handling', 'project', 'levels', 'walls', 'frozen_walls', 'openings', 'issues',
  'provenance', 'source_status',
];
const RANK = new Map(ORDER.map((k, i) => [k, i]));
const rank = (k: string) => RANK.get(k) ?? ORDER.length;
const byKey = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);

function num(v: number, mm: boolean): string {
  if (!Number.isFinite(v)) throw new Error(`Canonical YAML: non-finite number ${v}`);
  const r = mm ? Math.round(v * 10) / 10 : Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? '0' : String(r);
}

const PLAIN = /^[\p{L}\p{N}_][\p{L}\p{N} _.,()/–\-]*$/u;
function str(s: string): string {
  // plain text when unambiguous in YAML, otherwise a JSON string (valid YAML double-quoted scalar)
  if (PLAIN.test(s) && !/^(true|false|null|yes|no|on|off|y|n|~)$/i.test(s) && !/^[-+]?[\d._]+([eE][-+]?\d+)?$/.test(s)
    && !/^0[xob]/i.test(s) && !/[:#]/.test(s) && !/^\d{4}-\d\d-\d\d/.test(s) && s.trim() === s && !/^\.(inf|nan)$/i.test(s))
    return s;
  return JSON.stringify(s);
}
function scalar(v: unknown, mm: boolean): string {
  if (typeof v === 'number') return num(v, mm);
  if (typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return 'null';
  return str(String(v));
}
const isScalar = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const isFlat = (v: unknown): v is unknown[] => Array.isArray(v) && v.every(isScalar);
const isFlatMatrix = (v: unknown): v is unknown[][] => Array.isArray(v) && v.length > 0 && v.every(x => isFlat(x) && x.length > 0);
const mmKey = (k: string) => /_mm$/.test(k);

function emit(v: unknown, indent: string, mm: boolean, q: Quantize): string {
  if (isFlat(v)) return `[${v.map(x => scalar(x, mm)).join(', ')}]`;
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return '\n' + v.map(item => {
      if (isScalar(item) || isFlat(item)) return `${indent}- ${emit(item, indent + '  ', mm, q)}`;
      const body = emit(item, indent + '  ', mm, q);
      return `${indent}- ${body.replace(/^\n\s*/, '')}`;
    }).join('\n');
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).filter(k => o[k] !== undefined).sort(byKey);
    if (!keys.length) return '{}';
    return '\n' + keys.map(k => {
      const val = o[k], kmm = q === 'all' || mm || mmKey(k), key = /^[A-Za-z_][A-Za-z0-9_.\-]*$/.test(k) && !/^(true|false|null|y|n|yes|no)$/i.test(k) ? k : JSON.stringify(k);
      if (isScalar(val)) return `${indent}${key}: ${scalar(val, kmm)}`;
      if (isFlatMatrix(val)) return `${indent}${key}:\n${val.map(row => `${indent}  - ${emit(row, '', kmm, q)}`).join('\n')}`;
      const body = emit(val, indent + '  ', kmm, q);
      return `${indent}${key}:${body.startsWith('\n') ? '' : ' '}${body}`;
    }).join('\n');
  }
  return scalar(v, mm);
}

/** Serialize a JSON value as canonical YAML (always ends with a newline). */
export function toCanonicalYaml(value: unknown, opts: CanonicalOptions = {}): string {
  const q = opts.quantize ?? 'mm-keys';
  const header = opts.header ? opts.header.split('\n').map(l => `# ${l}`).join('\n') + '\n' : '';
  const body = emit(value, '', q === 'all', q).replace(/^\n/, '');
  return header + body + '\n';
}

/** Parse YAML with the core schema (no Date / binary magic → strings stay strings). */
export function parseYaml(text: string): Json {
  return (yaml.load(text, { schema: yaml.CORE_SCHEMA }) ?? null) as Json;
}

/** Normalise a value the way a canonical write + read would (quantised numbers, dropped undefined). */
export function canonicalize<T>(value: T, opts: CanonicalOptions = {}): T {
  return parseYaml(toCanonicalYaml(value, opts)) as T;
}
