// Architect review B4 #4: the annotated plan drawing (Drawing2D@1.2 "Rzut – rysunek") on a synthetic plan.
import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { solveParts } from './plan-model';
import { planDrawing, type PlanDrawing } from './drawing';
import { WALL_TYPES } from './editor/presets';
import { contracts } from '../../contracts';
import { composeView } from '../../sdk/drawing';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'pl' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const run = (c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(floorplan, c, type, payload as never) });
const EXT = WALL_TYPES.find(t => t.kind === 'exterior')!;

/** 12 × 9 m house drawn on the exterior face (insulation outside), a partition, two rooms, windows on all sides,
 *  an entrance door, an interior door and a garage door. */
function house(): LoadedComponent {
  let c = empty();
  const pts = [[0, 0], [12000, 0], [12000, 9000], [0, 9000]];
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4], inside = 1;   // clockwise → inside on the right, kernel side per direction
    const hor = a[1] === b[1], kSide = hor ? (b[0] > a[0] ? 1 : -1) : (b[1] > a[1] ? -1 : 1);
    c = run(c, 'floorplan.addWall', { id: `Z${i + 1}`, kind: 'exterior', type: kSide * inside === 1 ? `${EXT.id}~` : EXT.id, a, b, reference: `finish:${-kSide}` });
  }
  c = run(c, 'floorplan.addWall', { id: 'P1', kind: 'partition', type: 'DZ-12', a: [7000, 0], b: [7000, 9000], snapA: { wall: 'Z1', side: 1, face: 'core' }, snapB: { wall: 'Z3', side: -1, face: 'core' } });
  c = run(c, 'floorplan.addRoom', { number: 1, name: 'Salon', seed: [3000, 4000] });
  c = run(c, 'floorplan.addRoom', { number: 2, name: 'Garaż', seed: [9500, 4000] });
  c = run(c, 'floorplan.setRoom', { room: 'R02', name: 'Garaż' });
  for (const [host, along, w] of [['Z1', 1500, 1500], ['Z1', 4000, 1200], ['Z2', 3000, 900], ['Z4', 3000, 1500]] as const)
    c = run(c, 'floorplan.addOpening', { host, kind: 'window', along, width: w, sill: 850, head: 2350 });
  c = run(c, 'floorplan.addOpening', { host: 'Z3', kind: 'door', along: 6500, width: 1200, sill: 0, head: 2150, swing: 'L', side: -1 });
  c = run(c, 'floorplan.addOpening', { host: 'Z3', kind: 'door', along: 1500, width: 2500, sill: 0, head: 2120, swing: 'none' });
  c = run(c, 'floorplan.addOpening', { host: 'P1', kind: 'door', along: 4000, width: 900, sill: 0, head: 2070, swing: 'R', side: 1 });
  return c;
}
const draw = (c: LoadedComponent, scale = 100): PlanDrawing => planDrawing(c.parts, solveParts(c.parts, {}).solution, { ws: 'w', comp: 'rzut', scale });
const groups = (d: PlanDrawing, prefix: string) => [...new Set(d.items.filter(i => i.group?.startsWith(prefix)).map(i => i.group!))];
const dimLen = (it: PlanDrawing['items'][number]) => Math.hypot(it.points[1][0] - it.points[0][0], it.points[1][1] - it.points[0][1]);

describe('plan drawing (Rzut – rysunek)', () => {
  const c = house(), d = draw(c), s = solveParts(c.parts, {}).solution;
  it('validates as Drawing2D@1.2 and is the floor plan output `drawing`', () => {
    expect(contracts.resolve('Drawing2D@^1.2')!.schema.safeParse(d).success).toBe(true);
    expect(floorplan.manifest.ports.outputs.map(p => p.name)).toContain('drawing');
    const out = computeOutput(floorplan, { ...c, component: { ...c.component } }, 'drawing', {}) as PlanDrawing;
    expect(out.items.length).toBe(d.items.length);
    expect(d.scale).toBe(100);
    expect(d.title).toMatch(/^Rzut – /);
  });
  it('walls hatched by kind: masonry and insulation of the exterior walls, partition hatch; legend', () => {
    const h = new Set(d.items.filter(i => i.hatch).map(i => i.hatch));
    expect([...h].sort()).toEqual(['insulation', 'masonry', 'partition']);
    expect(d.legend.map(l => l.label).sort()).toEqual(['izolacja', 'mur', 'ścianka działowa']);
    // walls are cut at the openings: Z1 has two windows → three contour pieces
    expect(d.items.filter(i => i.pen === 'cut' && i.pick === 'w/rzut#Z1')).toHaveLength(3);
  });
  it('opening tags "O1 150/150", door swings, dashed garage door', () => {
    const tags = d.items.filter(i => i.role === 'opening-tag');
    expect(tags).toHaveLength(7);
    expect(tags.map(t => t.text)).toContain('O1 150/150');
    expect(tags.map(t => t.text)).toContain('D1 120/215');
    expect(d.items.filter(i => i.kind === 'polyline' && i.cat === 'openings')).toHaveLength(2);    // two hinged doors
    expect(d.items.some(i => i.pen === 'hidden' && i.pick === 'w/rzut#D2')).toBe(true);         // garage door, no swing
    // window tags sit outside the building
    const o1 = tags.find(t => t.text!.startsWith('O1 '))!;
    expect(o1.points[0][1]).toBeLessThan(0);
  });
  it('room tags: number, name, area, level mark', () => {
    expect(groups(d, 'tag:R')).toEqual(['tag:R01', 'tag:R02']);
    const r1 = d.items.filter(i => i.group === 'tag:R01').map(i => i.text);
    expect(r1).toContain('1');
    expect(r1).toContain('Salon');
    expect(r1).toContain(`${s.rooms.find(r => r.id === 'R01')!.area_m2.v.toFixed(2).replace('.', ',')} m²`);
    expect(d.items.filter(i => i.role === 'level-mark' && i.group?.startsWith('level:')).map(i => i.text)).toEqual(['▼ ±0,00', '▼ ±0,00']);
    expect(d.items.find(i => i.group === 'levels')!.text).toMatch(/±0,00/);
  });
  it('exterior chains: openings + overall on a straight side (the segment chain only with projections); sums = overall', () => {
    const chains = groups(d, 'chain:');
    expect(chains.sort()).toEqual(['chain:E:1', 'chain:E:3', 'chain:N:1', 'chain:N:3', 'chain:S:1', 'chain:S:3', 'chain:W:1', 'chain:W:3']);
    for (const side of ['N', 'S', 'E', 'W']) {
      const overall = d.items.filter(i => i.group === `chain:${side}:3`);
      expect(overall).toHaveLength(1);
      expect(dimLen(overall[0])).toBeCloseTo(side === 'N' || side === 'S' ? 12000 : 9000, 1);   // drawn on the exterior face
      const sum = d.items.filter(i => i.group === `chain:${side}:1`).reduce((t, i) => t + dimLen(i), 0);
      expect(sum, side).toBeCloseTo(dimLen(overall[0]), 1);
    }
    // north chain of openings: 0 | 1500 | 3000 | 4000 | 5200 | 12000 → 5 dimensions; texts in cm
    expect(d.items.filter(i => i.group === 'chain:N:1').map(i => i.text)).toEqual(['150', '150', '100', '120', '680']);
    expect(d.items.find(i => i.group === 'chain:N:3')!.text).toBe('1200');
  });
  it('an L-shaped outline: three chains on the sides with a projection, each sums to the overall', () => {
    let c = empty();
    const pts = [[0, 0], [8000, 0], [8000, 4000], [12000, 4000], [12000, 9000], [0, 9000]];
    for (let i = 0; i < pts.length; i++) c = run(c, 'floorplan.addWall', { kind: 'exterior', type: 'DZ-12', a: pts[i], b: pts[(i + 1) % pts.length] });
    c = run(c, 'floorplan.addOpening', { host: 'Z1', kind: 'window', along: 2000, width: 1500, sill: 850, head: 2350 });
    const L = draw(c);
    expect(groups(L, 'chain:N:').sort()).toEqual(['chain:N:1', 'chain:N:2', 'chain:N:3']);
    expect(groups(L, 'chain:E:').sort()).toEqual(['chain:E:2', 'chain:E:3']);
    for (const g of ['chain:N:1', 'chain:N:2', 'chain:E:2']) {
      const overall = dimLen(L.items.find(i => i.group === `${g.slice(0, 8)}3`)!);
      expect(L.items.filter(i => i.group === g).reduce((t, i) => t + dimLen(i), 0), g).toBeCloseTo(overall, 1);
    }
    expect(L.items.filter(i => i.group === 'chain:N:2')).toHaveLength(2);   // 0…8060 | 8060…12060 (outer faces of the axis walls)
  });
  it('clear room dimensions, north arrow, scale bar; 1:50 scales the paper sizes', () => {
    expect(groups(d, 'room:')).toHaveLength(4);
    const rx = d.items.find(i => i.group === 'room:R01:x')!;
    expect(dimLen(rx)).toBeCloseTo(7000 - EXT.thickness - 60 - 15, 0);              // finish faces: exterior + half partition
    expect(d.items.filter(i => i.role === 'north-arrow').length).toBeGreaterThanOrEqual(3);
    expect(d.items.filter(i => i.role === 'scale-bar' && i.kind === 'polygon')).toHaveLength(5);
    expect(d.items.find(i => i.role === 'scale-bar' && i.text === '1:100')).toBeTruthy();
    const d50 = draw(c, 50);
    expect(d50.items.find(i => i.role === 'scale-bar' && i.text === '2,5 m')).toBeTruthy();
    expect(d.items.find(i => i.role === 'scale-bar' && i.text === '5 m')).toBeTruthy();
    expect(d50.items.find(i => i.role === 'scale-bar' && i.text === '1:50')).toBeTruthy();
  });
  it('composes onto paper without errors (sheet viewport)', () => {
    const prims = composeView(d, { x: 10, y: 10, w: 400, h: 280, scale: 100 });
    expect(prims.length).toBeGreaterThan(0);
  });
  it('an empty plan gives a valid drawing with only the symbols', () => {
    const e = draw(empty());
    expect(contracts.resolve('Drawing2D@^1.2')!.schema.safeParse(e).success).toBe(true);
    expect(groups(e, 'chain:')).toEqual([]);
  });
});
