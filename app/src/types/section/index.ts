// Section / elevation (E17-F01-S01..S03): a cut line on the plan → Drawing2D with poché, levels and height
// dimensions; automatic façade elevations N/E/S/W; view templates (Permit, Electrical, Tiling, Client).
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { outputs } from './compute';
import { ICON, SECTION, SECTION_PART_VERSION, SectionPart, defaultSection, migrateSectionV1, nextSectionName } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.section', version: '1.1.0',
    name: { pl: 'Przekrój / elewacja', en: 'Section / elevation' },
    description: { pl: 'Linia przekroju na rzucie → przekrój z zakreskowaniem, poziomami i wymiarami wysokości; elewacje N/E/S/W z modelu; szablony widoków.', en: 'A section through the house drawn from the plan and the building model, with levels and heights; north, east, south and west elevations alongside.' },
    category: 'building', icon: ICON,
    ports: {
      inputs: [input('building', 'Geometry.Building', '1', { pl: 'Budynek', en: 'Building' })],
      outputs: [
        output('view', 'Drawing2D', { pl: 'Rysunek', en: 'Drawing' }),
        output('elevations', 'Drawing2D', { pl: 'Elewacje N/E/S/W', en: 'Elevations N/E/S/W' }),
        output('plan', 'Drawing2D', { pl: 'Rzut z linią przekroju', en: 'Plan with section line' }),
        // acceptance-5 B (additive): each elevation added alongside the section is its own drawing
        output('section', 'Drawing2D', { pl: 'Przekrój', en: 'Section' }),
        output('elevationN', 'Drawing2D', { pl: 'Elewacja północna', en: 'North elevation' }),
        output('elevationE', 'Drawing2D', { pl: 'Elewacja wschodnia', en: 'East elevation' }),
        output('elevationS', 'Drawing2D', { pl: 'Elewacja południowa', en: 'South elevation' }),
        output('elevationW', 'Drawing2D', { pl: 'Elewacja zachodnia', en: 'West elevation' }),
      ],
    },
    suggestedSources: [{ port: 'building', fromType: 'myhouse.model', fromPort: 'building' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: { [SECTION]: definePart(SectionPart, SECTION_PART_VERSION, { 1: old => migrateSectionV1(old) as never }) },
    create: (ctx, settings) => ({ [SECTION]: { ...defaultSection(),
      // a second section item is B-B, not A-A again
      name: typeof settings.name === 'string' ? settings.name : nextSectionName((ctx.siblings ?? []).map(p => String((p[SECTION] as { name?: unknown } | undefined)?.name ?? 'A-A'))) } as never }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
