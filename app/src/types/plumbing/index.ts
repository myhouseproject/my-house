// Plumbing (E23-F01): cold/hot supply, drain, WC, shower outlets and risers with heights from the finished floor,
// positioned from named corners on the finished wall face; furniture requests resolved by real outlets; the
// plumber's sheet (Drawing2D: plan + dimensioned wall elevations) and point list.
import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { checks, measures, outputs } from './compute';
import { ICON, PART, PlumbingPart, TYPE_ID, emptyPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: TYPE_ID, version: '2.0.0',
    name: { pl: 'Instalacje wod-kan', en: 'Plumbing' },
    description: { pl: 'Wyjścia wody zimnej i ciepłej, odpływy, WC, prysznic i piony z wysokościami od gotowej posadzki i odległościami od narożników; arkusz dla hydraulika.', en: 'Cold/hot water outlets, drains, WC, shower and risers with heights from finished floor and offsets from named corners; the plumber’s sheet.' },
    category: 'services', icon: ICON,
    ports: {
      inputs: [
        input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }),
        input('level', 'Geometry.Level', '0..1', { pl: 'Rzut kondygnacji', en: 'Floor plan level' }),
        input('surfaces', 'SurfaceSet', '0..1', { pl: 'Powierzchnie', en: 'Surfaces' }),
        input('levelDefs', 'LevelDefs', '0..1', { pl: 'Kondygnacje', en: 'Levels' }),
        input('placements', 'PlacementSet', '0..n', { pl: 'Ustawienie wyposażenia', en: 'Furniture placements' }),
        input('requests', 'ServicePointSet', '0..n', { pl: 'Zapotrzebowanie z wyposażenia', en: 'Requests from furnishing' }),
      ],
      outputs: [
        output('points', 'ServicePointSet', { pl: 'Punkty', en: 'Points' }),
        output('table', 'Table', { pl: 'Wykaz punktów', en: 'Point list' }),
        output('sheet', 'Drawing2D', { pl: 'Arkusz hydraulika', en: 'Plumber’s sheet' }),
        output('quantities', 'Quantities', { pl: 'Ilości', en: 'Quantities' }),
        output('checks', 'Table', { pl: 'Kontrole', en: 'Checks' }),
        output('scene', 'Scene3D', { pl: 'Scena 3D', en: '3D scene' }, 'heavy'),
      ],
    },
    suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'level', fromType: 'myhouse.floorplan', fromPort: 'level' }, { port: 'requests', fromType: 'myhouse.furnishing', fromPort: 'requests' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: { parts: { [PART]: definePart(PlumbingPart, 1) }, create: () => ({ [PART]: emptyPart() }) },
  outputs, commands, checks, measures,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts)
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
