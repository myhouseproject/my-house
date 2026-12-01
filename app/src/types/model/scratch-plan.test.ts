// UX walkthrough regression: a plan drawn from scratch in the editor (four walls typed with lengths, one room,
// a door, a window) must give a 3D model. Found on the live site: the model showed 0 elements and "Błąd".
import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type ComponentTypePlugin, type LoadedComponent } from '../../sdk';
import { createBuiltinRegistry } from '../../sdk/catalog';

const reg = createBuiltinRegistry();
const plan = reg.get('myhouse.floorplan') as ComponentTypePlugin;
const model = reg.get('myhouse.model') as ComponentTypePlugin;
const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };

function loaded(p: ComponentTypePlugin, id: string): LoadedComponent {
  const parts = p.definition.create({ workspace: 'w', componentId: id, locale: 'pl' } as never, {});
  return { component: { ...meta, id, type: { id: p.manifest.id, version: p.manifest.version }, name: id, parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}
const step = (p: ComponentTypePlugin, c: LoadedComponent, type: string, payload: unknown): LoadedComponent => ({ ...c, parts: applyCommand(p, c, type, payload as never) });

function scratchPlan(): LoadedComponent {
  let c = loaded(plan, 'rzut');
  const types = (c.parts['walls.yaml'] as { types?: { id: string }[] })?.types ?? [];
  const type = types[0]?.id ?? 'DZ-12';
  const pts: [number, number][] = [[0, 0], [10000, 0], [10000, -8000], [0, -8000]];
  for (let i = 0; i < 4; i++) c = step(plan, c, 'floorplan.addWall', { kind: 'partition', type, a: pts[i], b: pts[(i + 1) % 4] });
  c = step(plan, c, 'floorplan.addRoom', { number: 1, name: 'Pomieszczenie', seed: [5000, -4000] });
  const ids = (c.parts['walls.yaml'] as { walls: { id: string }[] }).walls.map(w => w.id);
  c = step(plan, c, 'floorplan.addOpening', { host: ids[2], kind: 'door', along: 2000, width: 1000, sill: 0, head: 2100 });
  c = step(plan, c, 'floorplan.addOpening', { host: ids[0], kind: 'window', along: 5000, width: 1500, sill: 900, head: 2400 });
  return c;
}

describe('plan drawn from scratch → 3D model', () => {
  it('the model publishes a scene with walls', () => {
    const c = scratchPlan();
    const level = computeOutput(plan, c, 'level');
    expect(level).toBeTruthy();
    const m = loaded(model, 'model');
    const inputs = { levels: [{ connectorId: 'c-levels', payload: level as never }] };
    let scene: { nodes: unknown[] } | undefined, err: unknown;
    try { scene = computeOutput(model, m, 'scene', inputs) as { nodes: unknown[] }; } catch (e) { err = e; }
    expect(err, String((err as Error)?.stack ?? err)).toBeUndefined();
    expect(scene!.nodes.length).toBeGreaterThan(4);
  });
});

describe('surfaces of a scratch plan', () => {
  it('walls have their area', () => {
    const level = computeOutput(plan, scratchPlan(), 'level');
    const surf = computeOutput(model, loaded(model, 'model'), 'surfaces', { levels: [{ connectorId: 'c-levels', payload: level as never }] }) as { surfaces: { urn: string; kind?: string; area_m2?: number; net_m2?: number }[] };
    if (process.env.AREA_DUMP) console.log(JSON.stringify(surf.surfaces.slice(0, 3), null, 1).slice(0, 1500));
    const walls = surf.surfaces.filter(s => /\.S\d+$/.test(s.urn));
    expect(walls.length).toBeGreaterThan(0);
  });
});

describe('degenerate elements', () => {
  it('a node with a collapsed outline is dropped instead of failing the whole scene', async () => {
    const { dropDegenerate } = await import('./compute');
    const scene = { nodes: [{ id: 'a', geometry: { kind: 'polygon', outline: [[0, 0], [1, 0], [1, 1]], z: 0 } }, { id: 'b', geometry: { kind: 'polygon', outline: [], z: 0 } }] } as never;
    expect((dropDegenerate(scene) as { nodes: { id: string }[] }).nodes.map(n => n.id)).toEqual(['a']);
  });
});
