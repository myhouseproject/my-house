// Kitchen design (E21-F02-S01): run editor – select a wall, define a cabinet run, insert modular units
// (60/40/80…), worktop generated, front elevation (Drawing2D); ceiling-height and clearance rules (a unit taller
// than the clear height is red), service requests for sink, dishwasher, hob, oven, fridge, hood.
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { checks, outputs } from './compute';
import { ICON, KitchenPart, PART, TYPE_ID, emptyPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: TYPE_ID, version: '2.0.0',
    name: { pl: 'Kuchnia', en: 'Kitchen' },
    description: { pl: 'Ciągi szafek na ścianach z modułów, blat generowany automatycznie, widok frontów z wymiarami; kontrola wysokości sufitu, okien i przejścia; zapotrzebowanie na przyłącza.', en: 'Cabinet runs on walls from modules, worktop generated, dimensioned front elevation; ceiling, window and clearance checks; service requests.' },
    category: 'interiors', icon: ICON,
    ports: {
      inputs: [
        input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }),
        input('level', 'Geometry.Level', '0..1', { pl: 'Rzut kondygnacji', en: 'Floor plan level' }),
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }),
        input('levelDefs', 'LevelDefs', '0..1', { pl: 'Kondygnacje', en: 'Levels' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
      ],
      outputs: [
        output('placements', 'PlacementSet', { pl: 'Ustawienie', en: 'Placements' }),
        output('elevation', 'Drawing2D', { pl: 'Widok frontów', en: 'Front elevation' }),
        output('requests', 'ServicePointSet', { pl: 'Zapotrzebowanie na przyłącza', en: 'Service requests' }),
        output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
        output('checks', 'Table', { pl: 'Kontrole', en: 'Checks' }),
        output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
      ],
    },
    suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'level', fromType: 'myhouse.floorplan', fromPort: 'level' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: { parts: { [PART]: definePart(KitchenPart, 1) }, create: () => ({ [PART]: emptyPart() }) },
  outputs, commands, checks,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
