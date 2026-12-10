import { describe, expect, it } from 'vitest';
import { arrowHead, stairPlans } from './stairs';
import { computeOutput, type LoadedComponent } from './test-utils';
import floorplan from './index';

// a straight stair going +y: 15 treads of 260 mm, 1000 mm wide, riser 180 mm
const treads = Array.from({ length: 15 }, (_, i) => [[0, i * 260], [1000, i * 260], [1000, (i + 1) * 260], [0, (i + 1) * 260]] as [number, number][]);
const building = { stairs: [{ urn: 'ws/model#L0.ST1', from: 'L0', to: 'L1', outline: [[0, 0], [1000, 0], [1000, 3900], [0, 3900]], risers: 16, treads, walk: [[500, 0], [500, 3900]], riser_mm: 180 }] };

describe('stairs on the floor plan', () => {
  it('lower storey: treads below the 1.00 m cut solid, a break line on the next tread, the rest dashed', () => {
    const [s] = stairPlans(building, 'L0');
    expect(s.dir).toBe('up');
    // floor(1000 / 180) = 5 treads below the cut + the cut tread itself
    expect(s.solid).toHaveLength(6); expect(s.hidden).toHaveLength(9);
    expect(s.cut).toEqual([treads[5][0], treads[5][2]]);
    expect(s.walk).toEqual([[500, 0], [500, 3900]]);
  });
  it('an L stair: the landing adds a riser, so the published tread tops decide the cut', () => {
    // 3 treads, a landing at 700, then treads at 875, 1050, … (riser 175)
    const tops = [175, 350, 525, 875, 1050, 1225, 1400];
    const ts = tops.map((_, i) => treads[i]);
    const landing = [[0, 3 * 260], [1000, 3 * 260], [1000, 3 * 260 + 100], [0, 3 * 260 + 100]] as [number, number][];
    const [s] = stairPlans({ stairs: [{ ...building.stairs[0], treads: ts, treadTops_mm: tops, landings: [landing], riser_mm: 175 }] }, 'L0');
    expect(s.cut).toEqual([ts[4][0], ts[4][2]]);              // the 1050 tread carries the break line
    expect(s.solid).toContain(landing);                         // the landing at 700 lies below the cut
    expect(s.solid).toHaveLength(4 + 1 + 1); expect(s.hidden).toHaveLength(2);
  });
  it('upper storey: the whole stair solid, no cut', () => {
    const [s] = stairPlans(building, 'L1');
    expect(s.dir).toBe('down'); expect(s.solid).toHaveLength(15); expect(s.hidden).toHaveLength(0); expect(s.cut).toBeUndefined();
  });
  it('other storeys and odd payloads draw nothing; a stair without treads draws its outline', () => {
    expect(stairPlans(building, 'L2')).toEqual([]);
    expect(stairPlans(undefined, 'L0')).toEqual([]);
    expect(stairPlans({ stairs: 'x' }, 'L0')).toEqual([]);
    const old = stairPlans({ stairs: [{ ...building.stairs[0], treads: undefined }] }, 'L0');
    expect(old[0].solid).toHaveLength(1); expect(old[0].hidden).toHaveLength(0);
  });
  it('the plan drawing output carries the stair of its storey (and only reads it there)', () => {
    const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'en' } as never, {});
    const c = { component: { schema: 'myhouse.component/1', workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } }, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) }, parts } as unknown as LoadedComponent;
    const inputs = { building: [{ payload: building }] } as never;
    const d = computeOutput(floorplan, c, 'drawing', inputs) as { items: { group?: string; pen?: string }[] };
    const st = d.items.filter(i => i.group === 'stair:ws/model#L0.ST1');
    expect(st.filter(i => i.pen === 'hidden')).toHaveLength(9);
    expect(st.length).toBeGreaterThan(15);
    // the geometry the model reads does not depend on the building input (no cycle)
    expect(floorplan.outputs.level.dependsOn.inputs).not.toContain('building');
    expect(floorplan.outputs.rooms.dependsOn.inputs).not.toContain('building');
  });
  it('the arrow sits at the top end of the walking line', () => {
    const h = arrowHead([[0, 0], [0, 1000]], 100)!;
    expect(h[1]).toEqual([0, 1000]); expect(h[0][1]).toBeCloseTo(900); expect(h[2][1]).toBeCloseTo(900);
  });
});
