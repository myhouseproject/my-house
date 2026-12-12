import type { ComponentTypePlugin } from '../../sdk';
import { definePart, definePlugin, input, output } from '../../sdk';
import type { CaptureHook } from '../../sdk/capture';
import { bodies, commands } from './commands';
import { checks, measures, outputs } from './compute';
import { ICON, READINGS, ReadingsPart, migrateV1 } from './model';

/** `ui.capture` = the phone Capture flow (E13-F02-S01) through the shell's Capture ⊕ hook (sdk/capture.ts, IR-F-02). */
const ui: ComponentTypePlugin['ui'] & { capture: CaptureHook } = {
  editor: () => import('./editor'),
  capture: { label: { pl: 'Pomiar', en: 'Measure' }, order: 10, view: () => import('./capture/hooked') },
};

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.survey', version: '1.2.0',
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
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  checks,
  measures,
  ui,
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
