import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from './test-utils';
import floorplan from './index';
import { demoComponent, legacyParts, legacyRefs } from './fixtures';
import { planProblems } from './compute';
import { fixCommand, loadParts } from '../../sdk';

const base = (): LoadedComponent => { const c = demoComponent(floorplan, 'p', legacyParts(), legacyRefs(floorplan)); return { ...c, parts: loadParts(floorplan, c).parts }; };
const ctx = { componentId: 'p', workspace: 'demo' };

describe('floor plan problem quick fixes', () => {
  it('two rooms in one outline: the problem offers "Delete <higher-numbered room>" and the fix removes the problem', () => {
    const c = { ...base(), parts: applyCommand(floorplan, base(), 'floorplan.addRoom', { number: 3, name: 'Druga', seed: [7000, 5000] } as never) };
    const p = planProblems(ctx, c.parts).find(x => x.id.startsWith('k-room-two-seeds'));
    expect(p).toBeDefined();
    expect(p!.message).toMatch(/leżą w jednym obrysie/);
    expect(p!.urn).toMatch(/^demo\/p#R0[23]$/);
    expect(p!.fix?.label).toBe('Delete R03');
    const cmd = fixCommand(p!.fix!);
    expect(cmd).toEqual({ type: 'floorplan.deleteElements', target: 'demo/p', payload: { ids: ['R03'] }, label: 'Delete R03' });
    expect(cmd).not.toHaveProperty('author');
    const fixed = { ...c, parts: applyCommand(floorplan, c, cmd.type, cmd.payload as never) };
    expect(planProblems(ctx, fixed.parts).some(x => x.id.startsWith('k-room-two-seeds'))).toBe(false);
  });
  it('other problems carry no fix', () => {
    expect(planProblems(ctx, base().parts).every(p => !p.fix)).toBe(true);
  });
  it('a closed area without a room offers "Place a room" (floorplan.addRoom at the area) with English text', () => {
    const c = base(), rooms = (c.parts['rooms.yaml'] as { rooms: { id: string }[] }).rooms;
    const ids = rooms.map(r => r.id);
    const without = { ...c, parts: applyCommand(floorplan, c, 'floorplan.deleteElements', { ids: [ids[0]] } as never) };
    const p = planProblems(ctx, without.parts).find(x => x.id.startsWith('k-face-no-seed'));
    expect(p).toBeDefined();
    expect(p!.fix?.label).toBe('Place a room');
    expect(fixCommand(p!.fix!)).toMatchObject({ type: 'floorplan.addRoom', payload: { name: 'Room' } });
    expect(typeof p!.text === 'object' && p!.text.en).toMatch(/^Closed area .* has no room\nPlace a room there$/);
    const fixed = { ...without, parts: applyCommand(floorplan, without, 'floorplan.addRoom', fixCommand(p!.fix!).payload as never) };
    expect(planProblems(ctx, fixed.parts).some(x => x.id.startsWith('k-face-no-seed'))).toBe(false);
  });
});
