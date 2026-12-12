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
      'w/f:{"id":"c-wallTypes-g","target":{"port":"wallTypes"},"source":{"component":"g","port":"types"},"policy":"live"}',
    ]);
  });

  it('a plot, room table or 3D model made before the first floor plan takes it (usability round 7)', () => {
    const project = { components: {
      f: comp('f', 'myhouse.floorplan'),
      site: comp('site', 'myhouse.site', [k('c-files', 'files', 'docs', 'files')]),
      rs: comp('rs', 'myhouse.schedule'),
      qs: comp('qs', 'myhouse.schedule', [k('c-sem', 'semantic', 'bm', 'semantic')]),
      bm: comp('bm', 'myhouse.model'),
    } } as never;
    const cmds = storeyLinkCommands(project, 'myhouse.floorplan', 'f', 'w');
    expect(cmds.map(c => `${c.target}:${(c.payload as { connector: { target: { port: string }; source: { port: string } } }).connector.target.port}<-${(c.payload as { connector: { source: { port: string } } }).connector.source.port}`))
      .toEqual(['w/site:plan<-level', 'w/rs:rooms<-rooms', 'w/bm:levels<-level']);
  });

  it('…but not when the house already has a floor plan (adding a storey above)', () => {
    const project = { components: { g: comp('g', 'myhouse.floorplan'), f: comp('f', 'myhouse.floorplan'), site: comp('site', 'myhouse.site') } } as never;
    // only the wall types: the new storey reads them from the floor plan below (one owner)
    expect(storeyLinkCommands(project, 'myhouse.floorplan', 'f', 'w').map(c => c.target + ':' + (c.payload as { connector: { target: { port: string } } }).connector.target.port)).toEqual(['w/f:wallTypes']);
  });

  it('wall types come from the lowest house plan, never from a room\'s own floor plan', () => {
    const own = { ...comp('bath', 'myhouse.bathroom'), component: { ...comp('bath', 'myhouse.bathroom').component, settings: { 'myhouse.room': { kind: 'bathroom', plan: 'bp' } } } };
    const up = (id: string, e: number) => ({ ...comp(id, 'myhouse.floorplan'), component: { ...comp(id, 'myhouse.floorplan').component, settings: { elevation: e } } });
    const project = { components: { bp: comp('bp', 'myhouse.floorplan'), bath: own, f1: up('f1', 3000), g: up('g', 0), f2: up('f2', 6000) } } as never;
    const c = storeyLinkCommands(project, 'myhouse.floorplan', 'f2', 'w').find(x => x.label === 'Share the wall types')!;
    expect((c.payload as { connector: { source: { component: string } } }).connector.source.component).toBe('g');
    expect(storeyLinkCommands({ components: { bp: comp('bp', 'myhouse.floorplan'), bath: own } } as never, 'myhouse.floorplan', 'n', 'w')).toEqual([]);
  });

  it("a room's own walls are not a storey: the room's 3D view does not take the house plan, no wall types from them", () => {
    const own = { ...comp('room-walls', 'myhouse.floorplan') };
    const tool = { ...comp('room', 'myhouse.furnishing'), component: { ...comp('room', 'myhouse.furnishing').component, settings: { 'myhouse.room': { kind: 'room', plan: 'room-walls' } } } };
    const project = { components: { 'room-walls': own, room: tool, f: comp('f', 'myhouse.floorplan'),
      m: comp('m', 'myhouse.model', [k('c-levels', 'levels', 'room-walls', 'level')]) } } as never;
    expect(storeyLinkCommands(project, 'myhouse.floorplan', 'f', 'w')).toEqual([]);
  });
});
