// Synthetic, anonymised fixture: one Geometry.Level as published by a floor plan (fixture-level.json is
// generated from the floorplan plugin's synthetic plan; the catalog pipeline test checks it never drifts).
import type { ComponentTypePlugin, FixtureSet } from '../../sdk';
import { partRefs } from '../../sdk';
import level from './fixture-level.json';

export const DEMO_LEVEL = level;

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [{
    name: 'one level, two rooms',
    component: {
      component: {
        schema: 'myhouse.component/1', id: 'model', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Model budynku',
        parts: partRefs(plugin), settings: {}, connectors: [{ id: 'c-levels', target: { port: 'levels' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' }],
        lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
      },
      parts: { 'model.yaml': { cut_mm: 1600, surfaceDatum: 'core' } },
    },
    inputs: { levels: [{ connectorId: 'c-levels', payload: level }] },
  }],
});
