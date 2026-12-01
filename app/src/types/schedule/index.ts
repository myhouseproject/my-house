import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { outputs } from './compute';
import { fixtures } from './fixtures';
import { ICON, SCHEDULE, SchedulePart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.schedule', version: '1.0.0',
    name: { pl: 'Zestawienie', en: 'Schedule' },
    description: { pl: 'Pola, obwody, wysokości, ściany netto i otwory dla każdego pomieszczenia. Eksport CSV.', en: 'Area, perimeter, height, net walls and openings per room. CSV export.' },
    category: 'deliverables', icon: ICON,
    ports: {
      inputs: [
        input('semantic', 'SemanticModel', '0..1', { pl: 'Model semantyczny', en: 'Semantic model' }),
        input('rooms', 'RoomSet', '0..1', { pl: 'Pomieszczenia', en: 'Rooms' }),
      ],
      outputs: [output('table', 'Table', { pl: 'Tabela', en: 'Table' })],
    },
    suggestedSources: [{ port: 'semantic', fromType: 'myhouse.model', fromPort: 'semantic' }],
    capabilities: ['compute', 'export'], maturity: 'ready',
  },
  definition: {
    parts: { [SCHEDULE]: definePart(SchedulePart) },
    create: () => ({ [SCHEDULE]: { sort: 'number', title: 'Zestawienie powierzchni' } }),
  },
  outputs,
  commands,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
