// E11-F03-S01: posts and columns – placed on a level, square or round, timber / steel / concrete, up to the top of
// the level's walls unless a height is given; one command each, ids unique across the model.
import { describe, expect, it } from 'vitest';
import { attic, groundFloor } from '../../kernel/building/fixtures';
import type { ApplyContext, Parts } from '../../sdk';
import { putColumn, putRailing, removeElement } from './commands';
import { MODEL, emptyModel, type ModelColumn, type ModelPart } from './model';
import { buildScene } from './scene3d';

const [l0, l1] = [groundFloor(), attic()];
const post: ModelColumn = { id: 'C1', level: l0.level.id, at: [12000, 3000], shape: 'square', size_mm: 150, material: 'timber' };

describe('posts: scene', () => {
  const building = { levels: [l0, l1], problems: [] } as never;
  const urn = (_l: string, e: string) => `w/m#${e}`;
  it('a square timber post up to the top of the walls; a round concrete column of a given height', () => {
    const scene = buildScene({ building, urn, cut: null, columns: [post, { ...post, id: 'C2', shape: 'round', size_mm: 300, material: 'concrete', height_mm: 2600 }] });
    const c1 = scene.nodes.find(n => n.element === 'w/m#C1')!, c2 = scene.nodes.find(n => n.element === 'w/m#C2')!;
    expect(c1.material).toBe('post_timber');
    expect(c1.geometry).toMatchObject({ kind: 'extrusion', z0: l0.level.elevation.v / 1000, z1: (l0.level.elevation.v + l0.level.wallTop.v) / 1000 });
    expect(c2.geometry.kind === 'extrusion' && c2.geometry.outline.length).toBe(16);
    expect(c2.geometry).toMatchObject({ z1: (l0.level.elevation.v + 2600) / 1000 });
    expect(scene.materials.map(m => m.id)).toEqual(expect.arrayContaining(['post_timber', 'post_concrete']));
  });
});

describe('posts: commands', () => {
  const ctx = { at: '2026-12-09T00:00:00Z', author: 't' } as unknown as ApplyContext;
  const run = <P,>(c: { apply: (ctx: ApplyContext, parts: Readonly<Parts>, p: P) => { parts: Parts } }, parts: Parts, p: P) => c.apply(ctx, parts, p).parts;
  const start: Parts = { [MODEL]: emptyModel() } as unknown as Parts;
  it('places, changes and removes a post; ids stay unique', () => {
    let p = run(putColumn, start, { ...post, at: [12000.4, 2999.6] });
    expect((p[MODEL] as ModelPart).columns).toEqual([{ ...post, at: [12000, 3000] }]);
    p = run(putColumn, p, { ...post, size_mm: 200, height_mm: 2400 });
    expect((p[MODEL] as ModelPart).columns).toEqual([{ ...post, size_mm: 200, height_mm: 2400 }]);
    expect(() => run(putRailing, p, { id: 'C1', level: 'L0', path: [[0, 0], [1000, 0]], height_mm: 1100, infill: 'bars' })).toThrow(/already used/);
    p = run(removeElement, p, { kind: 'column', id: 'C1' });
    expect((p[MODEL] as ModelPart).columns).toEqual([]);
  });
});
