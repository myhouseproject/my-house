// Interior 2: wall unfoldings show what stands or hangs against the wall – outlines, built-in sections, widths and
// mounting heights – from PlacementSet (furniture, built-ins, kitchen units).
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import type { Drawing, P } from '../../sdk/drawing';
import room from './index';
import { placedSurfaces, wallItems } from './compute';

const O: P = [1000, 2000], U: P = [1, 0];
const box = (u0: number, u1: number, d0: number, d1: number): P[] => [[O[0] + u0, O[1] + d0], [O[0] + u1, O[1] + d0], [O[0] + u1, O[1] + d1], [O[0] + u0, O[1] + d1]];
const pl = (id: string, fp: P[], extra: Record<string, unknown> = {}) => ({ urn: `demo/f#${id}`, product: 'generic:x', room: 'demo/plan-l0#R02', status: 'project' as const,
  transform: { x_mm: (fp[0][0] + fp[1][0]) / 2, y_mm: (fp[0][1] + fp[2][1]) / 2, z_mm: 0, rotDeg: 0 }, size_mm: { w: fp[1][0] - fp[0][0], d: fp[2][1] - fp[0][1], h: 2400 }, footprint: fp, ...extra });

describe('wallItems', () => {
  it('takes items against the wall face, skips the ones standing in the room', () => {
    const items = wallItems([pl('A', box(200, 1400, 0, 600), { label: 'Szafa' }), pl('B', box(500, 1500, 1500, 2400))], 'R02.S1', O, U, 4000);
    expect(items).toEqual([{ urn: 'demo/f#A', label: 'Szafa', u0: 200, u1: 1400, v0: 0, v1: 2400 }]);
  });
  it('a hung item keeps its mounting height; widths are clipped to the wall', () => {
    const [it0] = wallItems([pl('C', box(-300, 600, 0, 350), { transform: { x_mm: O[0] + 150, y_mm: O[1] + 175, z_mm: 1450, rotDeg: 0 } })], 'R02.S1', O, U, 4000);
    expect(it0).toMatchObject({ u0: 0, u1: 600, v0: 1450, v1: 3850 });
  });
  it('built-in sections follow the item axis (reversed when the item faces the other way)', () => {
    const sections = [{ kind: 'doors', x0_mm: 0, w_mm: 400 }, { kind: 'shelves', x0_mm: 400, w_mm: 800 }];
    const [a] = wallItems([pl('D', box(0, 1200, 0, 600), { sections })], 'R02.S1', O, U, 4000);
    expect(a.sections).toEqual([{ kind: 'doors', u0: 0, u1: 400 }, { kind: 'shelves', u0: 400, u1: 1200 }]);
    const [b] = wallItems([pl('E', box(0, 1200, 0, 600), { sections, transform: { x_mm: O[0] + 600, y_mm: O[1] + 300, z_mm: 0, rotDeg: 180 } })], 'R02.S1', O, U, 4000);
    expect(b.sections).toEqual([{ kind: 'doors', u0: 800, u1: 1200 }, { kind: 'shelves', u0: 0, u1: 800 }]);
  });
  it('a turned item shows its side: no sections', () => {
    const [a] = wallItems([pl('F', box(0, 600, 0, 1200), { sections: [{ kind: 'doors', x0_mm: 0, w_mm: 1200 }], transform: { x_mm: O[0] + 300, y_mm: O[1] + 600, z_mm: 0, rotDeg: 90 } })], 'R02.S1', O, U, 4000);
    expect(a.sections).toBeUndefined();
    expect([a.u0, a.u1]).toEqual([0, 600]);
  });
});

describe('room sheet unfolding', () => {
  it('draws a built-in with its sections, the width chain and the mounting height of a hung unit', async () => {
    const [full] = (await room.fixtures!()).cases;
    const s2 = placedSurfaces('demo/plan-l0#R02', full.inputs).walls.find(w => w.label === 'S2')!;
    const n: P = [-s2.U[1], s2.U[0]];
    const at = (u: number, d: number): P => [s2.origin[0] + s2.U[0] * u + n[0] * d, s2.origin[1] + s2.U[1] * u + n[1] * d];
    const fp = (u0: number, u1: number, d: number): P[] => [at(u0, 0), at(u1, 0), at(u1, d), at(u0, d)];
    const deg = (Math.atan2(s2.U[1], s2.U[0]) * 180) / Math.PI;
    const c = (u0: number, u1: number, d: number) => { const p = at((u0 + u1) / 2, d / 2); return { x_mm: p[0], y_mm: p[1], rotDeg: deg }; };
    const placements = { placements: [
      { urn: 'demo/f#W1', product: 'generic:builtin-wardrobe', room: 'demo/plan-l0#R02', status: 'project', label: 'Szafa', host: { surface: s2.urn }, transform: { ...c(100, 1300, 600), z_mm: 0 }, size_mm: { w: 1200, d: 600, h: 2400 }, footprint: fp(100, 1300, 600), sections: [{ kind: 'doors', x0_mm: 0, w_mm: 600 }, { kind: 'drawers', x0_mm: 600, w_mm: 600 }] },
      { urn: 'demo/k#U1', product: 'kitchen:wall', room: 'demo/plan-l0#R02', status: 'project', label: 'Górna', mount: 'wall', transform: { ...c(1500, 2100, 350), z_mm: 1450 }, size_mm: { w: 600, d: 350, h: 720 }, footprint: fp(1500, 2100, 350) },
    ] };
    const u = computeOutput(room, { ...full.component, parts: { 'room.yaml': { room: 'R02', unfolding: { layout: 'strip', start: 0, direction: 'cw' } } } }, 'unfolding', { ...full.inputs, placements: [{ connectorId: 'c-pl', payload: placements }] }) as Drawing;
    const furn = u.items.filter(i => i.layer === 'furniture');
    expect(furn.filter(i => i.kind === 'polygon').length).toBe(2);
    expect(furn.some(i => i.kind === 'text' && i.text === 'Szafa')).toBe(true);
    expect(furn.filter(i => i.id.startsWith('S2/') && i.kind === 'line').length).toBeGreaterThanOrEqual(3);   // section divider + 2 drawer lines
    const dims = u.items.filter(i => i.layer === 'dims' && i.kind === 'dimension' && i.id.startsWith('S2/'));
    expect(dims.length).toBeGreaterThan(0);
    // only the hung unit gets a height-above-floor dimension (1450 mm), the wardrobe on the floor does not
    expect(dims.filter(i => Math.abs(i.points[0][1] - i.points[1][1]) > 1 && Math.abs(Math.abs(i.points[1][1] - i.points[0][1]) - 1450) < 1).length).toBe(1);
  });
});
