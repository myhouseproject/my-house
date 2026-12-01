import { definePart, definePlugin, input, output } from '../../sdk';
import { commands } from './commands';
import { checks, measures, outputs, validate } from './compute';
import { fixtures } from './fixtures';
import { ICON, ISSUES, IssuesPart, LEVELS, LevelsPart, OPENINGS, OpeningsPart, ROOMS, RoomsPart, WALLS, WallsPart } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.floorplan', version: '1.0.0',
    name: { pl: 'Rzut kondygnacji', en: 'Floor plan' },
    description: { pl: 'Ściany, otwory i pomieszczenia jednej kondygnacji. Edycja przeciąganiem albo wpisaniem wymiaru; wartości zmierzone stawiają opór.', en: 'Walls, openings and rooms of one level. Edit by dragging or typing a dimension; measured values resist.' },
    category: 'building', icon: ICON,
    ports: {
      inputs: [input('measurements', 'Measurements', '0..n', { pl: 'Pomiary', en: 'Measurements' }, { policy: 'review' })],
      outputs: [output('level', 'Geometry.Level', { pl: 'Geometria kondygnacji', en: 'Level geometry' }), output('rooms', 'RoomSet', { pl: 'Pomieszczenia', en: 'Rooms' })],
    },
    suggestedSources: [{ port: 'measurements', fromType: 'myhouse.survey', fromPort: 'measurements' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: { [WALLS]: definePart(WallsPart), [OPENINGS]: definePart(OpeningsPart), [ROOMS]: definePart(RoomsPart), [LEVELS]: definePart(LevelsPart), [ISSUES]: definePart(IssuesPart) },
    create: (_ctx, settings) => ({
      [WALLS]: { walls: [], frozen_walls: [] }, [OPENINGS]: { openings: [] }, [ROOMS]: { rooms: [] }, [ISSUES]: { issues: [] },
      [LEVELS]: { levels: [{ id: typeof settings.level === 'string' ? settings.level : 'L0', name: typeof settings.levelName === 'string' ? settings.levelName : 'Parter', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_thickness_mm: 250 }] },
    }),
    validate,
  },
  outputs,
  commands,
  checks,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => fixtures(plugin)(),
});

export default plugin;
