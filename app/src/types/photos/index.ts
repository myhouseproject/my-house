// Photos & scans (Zdjęcia i skany) – E12-F02-S01: gallery, pins on the plan where each photo was taken, camera
// direction, annotations (arrow, text, circle, measurement overlay) and links to element URNs. Publishes FileSet
// (files) and PhotoSet (pins/links – the room sheet shows the photos linked to its room).
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { outputs } from './compute';
import { ICON, PHOTOS, PhotosPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.photos', version: '1.0.0',
    name: { pl: 'Zdjęcia i skany', en: 'Photos & scans' },
    description: { pl: 'Zdjęcia z budowy i skany z datą, pinezką na rzucie (miejsce i kierunek), adnotacjami (strzałka, tekst, wymiar) i powiązaniem z elementami – dokumentacja postępu prac.', en: 'Site photos and scans with date, a pin on the plan (place and direction), annotations (arrow, text, dimension) and links to elements – progress documentation.' },
    category: 'sources', icon: ICON,
    ports: {
      inputs: [input('plan', 'Geometry.Level', '0..n', { pl: 'Rzut (do pinezek)', en: 'Plan (for pins)' })],
      outputs: [
        output('photos', 'FileSet', { pl: 'Zdjęcia (pliki)', en: 'Photos (files)' }),
        { name: 'pins', contract: 'PhotoSet@1.0.0', cost: 'cheap', label: { pl: 'Zdjęcia na rzucie', en: 'Photos on the plan' } },
      ],
    },
    suggestedSources: [{ port: 'plan', fromType: 'myhouse.floorplan', fromPort: 'level' }],
    capabilities: ['editor2d', 'import'], maturity: 'basic',
  },
  definition: {
    parts: { [PHOTOS]: definePart(PhotosPart) },
    create: () => ({ [PHOTOS]: { photos: [] } }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
