// Cladding (Okładziny) – tile layouts, boards, paint and plaster per surface with options A/B/C (E19).
// Inputs: surfaces of a room (SurfaceSet, review policy, element filter), products (ProductRef, pinned), patterns
// (PatternLibrary, pinned), service points (snaps for the start point). Without a connected room the component
// still works on free-form surfaces (ux principle 2). Outputs: FinishLayout@1 (frozen R2 contract), Quantities,
// Drawing2D (unfolded surfaces), Table (cut list for the tiler) and VariantSet (options for the decision board).
import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, measures, outputs } from './compute';
import { fixtures } from './fixtures';
import { CLADDING, CladdingPart, ICON, OPTIONS, OptionsPart, emptyCladding, emptyOptions } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.cladding', version: '1.0.0',
    name: { pl: 'Okładziny', en: 'Cladding' },
    description: {
      pl: 'Płytki, deski, panele, farba i tynk dekoracyjny na powierzchniach pomieszczenia: wzór, fuga, punkt startu, pasy wysokości, docinki z regułą minimum, opcje A/B/C i ilości z zapasem.',
      en: 'Tiles, boards, panels, paint and decorative plaster on room surfaces: pattern, joint, start point, height bands, cuts with a minimum rule, options A/B/C and quantities with waste.',
    },
    category: 'interiors', icon: ICON,
    ports: {
      inputs: [
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }, { policy: 'review', filter: 'elements' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
        input('patterns', 'PatternLibrary', '0..1', { pl: 'Wzory układu', en: 'Patterns' }, { policy: 'pinned' }),
        input('points', 'ServicePointSet', '0..n', { pl: 'Punkty instalacji', en: 'Service points' }),
        input('placements', 'PlacementSet', '0..n', { pl: 'Armatura i meble', en: 'Fixtures' }),
      ],
      outputs: [
        output('layout', 'FinishLayout', { pl: 'Układ okładzin', en: 'Finish layout' }, 'heavy'),
        output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
        output('view', 'Drawing2D', { pl: 'Rozwinięcie ścian', en: 'Wall unfolding' }),
        output('cuts', 'Table', { pl: 'Lista docinek', en: 'Cut list' }),
        output('options', 'VariantSet', { pl: 'Opcje A/B/C', en: 'Options A/B/C' }),
      ],
    },
    suggestedSources: [
      { port: 'surfaces', fromType: 'myhouse.model', fromPort: 'surfaces' },
      { port: 'products', fromType: 'myhouse.library', fromPort: 'products' },
      { port: 'patterns', fromType: 'myhouse.library', fromPort: 'patterns' },
    ],
    capabilities: ['editor2d', 'compute', 'export'],
    maturity: 'basic',
  },
  definition: {
    parts: { [CLADDING]: definePart(CladdingPart), [OPTIONS]: definePart(OptionsPart) },
    create: () => ({ [CLADDING]: emptyCladding(), [OPTIONS]: emptyOptions() }),
  },
  outputs,
  commands,
  checks,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
