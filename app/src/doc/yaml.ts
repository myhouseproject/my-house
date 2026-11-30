// Kanoniczny zapis projektu jako folder YAML (§8.2): stała kolejność kluczy, liczby do 0,1 mm,
// krótkie listy liczb w jednej linii. Ten sam dokument → te same bajty (czytelny diff w PR).
import yaml from 'js-yaml';
import { Doc } from './schema';

export const PROJECT_FILES = ['project.yaml', 'workspace.yaml', 'specs.yaml', 'walls.yaml', 'openings.yaml', 'rooms.yaml', 'issues.yaml'] as const;
export type ProjectFiles = Record<(typeof PROJECT_FILES)[number], string>;

// Kolejność kluczy: najpierw te z listy, potem pozostałe alfabetycznie.
const ORDER = ['schema', 'workspaces', 'items', 'id', 'group', 'name', 'number', 'type', 'kind', 'workspace', 'folder', 'description', 'folders', 'planned', 'settings', 'files', 'path', 'size', 'mime', 'added', 'sources', 'inputs', 'refreshed', 'source', 'evidence', 'measurements', 'key', 'level', 'axis', 'host', 'label', 'pin',
  'value', 'status', 'datum', 'intent', 'expression', 'source_id', 'by', 'on', 'note', 'claims',
  'line', 'thickness', 'start', 'end', 'at', 'attach', 'wall', 'side', 'along', 'width', 'sill', 'head',
  'c', 'bind', 'edges', 'vertices_mm', 'footprint_mm', 'reason', 'rooms', 'reported_area_m2', 'clear_height_mm',
  'z_bottom_mm', 'z_top_mm', 'elevation_mm', 'ceiling_mm', 'wall_top_mm', 'slab_thickness_mm', 'units',
  'topic', 'priority', 'observation', 'handling', 'project', 'levels', 'provenance', 'source_status', 'source'];
const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };

function num(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
}
function str(s: string): string {
  // zwykły tekst bez cudzysłowów, gdy jest jednoznaczny w YAML; inaczej JSON (poprawny YAML)
  if (/^[\p{L}\p{N}_][\p{L}\p{N} _.,()/–\-]*$/u.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s) && !/^[-+]?[\d.]+([eE][-+]?\d+)?$/.test(s) && !/[:#]/.test(s) && !/^\d{4}-\d\d-\d\d/.test(s) && s.trim() === s)
    return s;
  return JSON.stringify(s);
}
function scalar(v: unknown): string {
  if (typeof v === 'number') return num(v);
  if (typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return 'null';
  return str(String(v));
}
const isScalar = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const isFlat = (v: unknown): v is unknown[] => Array.isArray(v) && v.every(isScalar);
const isFlatMatrix = (v: unknown): v is unknown[][] => Array.isArray(v) && v.length > 0 && v.every(isFlat);

function emit(v: unknown, indent: string): string {
  if (isFlat(v)) return `[${v.map(scalar).join(', ')}]`;
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return '\n' + v.map(item => {
      if (isScalar(item) || isFlat(item)) return `${indent}- ${emit(item, indent + '  ')}`;
      const body = emit(item, indent + '  ');
      return `${indent}- ${body.replace(/^\n\s*/, '')}`;
    }).join('\n');
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).filter(k => (v as Record<string, unknown>)[k] !== undefined)
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    if (!keys.length) return '{}';
    return '\n' + keys.map(k => {
      const val = (v as Record<string, unknown>)[k];
      if (isScalar(val)) return `${indent}${k}: ${scalar(val)}`;
      if (isFlatMatrix(val)) return `${indent}${k}:\n${val.map(row => `${indent}  - ${emit(row, '')}`).join('\n')}`;
      const body = emit(val, indent + '  ');
      return `${indent}${k}:${body.startsWith('\n') ? '' : ' '}${body}`;
    }).join('\n');
  }
  return scalar(v);
}

const HEADER = '# Plik projektu my-house (myhouse.document/2). Zapisywany przez aplikację – kolejność i format są kanoniczne.\n';

export function toFiles(doc: Doc): ProjectFiles {
  const file = (body: unknown) => HEADER + emit(body, '').replace(/^\n/, '') + '\n';
  return {
    'project.yaml': file({ schema: doc.schema, project: doc.project, levels: doc.levels }),
    'workspace.yaml': file({ workspaces: doc.workspaces, items: doc.items }),
    'specs.yaml': file({ specs: doc.specs }),
    'walls.yaml': file({ walls: doc.walls, frozen_walls: doc.frozen_walls }),
    'openings.yaml': file({ openings: doc.openings }),
    'rooms.yaml': file({ rooms: doc.rooms }),
    'issues.yaml': file({ issues: doc.issues }),
  };
}

export function fromFiles(files: Partial<ProjectFiles>): Doc {
  const load = (name: (typeof PROJECT_FILES)[number]) => (yaml.load(files[name] ?? '') ?? {}) as Record<string, unknown>;
  const p = load('project.yaml'), w = load('walls.yaml');
  return Doc.parse({
    schema: p.schema, project: p.project, levels: p.levels,
    walls: w.walls ?? [], frozen_walls: w.frozen_walls ?? [],
    openings: load('openings.yaml').openings ?? [], rooms: load('rooms.yaml').rooms ?? [],
    issues: load('issues.yaml').issues ?? [],
    workspaces: load('workspace.yaml').workspaces ?? [], items: load('workspace.yaml').items ?? [], specs: load('specs.yaml').specs ?? [],
  });
}
