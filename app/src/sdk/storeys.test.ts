import { describe, expect, it } from 'vitest';
import { storeyLinkCommands } from './storeys';

const comp = (id: string, type: string, connectors: unknown[] = []) => ({ component: { id, type: { id: type }, lifecycle: {}, connectors, settings: {} }, parts: {} });
const k = (id: string, port: string, src: string, out: string) => ({ id, target: { port }, source: { component: src, port: out }, policy: 'live' });

describe('a new storey joins the room tables and 3D models (usability round 5)', () => {
  it('connects the same ports the consumers read from the other floor plan, once', () => {
    const project = { components: {
      g: comp('g', 'myhouse.floorplan'), f: comp('f', 'myhouse.floorplan'),
      rs: comp('rs', 'myhouse.schedule', [k('c-rooms', 'rooms', 'g', 'rooms')]),
      bm: comp('bm', 'myhouse.model', [k('c-levels', 'levels', 'g', 'level'), k('c-products', 'products', 'lib', 'products')]),
      ba: comp('ba', 'myhouse.bathroom', [k('c-rooms', 'rooms', 'g', 'rooms')]),
    } } as never;
    const cmds = storeyLinkCommands(project, 'myhouse.floorplan', 'f', 'w');
    expect(cmds.map(c => `${c.target}:${JSON.stringify((c.payload as { connector: unknown }).connector)}`)).toEqual([
      'w/rs:{"id":"c-rooms-f","target":{"port":"rooms"},"source":{"component":"f","port":"rooms"},"policy":"live"}',
      'w/bm:{"id":"c-levels-f","target":{"port":"levels"},"source":{"component":"f","port":"level"},"policy":"live"}',
    ]);
  });
});
