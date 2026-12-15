import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { checks, outputs } from './compute';
import { ICON, SCHEDULE, SchedulePart, emptySchedule, migrateSchedulePart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.schedule', version: '1.5.0',
    name: { pl: 'Zestawienie', en: 'Schedule' },
    description: { pl: 'Zestawienia z modelu budynku i okładzin: pomieszczenia, drzwi, okna, ściany, powierzchnie, warstwy, kondygnacje, wykończenia i płytki; lista pól, grupowanie z sumami, filtry, kolumny obliczeniowe z kontrolą jednostek. Eksport CSV i XLSX.', en: 'Lists of rooms, doors and windows, walls, roofs, finishes and tiles from the building model, with subtotals. Export to Excel.' },
    category: 'deliverables', icon: ICON,
    ports: {
      inputs: [
        input('semantic', 'SemanticModel', '0..1', { pl: 'Model semantyczny', en: 'Quantities from the building model' }),
        input('rooms', 'RoomSet', '0..n', { pl: 'Pomieszczenia', en: 'Rooms' }),
        input('finishes', 'FinishLayout', '0..1', { pl: 'Układ wykończeń (okładziny)', en: 'Finishes' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty (nazwy, ceny)', en: 'Products (names, prices)' }),
        // shopping list: quantities of the interior parts, and where their items stand (for the Room column)
        input('quantities', 'Quantities', '0..n', { pl: 'Ilości (meble, oświetlenie, wykończenia)', en: 'Quantities (furniture, lights, finishes)' }),
        input('placements', 'PlacementSet', '0..n', { pl: 'Wyposażenie (pomieszczenia)', en: 'Placed items (their rooms)' }),
        input('points', 'ServicePointSet', '0..n', { pl: 'Punkty instalacji (pomieszczenia)', en: 'Electrical and plumbing points (their rooms)' }),
        // shopping list: lines left out of the cost estimate are left out here too (#873)
        input('budget', 'Budget', '0..1', { pl: 'Kosztorys (pozycje pominięte)', en: 'Cost estimate (lines left out)' }),
      ],
      outputs: [output('table', 'Table', { pl: 'Tabela', en: 'Table' })],
    },
    suggestedSources: [{ port: 'semantic', fromType: 'myhouse.model', fromPort: 'semantic' }, { port: 'finishes', fromType: 'myhouse.cladding', fromPort: 'layout' }, { port: 'products', fromType: 'myhouse.library', fromPort: 'products' }, { port: 'quantities', fromType: 'myhouse.furnishing', fromPort: 'quantities' }, { port: 'placements', fromType: 'myhouse.furnishing', fromPort: 'placements' }, { port: 'budget', fromType: 'myhouse.costs', fromPort: 'budget' }],
    capabilities: ['compute', 'export'], maturity: 'ready',
  },
  definition: {
    parts: { [SCHEDULE]: definePart(SchedulePart, 3, migrateSchedulePart) },
    create: () => ({ [SCHEDULE]: emptySchedule() }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
