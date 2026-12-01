// Synthetic legacy project (myhouse.document/2 + sources manifest) for tests. Entirely invented:
// no real address, prices, photos or measurements of the owner's house.
import type { Doc, Wall } from '../doc/schema';
import { param } from '../doc/schema';
import { toFiles, type ProjectFiles } from '../doc/yaml';
import { utf8 } from '../store/bytes';

const prov = { status: 'project' as const, source_id: 'plan-a' };

function wall(id: string, axis: 'x' | 'y', line: number, from: number, to: number): Wall {
  return { id, group: id.split('.')[0], kind: 'wall_core', level: 'L0', axis, line: param(line, 'project', { source_id: 'plan-a' }), thickness: param(200, 'project'),
    start: { at: from }, end: { at: to }, z_bottom_mm: 0, z_top_mm: 2700, provenance: prov };
}

export function syntheticDoc(): Doc {
  return {
    schema: 'myhouse.document/2',
    project: { id: 'sample-house', name: 'Sample cottage', units: 'mm' },
    levels: [{ id: 'L0', name: 'Ground', elevation_mm: 0, ceiling_mm: 2500, wall_top_mm: 2700, slab_thickness_mm: 200 }],
    walls: [wall('W1.1', 'x', 0, 0, 6000), wall('W2.1', 'y', 6000, 0, 4000), wall('W3.1', 'x', 4000, 0, 6000), wall('W4.1', 'y', 0, 0, 4000)],
    frozen_walls: [],
    openings: [{ id: 'D1', type: 'door', level: 'L0', host: 'W1.1', along: param(1200.04, 'measured', { expression: '120cm' }), width: param(900, 'ordered'),
      sill: param(0, 'project'), head: param(2050, 'project'), label: 'Front door', rooms: [1], provenance: prov }],
    rooms: [{ id: 'R1', number: 1, name: 'Living room', level: 'L0',
      edges: [{ axis: 'x', c: 100, bind: { wall: 'W4.1', side: 1 } }, { axis: 'y', c: 100 }, { axis: 'x', c: 5900 }, { axis: 'y', c: 3900 }],
      vertices_mm: [[100, 100], [5900, 100], [5900, 3900], [100, 3900]], reported_area_m2: 22.04, clear_height_mm: 2500, provenance: prov }],
    issues: [{ id: 'U1', topic: 'Chain check', priority: 'check', observation: 'Totals differ by 1 cm.', handling: 'Both kept.' }],
    workspaces: [{ id: 'sample', name: 'Sample cottage', description: 'Synthetic test project.', folders: ['Evidence'] }],
    items: [
      { id: 'src-plans', name: 'Plans (PDF)', type: 'documents', workspace: 'sample', folder: 'Evidence', sources: ['plan-a', 'plan-gone', 'note-1'],
        files: [{ path: 'sources/uploads/sample/src-plans/extra.png', name: 'extra.png', size: 4, mime: 'image/png', added: '2026-02-01' }] },
      { id: 'src-sketch', name: 'Sketch', type: 'documents', workspace: 'sample', sources: ['sketch-1'] },
      { id: 'spec-base', name: 'Parameters', type: 'survey', workspace: 'sample', inputs: ['src-plans'], refreshed: { inputs: 'aaaa0001', on: '2026-02-02' } },
      { id: 'spec-room', name: 'Room survey', type: 'survey', workspace: 'sample', inputs: ['src-sketch'], refreshed: { inputs: 'aaaa0002', on: '2026-02-02' } },
      { id: 'plan-ground', name: 'Ground plan', type: 'floorplan', workspace: 'sample', inputs: ['spec-base', 'spec-room'], refreshed: { inputs: 'aaaa0003', on: '2026-02-02' } },
      { id: 'model-house', name: 'Building model', type: 'model', workspace: 'sample', inputs: ['plan-ground'], refreshed: { inputs: 'aaaa0004', on: '2026-02-02' } },
      { id: 'semantic', name: 'Area schedule', type: 'schedule', workspace: 'sample', inputs: ['model-house'], refreshed: { inputs: 'aaaa0005', on: '2026-02-02' } },
      { id: 'room-r1', name: 'Room sheet R1', type: 'room', workspace: 'sample', settings: { room: 'R1' }, inputs: ['model-house', 'spec-room'], refreshed: { inputs: 'aaaa0006', on: '2026-02-02' } },
      { id: 'site', name: 'Plot', type: 'site', workspace: 'sample', planned: true, inputs: ['src-plans'] },
      { id: 'garden', name: 'Garden', type: 'garden', workspace: 'sample', planned: true, inputs: ['site'] },
    ],
    specs: [
      { id: 'spec-room', source: 'sketch-1', evidence: 'sources/photos/sketch.jpg', note: 'Finished dimensions in cm.', measurements: [
        { key: 'r1_width_mm', label: 'R1 width', value: 5800, status: 'measured', expression: '580cm', pin: [12.5, 40] },
        { key: 'r1_height_mm', label: 'R1 height', value: 2500, status: 'to_verify' },
      ] },
      { id: 'spec-base', source: 'plan-a', measurements: [{ key: 'ceiling_mm', label: 'Ceiling', value: 2500, status: 'project' }] },
    ],
  };
}

/** Synthetic legacy files: sources/manifest.yaml and the binaries it points at. */
export const SYNTHETIC_FILES: Record<string, Uint8Array> = {
  'sources/documents/plan-a.pdf': utf8('%PDF-1.4 synthetic plan\n'),
  'sources/photos/sketch.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
  'sources/uploads/sample/src-plans/extra.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  'notes/readme.md': utf8('# notes\n'),
};

export function syntheticManifest(sha: (path: string) => string): string {
  return `schema_version: 1
sources:
  plan-a:
    kind: file
    availability: repository
    path: sources/documents/plan-a.pdf
    original_name: Plan A.pdf
    sha256: ${sha('sources/documents/plan-a.pdf')}
    status: project
    note: Synthetic plan.
  plan-gone:
    kind: file
    availability: external
    original_name: missing.pdf
    status: project
  sketch-1:
    kind: file
    availability: repository
    path: sources/photos/sketch.jpg
    sha256: ${sha('sources/photos/sketch.jpg')}
    status: measured
  note-1:
    kind: file
    availability: repository
    path: notes/readme.md
    sha256: deadbeef
    status: derived
  statement-1:
    kind: user_statement
    availability: unavailable
    status: assumed
`;
}

export function syntheticProjectFiles(): ProjectFiles { return toFiles(syntheticDoc()); }
