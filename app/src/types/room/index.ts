import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { outputs } from './compute';
import { finishOutputs } from './finishes';
import { ICON, ROOM, RoomPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.room', version: '1.1.0',
    name: { pl: 'Karta pomieszczenia', en: 'Room sheet' },
    description: { pl: 'Jedno pomieszczenie: wymiary, powierzchnie netto z narożnikami N1…, otwory, wykończenia, punkty instalacyjne, wyposażenie; rzut z wymiarami w cm i rozwinięcie ścian dla wykonawców.', en: 'One room for the contractors: dimensions, finishes, sockets and water points, fixtures; a dimensioned room plan and the walls unfolded.' },
    category: 'interiors', icon: ICON,
    ports: {
      inputs: [
        input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }, { filter: 'elements' }),
        input('measurements', 'Measurements', '0..n', { pl: 'Pomiary', en: 'Measurements' }, { policy: 'review' }),
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }),
        input('finishes', 'FinishLayout', '0..n', { pl: 'Wykończenia (układ okładzin)', en: 'Finishes (finish layout)' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty (wykończenia)', en: 'Products (finishes)' }),
        input('services', 'ServicePointSet', '0..n', { pl: 'Punkty instalacyjne', en: 'Service points' }),
        input('placements', 'PlacementSet', '0..n', { pl: 'Wyposażenie', en: 'Fixtures' }),
        { name: 'photos', contract: 'PhotoSet@^1', cardinality: '0..n', required: false, defaultPolicy: 'live', label: { pl: 'Zdjęcia', en: 'Photos' } },
        input('level', 'Geometry.Level', '0..1', { pl: 'Kondygnacja (ściany na rzucie)', en: 'Level (walls on the plan)' }),
      ],
      outputs: [
        output('room', 'RoomSheet', { pl: 'Karta pomieszczenia', en: 'Room sheet' }),
        output('view', 'Drawing2D', { pl: 'Rzut pomieszczenia', en: 'Room plan' }),
        output('unfolding', 'Drawing2D', { pl: 'Rozwinięcie ścian', en: 'Wall unfolding' }),
        output('floor', 'Drawing2D', { pl: 'Rzut posadzki (wykończenia)', en: 'Floor finishes plan' }),
        output('ceiling', 'Drawing2D', { pl: 'Rzut sufitu (widok odbity)', en: 'Reflected ceiling plan' }),
        output('finishes', 'Table', { pl: 'Zestawienie wykończeń', en: 'Finishes schedule' }),
      ],
    },
    suggestedSources: [
      { port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'surfaces', fromType: 'myhouse.model', fromPort: 'surfaces' },
      { port: 'finishes', fromType: 'myhouse.cladding', fromPort: 'layout' }, { port: 'measurements', fromType: 'myhouse.survey', fromPort: 'measurements' }, { port: 'photos', fromType: 'myhouse.photos', fromPort: 'pins' },
    ],
    capabilities: ['compute', 'editor2d'], maturity: 'basic',
  },
  definition: {
    parts: { [ROOM]: definePart(RoomPart) },
    create: (_ctx, settings) => ({ [ROOM]: { room: typeof settings.room === 'string' ? settings.room : null } }),
  },
  outputs: { ...outputs, ...finishOutputs },
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
