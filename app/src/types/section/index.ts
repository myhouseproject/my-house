// Section / elevation (E17-F01-S01..S03): a cut line on the plan → Drawing2D with poché, levels and height
// dimensions; automatic façade elevations N/E/S/W; view templates (Permit, Electrical, Tiling, Client).
import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { outputs } from './compute';
import { ICON, SECTION, SectionPart, defaultSection } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.section', version: '1.0.0',
    name: { pl: 'Przekrój / elewacja', en: 'Section / elevation' },
    description: { pl: 'Linia przekroju na rzucie → przekrój z zakreskowaniem, poziomami i wymiarami wysokości; elewacje N/E/S/W z modelu; szablony widoków.', en: 'A section line on the plan → section with poché, levels and height dimensions; N/E/S/W elevations from the model; view templates.' },
    category: 'building', icon: ICON,
    ports: {
      inputs: [input('building', 'Geometry.Building', '1', { pl: 'Budynek', en: 'Building' })],
      outputs: [
        output('view', 'Drawing2D', { pl: 'Rysunek', en: 'Drawing' }),
        output('elevations', 'Drawing2D', { pl: 'Elewacje N/E/S/W', en: 'Elevations N/E/S/W' }),
        output('plan', 'Drawing2D', { pl: 'Rzut z linią przekroju', en: 'Plan with section line' }),
      ],
    },
    suggestedSources: [{ port: 'building', fromType: 'myhouse.model', fromPort: 'building' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: { [SECTION]: definePart(SectionPart) },
    create: (_ctx, settings) => ({ [SECTION]: { ...defaultSection(), ...(typeof settings.name === 'string' ? { name: settings.name } : {}) } as never }),
  },
  outputs,
  commands,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
