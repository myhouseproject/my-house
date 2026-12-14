// Cost estimate (E-costs): every quantity line of the connected items (kitchen, furniture, finishes, lights,
// plumbing…) priced from the catalogue or the producer's estimate, your own unit prices, lines you add (labour,
// transport), VAT and totals; export to Excel (CSV). Quantities stay in the items that own them.
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { measures, outputs } from './compute';
import { CostsPart, ICON, PART, TYPE_ID, emptyPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: TYPE_ID, version: '1.1.0',
    name: { pl: 'Kosztorys', en: 'Cost estimate' },
    description: { pl: 'Ilości ze wszystkich elementów z cenami, własne pozycje, VAT i suma.', en: 'Quantities from every item with prices, your own lines, VAT and totals.' },
    category: 'money', icon: ICON,
    ports: {
      inputs: [
        input('quantities', 'Quantities', '0..n', { pl: 'Ilości', en: 'Quantities' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty (ceny)', en: 'Products (prices)' }, { policy: 'pinned' }),
        input('quotes', 'FileSet', '0..n', { pl: 'Oferty (pliki)', en: 'Quotes (files)' }),
        input('semantic', 'SemanticModel', '0..1', { pl: 'Model budynku (podłogi, ściany, drzwi, okna)', en: 'Building model (floors, walls, doors, windows)' }),
      ],
      outputs: [
        output('budget', 'Budget', { pl: 'Budżet', en: 'Budget' }),
        output('table', 'Table', { pl: 'Kosztorys', en: 'Cost estimate' }),
      ],
    },
    suggestedSources: [{ port: 'products', fromType: 'myhouse.library', fromPort: 'products' }, { port: 'semantic', fromType: 'myhouse.model', fromPort: 'semantic' }],
    capabilities: ['compute', 'export'], maturity: 'basic',
  },
  definition: { parts: { [PART]: definePart(CostsPart, 1) }, create: () => ({ [PART]: emptyPart() }) },
  outputs, commands, measures,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),
});

export default plugin;
