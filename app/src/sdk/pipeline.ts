// The built-in producer → consumer chain on synthetic data: floorplan → model → schedule / room.
// Used by scripts/gen-fixtures.ts (writes consumer fixtures) and by the catalog test (checks they never drift).
import type { ComponentTypePlugin, LoadedComponent, ResolvedInputs } from './types';
import { createBuiltinRegistry } from './catalog';
import { computeOutput } from './compute';

const one = (connectorId: string, payload: unknown): ResolvedInputs[string] => [{ connectorId, payload }];

export async function pipelineFixtures(): Promise<Record<string, unknown>> {
  const reg = createBuiltinRegistry();
  const get = (id: string) => reg.get(id) as ComponentTypePlugin;
  const first = async (p: ComponentTypePlugin): Promise<LoadedComponent> => (await p.fixtures!()).cases[0].component;
  const floorplan = get('myhouse.floorplan'), model = get('myhouse.model');
  const plan = await first(floorplan);
  const level = computeOutput(floorplan, plan, 'level');
  const planRooms = computeOutput(floorplan, plan, 'rooms');
  const modelComp = await first(model);
  const inputs = { levels: one('c-levels', level) };
  const semantic = computeOutput(model, modelComp, 'semantic', inputs);
  const modelRooms = computeOutput(model, modelComp, 'rooms', inputs);
  return {
    'types/model/fixture-level.json': level,
    'types/schedule/fixture-rooms.json': planRooms,
    'types/schedule/fixture-semantic.json': semantic,
    'types/room/fixture-rooms.json': modelRooms,
  };
}
