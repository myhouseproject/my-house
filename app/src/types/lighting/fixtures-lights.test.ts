// Interior 3: pendants (cord below the ceiling), track lights (length, direction, spots) and LED strips (length, W/m).
import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll } from '../../sdk';
import plugin from './index';
import { analyze, linearEnds, spotsOf, symbolFor } from './compute';
import { lightingInputs } from './fixtures';
import { type LightingPart, PART, emptyPart } from './model';

const lc = (part: LightingPart) => ({ component: { id: 'lighting', workspace: 'demo', settings: {} } as never, parts: { [PART]: part } as never });
const part = (): LightingPart => {
  let parts = lc(emptyPart()).parts as Record<string, unknown>;
  for (const p of [
    { id: 'L1', kind: 'light', room: 'R02', at: [3000, 1500], fixture: 'pendant', drop: 800 },
    { id: 'L2', kind: 'light', room: 'R02', at: [3000, 1500], fixture: 'track', length: 3000, dir: 90, spots: 5 },
    { id: 'L3', kind: 'light', room: 'R02', at: [3000, 1000], fixture: 'strip', length: 2500, wPerM: 12 },
    { id: 'L4', kind: 'light', room: 'R02', at: [2000, 1000], fixture: 'track', length: 1000, spots: 2 },
  ]) parts = applyCommand(plugin, { ...lc(emptyPart()), parts: parts as never }, 'lighting.addPoint', p as never);
  return parts[PART] as LightingPart;
};
const inputs = lightingInputs();

describe('light fixtures', () => {
  const a = analyze(part(), inputs);
  const pt = (id: string) => a.points.find(x => x.p.id === id)!;
  it('a pendant hangs its cord length below the ceiling', () => {
    expect(pt('L1').height).toBe(2850 - 800);
  });
  it('a track runs along its direction, centred on the point, with evenly spaced spots', () => {
    expect(linearEnds(pt('L2'))).toEqual([[3000, 0], [3000, 3000]]);
    expect(spotsOf(pt('L2')).map(p => p[1])).toEqual([300, 900, 1500, 2100, 2700]);
  });
  it('default power: 7 W per spot, strip length × W/m; the circuit sums it', () => {
    const l1 = a.circuits.find(c => c.c.id === 'L1')!;
    expect(l1.watts).toBe(10 + 35 + 30 + 14);
  });
  it('quantities: tracks and strips in metres, spots in pieces, pendants by name', () => {
    const q = (computeAll(plugin, lc(part()), inputs) as { quantities: { lines: { id: string; item: string; unit: string; qty: number }[] } }).quantities.lines;
    expect(q.find(l => l.id === 'el.track')).toMatchObject({ unit: 'm', qty: 4 });
    expect(q.find(l => l.id === 'el.spots.track')).toMatchObject({ unit: 'pcs', qty: 7 });
    expect(q.find(l => l.id === 'el.strip')).toMatchObject({ unit: 'm', qty: 2.5 });
    expect(q.find(l => l.id === 'el.light-pendant')).toMatchObject({ item: 'Lampa wisząca', qty: 1 });
  });
  it('3D: pendant cord and shade, track rail with a box per spot', () => {
    const nodes = (computeAll(plugin, lc(part()), inputs) as { scene: { nodes: { id: string }[] } }).scene.nodes.map(n => n.id);
    expect(nodes).toEqual(expect.arrayContaining(['el-L1~cord', 'el-L1~shade', 'el-L2~line', 'el-L2~spot5', 'el-L3~line']));
    expect(nodes.filter(n => n.startsWith('el-L2~spot')).length).toBe(5);
  });
  it('a stored height or wattage does not override the cord / spots (they could not be seen or edited)', () => {
    let p = applyCommand(plugin, lc(part()), 'lighting.setPoint', { id: 'L1', height: 1200 });
    p = applyCommand(plugin, { ...lc(part()), parts: p }, 'lighting.setPoint', { id: 'L2', watts: 5 });
    const b = analyze(p[PART] as LightingPart, inputs);
    expect(b.points.find(x => x.p.id === 'L1')!.height).toBe(2050);
    expect(b.circuits.find(c => c.c.id === 'L1')!.watts).toBe(10 + 35 + 30 + 14);
  });
  it('3D: a short cord leaves the shade under the ceiling, never through it', () => {
    const p = applyCommand(plugin, lc(part()), 'lighting.setPoint', { id: 'L1', drop: 100 });
    const nodes = (computeAll(plugin, { ...lc(part()), parts: p } as never, inputs) as { scene: { nodes: { id: string; geometry: { z0: number; z1: number } }[] } }).scene.nodes;
    expect(nodes.find(n => n.id === 'el-L1~cord')).toBeUndefined();
    const sh = nodes.find(n => n.id === 'el-L1~shade')!;
    expect(sh.geometry.z1).toBeLessThanOrEqual(2.85); expect(sh.geometry.z0).toBeLessThan(sh.geometry.z1);
  });
  it('plan symbol of a track is drawn along its length', () => {
    const xs = symbolFor(pt('L2')).flatMap(s => (s.k === 'line' ? [s.a[1], s.b[1]] : []));
    expect(Math.min(...xs)).toBeCloseTo(0); expect(Math.max(...xs)).toBeCloseTo(3000);
  });
  it('fixtures are ceiling lights only; setPoint changes and clears the fixture fields', () => {
    expect(() => applyCommand(plugin, lc(emptyPart()), 'lighting.addPoint', { kind: 'socket', room: 'R01', at: [100, 100], fixture: 'track' })).toThrow();
    const p2 = applyCommand(plugin, lc(part()), 'lighting.setPoint', { id: 'L2', spots: 8, length: null });
    const l2 = (p2[PART] as LightingPart).points.find(p => p.id === 'L2')!;
    expect(l2.spots).toBe(8); expect(l2.length).toBeUndefined();
    const p3 = applyCommand(plugin, lc(part()), 'lighting.addPoint', { id: 'G9', kind: 'socket', room: 'R02', host: { wall: 'S2', u: 500, from: 'start' } });
    const p4 = applyCommand(plugin, { ...lc(part()), parts: p3 } as never, 'lighting.setPoint', { id: 'G9', length: 3000 });
    expect((p4[PART] as LightingPart).points.find(p => p.id === 'G9')!.length).toBeUndefined();
  });
});
