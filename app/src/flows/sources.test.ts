import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { applyChangeset } from '../commands/bus';
import type { ProjectState } from '../core/model';
import { sourceCandidates } from './sources';

const registry = createBuiltinRegistry();
const empty = (): ProjectState => ({ workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: {} });
let n = 0;
function run(st: ProjectState, commands: { type: string; target: string; payload: unknown }[]): ProjectState {
  const at = `2026-01-01T00:00:${String(n++ % 60).padStart(2, '0')}Z`;
  const cs = { id: `cs${n}`, label: 'x', author: 'owner', at, commands: commands.map((c, i) => ({ ...c, id: `c${n}-${i}`, author: 'owner', at })) };
  return applyChangeset(st, cs as never, { registry }).state;
}
const create = (id: string, type: string, name = id) => ({ type: 'core.createComponent', target: 'demo/', payload: { id, type, name } });
const connect = (to: string, port: string, from: string, out: string) => ({ type: 'core.connect', target: `demo/${to}`, payload: { connector: { id: `k-${port}-${from}`, target: { port }, source: { component: from, port: out }, policy: 'live' } } });

describe('"Połącz…" source picker', () => {
  const st = run(empty(), [
    create('arkusz', 'myhouse.sheet', 'Arkusz rysunkowy'), create('arkusz-2', 'myhouse.sheet', 'Arkusz rysunkowy 2'),
    create('bib', 'myhouse.library', 'Biblioteka produktów'), create('wyk', 'myhouse.cladding', 'Wykończenia'),
    connect('arkusz-2', 'finishes', 'wyk', 'layout'),
  ]);
  const g = sourceCandidates(st, registry, { component: 'wyk', port: 'products', contract: 'ProductRef@^1' });
  it('lists the truly compatible source first, mapped Tables only in the advanced group', () => {
    expect(g.compatible.map(c => `${c.comp.id}.${c.out.name}`)).toEqual(['bib.products']);
    expect(g.compatible[0].match).toBe('exact');
    expect(g.mapped.map(c => `${c.comp.id}.${c.out.name}`)).toContain('arkusz.index');
    expect(g.mapped.every(c => c.match === 'mapped' && c.out.contract.startsWith('Table@'))).toBe(true);
  });
  it('never offers a source that would close a loop nor the target itself', () => {
    const all = [...g.compatible, ...g.mapped].map(c => c.comp.id);
    expect(all).not.toContain('arkusz-2');   // reads wyk.layout; its Table depends on that input
    expect(all).not.toContain('wyk');
  });
  it('offers Wykończenia for the model\'s finishes although the model feeds it (two-way pair, no port loop)', () => {
    const s2 = run(empty(), [create('rzut', 'myhouse.floorplan'), create('model', 'myhouse.model'), create('wyk', 'myhouse.cladding'),
      connect('model', 'levels', 'rzut', 'level'), connect('wyk', 'surfaces', 'model', 'surfaces')]);
    const fin = sourceCandidates(s2, registry, { component: 'model', port: 'finishes', contract: 'FinishLayout@^1' });
    expect(fin.compatible.map(c => `${c.comp.id}.${c.out.name}`)).toEqual(['wyk.layout']);
    const lv = sourceCandidates(s2, registry, { component: 'model', port: 'levels', contract: 'Geometry.Level@^1' });
    expect(lv.compatible.map(c => c.comp.id)).toEqual(['rzut']);
  });
  it('never lists outputs that neither match nor map', () => {
    const all = [...g.compatible, ...g.mapped];
    expect(all.some(c => c.out.contract.startsWith('PdfDocument'))).toBe(false);
  });
});
