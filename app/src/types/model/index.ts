import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { measures, outputs } from './compute';
import { fixtures } from './fixtures';
import { ICON, MODEL, ModelPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.model', version: '1.0.0',
    name: { pl: 'Model budynku', en: 'Building model' },
    description: { pl: 'Bryła 3D z kondygnacji: pomieszczenia, powierzchnie ścian, podłóg i sufitów, model semantyczny dla zestawień i kosztów.', en: '3D building from levels: rooms, wall/floor/ceiling surfaces and the semantic model for schedules and costs.' },
    category: 'building', icon: ICON,
    ports: {
      inputs: [input('levels', 'Geometry.Level', '1..n', { pl: 'Kondygnacje', en: 'Levels' })],
      outputs: [
        output('rooms', 'RoomSet', { pl: 'Pomieszczenia', en: 'Rooms' }),
        output('surfaces', 'SurfaceSet', { pl: 'Powierzchnie', en: 'Surfaces' }),
        output('semantic', 'SemanticModel', { pl: 'Model semantyczny', en: 'Semantic model' }),
        output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
      ],
    },
    suggestedSources: [{ port: 'levels', fromType: 'myhouse.floorplan', fromPort: 'level' }],
    capabilities: ['editor3d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: { [MODEL]: definePart(ModelPart) },
    create: () => ({ [MODEL]: { cut_mm: 1600, surfaceDatum: 'core' } }),
  },
  outputs,
  commands,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
