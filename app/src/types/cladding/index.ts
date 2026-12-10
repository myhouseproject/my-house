// Finishes (Wykończenia; type id 'cladding') – every interior finish of floors, walls and ceilings per surface, with tile
// layouts and cut plans, build-up, trims and options A/B/C (E19 + owner priority 'all interior finishes').
// Inputs: surfaces of a room (SurfaceSet, review policy, element filter), products (ProductRef, pinned), patterns
// (PatternLibrary, pinned), service points (snaps for the start point). Without a connected room the component
// still works on free-form surfaces (ux principle 2). Outputs: FinishLayout@1 (frozen R2 contract), Quantities,
// Drawing2D (unfolded surfaces), Table (cut list for the tiler) and VariantSet (options for the decision board).
import { OPTIONS_PART, OptionsPartSchema, definePart, definePlugin, input, output, withOptions } from '../../sdk';
import { commands, bodies } from './commands';
import { checks, measures, optionMeasures, optionSummary, outputs } from './compute';
import { CLADDING, CladdingPart, FINISHES, FinishesPart, ICON, emptyCladding, emptyFinishes, migrateOptionsPart } from './model';

const base = definePlugin({
  manifest: {
    id: 'myhouse.cladding', version: '1.1.0',
    name: { pl: 'Wykończenia', en: 'Finishes' },
    description: {
      pl: 'Wykończenia podłóg, ścian i sufitów pomieszczenia: płytki z planem docinek, deski i panele, farba z systemem koloru, tynk i mikrocement, tapeta, lamele, sufity g-k i podwieszane, warstwy podłogi, listwy i profile; opcje A/B/C, ilości z zapasem, opakowania i koszt.',
      en: 'Room finishes for floors, walls and ceilings: tiles with a cut plan, boards and laminate, paint with colour systems, plaster and microcement, wallpaper, slats, plasterboard and suspended ceilings, floor build-up, trims; options A/B/C, quantities with waste, packs and cost.',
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
        output('layout', 'FinishLayout', { pl: 'Układ wykończeń', en: 'Finish layout' }, 'heavy'),
        output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
        output('view', 'Drawing2D', { pl: 'Rozwinięcie ścian', en: 'Wall unfolding' }),
        output('cuts', 'Table', { pl: 'Lista docinek', en: 'Cut list' }),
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
    parts: { [CLADDING]: definePart(CladdingPart), [FINISHES]: definePart(FinishesPart) },
    create: () => ({ [CLADDING]: emptyCladding(), [FINISHES]: emptyFinishes() }),
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  checks,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

// Options A/B/C through sdk/options (R2-F-01): finishes.yaml is the optioned part; `cladding.option.*` commands and the
// `variants` VariantSet output come from the wrapper. options.yaml is version 2 here: version 1 was the pre-adoption
// cladding layout ({ active, options[] }), migrated by `migrateOptionsPart` (an sdk/options v1 payload passes through).
const wrapped = withOptions(base, {
  parts: [FINISHES], measures: optionMeasures, summary: optionSummary,
  label: { pl: 'Opcje A/B/C', en: 'Options A/B/C' },
});
const plugin = { ...wrapped, definition: { ...wrapped.definition, parts: { ...wrapped.definition.parts, [OPTIONS_PART]: definePart(OptionsPartSchema, 2, { 1: old => migrateOptionsPart(old) as never }) } } };

export default plugin;
