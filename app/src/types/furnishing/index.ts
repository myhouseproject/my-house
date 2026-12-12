// Furniture & fixtures (E20-F01): catalogue from the Library, placement in the surface frame (back-to-wall,
// typed offset from a named corner, mounting height), clearance zones, checks (D-CEILING, D-ART-*, door swings,
// clashes) and service requests consumed by Lighting and Plumbing.
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { checks, outputs } from './compute';
import { FurnishingPart, ICON, PART, TYPE_ID, emptyPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: TYPE_ID, version: '2.1.0',
    name: { pl: 'Umeblowanie i armatura', en: 'Furniture & fixtures' },
    description: { pl: 'Meble, zabudowy, AGD i armatura z biblioteki; ustawienie od narożnika, strefy dojścia, kolizje i wysokość sufitu; zapotrzebowanie na gniazda, wodę i odpływ.', en: 'Furniture, built-ins, appliances and fittings from the library; placement from a corner, clearance zones, clashes and ceiling height; requests for sockets, water and drains.' },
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
        output('requests', 'ServicePointSet', { pl: 'Zapotrzebowanie na przyłącza', en: 'Service requests' }),
        output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
        output('checks', 'Table', { pl: 'Kontrole', en: 'Checks' }),
        output('view', 'Drawing2D', { pl: 'Rzut wyposażenia', en: 'Furniture plan' }),
        output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
      ],
    },
    suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'level', fromType: 'myhouse.floorplan', fromPort: 'level' }, { port: 'products', fromType: 'myhouse.library', fromPort: 'products' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: { [PART]: definePart(FurnishingPart, 1) },
    create: () => ({ [PART]: emptyPart() }),
  },
  outputs, commands, checks,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
