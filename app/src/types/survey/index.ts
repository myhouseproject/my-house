import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, measures, outputs } from './compute';
import { fixtures } from './fixtures';
import { ICON, READINGS, ReadingsPart, migrateV1 } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.survey', version: '1.0.0',
    name: { pl: 'Inwentaryzacja', en: 'Survey' },
    description: { pl: 'Odczyty wymiarów ze szkicu lub zdjęcia: wartość, wyrażenie („75+100+90 cm”), status i miejsce na zdjęciu.', en: 'Dimension readings from a sketch or photo: value, expression (“75+100+90 cm”), status and photo pin.' },
    category: 'sources', icon: ICON,
    ports: {
      inputs: [input('evidence', 'FileSet', '0..n', { pl: 'Dowody (pliki)', en: 'Evidence (files)' })],
      outputs: [output('measurements', 'Measurements', { pl: 'Pomiary', en: 'Measurements' })],
    },
    suggestedSources: [{ port: 'evidence', fromType: 'myhouse.documents', fromPort: 'files' }],
    capabilities: ['ai'], maturity: 'ready',
  },
  definition: {
    parts: { [READINGS]: definePart(ReadingsPart, 2, { 1: migrateV1 }) },
    create: () => ({ [READINGS]: { readings: [] } }),
  },
  outputs,
  commands,
  checks,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
