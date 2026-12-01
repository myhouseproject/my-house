import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { outputs } from './compute';
import { fixtures } from './fixtures';
import { ICON, ROOM, RoomPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.room', version: '1.0.0',
    name: { pl: 'Karta pomieszczenia', en: 'Room sheet' },
    description: { pl: 'Jedno pomieszczenie: obrys, ściany z długościami, otwory, powierzchnie podłogi i ścian netto, pomiary.', en: 'One room: outline, walls with lengths, openings, floor and net wall areas, readings.' },
    category: 'interiors', icon: ICON,
    ports: {
      inputs: [
        input('rooms', 'RoomSet', '1', { pl: 'Pomieszczenia', en: 'Rooms' }, { filter: 'elements' }),
        input('measurements', 'Measurements', '0..n', { pl: 'Pomiary', en: 'Measurements' }, { policy: 'review' }),
      ],
      outputs: [output('room', 'RoomSheet', { pl: 'Karta pomieszczenia', en: 'Room sheet' })],
    },
    suggestedSources: [{ port: 'rooms', fromType: 'myhouse.model', fromPort: 'rooms' }, { port: 'measurements', fromType: 'myhouse.survey', fromPort: 'measurements' }],
    capabilities: ['compute'], maturity: 'basic',
  },
  definition: {
    parts: { [ROOM]: definePart(RoomPart) },
    create: (_ctx, settings) => ({ [ROOM]: { room: typeof settings.room === 'string' ? settings.room : null } }),
  },
  outputs,
  commands,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
