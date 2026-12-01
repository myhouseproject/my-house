import type { ComponentTypePlugin } from '../../sdk';
import { definePart, definePlugin, input, output } from '../../sdk';
import type { CaptureModule } from './capture/api';
import { commands } from './commands';
import { checks, measures, outputs } from './compute';
import { fixtures } from './fixtures';
import { ICON, READINGS, ReadingsPart, migrateV1 } from './model';

/** `ui.capture` is the phone Capture flow (E13-F02-S01), opened by the shell at `#/capture`. It is not in the frozen
 *  plugin interface yet (requested in INTERFACE_REQUESTS.md, R1 – D); the shell reads it as an optional extra. */
const ui: ComponentTypePlugin['ui'] & { capture: () => Promise<CaptureModule> } = {
  editor: () => import('./editor'),
  capture: () => import('./capture'),
};

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.survey', version: '1.1.0',
    name: { pl: 'Inwentaryzacja', en: 'Survey' },
    description: { pl: 'Odczyty wymiarów z budowy, szkicu lub zdjęcia: wartość, wyrażenie („75+100+90 cm”), metoda, kto i kiedy, pomieszczenie, status i miejsce na zdjęciu. Pomiar telefonem w trybie Pomiar ⊕.', en: 'Dimension readings from site, a sketch or a photo: value, expression (“75+100+90 cm”), method, who and when, room, status and photo pin. Phone capture via Capture ⊕.' },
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
  ui,
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
