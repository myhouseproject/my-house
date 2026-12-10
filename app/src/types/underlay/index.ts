// Scaled underlay (Podkład w skali) – PDF pages and images calibrated to project millimetres (E14-F01).
import { definePart, definePlugin, input, output } from '../../sdk';
import { commands, bodies } from './commands';
import { checks, outputs } from './compute';
import { ICON, UNDERLAY, UnderlayPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.underlay', version: '1.0.0',
    name: { pl: 'Podkład w skali', en: 'Scaled underlay' },
    description: { pl: 'Strony PDF lub obrazy przeskalowane dwoma punktami, podziałką albo skalą z rysunku – podkład do rysowania ścian. Każda strona ma własną kalibrację.', en: 'PDF pages or images scaled with two points, a scale bar or the stated scale – the underlay for drawing walls. Every page has its own calibration.' },
    category: 'sources', icon: ICON,
    ports: {
      inputs: [
        input('source', 'PdfPageSet', '0..n', { pl: 'Strony PDF', en: 'PDF pages' }),
        input('files', 'FileSet', '0..n', { pl: 'Obrazy (JPG/PNG)', en: 'Images (JPG/PNG)' }),
      ],
      outputs: [output('underlay', 'ScaledUnderlay', { pl: 'Podkład', en: 'Underlay' })],
    },
    suggestedSources: [{ port: 'source', fromType: 'myhouse.documents', fromPort: 'pages' }, { port: 'files', fromType: 'myhouse.documents', fromPort: 'files' }],
    capabilities: ['editor2d', 'import'], maturity: 'basic',
  },
  definition: {
    parts: { [UNDERLAY]: definePart(UnderlayPart) },
    create: () => ({ [UNDERLAY]: { pages: [] } }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
