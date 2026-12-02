import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, outputs } from './compute';
import { ICON, SCHEDULE, SchedulePart, emptySchedule, migrateSchedulePart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.schedule', version: '1.2.0',
    name: { pl: 'Zestawienie', en: 'Schedule' },
    description: { pl: 'Zestawienia z modelu budynku i okładzin: pomieszczenia, drzwi, okna, ściany, powierzchnie, warstwy, kondygnacje, wykończenia i płytki; lista pól, grupowanie z sumami, filtry, kolumny obliczeniowe z kontrolą jednostek. Eksport CSV i XLSX.', en: 'Schedules from the building model and cladding: rooms, doors, windows, walls, surfaces, layers, levels, finishes and tiles; field list, grouping with subtotals, filters, calculated columns with unit checks. CSV and XLSX export.' },
    category: 'deliverables', icon: ICON,
    ports: {
      inputs: [
        input('semantic', 'SemanticModel', '0..1', { pl: 'Model semantyczny', en: 'Semantic model' }),
        input('rooms', 'RoomSet', '0..1', { pl: 'Pomieszczenia', en: 'Rooms' }),
        input('finishes', 'FinishLayout', '0..1', { pl: 'Układ wykończeń (okładziny)', en: 'Finish layout (cladding)' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty (nazwy, ceny)', en: 'Products (names, prices)' }),
      ],
      outputs: [output('table', 'Table', { pl: 'Tabela', en: 'Table' })],
    },
    suggestedSources: [{ port: 'semantic', fromType: 'myhouse.model', fromPort: 'semantic' }, { port: 'finishes', fromType: 'myhouse.cladding', fromPort: 'layout' }, { port: 'products', fromType: 'myhouse.library', fromPort: 'products' }],
    capabilities: ['compute', 'export'], maturity: 'ready',
  },
  definition: {
    parts: { [SCHEDULE]: definePart(SchedulePart, 3, migrateSchedulePart) },
    create: () => ({ [SCHEDULE]: emptySchedule() }),
  },
  outputs,
  commands,
  checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
