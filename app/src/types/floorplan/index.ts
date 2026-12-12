import { definePart, definePlugin, input, output } from '../../sdk';
import { bodies, commands } from './commands';
import { checks, measures, outputs, validate } from './compute';
import { migrateOpenings1to2, migrateRooms1to2, migrateWalls1to2 } from './migrate';
import { ANNOTATIONS, AnnotationsPart, ICON, ISSUES, IssuesPart, LEVELS, LevelsPart, OPENINGS, OpeningsPart2, ROOMS, RoomsPart2, WALLS, WallsPart2 } from './model';
import { defaultTypes } from './library';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.floorplan', version: '1.1.0',
    name: { pl: 'Rzut kondygnacji', en: 'Floor plan' },
    description: { pl: 'Ściany (typy warstwowe), otwory, pomieszczenia, wymiary sterujące, stropy, dach i schody jednej kondygnacji. Edycja przeciąganiem albo wpisaniem wymiaru; wartości zmierzone stawiają opór.', en: 'Walls (layered types), openings, rooms, driving dimensions and annotations of one level. Edit by dragging or typing a dimension; measured values resist.' },
    category: 'building', icon: ICON,
    ports: {
      inputs: [
        input('measurements', 'Measurements', '0..n', { pl: 'Pomiary', en: 'Measurements' }, { policy: 'review' }),
        input('underlay', 'ScaledUnderlay', '0..1', { pl: 'Podkład (rzut PDF)', en: 'Underlay (PDF plan)' }),
        // 'levelDefs: LevelDefs@^1' (from the building model) is read by plan-model.ts when connected; the port is
        // declared once the model publishes LevelDefs (kernel-building, E16-F01-S01) – see INTERFACE_REQUESTS.
        input('wallTypes', 'TypeLibrary', '0..1', { pl: 'Typy ścian', en: 'Wall types' }),
        // Land decision 1 (2026-12-09): the plot under the walls – shown by the editor only; no output depends on these,
        // so the Land part can read the plan while the plan shows the plot (no cycle)
        input('site', 'SitePlacement', '0..1', { pl: 'Działka', en: 'Plot' }),
        input('siteFeatures', 'SiteFeatures', '0..n', { pl: 'Otoczenie i ogród', en: 'Surroundings and garden' }),
        // Building item 4: the stairs of the building model, drawn on the plan (editor and the 'drawing' output only;
        // the model reads 'level', which does not depend on this port, so there is no cycle)
        input('building', 'Geometry.Building', '0..1', { pl: 'Budynek (schody)', en: 'Building (stairs)' }),
        // usability round 3: furniture, fixtures and kitchen units drawn on the plan (editor and 'drawing' only, no cycle)
        input('placements', 'PlacementSet', '0..n', { pl: 'Wyposażenie', en: 'Furniture and fixtures' }),
        // floor tiles laid in the Finishes item (editor and 'drawing' only, no cycle)
        input('finishes', 'FinishLayout', '0..n', { pl: 'Płytki podłogowe', en: 'Floor tiles' }),
      ],
      outputs: [output('level', 'Geometry.Level', { pl: 'Geometria kondygnacji', en: 'Walls and openings' }), output('rooms', 'RoomSet', { pl: 'Pomieszczenia', en: 'Rooms' }), output('types', 'TypeLibrary', { pl: 'Typy ścian', en: 'Wall types' }), output('drawing', 'Drawing2D', { pl: 'Rzut – rysunek', en: 'Plan – drawing' })],
    },
    suggestedSources: [{ port: 'measurements', fromType: 'myhouse.survey', fromPort: 'measurements' }, { port: 'underlay', fromType: 'myhouse.underlay', fromPort: 'underlay' }, { port: 'site', fromType: 'myhouse.site', fromPort: 'site' }, { port: 'siteFeatures', fromType: 'myhouse.surroundings', fromPort: 'features' }, { port: 'building', fromType: 'myhouse.model', fromPort: 'building' }],
    capabilities: ['editor2d', 'compute'], maturity: 'basic',
  },
  definition: {
    parts: {
      [WALLS]: definePart(WallsPart2, 2, { 1: migrateWalls1to2 }),
      [OPENINGS]: definePart(OpeningsPart2, 2, { 1: migrateOpenings1to2 }),
      [ROOMS]: definePart(RoomsPart2, 2, { 1: migrateRooms1to2 }),
      [LEVELS]: definePart(LevelsPart), [ISSUES]: definePart(IssuesPart),
      [ANNOTATIONS]: definePart(AnnotationsPart),
    },
    create: (_ctx, settings) => ({
      [WALLS]: { types: defaultTypes(), nodes: [], walls: [], frozen_walls: [], dimensions: [] }, [OPENINGS]: { openings: [] }, [ROOMS]: { rooms: [], separators: [] }, [ISSUES]: { issues: [] },
      [ANNOTATIONS]: { annotations: [] },
      [LEVELS]: { levels: [{ id: typeof settings.level === 'string' ? settings.level : 'L0', name: typeof settings.levelName === 'string' ? settings.levelName : 'Ground floor', elevation_mm: typeof settings.elevation === 'number' && Number.isFinite(settings.elevation) ? settings.elevation : 0, ceiling_mm: 2700, wall_top_mm: 2950, slab_thickness_mm: 250 }] },
    }),
    validate,
  },
  outputs,
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  checks,
  measures,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
