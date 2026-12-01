// Architect review B4 #1: the location line ("Linia odniesienia") follows the drawing direction. An outline drawn on
// its exterior face keeps the walls inside for clockwise AND counter-clockwise chains, the insulation outside.
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { solveParts } from './plan-model';
import type { PlanSolution } from '../../kernel';
import { drive, type Emitted, type Pt } from '../../sdk/ui';
import { OPENING_PRESETS, WALL_TYPES } from './editor/presets';
import type { LocationLine, PlanToolCtx } from './editor/tools/context';
import { WallTool } from './editor/tools/wall';
import { chainInside, kernelSide, wallPlacement } from './editor/walldraw';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'pl' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const sol = (c: LoadedComponent): PlanSolution => solveParts(c.parts, c.component.settings).solution;
const EXT = WALL_TYPES.find(t => t.kind === 'exterior')!;
const T = EXT.thickness;

/** Draw a closed chain with the real wall tool; every emitted command is applied (live solution). */
function drawChain(pts: Pt[], location: LocationLine): { c: LoadedComponent; sent: Emitted[] } {
  let c = empty();
  const sent: Emitted[] = [];
  const ctx: PlanToolCtx = {
    sol: () => sol(c), selection: () => [], select: () => {}, emit: cmd => { sent.push(cmd); c = { ...c, parts: applyCommand(floorplan, c, cmd.type, cmd.payload as never) }; },
    pick: () => [], pickBox: () => [], tol: () => 20, preview: () => {}, notify: () => {}, locale: () => 'pl',
    options: () => ({ wallType: EXT, location, opening: OPENING_PRESETS[0], roomName: '' }),
  };
  const t = new WallTool(ctx);
  drive(t, [...pts.map(p => ['up', p] as ['up', Pt]), ['up', pts[0]]]);
  return { c, sent };
}
/** Clear area of the closed outline: the room inserted inside. */
function inner(c: LoadedComponent, seed: Pt): number {
  const r = applyCommand(floorplan, c, 'floorplan.addRoom', { number: 1, name: 'X', seed } as never);
  return solveParts(r, c.component.settings).solution.rooms[0].area_m2.v;
}
const L = 16000, W = 10000;
const CW: Pt[] = [[0, 0], [L, 0], [L, W], [0, W]];           // clockwise on screen (y down)
const CCW: Pt[] = [[0, 0], [0, W], [L, W], [L, 0]];
const expected: Record<string, number> = {
  // 'axis' = the centre of the core run: plaster + core/2 inside the line (the same for both directions)
  axis: (L - 2 * (EXT.layers[0].thickness + EXT.layers[1].thickness / 2)) * (W - 2 * (EXT.layers[0].thickness + EXT.layers[1].thickness / 2)) / 1e6,
  'finish:out': (L - 2 * T) * (W - 2 * T) / 1e6,
  'finish:in': L * W / 1e6,
};

describe('location line follows the drawing direction', () => {
  it('chainInside / kernelSide', () => {
    expect(chainInside(CW)).toBe(1);
    expect(chainInside(CCW)).toBe(-1);
    expect(chainInside([[0, 0], [1000, 0]])).toBe(1);
    expect(kernelSide([0, 0], [1000, 0], 1)).toBe(1);           // X wall drawn → : right on screen = +y = kernel +1
    expect(kernelSide([1000, 0], [0, 0], 1)).toBe(-1);
    expect(kernelSide([0, 0], [0, 1000], 1)).toBe(-1);           // Y wall drawn ↓ : right on screen = −x
    expect(kernelSide([0, 0], [1000, 700], 1)).toBe(1);          // general walls: kernel +1 = right on screen
  });
  for (const [name, pts] of [['clockwise', CW], ['counter-clockwise', CCW]] as const) {
    for (const loc of ['axis', 'finish:out', 'finish:in'] as const) {
      it(`${name}, ${loc}: interior ${expected[loc].toFixed(2)} m²`, () => {
        const { c } = drawChain(pts, loc);
        expect(sol(c).walls).toHaveLength(4);
        expect(inner(c, [L / 2, W / 2])).toBeCloseTo(expected[loc], 2);
      });
    }
    it(`${name}, core:out / core:in: the reference is the core face`, () => {
      const plaster = EXT.layers[0].thickness, outer = T - plaster - EXT.layers[1].thickness;   // insulation + render
      const out = drawChain(pts, 'core:out').c, inn = drawChain(pts, 'core:in').c;
      expect(inner(out, [L / 2, W / 2])).toBeCloseTo((L - 2 * (T - outer)) * (W - 2 * (T - outer)) / 1e6 - 0, 1);
      expect(inner(inn, [L / 2, W / 2])).toBeCloseTo((L - 2 * plaster) * (W - 2 * plaster) / 1e6, 2);
    });
    it(`${name}: exterior layers face outside (insulation outside, plaster inside)`, () => {
      const { c } = drawChain(pts, 'finish:out');
      for (const w of sol(c).walls) {
        const ins = w.layers.find(l => l.fn === 'insulation')!, core = w.layers.find(l => l.fn === 'core')!;
        const cx = (o: [number, number][]) => o.reduce((s, p) => [s[0] + p[0] / o.length, s[1] + p[1] / o.length], [0, 0]);
        const d = (p: number[]) => Math.min(p[0], L - p[0], p[1], W - p[1]);      // distance to the outline
        expect(d(cx(ins.outline as [number, number][])), w.id).toBeLessThan(d(cx(core.outline as [number, number][])));
      }
    });
  }
  it('left / right are relative to the drawing direction (right of a clockwise chain = inside)', () => {
    expect(inner(drawChain(CW, 'finish:1').c, [L / 2, W / 2])).toBeCloseTo(expected['finish:in'], 2);
    expect(inner(drawChain(CW, 'finish:-1').c, [L / 2, W / 2])).toBeCloseTo(expected['finish:out'], 2);
    expect(inner(drawChain(CCW, 'finish:-1').c, [L / 2, W / 2])).toBeCloseTo(expected['finish:in'], 2);
    expect(inner(drawChain(CCW, 'finish:1').c, [L / 2, W / 2])).toBeCloseTo(expected['finish:out'], 2);
  });
  it('an L-shaped outline started at its reflex corner: walls drawn before the orientation was clear are re-sided in the closing command', () => {
    const pts: Pt[] = [[0, 4000], [6000, 4000], [6000, 0], [12000, 0], [12000, 9000], [0, 9000]];   // first turn is the reflex one
    const { c, sent } = drawChain(pts, 'finish:out');
    expect(sent.some(s => Array.isArray((s.payload as { chainFix?: unknown[] }).chainFix))).toBe(true);
    // every wall inward by T: x 460…11540; y 4460…8540 left of x = 6000 + T, 460…8540 right of it
    const exact = ((6000 + T - T) * (9000 - 4000 - 2 * T) + (12000 - 6000 - 2 * T + T - T) * (9000 - 2 * T)) / 1e6;
    expect(inner(c, [9000, 6000])).toBeCloseTo(exact, 2);
  });
  it('wallPlacement keeps symmetric types and mirrors asymmetric ones to the inside', () => {
    const dz = WALL_TYPES.find(t => t.id === 'DZ-12')!;
    expect(wallPlacement('axis', [0, 0], [1000, 0], -1, dz).type).toBe('DZ-12');
    expect(wallPlacement('axis', [0, 0], [1000, 0], 1, EXT).type).toBe(`${EXT.id}~`);    // inside = +y = kernel +1
    expect(wallPlacement('axis', [0, 0], [1000, 0], -1, EXT).type).toBe(EXT.id);
  });
});
