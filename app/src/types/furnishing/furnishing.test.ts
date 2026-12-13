import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll, computeContext } from '../../sdk';
import { runConformance } from '../../sdk/conformance';
import { formatReport } from '../../sdk/conformance';
import { createRng, runFuzz, formatFuzzReport } from '../../sdk/fuzz';
import plugin from './index';
import { analyze } from './compute';
import { furnishedPart } from './fixtures';
import { fixtureInputs } from './fixture-house';
import { readRooms } from './kit';
import { PART, type FurnishingPart } from './model';

void createRng;
const inputs = fixtureInputs();

describe('room adapter on a kernel solution', () => {
  it('reads walls, corners, door DR11 with hinge and swing side', () => {
    const ctx = readRooms(inputs);
    expect(ctx.rooms.map(r => r.id)).toEqual(['R01', 'R02']);
    const r1 = ctx.rooms[0];
    expect(r1.source).toBe('solution');
    expect(r1.clearHeight).toBe(2850);
    expect(r1.walls.map(w => w.id)).toEqual(['S1', 'S2', 'S3', 'S4']);
    const s1 = r1.walls[0];
    expect(s1.a).toEqual([2540, 150]);
    expect(s1.n[0]).toBeCloseTo(-1);
    const d = r1.openings.find(o => o.id === 'D1')!;
    expect(d).toMatchObject({ label: 'DR11', wall: 'S1', u0: 1500, u1: 2300, hinge: 'a', intoRoom: true });
    const r2 = ctx.rooms[1].openings.find(o => o.id === 'D1')!;
    expect(r2.intoRoom).toBe(false);
  });
  it('falls back to polygon walls from a bare RoomSet', () => {
    const ctx = readRooms(fixtureInputs(2850, { roomsOnly: true }));
    expect(ctx.rooms[0].source).toBe('rooms');
    expect(ctx.rooms[0].walls.length).toBe(4);
  });
});

describe('placement and checks', () => {
  const a = analyze(furnishedPart(), inputs);
  it('places the WC 450 mm from the corner N3 with its back to wall S2', () => {
    const wc = a.resolved.find(r => r.item.id === 'F1')!;
    expect(wc.center[0]).toBeCloseTo(150 + 450);
    expect(wc.center[1]).toBeCloseTo(2850 - 270);
    expect(wc.front[1]).toBeCloseTo(-1);
  });
  it('detects D-CEILING (2900 mm unit under 2850 mm ceiling) and D-ART-DR11 (420 mm)', () => {
    const codes = a.findings.map(f => f.code);
    expect(codes).toContain('D-CEILING');
    const art = a.findings.find(f => f.code === 'D-ART-DR11')!;
    expect(art.item).toBe('ART');
    expect(art.value_mm).toBe(420);
    expect(a.findings.find(f => f.code === 'D-CEILING')!.value_mm).toBe(50);
    expect(codes).not.toContain('clash');
  });
  it('registers checks that surface both as Problems with the decision ids', () => {
    const lc = { component: { id: 'furniture', workspace: 'demo', settings: {}, type: { id: plugin.manifest.id, version: '2' } } as never, parts: { [PART]: furnishedPart() } as never };
    const outs = computeAll(plugin, lc, inputs);
    const problems = plugin.checks!.flatMap(c => c.run(computeContext(plugin, lc), lc.parts, outs));
    expect(problems.map(p => p.id.split('/')[0])).toEqual(expect.arrayContaining(['D-CEILING', 'D-ART-DR11']));
    expect(problems.find(p => p.id.startsWith('D-CEILING'))!.severity).toBe('error');
  });
  it('flags door swing, clash and clearance', () => {
    const p: FurnishingPart = { ...furnishedPart(), items: [...furnishedPart().items,
      { id: 'X1', product: 'generic:base-600', room: 'R01', at: [2240, 1900], rot: 0, status: 'project' },
      { id: 'X2', product: 'generic:base-600', room: 'R01', at: [600, 2200], rot: 0, status: 'project' }] };
    const f = analyze(p, inputs).findings;
    expect(f.some(x => x.code === 'door-swing' && x.item === 'X1')).toBe(true);
    expect(f.some(x => x.code === 'clash' && [x.item, x.other].includes('X2'))).toBe(true);
    expect(f.some(x => x.code === 'clearance' && x.item === 'F1' && x.other === 'X2')).toBe(true);
  });
  it('a basin on a vanity unit is one basin too many, not a clash (round 9)', () => {
    const p: FurnishingPart = { ...furnishedPart(), items: [...furnishedPart().items,
      { id: 'V1', product: 'generic:vanity', room: 'R01', at: [1500, 2200], rot: 0, status: 'project' },
      { id: 'B1', product: 'generic:basin', room: 'R01', at: [1500, 2200], rot: 0, status: 'project' }] };
    const f = analyze(p, inputs).findings.filter(x => [x.item, x.other].includes('B1'));
    expect(f.some(x => x.code === 'basin-twice' && x.severity === 'warning')).toBe(true);
    expect(f.some(x => x.code === 'clash')).toBe(false);
  });
  it('placements follow their host wall (stored in the surface frame)', () => {
    const narrow = analyze(furnishedPart(), fixtureInputs(2700));
    expect(narrow.findings.find(f => f.code === 'D-CEILING')!.value_mm).toBe(200);
  });
  it('publishes service requests for fixtures needing water, drain or a socket', () => {
    const lc = { component: { id: 'furniture', workspace: 'demo', settings: {} } as never, parts: { [PART]: furnishedPart() } as never };
    const outs = computeAll(plugin, lc, inputs) as { requests: { points: { kind: string; status: string; for: string }[] } };
    const wc = outs.requests.points.filter(p => p.for.endsWith('#F1'));
    expect(wc.map(p => p.kind).sort()).toEqual(['waste', 'water_cold']);
    expect(outs.requests.points.every(p => p.status === 'to_verify')).toBe(true);
    expect(outs.requests.points.some(p => p.kind === 'socket' && p.for.endsWith('#F5'))).toBe(true);
  });
  it('commands: place, offset from the end corner, remove', () => {
    const lc = { component: { id: 'f', workspace: 'w', settings: {} } as never, parts: plugin.definition.create({} as never, {}) };
    let parts = applyCommand(plugin, lc, 'furnishing.place', { product: 'generic:wc', room: 'R01', host: { wall: 'S2', u: 450, from: 'end', gap: 0 } });
    parts = applyCommand(plugin, { ...lc, parts }, 'furnishing.setOffset', { id: 'F1', u: 500 });
    expect((parts[PART] as unknown as FurnishingPart).items[0].host!.u).toBe(500);
    parts = applyCommand(plugin, { ...lc, parts }, 'furnishing.remove', { id: 'F1' });
    expect((parts[PART] as unknown as FurnishingPart).items).toEqual([]);
  });
});

describe('kit', () => {
  it('conformance', { timeout: 60_000 }, async () => {
    const r = await runConformance(plugin);
    expect(r.ok, formatReport(r)).toBe(true);
  });
  it('300-step fuzz', { timeout: 120_000 }, async () => {
    const fx = await plugin.fixtures!();
    const rep = runFuzz(plugin, { fixture: fx.cases[0], steps: 300, seed: 7 });
    expect(rep.ok, formatFuzzReport(rep)).toBe(true);
    expect(rep.applied).toBeGreaterThan(100);
  });
});
