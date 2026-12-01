import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, outputs } from './compute';
import { fixtures } from './fixtures';
import { ICON, SCHEDULE, SchedulePart, emptySchedule, migrateSchedulePart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.schedule', version: '1.1.0',
    name: { pl: 'Zestawienie', en: 'Schedule' },
    description: { pl: 'Zestawienia z modelu budynku: pomieszczenia, stolarka, ściany, powierzchnie, warstwy, kondygnacje; kolumny obliczeniowe, filtr, sumy. Eksport CSV i XLSX.', en: 'Schedules from the building model: rooms, doors and windows, walls, surfaces, layers, levels; calculated columns, filter, totals. CSV and XLSX export.' },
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
    parts: { [SCHEDULE]: definePart(SchedulePart, 2, migrateSchedulePart) },
    create: () => ({ [SCHEDULE]: emptySchedule() }),
  },
  outputs,
  commands,
  checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
