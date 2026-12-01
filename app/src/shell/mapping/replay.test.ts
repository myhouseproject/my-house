// R01 replay (E13-F02-S02, synthetic twin of the R07 scenario) through the real runtime, engine and built-in types:
// phone capture → ONE survey change; mapping dialog Apply → ONE plan change (connector mapping + bound claims).
import { describe, expect, it } from 'vitest';
import type { Json } from '../../core/model';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { R01_CAPTURE, R01_PLAN_PARTS, migratePlanParts } from './fixtures';
import { applyLabel, initialState, prepareMapping } from './prepare';
import { isPlanLevel, roomsOf } from './plan';
import { buildCommands } from './match';

async function setup() {
  let t = 0;
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(),
    clock: () => new Date(Date.UTC(2026, 1, 1, 10, 0, t++)).toISOString() });
  await rt.ready;
  const ws = await rt.createWorkspace({ name: 'Dom testowy' });
  rt.transact('Rzut', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'plan-l0', type: 'myhouse.floorplan', name: 'Rzut parteru', settings: { level: 'L0' }, parts: migratePlanParts(createBuiltinRegistry().get('myhouse.floorplan')!, R01_PLAN_PARTS()) as unknown as Json } }]);
  const survey = rt.createComponent({ type: 'myhouse.survey', name: 'Pomiary R01' });
  const connectorId = rt.connect({ target: { component: 'plan-l0', port: 'measurements' }, source: { component: survey, port: 'measurements' }, policy: 'review' });
  await rt.idle();
  return { rt, ws, survey, connectorId, registry };
}

const captured = R01_CAPTURE.map(({ key: _k, ...r }) => r) as unknown as Json[];

describe('R01 replay on the real runtime', () => {
  it('capture is one change; the mapping dialog proposes the plan updates with Δ', async () => {
    const { rt, ws, survey, connectorId, registry } = await setup();
    const before = rt.getSnapshot().undo.length;
    rt.transact('Pomiar R01: 6 odczytów', [{ type: 'survey.captureBatch', target: `${ws}/${survey}`, payload: { readings: captured } }]);
    await rt.idle();
    expect(rt.getSnapshot().undo.length).toBe(before + 1);
    const p = prepareMapping(rt.getSnapshot(), 'plan-l0', connectorId, initialState(undefined), registry);
    expect(p.problem).toBeUndefined();
    expect(p.rows.map(r => [r.key, r.confidence, r.delta])).toEqual([['m1', 'high', -30], ['m2', 'high', -30], ['m3', 'high', -30], ['m4', 'high', 50], ['m5', 'high', 20], ['m6', 'n/a', undefined]]);
    expect(p.build!.all[0]).toMatchObject({ type: 'core.updateConnector', payload: { connectorId, patch: { mapping: { m1: 'side:R01.S1', m2: 'side:R01.S2', m3: 'side:R01.S4', m4: 'offset:D1@R01.N1', m5: 'thickness:P2' }, options: { tolerance_mm: 5, rule: 'source' } } } });
    expect(applyLabel(p, 'pl')).toBe('Mapowanie pomiarów Pomiary R01 → Rzut parteru: 4 zmiany');
  });

  it('Apply is ONE changeset; supported commands change the plan with claims bound to the readings', async () => {
    const { rt, ws, survey, connectorId, registry } = await setup();
    rt.transact('Pomiar R01', [{ type: 'survey.captureBatch', target: `${ws}/${survey}`, payload: { readings: captured } }]);
    await rt.idle();
    const floorplan = registry.get('myhouse.floorplan')!;
    const supported = new Set(floorplan.commands.map(c => c.type));
    const all = prepareMapping(rt.getSnapshot(), 'plan-l0', connectorId, initialState(undefined), registry);
    // on a plan type that does not implement the R1 catalogue yet, apply only the rows it supports
    const toggles = Object.fromEntries(all.rows.map(r => [r.key, buildCommands([r], new Set([r.key]), all.idx!, { workspace: ws, plan: 'plan-l0', survey }).commands.every(c => supported.has(c.type))]));
    const p = prepareMapping(rt.getSnapshot(), 'plan-l0', connectorId, { ...initialState(undefined), toggles }, registry);
    const before = rt.getSnapshot().undo.length;
    rt.transact(applyLabel(p, 'pl'), p.build!.all);
    await rt.idle();
    const snap = rt.getSnapshot();
    expect(snap.undo.length).toBe(before + 1);
    expect(snap.undo.at(-1)!.commands.map(c => c.type)).toEqual(['core.updateConnector', ...p.build!.commands.map(c => c.type), 'core.refresh']);
    expect(snap.statuses['plan-l0'].freshness).not.toBe('stale');            // the review is accepted in the same change
    const k = snap.current!.components['plan-l0'].component.connectors.find(x => x.id === connectorId)!;
    expect(k.mapping).toMatchObject({ m5: 'thickness:P2' });
    const level = snap.outputs['plan-l0'].level;
    expect(isPlanLevel(level) && level.walls.find(w => w.id === 'P2')!.thickness_mm).toBe(120);
    const walls = (snap.current!.components['plan-l0'].parts['walls.yaml'] as { walls: { id: string; layers: { core: { claims: { source_id?: string; status: string }[] } } }[] }).walls;
    expect(walls.find(w => w.id === 'P2')!.layers.core.claims.at(-1)).toMatchObject({ status: 'measured', source_id: `bind:${survey}:measurements/m5` });
    // undo removes the whole mapping change at once
    rt.undo();
    await rt.idle();
    expect(rt.getSnapshot().current!.components['plan-l0'].component.connectors.find(x => x.id === connectorId)!.mapping).toBeUndefined();
  });

  const fullCatalogue = (() => { const fp = createBuiltinRegistry().get('myhouse.floorplan')!; return ['floorplan.addDimension', 'floorplan.setOpeningFromCorner'].every(t => fp.commands.some(c => c.type === t)); })();
  it.skipIf(!fullCatalogue)('full replay: finished-face dimensions drive the plan (needs the R1 floor plan catalogue)', async () => {
    const { rt, ws, survey, connectorId, registry } = await setup();
    rt.transact('Pomiar R01', [{ type: 'survey.captureBatch', target: `${ws}/${survey}`, payload: { readings: captured } }]);
    await rt.idle();
    const p = prepareMapping(rt.getSnapshot(), 'plan-l0', connectorId, initialState(undefined), registry);
    rt.transact(applyLabel(p, 'pl'), p.build!.all);
    await rt.idle();
    const level = rt.getSnapshot().outputs['plan-l0'].level;
    expect(isPlanLevel(level)).toBe(true);
    const r01 = roomsOf(level as never).find(r => r.id === 'R01')!;
    expect(r01.sides[0].length).toBeCloseTo(3950, 1);
    expect(r01.sides[1].length).toBeCloseTo(2480, 1);
  });
});

describe('MappingDialog renders (server-side smoke, pl + en)', () => {
  it('shows rows, Δ, confidence and the Apply button', async () => {
    const { rt, ws, survey, connectorId, registry } = await setup();
    rt.transact('Pomiar R01', [{ type: 'survey.captureBatch', target: `${ws}/${survey}`, payload: { readings: captured } }]);
    await rt.idle();
    const { createElement } = await import('react');
    const { renderToString } = await import('react-dom/server');
    const { MappingDialog } = await import('./MappingDialog');
    const pl = renderToString(createElement(MappingDialog, { runtime: rt, target: 'plan-l0', connectorId, locale: 'pl', registry, onClose: () => undefined }));
    expect(pl).toContain('Zastosuj mapowanie (4)');
    expect(pl).toContain('R01 S1 na gotowo');
    expect(pl).toContain('map-delta over');
    const en = renderToString(createElement(MappingDialog, { runtime: rt, target: 'plan-l0', connectorId: 'nope', locale: 'en', registry, onClose: () => undefined }));
    expect(en).toContain('Connection not found');
  });
});

describe('finished readings on walls without a finish layer (datum)', () => {
  it('reports the faces and, with assumed 15 mm plaster, keeps the core where the plan already was', async () => {
    const { rt, ws, survey, connectorId, registry } = await setup();
    rt.transact('Pomiar R01', [{ type: 'survey.captureBatch', target: `${ws}/${survey}`, payload: { readings: captured } }]);
    await rt.idle();
    const st = { ...initialState(undefined), toggles: { m4: false, m5: false } };
    const p0 = prepareMapping(rt.getSnapshot(), 'plan-l0', connectorId, st, registry);
    expect(p0.build!.gaps).toEqual([{ wall: 'P2', side: -1 }, { wall: 'P3', side: -1 }, { wall: 'Z1', side: 1 }, { wall: 'Z2', side: 1 }]);
    const p = prepareMapping(rt.getSnapshot(), 'plan-l0', connectorId, { ...st, plaster_mm: 15 }, registry);
    expect(p.build!.commands.slice(0, 4).map(c => [c.type, (c.payload as { key: string }).key, c.claim?.status])).toEqual(Array(4).fill(0).map((_, i) => ['floorplan.setLayer', ['finish:-1', 'finish:-1', 'finish:1', 'finish:1'][i], 'assumed']));
    const before = rt.getSnapshot().undo.length;
    rt.transact(applyLabel(p, 'pl'), p.build!.all);
    await rt.idle();
    expect(rt.getSnapshot().undo.length).toBe(before + 1);
    const level = rt.getSnapshot().outputs['plan-l0'].level as { walls: { id: string; rect: number[] }[] };
    const r = (id: string) => level.walls.find(w => w.id === id)!.rect;
    // wall rects include the plaster: finished gaps are the readings, cores stay where the plan had them (+2 × 15 mm)
    expect(r('P3')[1] - r('Z1')[3]).toBeCloseTo(3950, 1);
    expect((r('P3')[1] + 15) - (r('Z1')[3] - 15)).toBeCloseTo(3980, 1);
    expect(r('P2')[0] - r('Z2')[2]).toBeCloseTo(2480, 1);
    expect((r('P2')[0] + 15) - (r('Z2')[2] - 15)).toBeCloseTo(2510, 1);
    const r01 = roomsOf(level as never).find(x => x.id === 'R01')!;
    expect(r01.sides[0].length).toBeCloseTo(3950, 1);        // finished boundary
  });
});
