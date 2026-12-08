// H1 wall-type fixes (synthetic plan only): linked-catalog wall types draw and render (B1), the wall Properties list
// them and per-wall layers are editable (B2), mirrored variants count as the same type and the multi-selection
// thickness is the core thickness (M10).
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { demoComponent } from './fixtures';
import { buildModel, linkedTypeDefs, planParts, solveParts, staleCatalogCopies, wallTypeUse } from './plan-model';
import { planProblems } from './compute';
import { wallTypeList, withTypeDefs } from './editor/linkedTypes';
import { PlanProps, layerFields, pickedType, wallTypeOptions, type PlanPropsInput } from './editor/PropsPane';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ResolvedInputs } from '../../sdk';

// a catalog wall type as the Catalog publishes it (TypeLibrary): plaster + 300 masonry core + 260 insulation + render
const CAT = { id: 'sciana-30-silikat-26-eps', name: 'Ściana 1,5 tynk + 30 silikat + 26 EPS + 0,5 tynk', layers: [
  { material: 'tynk-gipsowy', thickness_mm: 15, function: 'finish' }, { material: 'silikat', thickness_mm: 300, function: 'structure' },
  { material: 'eps', thickness_mm: 260, function: 'insulation' }, { material: 'tynk-cienkowarstwowy', thickness_mm: 5, function: 'finish' }] };
const lib = (wallTypes: unknown[]): ResolvedInputs => ({ wallTypes: [{ connectorId: 'c-wallTypes-cat', payload: { wallTypes, slabTypes: [], openingTypes: [] } }] });
const INPUTS = lib([CAT]);
const base = (): LoadedComponent => demoComponent(floorplan, 'plan-h1');
const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(floorplan, c, type, payload as never) });
const draw = (c: LoadedComponent, type: string, inputs = INPUTS) => {
  const cmd = withTypeDefs({ type: 'floorplan.addWall', payload: { id: 'Z9', kind: 'exterior', type, a: [0, -3000], b: [4000, -3000] } }, c.parts, inputs);
  return run(c, cmd.type, cmd.payload);
};

describe('B1 – a linked catalog wall type draws and renders', () => {
  it('without the type definition the command fails as reported (commands have no inputs)', () => {
    expect(() => run(base(), 'floorplan.addWall', { kind: 'exterior', type: `${CAT.id}~`, a: [0, -3000], b: [4000, -3000] })).toThrow(/Unknown wall type/);
  });
  it('the editor sends the catalog definition along; the wall has the catalog layers and thickness', () => {
    for (const id of [CAT.id, `${CAT.id}~`]) {
      const c = draw(base(), id);
      const t = planParts(c.parts).walls.types.find(x => x.id === CAT.id)!;
      expect(t).toMatchObject({ source: 'catalog', priority: 30 });
      expect(planParts(c.parts).walls.types.some(x => x.id === `${CAT.id}~`)).toBe(false);   // the mirror is derived
      const w = solveParts(c.parts, c.component.settings, INPUTS).solution.walls.find(x => x.id === 'Z9')!;
      expect(w.thickness.v).toBe(580);
      expect(w.layers.map(l => [l.fn, l.thickness.v])).toEqual(id.endsWith('~')
        ? [['finish', 5], ['insulation', 260], ['core', 300], ['finish', 15]]
        : [['finish', 15], ['core', 300], ['insulation', 260], ['finish', 5]]);
      // the link removed: the plan copy still renders the same wall
      expect(solveParts(c.parts, c.component.settings).solution.walls.find(x => x.id === 'Z9')!.thickness.v).toBe(580);
    }
  });
  it('a plan copy of a catalog type follows later changes in the catalog', () => {
    const c = draw(base(), CAT.id);
    const thicker = lib([{ ...CAT, layers: CAT.layers.map(l => (l.function === 'insulation' ? { ...l, thickness_mm: 300 } : l)) }]);
    expect(buildModel(c.parts, c.component.settings, thicker).model.types.find(t => t.id === CAT.id)!.layers.map(l => l.thickness.value)).toEqual([15, 300, 300, 5]);
  });
  it('a catalog edit then an unlink keeps the current build-up (the copy is refreshed, never reverted)', () => {
    const c = draw(base(), CAT.id);                                   // 15 + 300 + 260 + 5 = 580
    const edited = lib([{ ...CAT, layers: CAT.layers.map(l => (l.function === 'insulation' ? { ...l, thickness_mm: 235 } : l)) }]);
    const wall = (x: LoadedComponent, id: string, inputs?: ResolvedInputs) => solveParts(x.parts, x.component.settings, inputs).solution.walls.find(w => w.id === id)!.thickness.v;
    expect(wall(c, 'Z9', edited)).toBe(555);
    expect(staleCatalogCopies(c.parts, edited)).toEqual([CAT.id]);
    // an untouched wall: a "To consider" remark whose fix refreshes the copy
    const sol = solveParts(c.parts, c.component.settings, edited).solution;
    const remark = planProblems({ componentId: 'plan-h1', workspace: 'demo' }, c.parts, sol).find(p => p.id === 'catalog-copy-Z9')!;
    expect(remark).toMatchObject({ severity: 'info', basis: { kind: 'practice' } });
    const fixed = run(c, remark.fix!.command.type, remark.fix!.command.payload);
    expect(staleCatalogCopies(fixed.parts, edited)).toEqual([]);
    expect(wall(fixed, 'Z9')).toBe(555);                              // unlinked: still 555
    expect(planProblems({ componentId: 'plan-h1', workspace: 'demo' }, fixed.parts, solveParts(fixed.parts, fixed.component.settings, edited).solution).some(p => p.id === 'catalog-copy-Z9')).toBe(false);
    // drawing another wall of the type also refreshes the copy (the editor sends the current definition)
    const cmd = withTypeDefs({ type: 'floorplan.addWall', payload: { id: 'Z10', kind: 'exterior', type: CAT.id, a: [0, -6000], b: [4000, -6000] } }, c.parts, edited);
    expect((cmd.payload as { typeDefs?: unknown[] }).typeDefs).toHaveLength(1);
    const d = run(c, cmd.type, cmd.payload);
    expect([wall(d, 'Z9'), wall(d, 'Z10')]).toEqual([555, 555]);
    // the plan's own types are never replaced by a catalog definition
    const own = run(base(), 'floorplan.upsertWallType', { type: { id: CAT.id, name: 'Mine', priority: 30, layers: [{ name: 'core', material: 'x', thickness: 250, fn: 'core' }] } });
    expect(linkedTypeDefs([CAT.id], own.parts, INPUTS)).toEqual([]);
    const forced = run(own, 'floorplan.setWallType', { wall: 'P1', type: CAT.id, typeDefs: linkedTypeDefs([CAT.id], base().parts, INPUTS) });
    expect(planParts(forced.parts).walls.types.find(t => t.id === CAT.id)!.name).toBe('Mine');
  });
  it('typeDefs only for catalog types not yet in the plan; other commands untouched', () => {
    const c = base();
    expect(linkedTypeDefs(['DZ-12', 'nope'], c.parts, INPUTS)).toEqual([]);
    expect(linkedTypeDefs([`${CAT.id}~`, CAT.id], c.parts, INPUTS).map(d => d.id)).toEqual([CAT.id]);
    expect(linkedTypeDefs([CAT.id], draw(c, CAT.id).parts, INPUTS)).toEqual([]);
    const setType = withTypeDefs({ type: 'floorplan.setWallType', payload: { wall: 'P1', type: CAT.id } }, c.parts, INPUTS);
    expect((setType.payload as { typeDefs?: unknown[] }).typeDefs).toHaveLength(1);
    const other = { type: 'floorplan.moveWall', payload: { wall: 'P1', delta: 10 } };
    expect(withTypeDefs(other, c.parts, INPUTS)).toBe(other);
    // setWallType with the catalog type works on an existing wall (P1 keeps its own measured core thickness)
    const d = run(c, setType.type, setType.payload);
    const p1 = solveParts(d.parts, d.component.settings, INPUTS).solution.walls.find(x => x.id === 'P1')!;
    expect(p1.type).toBe(CAT.id);
    expect(p1.layers.map(l => l.fn)).toEqual(['finish', 'core', 'insulation', 'finish']);
  });
  it('the use of a catalog type: stated (TypeLibrary 1.2), from the name, or from the build-up', () => {
    expect(wallTypeUse({ ...CAT })).toBe('exterior');                              // insulation on a 300 core
    expect(wallTypeUse({ ...CAT, use: 'interior' })).toBe('interior');
    expect(wallTypeUse({ id: 'x', name: 'Ściana 12 silikat', layers: [{ material: 's', thickness_mm: 120, function: 'structure' }] })).toBe('partition');
    expect(wallTypeUse({ id: 'x', name: 'Ściana 24 silikat', layers: [{ material: 's', thickness_mm: 240, function: 'structure' }] })).toBe('interior');
    expect(wallTypeUse({ id: 'x', name: 'Ściana 44 ceramika', layers: [{ material: 'c', thickness_mm: 440, function: 'structure' }] })).toBe('exterior');
    expect(wallTypeUse({ id: 'x', name: 'Partition next to bathroom', layers: [{ material: 's', thickness_mm: 240, function: 'structure' }] })).toBe('partition');
  });
});

describe('B2 – wall Properties list linked catalog types; per-wall layers', () => {
  it('the type list holds plan, catalog and default types; options are named, one per type (no bare ids, no mirrors)', () => {
    const c = draw(base(), `${CAT.id}~`);
    const list = wallTypeList(c.parts, INPUTS);
    expect(list.some(t => t.id === CAT.id && t.kind === 'exterior' && t.thickness === 580)).toBe(true);
    expect(list.some(t => t.id === 'DZ-12')).toBe(true);
    const opts = wallTypeOptions(list, `${CAT.id}~`);
    expect(opts.filter(o => o.value === CAT.id)).toHaveLength(1);
    expect(opts.find(o => o.value === CAT.id)!.label).toMatch(/^Ściana 1,5 tynk \+ 30 silikat .* – 580 mm$/);
    expect(opts.some(o => o.value.endsWith('~'))).toBe(false);
    expect(wallTypeOptions([], 'gone').at(-1)!.label).toBe('Unknown type (gone)');
  });
  it('picking a type keeps the wall\'s mirrored orientation', () => {
    expect(pickedType('DZ-12', 'DZ-10')).toBe('DZ-10');
    expect(pickedType('DZ-12~', 'DZ-10')).toBe('DZ-10~');
    expect(pickedType('DZ-12~', 'DZ-12')).toBe('DZ-12~');
  });
  it('per-wall layer fields address the outermost layer of each function per side (setLayer keys)', () => {
    const c = draw(base(), CAT.id);
    const w = solveParts(c.parts, c.component.settings, INPUTS).solution.walls.find(x => x.id === 'Z9')!;
    const f = layerFields(w.layers);
    expect(f.map(x => [x.key, x.value])).toEqual([['finish:-1', 15], ['finish:1', 5], ['insulation:1', 260]]);
    // 300 core + 220 insulation on this wall only
    const d = run(run(c, 'floorplan.setThickness', { wall: 'Z9', value: 300 }), 'floorplan.setLayer', { wall: 'Z9', key: 'insulation:1', value: 220 });
    expect(solveParts(d.parts, d.component.settings, INPUTS).solution.walls.find(x => x.id === 'Z9')!.thickness.v).toBe(540);
  });
});

describe('M10 – several walls: core thickness, mirrored variants are the same type', () => {
  const props = (c: LoadedComponent, selection: string[], inputs: ResolvedInputs = {}): PlanPropsInput => ({
    sol: solveParts(c.parts, c.component.settings, inputs).solution, params: new Map(), selection, locale: 'en', mode: 'basic', units: 'mm', readOnly: false,
    emit: () => {}, send: () => {}, select: () => {}, heights: [], roomMeta: () => ({ use: '' }), north: { deg: 0 }, wallTypes: wallTypeList(c.parts, inputs),
  });
  it('shows the shared type (X and X~) and the core thickness it writes, with the total as a hint', () => {
    let c = run(base(), 'floorplan.addWall', { id: 'A1', kind: 'partition', type: 'DZ-12', a: [0, -3000], b: [3000, -3000] });
    c = run(c, 'floorplan.addWall', { id: 'A2', kind: 'partition', type: 'DZ-12~', a: [0, -5000], b: [3000, -5000] });
    const html = renderToStaticMarkup(createElement(PlanProps, props(c, ['A1', 'A2'])));
    expect(html).not.toContain('— mixed —');
    expect(html).toMatch(/<option value="DZ-12" selected="">/);
    expect(html).toContain('Core thickness');
    expect(html).not.toMatch(/>Thickness</);
    const sol = props(c, []).sol, a1 = sol.walls.find(w => w.id === 'A1')!;
    const core = a1.layers.filter(l => l.fn === 'core').reduce((s, l) => s + l.thickness.v, 0);
    expect(html).toMatch(new RegExp(`data-testid="fp-multi-core"[^>]*value="${core}"|value="${core}"[^>]*data-testid="fp-multi-core"`));
    expect(html).toContain(`Total thickness with finishes: ${a1.thickness.v} mm`);
  });
  it('the single-wall Properties offer a linked catalog type by name and its layers', () => {
    const c = draw(base(), CAT.id);
    const html = renderToStaticMarkup(createElement(PlanProps, props(c, ['Z9'], INPUTS)));
    expect(html).toMatch(new RegExp(`<option value="${CAT.id}" selected="">Ściana 1,5 tynk`));
    expect(html).toContain('data-testid="fp-layer-insulation:1"');
  });
});
