import { describe, expect, it, vi } from 'vitest';
import type { EditorProps } from '../../../sdk';
import { heightCommand, resolveHeight, roomHeights, snapHeight } from './heights';
import { routeCommand } from './routing';

// Synthetic plan parts (no house data): one level with a 2600 mm default, R02 overridden and measured.
const project = {
  components: {
    'plan-l0': {
      parts: {
        'levels.yaml': { levels: [{ id: 'L0', ceiling_mm: 2600 }] },
        'rooms.yaml': { rooms: [
          { id: 'R01' },
          { id: 'R02', clear_height: { value: 2480, status: 'measured', claims: [{}, {}] } },
          { id: 'R03', clear_height: { value: 2700, status: 'project' } },
        ] },
      },
    },
  },
} as unknown as EditorProps['project'];

describe('room heights: level default vs room override vs measured', () => {
  it('a room without override follows the level default', () => {
    const h = roomHeights(project, 'ws/plan-l0', 'R01', { levelCeiling: 2600, clear: 2600 });
    expect(h).toMatchObject({ level: 2600, override: null, effective: 2600, status: 'project', measured: false });
  });
  it('a measured override needs a decision, a design override does not', () => {
    const m = roomHeights(project, 'plan-l0', 'R02', { levelCeiling: 2600, clear: 2480 });
    expect(m).toMatchObject({ override: { value: 2480, status: 'measured', claims: 2 }, effective: 2480, measured: true });
    const p = roomHeights(project, 'plan-l0', 'R03', { levelCeiling: 2600, clear: null });
    expect(p).toMatchObject({ override: { value: 2700, status: 'project', claims: 1 }, effective: 2700, measured: false });
  });
  it('falls back to the published level ceiling when the plan parts are not readable', () => {
    expect(roomHeights(undefined, null, 'R01', { levelCeiling: 2750, clear: null })).toMatchObject({ level: 2750, effective: 2750 });
  });
});

describe('height value box and drag snapping', () => {
  it("absolute '2880', relative '+50' / '-20', snapped to 10 mm, range 1500–6000", () => {
    expect(resolveHeight({ value: 2880, relative: false }, 2600)).toBe(2880);
    expect(resolveHeight({ value: 50, relative: true }, 2600)).toBe(2650);
    expect(resolveHeight({ value: -20, relative: true }, 2600)).toBe(2580);
    expect(resolveHeight({ value: 2884, relative: false }, 2600)).toBe(2880);
    expect(resolveHeight({ value: 2886, relative: false }, 2600)).toBe(2890);
    expect(resolveHeight({ value: 900, relative: false }, 2600)).toBeNull();
    expect(resolveHeight({ value: 9000, relative: false }, 2600)).toBeNull();
    expect(resolveHeight({ value: NaN, relative: false }, 2600)).toBeNull();
    expect(snapHeight(2603.4)).toBe(2600);
    expect(snapHeight(2603.4, 1)).toBe(2603);
    expect(snapHeight(2626, 50)).toBe(2650);
  });
});

describe('height edits are routed to the owning floor plan (frozen catalogue payloads)', () => {
  const comp = (dispatchTo?: EditorProps['dispatchTo']) => ({
    component: { component: { id: 'model', connectors: [{ id: 'c', target: { port: 'levels' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' }] }, parts: {} } as unknown as EditorProps['component'],
    dispatchTo,
  });
  it('room scope → floorplan.setRoom { room, clearHeight }', () => {
    const d = vi.fn();
    const c = heightCommand('room', 'R01', 2880);
    expect(c).toEqual({ type: 'floorplan.setRoom', payload: { room: 'R01', clearHeight: 2880 } });
    expect(routeCommand(comp(d), 'ws/plan-l0', c.type, c.payload, { label: 'h' }).ok).toBe(true);
    expect(d).toHaveBeenCalledWith('plan-l0', 'floorplan.setRoom', { room: 'R01', clearHeight: 2880 }, { label: 'h' });
  });
  it('level scope → floorplan.setLevel { ceiling }', () => {
    const d = vi.fn();
    const c = heightCommand('level', 'R01', 2650);
    expect(c).toEqual({ type: 'floorplan.setLevel', payload: { ceiling: 2650 } });
    routeCommand(comp(d), 'plan-l0', c.type, c.payload);
    expect(d).toHaveBeenCalledWith('plan-l0', 'floorplan.setLevel', { ceiling: 2650 }, undefined);
  });
  it('not routed to a plan that is not an input of the model', () => {
    const d = vi.fn();
    const c = heightCommand('room', 'R01', 2880);
    expect(routeCommand(comp(d), 'plan-x', c.type, c.payload).ok).toBe(false);
    expect(d).not.toHaveBeenCalled();
  });
});
