// House test fixes: Catalog wall types usable for drawing, per-wall insulation thickness, U-value check.
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { demoComponent, legacyParts, legacyRefs } from './fixtures';
import { planParts, solveParts } from './plan-model';
import { loadParts } from '../../sdk';
import { thermalProblems } from './compute';
import { lambdaOf, wallU } from '../../kernel/thermal';
import { layerFields } from './editor/PropsPane';

const base = (): LoadedComponent => { const c = demoComponent(floorplan, 'p', legacyParts(), legacyRefs(floorplan)); return { ...c, parts: loadParts(floorplan, c).parts }; };
const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(floorplan, c, type, payload as never, {}) });
const sol = (c: LoadedComponent) => solveParts(c.parts, c.component.settings).solution;
// a Catalog type (not in the default library): silikat 24 + EPS graphite 25 (λ 0.031)
const CAT = { id: 'CAT-SIL24-G25', name: 'Ściana 24 silikat + 25 EPS grafit', priority: 30, layers: [
  { name: 'tynk', material: 'tynk-gipsowy', thickness: 15, fn: 'finish' as const }, { name: 'mur', material: 'silikat', thickness: 240, fn: 'core' as const },
  { name: 'ocieplenie', material: 'eps-grafit', thickness: 250, fn: 'insulation' as const }, { name: 'tynk', material: 'tynk-cienkowarstwowy', thickness: 5, fn: 'finish' as const }] };

describe('Catalog wall types in the floor plan', () => {
  it('addWall with a Catalog type copies its definition into the plan', () => {
    const c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: CAT.id, a: [0, -2000], b: [4000, -2000], typeDef: CAT });
    const t = planParts(c.parts).walls.types.find(x => x.id === CAT.id)!;
    expect(t).toMatchObject({ id: CAT.id, source: 'library', priority: 30 });
    expect(t.layers.map(l => l.thickness.value)).toEqual([15, 240, 250, 5]);
    const w = sol(c).walls.at(-1)!;
    expect(w.thickness.v).toBe(510);
    expect(sol(c).problems.map(p => p.code)).not.toContain('unknown-type');
  });
  it('the mirrored variant of a Catalog type works on first use', () => {
    const c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: `${CAT.id}~`, a: [0, -2000], b: [4000, -2000], typeDef: CAT });
    const ids = planParts(c.parts).walls.types.map(x => x.id);
    expect(ids).toContain(CAT.id); expect(ids).toContain(`${CAT.id}~`);
    expect(sol(c).walls.at(-1)!.layers.map(l => l.thickness.v)).toEqual([5, 250, 240, 15]);
  });
  it('setWallType switches an existing wall to a Catalog type', () => {
    const c = run(base(), 'floorplan.setWallType', { wall: 'N', type: CAT.id, typeDef: CAT });
    const w = sol(c).walls.find(x => x.id === 'N')!;
    expect(w.type.replace(/~$/, '')).toBe(CAT.id);
    expect(w.layers.find(l => l.fn === 'insulation')!.thickness.v).toBe(250);   // per-wall overrides of N (measured core) stay
  });
  it('without its definition an unknown type is still refused', () => {
    expect(() => run(base(), 'floorplan.addWall', { kind: 'exterior', type: CAT.id, a: [0, -2000], b: [4000, -2000] })).toThrow(/Unknown wall type/);
  });
  it('a Catalog type with the id of a default type wins over the default', () => {
    const def = { ...CAT, id: 'ZW-SIL24-EPS15' };
    const c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: def.id, a: [0, -2000], b: [4000, -2000], typeDef: def });
    expect(planParts(c.parts).walls.types.find(x => x.id === def.id)!.layers.map(l => l.thickness.value)).toEqual([15, 240, 250, 5]);
  });
});

describe('per-wall insulation thickness', () => {
  it('layerFields lists insulation and both finishes; setLayer changes one wall only', () => {
    let c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: 'ZW-SIL24-EPS15', a: [0, -2000], b: [4000, -2000] });
    const id = sol(c).walls.at(-1)!.id;
    const rows = layerFields(sol(c).walls.at(-1)!.layers);
    expect(rows.map(r => [r.key, r.label])).toEqual([['finish:-1', 'Finish (side 1)'], ['insulation:1', 'Insulation'], ['finish:1', 'Finish (side 2)']]);
    c = run(c, 'floorplan.setLayer', { wall: id, key: 'insulation:1', value: 255 });
    const w = sol(c).walls.find(x => x.id === id)!;
    expect(w.layers.find(l => l.fn === 'insulation')!.thickness.v).toBe(255);
    expect(w.thickness.v).toBe(15 + 240 + 255 + 5);
  });
});

describe('U-value of exterior walls', () => {
  it('λ by material name: default library names and Catalog ids', () => {
    expect(lambdaOf('styropian EPS / wełna mineralna')).toBe(0.04);
    expect(lambdaOf('eps-grafit')).toBe(0.031);
    expect(lambdaOf('beton komórkowy')).toBe(0.16);
    expect(lambdaOf('tynk gipsowy')).toBe(0.4);
    expect(lambdaOf('pustak ceramiczny szlifowany')).toBeUndefined();   // product-specific
    expect(lambdaOf('mur')).toBeUndefined();
  });
  it('ISO 6946 sum: silikat 24 + EPS 20 ≈ 0.18, + EPS 15 ≈ 0.23', () => {
    const L = (ins: number) => [{ material: 'tynk gipsowy', fn: 'finish' as const, thickness_mm: 15 }, { material: 'silikat', fn: 'core' as const, thickness_mm: 240 },
      { material: 'styropian EPS', fn: 'insulation' as const, thickness_mm: ins }, { material: 'tynk cienkowarstwowy', fn: 'finish' as const, thickness_mm: 5 }];
    expect(wallU(L(200)).u).toBeCloseTo(0.177, 3);
    expect(wallU(L(150)).u).toBeCloseTo(0.228, 3);
    expect(wallU([{ material: '???', fn: 'core', thickness_mm: 200 }])).toEqual({ missing: ['???'] });
  });
  it('flags an exterior wall above 0.20 as To fix, and clears it when the insulation gets thicker', () => {
    let c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: 'ZW-SIL24-EPS15', a: [0, -2000], b: [4000, -2000] });
    const id = sol(c).walls.at(-1)!.id, urn = (x: string) => x;
    const mine = () => thermalProblems(sol(c), 'p', urn).filter(p => p.urn === id);
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({ id: `wall-u-${id}`, severity: 'warning', basis: { kind: 'regulation' } });
    c = run(c, 'floorplan.setLayer', { wall: id, key: 'insulation:1', value: 200 });
    expect(mine()).toHaveLength(0);
  });
  it('unknown λ: one To consider per wall type, never a guessed U', () => {
    const c = run(run(base(), 'floorplan.addWall', { kind: 'exterior', type: 'ZW-CER44', a: [0, -2000], b: [4000, -2000] }),
      'floorplan.addWall', { kind: 'exterior', type: 'ZW-CER44', a: [0, -3000], b: [4000, -3000] });
    const u = thermalProblems(sol(c), 'p', x => x).filter(p => p.id.startsWith('wall-u-unknown-ZW-CER44'));
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ severity: 'info', basis: { kind: 'practice' } });
    expect(String(u[0].message)).toContain('2 exterior walls');
  });
});

describe('review fixes', () => {
  it('a Catalog type without a structure layer can be drawn (the solver takes the thickest layer as core)', () => {
    const gk = { id: 'scianka-gk-10', name: 'Ścianka g-k 10', priority: 10, layers: [
      { name: 'gk', material: 'plyta-gk', thickness: 12.5, fn: 'finish' as const }, { name: 'wełna', material: 'welna-mineralna', thickness: 75, fn: 'insulation' as const }, { name: 'gk', material: 'plyta-gk', thickness: 12.5, fn: 'finish' as const }] };
    const c = run(base(), 'floorplan.addWall', { kind: 'partition', type: gk.id, a: [0, -2000], b: [4000, -2000], typeDef: gk });
    expect(sol(c).walls.at(-1)!.thickness.v).toBe(100);
    expect(sol(c).problems.map(p => p.code)).toContain('type-no-core');
  });
  it('a layer without a function (arrives as air) uses its material λ, a real air gap stays R 0.18', () => {
    const core = { material: 'silikat', fn: 'core' as const, thickness_mm: 240 };
    expect(wallU([core, { material: 'eps', fn: 'air', thickness_mm: 200 }]).u).toBeCloseTo(1 / (0.17 + 0.24 / 0.56 + 5), 3);
    expect(wallU([core, { material: 'pustka-powietrzna', fn: 'air', thickness_mm: 40 }]).u).toBeCloseTo(1 / (0.17 + 0.24 / 0.56 + 0.18), 3);
  });
  it('switching to the mirrored type moves the insulation change to the other side, no phantom layer', () => {
    let c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: 'ZW-SIL24-EPS15', a: [0, -2000], b: [4000, -2000] });
    const id = sol(c).walls.at(-1)!.id;
    c = run(c, 'floorplan.setLayer', { wall: id, key: 'insulation:1', value: 250 });
    c = run(c, 'floorplan.setWallType', { wall: id, type: 'ZW-SIL24-EPS15~' });
    const w = sol(c).walls.find(x => x.id === id)!;
    expect(w.layers.filter(l => l.fn === 'insulation').map(l => l.thickness.v)).toEqual([250]);
    expect(w.thickness.v).toBe(15 + 240 + 250 + 5);
  });
  it('a change to a layer the new type does not have is dropped', () => {
    let c = run(base(), 'floorplan.addWall', { kind: 'exterior', type: 'ZW-SIL24-EPS15', a: [0, -2000], b: [4000, -2000] });
    const id = sol(c).walls.at(-1)!.id;
    c = run(c, 'floorplan.setLayer', { wall: id, key: 'insulation:1', value: 250 });
    c = run(c, 'floorplan.setWallType', { wall: id, type: 'ZW-CER44' });
    expect(sol(c).walls.find(x => x.id === id)!.layers.some(l => l.fn === 'insulation')).toBe(false);
  });
  it('layerFields follows the kernel zones in a split core (insulation between two structure layers is zone +1)', () => {
    const cell = (v: number) => ({ v, status: 'project' as const });
    const L = (fn: 'core' | 'insulation' | 'finish', t: number) => ({ name: fn, material: fn, fn, thickness: cell(t), outline: [] });
    expect(layerFields([L('finish', 15), L('core', 240), L('insulation', 100), L('core', 120)] as never).map(r => r.key)).toEqual(['finish:-1', 'insulation:1']);
  });
});

describe('garage walls', () => {
  it('an exterior wall of a garage above 0.20 is To consider, not To fix', () => {
    let c = base();
    for (const w of ['N', 'S', 'W', 'E']) c = run(c, 'floorplan.setWallType', { wall: w, type: 'ZW-SIL24-EPS15' });
    const before = thermalProblems(sol(c), 'p', x => x).filter(p => p.id.startsWith('wall-u-') && !p.id.includes('unknown'));
    expect(before.every(p => p.severity === 'warning')).toBe(true);
    c = run(c, 'floorplan.setRoom', { room: 'R01', name: 'Garaż' });
    const after = thermalProblems(sol(c), 'p', x => x).filter(p => p.id.startsWith('wall-u-') && !p.id.includes('unknown'));
    expect(after.some(p => p.severity === 'info' && p.basis?.kind === 'practice')).toBe(true);
    expect(after.length).toBe(before.length);
  });
});
