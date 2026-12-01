import { describe, expect, it } from 'vitest';
import { canvasOps, readCanvases, slugOf, visibleOn, withCanvases } from './canvases';

describe('saved canvases (E05-F03-S01)', () => {
  it('stores only positions and visibility in workspace settings; other settings untouched', () => {
    const ws = { settings: { units: 'mm' } as Record<string, import('../../core/model').Json> };
    let list = readCanvases(ws);
    expect(list).toEqual([]);
    const r = canvasOps.create(list, 'Łazienka R07', ['plan', 'cladding']);
    expect(r.id).toBe('lazienka-r07');
    list = canvasOps.move(r.list, r.id, 'plan', { x: 10.4, y: 20.6 });
    list = canvasOps.create(list, 'Ogród').list;
    const settings = withCanvases(ws, list);
    expect(settings.units).toBe('mm');
    const back = readCanvases({ settings });
    expect(back.map(c => c.id)).toEqual(['lazienka-r07', 'ogrod']);
    expect(back[0].positions.plan).toEqual({ x: 10, y: 21 });
    expect([...visibleOn(back[0], ['plan', 'cladding', 'survey'])]).toEqual(['plan', 'cladding']);
    expect(visibleOn(back[1], ['plan', 'survey']).size).toBe(2);     // no node list = all
  });
  it('a node can be shown on several canvases and hidden on one', () => {
    let list = canvasOps.create([], 'A', ['x']).list;
    list = canvasOps.create(list, 'B', ['x']).list;
    list = canvasOps.show(list, 'a', 'y', true, ['x', 'y', 'z']);
    list = canvasOps.show(list, 'b', 'x', false, ['x', 'y', 'z']);
    expect(list.find(c => c.id === 'a')!.nodes).toEqual(['x', 'y']);
    expect(list.find(c => c.id === 'b')!.nodes).toEqual([]);
    expect(slugOf('all', new Set())).toBe('all-2');
    expect(withCanvases({ settings: { canvases: [] } as never }, [])).toEqual({});
  });
});
