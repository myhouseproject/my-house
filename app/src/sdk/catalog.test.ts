import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseContractRef, satisfies } from '../contracts/types';
import { BUILTIN_TYPES, createBuiltinRegistry } from './catalog';
import { createRegistry } from './define';
import { deepEqual } from './json';
import { loadParts, migratePart, partRefs, partVersionOf } from './parts';
import { pipelineFixtures } from './pipeline';
import { unknownTypePlugin } from './planned';
import type { ComponentTypePlugin } from './types';

const READY = ['documents', 'survey', 'floorplan', 'model', 'schedule', 'room', 'underlay', 'library', 'photos'];   // R2 – B: library, photos ready (B-07)
const PLANNED = ['section', 'cladding', 'furnishing', 'kitchen', 'bathroom', 'lighting', 'plumbing', 'site', 'garden', 'costs', 'sheet', 'decision', 'render', 'assistant'];

describe('registry', () => {
  const reg = createBuiltinRegistry();
  it('registers every built-in type once', () => {
    expect(reg.list().map(p => p.manifest.id).sort()).toEqual([...READY, ...PLANNED].map(n => 'myhouse.' + n).sort());
  });
  it('ported types are usable, placeholders are planned', () => {
    for (const n of READY) expect(reg.get('myhouse.' + n)!.manifest.maturity).not.toBe('planned');
    for (const n of PLANNED) expect(reg.get('myhouse.' + n)!.manifest.maturity).toBe('planned');
  });
  it('rejects duplicates and invalid manifests', () => {
    expect(() => createRegistry([BUILTIN_TYPES[0], BUILTIN_TYPES[0]])).toThrow(/already registered/);
    expect(() => createRegistry([{ ...BUILTIN_TYPES[0], manifest: { ...BUILTIN_TYPES[0].manifest, version: 'one' } }])).toThrow(/semver/);
  });
  it('indexes commands by type for the bus', () => {
    const cmds = reg.commands();
    expect(cmds.get('survey.addReading')?.plugin.manifest.id).toBe('myhouse.survey');
    expect(cmds.get('floorplan.moveWall')?.command.rights.minRole).toBe('editor');
  });
  it('unknown types load as a read-only planned card', () => {
    const p = unknownTypePlugin('acme.heating');
    expect(p.manifest.maturity).toBe('planned');
    expect(p.commands).toEqual([]);
  });
  it('every type has PL + EN names and a 24×24 stroke icon path', () => {
    for (const p of BUILTIN_TYPES) {
      expect(p.manifest.name.pl && p.manifest.name.en, p.manifest.id).toBeTruthy();
      expect(p.manifest.icon, p.manifest.id).toMatch(/^M[\d\s.,MmLlHhVvCcSsQqTtAaZz+-]+$/);
      for (const n of p.manifest.icon.match(/-?\d+(\.\d+)?/g) ?? []) expect(Math.abs(Number(n)), p.manifest.id).toBeLessThanOrEqual(24);
    }
  });
});

describe('ports and contracts', () => {
  const producers = BUILTIN_TYPES.flatMap(p => p.manifest.ports.outputs.map(o => ({ type: p.manifest.id, port: o.name, ...parseContractRef(o.contract) })));
  it('every input of a non-planned type has a built-in producer', () => {
    const missing: string[] = [];
    for (const p of BUILTIN_TYPES.filter(x => x.manifest.maturity !== 'planned')) for (const i of p.manifest.ports.inputs) {
      const { id, range } = parseContractRef(i.contract);
      if (!producers.some(o => o.id === id && satisfies(o.range, range))) missing.push(`${p.manifest.id}.${i.name} (${i.contract})`);
    }
    expect(missing).toEqual([]);
  });
  it('suggested sources point at existing types and compatible ports', () => {
    const reg = createBuiltinRegistry(), bad: string[] = [];
    for (const p of BUILTIN_TYPES) for (const s of p.manifest.suggestedSources ?? []) {
      const src = reg.get(s.fromType)?.manifest.ports.outputs.find(o => o.name === s.fromPort), inp = p.manifest.ports.inputs.find(i => i.name === s.port);
      if (!src || !inp) { bad.push(`${p.manifest.id}: ${s.fromType}.${s.fromPort} → ${s.port}`); continue; }
      const a = parseContractRef(src.contract), b = parseContractRef(inp.contract);
      if (a.id !== b.id || !satisfies(a.range, b.range)) bad.push(`${p.manifest.id}: ${src.contract} ↛ ${inp.contract}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('producer → consumer fixtures (floorplan → model → schedule / room)', () => {
  it('committed JSON fixtures equal what the producers compute today (run scripts/gen-fixtures.ts after a change)', async () => {
    const live = await pipelineFixtures();
    for (const [path, value] of Object.entries(live)) {
      const committed = JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
      expect(deepEqual(committed, value), path).toBe(true);
    }
  });
});

describe('part load / migrate utilities', () => {
  const survey = createBuiltinRegistry().get('myhouse.survey') as ComponentTypePlugin;
  it('reads versions from PartRef.schema', () => {
    expect(partVersionOf('readings.yaml/2')).toBe(2);
    expect(partVersionOf('myhouse.survey/readings@3')).toBe(3);
    expect(partVersionOf(undefined)).toBe(1);
    expect(partRefs(survey)).toEqual([{ path: 'readings.yaml', schema: 'readings.yaml/2' }]);
  });
  it('migrates a document/2 spec (v1) to readings v2 on load', async () => {
    const legacy = (await survey.fixtures!()).cases[1].component;
    const r = loadParts(survey, legacy);
    expect(r.errors).toEqual([]);
    expect(r.migrated).toEqual(['readings.yaml: 1 → 2']);
    expect((r.parts['readings.yaml'] as { readings: unknown[] }).readings).toEqual([{ key: 'a', label: 'Długość', value_mm: 1200, status: 'measured', expression: '120cm' }]);
  });
  it('refuses newer versions and broken chains', () => {
    const decl = survey.definition.parts['readings.yaml'];
    expect(() => migratePart(decl, {}, 3)).toThrow(/newer/);
    expect(() => migratePart({ ...decl, version: 3 }, {}, 1)).toThrow(/no migration from version 2/);
  });
  it('reports missing parts and schema errors instead of throwing', () => {
    const r = loadParts(survey, { component: { parts: [] } as never, parts: { 'readings.yaml': { readings: [{ key: 'x' }] } } });
    expect(r.errors[0]).toMatch(/readings.yaml/);
  });
});
