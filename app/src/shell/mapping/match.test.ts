import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, partRefs, type LoadedComponent } from '../../sdk';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { R01_CAPTURE, R01_PLAN_PARTS, R01_TYPED, migratePlanParts } from './fixtures';
import { autoMatch, buildCommands, contextRoomOf, guessSpecs, indexPlan, mappingOf } from './match';
import type { PlanLevelLike } from './plan';

const registry = createBuiltinRegistry();
const floorplan = registry.get('myhouse.floorplan')!;
const planComponent = (parts = migratePlanParts(createBuiltinRegistry().get('myhouse.floorplan')!, R01_PLAN_PARTS())): LoadedComponent => ({
  component: { schema: 'myhouse.component/1', id: 'plan-l0', workspace: 'demo', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'Rzut parteru',
    parts: partRefs(floorplan), settings: { level: 'L0' }, connectors: [{ id: 'c-m', target: { port: 'measurements' }, source: { component: 'spec-r01', port: 'measurements' }, policy: 'review' }],
    lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' } } },
  parts,
});
const levelOf = (c: LoadedComponent) => computeOutput(floorplan, c, 'level') as PlanLevelLike;
const opts = { tolerance_mm: 5, rule: 'source' as const };

describe('plan index (rooms, sides, corners, targets)', () => {
  it('numbers sides S1…Sn from the polygon, finds wall faces and openings along them', () => {
    const idx = indexPlan(levelOf(planComponent()));
    const r01 = idx.rooms.find(r => r.id === 'R01')!;
    expect(r01.sides.map(s => [s.name, s.length, s.wall?.id, s.wall?.side])).toEqual([['S1', 3980, 'P2', -1], ['S2', 2510, 'P3', -1], ['S3', 3980, 'Z2', 1], ['S4', 2510, 'Z1', 1]]);
    expect(r01.sides[0].openings).toEqual([{ id: 'D1', type: 'door', from: 650, to: 1450, width: 800 }]);
    expect(idx.targets.get('offset:D1@R01.N1')?.current).toBe(650);
    expect(idx.targets.get('thickness:P2')?.current).toBe(100);
  });
});

describe('auto-match (E05-F04-S02)', () => {
  it('capture hints match with high confidence; Δ and tolerance; diagonals are checks (n/a)', () => {
    const idx = indexPlan(levelOf(planComponent()));
    const rows = autoMatch(R01_CAPTURE, idx, undefined, opts);
    expect(rows.map(r => [r.key, r.confidence, r.targets.map(t => t.spec).join(','), r.delta, r.over])).toEqual([
      ['m1', 'high', 'side:R01.S1', -30, true],
      ['m2', 'high', 'side:R01.S2', -30, true],
      ['m3', 'high', 'side:R01.S4', -30, true],
      ['m4', 'high', 'offset:D1@R01.N1', 50, true],
      ['m5', 'high', 'thickness:P2', 20, true],
      ['m6', 'n/a', '', undefined, false],
    ]);
    expect(rows.filter(r => r.apply).map(r => r.key)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    // rule "keep plan": beyond tolerance is not applied by default
    expect(autoMatch(R01_CAPTURE, idx, undefined, { ...opts, rule: 'keep' }).filter(r => r.apply)).toEqual([]);
  });
  it('typed readings match by name with the survey name as room context', () => {
    const idx = indexPlan(levelOf(planComponent()));
    const ctx = contextRoomOf('Pomiary łazienki R01');
    expect(ctx).toBe('R01');
    expect(guessSpecs(R01_TYPED[1], ctx)).toEqual(['side:R01.S2', 'side:R01.S4']);
    const rows = autoMatch(R01_TYPED, idx, undefined, { ...opts, contextRoom: ctx });
    const by = Object.fromEntries(rows.map(r => [r.key, [r.confidence, r.targets.map(t => t.spec).join(',')]]));
    expect(by).toEqual({
      s1_finished_mm: ['high', 'side:R01.S1'],
      s2_s4_finished_mm: ['high', 'side:R01.S2,side:R01.S4'],
      d1_from_n1_mm: ['check', 'offset:D1@R01.N1'],
      d1_width_mm: ['high', 'width:D1'],
      p2_core_thickness_mm: ['check', 'thickness:P2'],
      ceiling_mm: ['high', 'height:R01'],
      niche_mm: ['none', ''],
      misc: ['none', ''],
    });
  });
  it('saved mapping wins and "-" keeps a reading deliberately unmapped', () => {
    const idx = indexPlan(levelOf(planComponent()));
    const rows = autoMatch(R01_TYPED, idx, { misc: 'height:R02', niche_mm: '-' }, opts);
    expect(rows.find(r => r.key === 'misc')).toMatchObject({ confidence: 'manual', apply: false });   // to_verify is never applied by default
    expect(rows.find(r => r.key === 'niche_mm')).toMatchObject({ ignored: true, apply: false });
    expect(mappingOf(rows)).toMatchObject({ misc: 'height:R02', niche_mm: '-' });
  });
});

describe('commands from accepted rows', () => {
  it('builds frozen floor plan commands with claims bound to the readings; S2/S4 become one dimension', () => {
    const idx = indexPlan(levelOf(planComponent()));
    const rows = autoMatch(R01_CAPTURE, idx, undefined, opts);
    const res = buildCommands(rows, new Set(rows.filter(r => r.apply).map(r => r.key)), idx, { workspace: 'demo', plan: 'plan-l0', survey: 'spec-r01' });
    expect(res.commands.map(c => [c.type, c.payload])).toEqual([
      ['floorplan.addDimension', { a: { wall: 'Z1', side: 1, face: 'finish' }, b: { wall: 'P3', side: -1, face: 'finish' }, axis: 'y', id: 'M.spec-r01.m1', target: 3950, expression: '70+250+75cm' }],
      ['floorplan.addDimension', { a: { wall: 'P2', side: -1, face: 'finish' }, b: { wall: 'Z2', side: 1, face: 'finish' }, axis: 'x', id: 'M.spec-r01.m2', target: 2480, expression: '248cm' }],
      ['floorplan.setOpeningFromCorner', { opening: 'D1', corner: 'R01.N1', offset: 700, expression: '700mm' }],
      ['floorplan.setThickness', { wall: 'P2', value: 120, expression: '120mm' }],
    ]);
    expect(res.commands[0]).toMatchObject({ target: 'demo/plan-l0', claim: { status: 'measured', intent: 'correction', sourceId: 'bind:spec-r01:measurements/m1', expression: '70+250+75cm' } });
    expect([...res.changes.walls].sort()).toEqual(['P2', 'P3', 'Z1', 'Z2']);
    // re-apply after the dimension exists → setDimension
    const again = buildCommands(rows, new Set(['m1']), idx, { workspace: 'demo', plan: 'plan-l0', survey: 'spec-r01', existingDimensions: new Set(['M.spec-r01.m1']) });
    expect(again.commands[0]).toMatchObject({ type: 'floorplan.setDimension', payload: { dimension: 'M.spec-r01.m1', target: 3950 } });
  });

  it('commands the floor plan already implements change its geometry (P2 120 mm, D1 width) with measured claims', () => {
    const c = planComponent();
    const idx = indexPlan(levelOf(c));
    const rows = autoMatch(R01_TYPED, idx, undefined, { ...opts, contextRoom: 'R01' });
    const res = buildCommands(rows, new Set(['p2_core_thickness_mm', 'd1_width_mm']), idx, { workspace: 'demo', plan: 'plan-l0', survey: 'spec-r01' });
    let parts = c.parts;
    for (const cmd of res.commands) parts = applyCommand(floorplan, { ...c, parts }, cmd.type, cmd.payload, { claim: cmd.claim });
    const after = levelOf({ ...c, parts });
    expect(after.walls.find(w => w.id === 'P2')).toMatchObject({ thickness_mm: 120 });
    expect(after.openings.find(o => o.id === 'D1')).toMatchObject({ width_mm: 800 });
    const p2 = ((parts['walls.yaml'] as { walls: { id: string; layers: { core: { claims: { source_id?: string }[] } } }[] }).walls.find(w => w.id === 'P2')!);
    expect(p2.layers.core.claims.at(-1)!.source_id).toBe('bind:spec-r01:measurements/p2_core_thickness_mm');
  });
});
