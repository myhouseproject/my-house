// ux-v2 S6a (review): bathroom moves / nudges keep how a member element is placed, and colliding member ids
// (a plumbing drain K1 and a lighting wall light K1) never reach the wrong part.
import { describe, expect, it } from 'vitest';
import { captureChrome } from '../../sdk/conformance';
import type { EditorProps, Json } from '../../sdk';
import plugin from './index';
import { view } from './compute';
import { movePlacement, nudgePlacement, nudgePoint } from './edits';
import { PLACEMENTS, POINTS_LIGHTING, POINTS_PLUMBING, bathroomInputs, scopedPart } from './fixtures';
import type { PlacementLoose, PointLoose } from './model';

const room = view(scopedPart(), bathroomInputs()).room!;
const S2 = room.walls.find(w => w.id === 'S2')!;
const base = PLACEMENTS.placements[0] as unknown as PlacementLoose;
const hosted = (u: number, from: 'start' | 'end', gap = 0, w = 360): PlacementLoose => ({ ...base, size_mm: { w, d: 540, h: 400 }, host: { surface: 'R01.S2', u_mm: u, from, gap_mm: gap } });
const along = (mm: number): [number, number] => [S2.dir[0] * mm, S2.dir[1] * mm];
const out = (mm: number): [number, number] => [S2.n[0] * mm, S2.n[1] * mm];

describe('bathroom nudges keep the placement', () => {
  it('a fixture measured from the end corner slides along the wall and keeps from + gap', () => {
    const c = nudgePlacement(room, hosted(1000, 'end', 20), along(30))!;
    expect(c).toEqual({ component: 'furniture', type: 'furnishing.setOffset', payload: { id: 'F1', u: 970 } });
  });
  it('perpendicular: away from the wall changes the gap; towards the wall at gap 0 sends nothing (no empty undo step)', () => {
    expect(nudgePlacement(room, hosted(1000, 'start', 0), out(50))!.payload).toEqual({ id: 'F1', gap: 50 });
    expect(nudgePlacement(room, hosted(1000, 'start', 0), out(-50))).toBeNull();
  });
  it('legacy item past the limit (u 100, 800 wide): never pulled across, moving further in works', () => {
    expect(nudgePlacement(room, hosted(100, 'start', 0, 800), along(-10))).toBeNull();
    expect(nudgePlacement(room, hosted(100, 'start', 0, 800), along(10))!.payload).toEqual({ id: 'F1', u: 110 });
  });
  it('a free fixture moves by the delta and keeps its rotation (no rot in the payload)', () => {
    const free = { ...base, host: undefined } as PlacementLoose;
    expect(nudgePlacement(room, free, [10, 0])).toEqual({ component: 'furniture', type: 'furnishing.move', payload: { id: 'F1', at: [610, 2580] } });
  });
  it('a wall point slides from its own corner; the move of a hosted fixture keeps its corner and gap', () => {
    const p = POINTS_PLUMBING.points[1] as unknown as PointLoose;
    expect(nudgePoint(room, p, along(10))).toEqual({ component: 'plumbing', type: 'plumbing.setPoint', payload: { id: 'CW1', u: 1020 } });
    const m = movePlacement(room, hosted(1000, 'end', 20), [1200, 2600]);
    expect(m.payload.host).toMatchObject({ wall: 'S2', from: 'end', gap: 20 });
  });
});

describe('colliding member ids (plumbing K1 and lighting K1)', () => {
  it('the selection, the toolbar and Delete reach the lighting part, not the plumbing one', async () => {
    const inputs = bathroomInputs();
    const drain = { ...POINTS_PLUMBING.points[0], urn: 'demo/plumbing#K1', kind: 'waste', label: 'Drain' };
    const lamp = { ...POINTS_LIGHTING.points[1], urn: 'demo/lighting#K1', kind: 'light', label: 'Wall light' };
    inputs.points = [{ connectorId: 'c-points', payload: { points: [drain], status: 'project' } }, { connectorId: 'c-points-2', payload: { points: [lamp], status: 'project' } }];
    const fx = await plugin.fixtures!(); const lc = fx.cases[0].component;
    const sent: [string, string, Json][] = [];
    const props = { component: lc, status: undefined, inputs, outputs: {}, locale: 'en', dispatch: () => undefined, selection: ['demo/lighting#K1'], select: () => undefined,
      project: { workspace: { id: 'demo' }, components: { [lc.component.id]: lc } }, blobUrl: (p: string) => p, dispatchTo: (c: string, t: string, p: Json) => { sent.push([c, t, p]); } } as unknown as EditorProps;
    const mod = await plugin.ui!.editor!();
    const { chrome } = await captureChrome(mod.default, props, 'basic');
    expect(chrome?.objectToolbar?.label).toBe('Actions for: Wall light K1');
    chrome!.objectToolbar!.more!.find(x => x.label === 'Delete')!.run!();
    expect(sent).toEqual([['lighting', 'lighting.removePoint', { id: 'K1' }]]);
  });
});
