// Shared interiors editor (ux-v2 S6a): one chrome builder for five types, wall fitting, shared point placement.
import { describe, expect, it } from 'vitest';
import { chromeCommandIds, chromeProblems, visibleCount } from '../../chrome';
import { pushInside, wallPenetration } from '../../../kernel/interiors/fit';
import { readRooms, rectPoly, type Pt } from '../../../kernel/interiors/kit';
import { buildIkChrome, type IkChromeActions, type IkChromeDef, type IkChromeState } from './chrome';
import { ALL_CAPS, POINT_CAPS } from './helpers';
import { pointOps } from './points';

const noop = () => undefined;
const actions: IkChromeActions = { select: noop, catalog: noop, move: noop, rotate: noop, mirror: noop, replace: noop, duplicate: noop, remove: noop, zoomTo: noop, remarks: noop, list: noop, toggleZones: noop, setRoom: noop, setView: noop, zoomIn: noop, zoomOut: noop, fit: noop };
const def: IkChromeDef = { key: 'bathroom', tab: 'Bathroom', noun: 'element', shortcuts: [{ chip: 'fixtures', label: 'Fixtures', icon: 'M1 1h2' }, { chip: 'tiles', label: 'Tiles', icon: 'M1 1h2' }, { chip: 'lighting', label: 'Lighting points', icon: 'M1 1h2' }], extra: [{ id: 'bathroom.x', label: 'X', icon: 'M1 1h2', run: noop }, { id: 'bathroom.y', label: 'Y', icon: 'M1 1h2', run: noop }] };
const state = (o: Partial<IkChromeState> = {}): IkChromeState => ({ readOnly: false, canPlace: true, moving: false, zones: true, rooms: [{ value: 'R01', label: '1 Bathroom' }], zoomPercent: 100, showZoom: true, panes: { props: { render: () => null } }, status: { hint: 'h' }, summary: 's', elementLabel: () => undefined, ...o });

describe('interiors chrome (one builder for five editors)', () => {
  it('conforms: ≤ 3 tabs, ≤ 7 commands per tab, ≤ 4 on-object actions, every disabled command has a reason', () => {
    for (const s of [state(), state({ selection: { label: 'WC F1', caps: ALL_CAPS } }), state({ selection: { label: 'Socket G1', caps: POINT_CAPS } }), state({ readOnly: true, selection: { label: 'WC F1', caps: ALL_CAPS } })]) {
      const c = buildIkChrome(def, s, actions);
      expect(chromeProblems(c)).toEqual([]);
      for (const t of c.tabs) expect(visibleCount(t)).toBeLessThanOrEqual(7);
    }
  });
  it('the same command ids with and without a selection, read-only or not (Basic = Pro, nothing appears or vanishes)', () => {
    const a = chromeCommandIds(buildIkChrome(def, state(), actions));
    expect(chromeCommandIds(buildIkChrome(def, state({ readOnly: true }), actions))).toEqual(a);
    const b = chromeCommandIds(buildIkChrome(def, state({ selection: { label: 'WC F1', caps: ALL_CAPS } }), actions));
    expect(b).toEqual(expect.arrayContaining(a));
    expect(b).toEqual(expect.arrayContaining(['bathroom.move', 'bathroom.rotate', 'bathroom.mirror', 'bathroom.replace', 'bathroom.delete']));
  });
  it('on-object toolbar: Move · Rotate · Mirror · Replace product, More: Duplicate · Zoom to it · Delete; capabilities a point lacks carry the reason', () => {
    const c = buildIkChrome(def, state({ selection: { label: 'Socket G1', caps: POINT_CAPS } }), actions);
    expect(c.objectToolbar?.label).toBe('Actions for: Socket G1');
    expect(c.objectToolbar?.actions.map(x => x.label)).toEqual(['Move', 'Rotate', 'Mirror', 'Replace product']);
    expect(c.objectToolbar?.more?.map(x => x.label)).toEqual(['Duplicate', 'Zoom to it', 'Delete']);
    expect(c.objectToolbar?.actions[1].disabled).toEqual({ reason: POINT_CAPS.rotate });
    expect(buildIkChrome(def, state({ armed: 'fix:generic:wc', selection: { label: 'WC F1', caps: ALL_CAPS } }), actions).objectToolbar).toBeNull();
  });
  it('without a room the catalog commands are disabled with the reason; the Room select appears with two rooms', () => {
    const c = buildIkChrome(def, state({ canPlace: 'Choose the bathroom room first.', rooms: [{ value: 'R01', label: 'a' }, { value: 'R02', label: 'b' }] }), actions);
    expect(c.tabs[0].commands.find(x => x.id === 'bathroom.fromCatalog')?.disabled).toEqual({ reason: 'Choose the bathroom room first.' });
    expect(c.viewBar?.items[0]).toMatchObject({ type: 'select', id: 'room' });
  });
});

describe('fit inside the room (architect m2: fixtures through walls)', () => {
  const room = { polygon: [[0, 0], [3000, 0], [3000, 2000], [0, 2000]] as Pt[], walls: readRooms({ rooms: [{ payload: { rooms: [{ urn: 'w/p#R1', id: 'R1', number: 1, name: 'Bath', level: 'L0', polygon: [[0, 0], [3000, 0], [3000, 2000], [0, 2000]], openings: [] }] } }] }).rooms[0].walls };
  it('a footprint crossing two wall faces is pushed back to touch them', () => {
    const fp = rectPoly([100, 150], 600, 400, 0);
    expect(wallPenetration(room, fp)).toBe(200);
    const t = pushInside(room, fp)!;
    expect(t).toEqual([200, 50]);
  });
  it('inside already → nothing to do; bigger than the room → no fit', () => {
    expect(pushInside(room, rectPoly([1500, 1000], 600, 400, 0))).toBeUndefined();
    expect(pushInside(room, rectPoly([1500, 1000], 4000, 400, 0))).toBeUndefined();
  });
});

describe('service points (lighting, plumbing): one placement logic', () => {
  const ctx = readRooms({ rooms: [{ payload: { rooms: [{ urn: 'w/p#R1', id: 'R1', number: 1, name: 'Bath', level: 'L0', polygon: [[0, 0], [3000, 0], [3000, 2000], [0, 2000]], openings: [] }] } }] });
  const sent: [string, unknown, string?][] = [];
  const room = ctx.rooms[0], wall = room.walls[0];
  const ops = pointOps({ ns: 'plumbing', ctx, wallKinds: ['cold'], kindLabel: k => k, nextId: () => 'ZW9', run: (t, p) => sent.push([t, p]), grouped: (t, p, g) => sent.push([t, p, g]),
    points: [{ p: { id: 'ZW1', kind: 'cold', room: 'R1', host: { wall: wall.id, u: 100, from: 'start' } }, room, wall, pos: [wall.a[0] + wall.dir[0] * 100, wall.a[1] + wall.dir[1] * 100], placed: true, u: 100 }] });
  it('a wall kind lands on the nearest wall face; outside a room is refused', () => {
    sent.length = 0;
    expect(ops.place('cold', [1500, 100]).ok).toBe(true);
    expect(sent[0][0]).toBe('plumbing.addPoint');
    expect((sent[0][1] as { host: { wall: string } }).host.wall).toBe(ctx.rooms[0].walls.find(w => Math.abs(w.a[1]) < 1 && Math.abs(w.b[1]) < 1)?.id);
    expect(ops.place('cold', [5000, 100]).ok).toBe(false);
  });
  it('nudges slide along the wall (one group), never across it', () => {
    sent.length = 0;
    expect(ops.nudge('ZW1', [wall.dir[0] * 10, wall.dir[1] * 10], 'g').ok).toBe(true);
    expect(sent[0]).toEqual(['plumbing.setPoint', { id: 'ZW1', u: 110 }, 'g']);
    expect(ops.nudge('ZW1', [wall.n[0] * 10, wall.n[1] * 10], 'g').ok).toBe(false);
  });
  it('replace = delete + add in one group', () => {
    sent.length = 0;
    ops.replace('ZW1', 'cold');
    expect(sent.map(s => s[0])).toEqual(['plumbing.removePoint', 'plumbing.addPoint']);
    expect(sent[0][2]).toBe(sent[1][2]);
  });
});

describe('fixture labels fit their footprint (acceptance-5 minor 10)', () => {
  it('splits name / mark, shrinks to fit and keeps clear of request bubbles', async () => {
    const { labelLayout } = await import('./InteriorsEditor');
    const px = (n: number) => n * 10;               // 10 mm per screen px
    const fp: [number, number][] = [[0, 0], [600, 0], [600, 500], [0, 500]];
    const L = labelLayout('Washbasin 60 F3', fp, px);
    expect(L.lines).toEqual(['Washbasin 60', 'F3']);
    expect(Math.max(...L.lines.map(l => l.length)) * L.size * 0.58).toBeLessThanOrEqual(600 - 80 + 1);
    const tall: [number, number][] = [[0, 0], [600, 0], [600, 1200], [0, 1200]];
    const centre = labelLayout('Washbasin 60 F3', tall, px, [[300, 600]]);
    expect(centre.at).not.toEqual([300, 600]);
  });
});
