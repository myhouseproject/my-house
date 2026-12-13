import { definePart, definePlugin, output } from '../../sdk';
import { bodies, commands } from './commands';
import { outputs } from './compute';
import { FILES, FilesPart, ICON } from './model';


const plugin = definePlugin({
  manifest: {
    id: 'myhouse.documents', version: '1.0.0',
    name: { pl: 'Dokumentacja', en: 'Documents' },
    description: { pl: 'Pliki źródłowe: projekt w PDF, zdjęcia, szkice, oferty. Każdy plik jest dowodem z sumą SHA-256.', en: 'Source files: PDF drawings, photos, sketches, offers. Every file is kept unchanged as proof.' },
    category: 'sources', icon: ICON,
    ports: {
      inputs: [],
      outputs: [output('files', 'FileSet', { pl: 'Pliki', en: 'Files' }), output('pages', 'PdfPageSet', { pl: 'Strony PDF', en: 'PDF pages' })],
    },
    capabilities: ['import'], maturity: 'ready',
  },
  definition: {
    parts: { [FILES]: definePart(FilesPart) },
    create: () => ({ [FILES]: { files: [] } }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
