// Drawing sheet set (E28-F01-S01..S06): sheets with viewports onto Drawing2D outputs, tables, auto title block,
// generated tiler pages from FinishLayout, vector PDF export, issued revisions with staleness, pre-flight.
import { definePart, definePlugin, input, output } from '../../sdk';
import { commands, bodies } from './commands';
import { checks, outputs } from './compute';
import { ICON, SHEETS, SheetSetSchema, emptySheetSet } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.sheet', version: '1.2.0',   // 1.1.0 (S4c, additive): seen, sheet.markReviewed, placeView seen/sheetSize, arrange size/seen, checks; 1.2.0 (round 7, additive): title block address + client
    name: { pl: 'Arkusze do druku', en: 'Sheets for print' },
    description: { pl: 'Zestaw arkuszy A4/A3/A2 z tabelką: widoki w skali, tabele, plan dla glazurnika z listą docinek, eksport PDF wektorowy w skali, rewizje i kontrola przed wydaniem.', en: 'A4/A3/A2 sheet set with title block: scaled views, tables, tiler plan with cut list, true-scale vector PDF, revisions and pre-flight check.' },
    category: 'deliverables', icon: ICON,
    ports: {
      inputs: [
        input('view', 'Drawing2D', '0..n', { pl: 'Rysunki', en: 'Drawings' }, { policy: 'review' }),
        input('table', 'Table', '0..n', { pl: 'Tabele', en: 'Tables' }, { policy: 'review' }),
        input('image', 'Image', '0..n', { pl: 'Obrazy', en: 'Images' }, { policy: 'review' }),
        input('finishes', 'FinishLayout', '0..n', { pl: 'Układ okładzin', en: 'Finish layout' }, { policy: 'review' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'review' }),
        input('quantities', 'Quantities', '0..n', { pl: 'Ilości (okładziny)', en: 'Quantities (cladding)' }, { policy: 'review' }),
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }, { policy: 'review' }),
      ],
      outputs: [
        output('pdf', 'PdfDocument', { pl: 'PDF', en: 'PDF' }),
        output('index', 'Table', { pl: 'Spis arkuszy', en: 'Sheet index' }),
      ],
    },
    suggestedSources: [{ port: 'finishes', fromType: 'myhouse.cladding', fromPort: 'layout' }, { port: 'quantities', fromType: 'myhouse.cladding', fromPort: 'quantities' }, { port: 'view', fromType: 'myhouse.room', fromPort: 'unfolding' }, { port: 'surfaces', fromType: 'myhouse.model', fromPort: 'surfaces' }],
    capabilities: ['editor2d', 'export'], maturity: 'basic',
  },
  definition: {
    parts: { [SHEETS]: definePart(SheetSetSchema) },
    create: (_ctx, settings) => ({ [SHEETS]: emptySheetSet(typeof settings.title === 'string' ? settings.title : 'Sheets') as never }),
  },
  outputs,
  checks,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
