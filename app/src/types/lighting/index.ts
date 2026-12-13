// Lighting & electrics (E22-F01): light points, sockets, switches, data and TV outlets on wall surfaces (offset from
// a named corner, height from finished floor) or on the ceiling; switching by dragging a switch onto lights;
// circuits with load; electrical plan with PN-EN 60617-style symbols and a generated legend; furniture service
// requests shown as hollow "?" and resolved by placing a real point.
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { checks, measures, outputs } from './compute';
import { ICON, LightingPart, PART, TYPE_ID, emptyPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: TYPE_ID, version: '2.1.0',
    name: { pl: 'Światło i elektryka', en: 'Lighting & electrics' },
    description: { pl: 'Punkty świetlne, łączniki, gniazda, gniazda RTV i teleinformatyczne na ścianach z wysokościami od narożników; łączenia, obwody z mocą; rzut instalacji z legendą.', en: 'Light points, switches, sockets, TV and data outlets on walls with heights from named corners; switching, circuits with load; installation plan with legend.' },
    category: 'services', icon: ICON,
    ports: {
      inputs: [
        input('rooms', 'RoomSet', '0..1', { pl: 'Pomieszczenia', en: 'Rooms' }),   // optional since 2.1.0: the electrical scheme works with no walls
        input('level', 'Geometry.Level', '0..1', { pl: 'Rzut kondygnacji', en: 'Floor plan level' }),
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }),
        input('levelDefs', 'LevelDefs', '0..1', { pl: 'Kondygnacje', en: 'Levels' }),
        input('placements', 'PlacementSet', '0..n', { pl: 'Ustawienie wyposażenia', en: 'Furniture placements' }),
        input('requests', 'ServicePointSet', '0..n', { pl: 'Zapotrzebowanie z wyposażenia', en: 'Requests from furnishing' }),
        input('products', 'ProductRef', '0..n', { pl: 'Produkty', en: 'Products' }, { policy: 'pinned' }),
      ],
      outputs: [
        output('points', 'ServicePointSet', { pl: 'Punkty', en: 'Points' }),
        output('circuits', 'Table', { pl: 'Obwody', en: 'Circuits' }),
        output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
        output('plan', 'Drawing2D', { pl: 'Rzut instalacji elektrycznej', en: 'Electrical plan' }),
        output('checks', 'Table', { pl: 'Kontrole', en: 'Checks' }),
        output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
      ],
    },
    suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'level', fromType: 'myhouse.floorplan', fromPort: 'level' }, { port: 'requests', fromType: 'myhouse.furnishing', fromPort: 'requests' }, { port: 'placements', fromType: 'myhouse.furnishing', fromPort: 'placements' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: { parts: { [PART]: definePart(LightingPart, 1) }, create: () => ({ [PART]: emptyPart() }) },
  outputs, commands, checks, measures,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
