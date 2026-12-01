import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, measures, outputs } from './compute';
import { ICON, MODEL, ModelPart, emptyModel, migrateModelPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.model', version: '1.2.0',
    name: { pl: 'Model budynku', en: 'Building model' },
    description: { pl: 'Bryła 3D z kondygnacji: stropy, dach, schody, pomieszczenia, powierzchnie ścian, podłóg i sufitów oraz model semantyczny dla zestawień i kosztów.', en: '3D building from levels: slabs, roof, stairs, rooms, wall/floor/ceiling surfaces and the semantic model for schedules and costs.' },
    category: 'building', icon: ICON,
    ports: {
      inputs: [
        input('levels', 'Geometry.Level', '1..n', { pl: 'Kondygnacje', en: 'Levels' }),
        // R2: tiles and paint on the surfaces, furniture, real products (textures, sizes, GLB)
        input('finishes', 'FinishLayout', '0..n', { pl: 'Układy okładzin', en: 'Finish layouts' }),
        input('placements', 'PlacementSet', '0..n', { pl: 'Wyposażenie', en: 'Placements' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
      ],
      outputs: [
        output('rooms', 'RoomSet', { pl: 'Pomieszczenia', en: 'Rooms' }),
        output('surfaces', 'SurfaceSet', { pl: 'Powierzchnie', en: 'Surfaces' }),
        output('semantic', 'SemanticModel', { pl: 'Model semantyczny', en: 'Semantic model' }),
        output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
        output('levelDefs', 'LevelDefs', { pl: 'Definicje kondygnacji', en: 'Level definitions' }),
        output('building', 'Geometry.Building', { pl: 'Budynek (geometria)', en: 'Building geometry' }),
      ],
    },
    suggestedSources: [
      { port: 'levels', fromType: 'myhouse.floorplan', fromPort: 'level' },
      { port: 'finishes', fromType: 'myhouse.cladding', fromPort: 'layout' },
      { port: 'placements', fromType: 'myhouse.furnishing', fromPort: 'placements' },
      { port: 'products', fromType: 'myhouse.library', fromPort: 'products' },
    ],
    capabilities: ['editor3d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: { [MODEL]: definePart(ModelPart, 3, migrateModelPart) },
    create: () => ({ [MODEL]: emptyModel() }),
  },
  outputs,
  commands,
  checks,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the shell bundle
});

export default plugin;
