// The Land items next to the Plot (2026-12-10: Land split into layer items): Map, Terrain, Surroundings and Garden.
// One folder holds the whole Land family because the items share one map canvas and one geo kit; they still exchange
// data only through contracts (ports below). Commands are the Plot's own, re-targeted to the item's part, so the rules
// (ids, limits, rounding) stay the same wherever the data lives.
import { definePart, definePlugin, input, withPart, type CommandDef, type Parts } from '../../sdk';
import * as site from './commands';
import { bodies } from './commands';
import {
  FeaturesItemSchema, GARDEN_PART, ICON, ITEM_PART, LAND, MAP_PART, MapItemSchema, SITE, SitePartSchema, SURROUNDINGS_PART, TERRAIN_PART, TerrainItemSchema,
  type LandKind,
} from './model';
import { gardenOutputs, mapOutputs, surroundingsOutputs, terrainOutputs } from './land';

type Item = Exclude<LandKind, 'plot'>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cmd = CommandDef<any> & { examples?: (parts: Readonly<Parts>) => unknown[]; fuzz?: (parts: Readonly<Parts>, r: any) => unknown[] };

/** The item's part as a whole Plot part (other fields empty), so a Plot command can run on it. */
const asSite = (kind: Item, parts: Readonly<Parts>): Parts => {
  const own = (parts[ITEM_PART[kind].path] ?? {}) as Record<string, unknown>;
  const pick = Object.fromEntries(ITEM_PART[kind].fields.filter(f => own[f] !== undefined).map(f => [f, own[f]]));
  return { [SITE]: SitePartSchema.parse(pick) as never };
};
const back = (kind: Item, parts: Readonly<Parts>, res: Parts): Parts => {
  const s = res[SITE] as Record<string, unknown>;
  const out = Object.fromEntries(ITEM_PART[kind].fields.map(f => [f, s[f] ?? (f === 'terrain' ? null : [])]));
  return withPart(parts, ITEM_PART[kind].path, out);
};

/** A Plot command re-targeted to an item: `site.setTerrain` → `terrain.setTerrain` on 'terrain.yaml'. */
export function retarget(kind: Item, c: Cmd): Cmd {
  const type = `${kind}.${c.type.slice(5)}`;
  return {
    ...c, type,
    apply: (ctx, parts, payload) => {
      const r = c.apply(ctx, asSite(kind, parts), payload);
      return { ...r, parts: back(kind, parts, r.parts) };
    },
    ...(c.examples ? { examples: (parts: Readonly<Parts>) => c.examples!(asSite(kind, parts)) } : {}),
    ...(c.fuzz ? { fuzz: (parts: Readonly<Parts>, r: unknown) => c.fuzz!(asSite(kind, parts), r) } : {}),
    ...(c.touches ? { touches: (p: unknown, parts: Readonly<Parts>) => c.touches!(p, asSite(kind, parts)) } : {}),
  } as Cmd;
}

/** Plot commands each item takes over (the Plot keeps them so older History replays). */
export const ITEM_COMMANDS: Record<Item, Cmd[]> = {
  map: [site.addLayer, site.updateLayer, site.removeLayer],
  terrain: [site.setTerrain, site.setPad, site.removePad],
  surroundings: [site.importFeatures, site.removeFeatures, site.setFeatureHeight],
  garden: [site.drawGarden, site.setGardenKind, site.removeFeatures],
};
/** The command an item runs for a Plot command, or null when the item does not own that data. */
export function itemCommand(kind: LandKind, siteType: string): string | null {
  if (kind === 'plot') return siteType;
  return ITEM_COMMANDS[kind].some(c => c.type === siteType) ? `${kind}.${siteType.slice(5)}` : null;
}

const site1 = (label: { pl: string; en: string }) => input('site', 'SitePlacement', '0..1', label);
const PLOT_IN = { pl: 'Działka (położenie)', en: 'Plot (placement)' };
const TERRAIN_IN = { pl: 'Teren', en: 'Terrain' };
const fromPlot = (port = 'site') => ({ port, fromType: LAND.plot, fromPort: 'site' });
const editor = () => import('./editor');

export const terrain = definePlugin({
  manifest: {
    id: LAND.terrain, version: '1.0.0', name: { pl: 'Teren', en: 'Terrain' },
    description: { pl: 'Ukształtowanie terenu: siatka wysokości z NMT, pomiaru lub wpisanych punktów; wyrównanie pod dom i ogród.', en: 'The shape of the ground: heights from the national elevation model, a survey or typed points; level areas under the house and the garden.' },
    category: 'site', icon: 'M3 18l5-7 4 4 3-5 6 8zM3 21h18',
    ports: {
      inputs: [site1(PLOT_IN), input('features', 'SiteFeatures', '0..n', { pl: 'Ogród (powierzchnie do wyrównania)', en: 'Garden (surfaces to level)' })],
      outputs: [{ name: 'terrain', contract: 'Terrain@1.0.0', cost: 'heavy', label: TERRAIN_IN }],
    },
    suggestedSources: [fromPlot(), { port: 'features', fromType: LAND.garden, fromPort: 'features' }],
    capabilities: ['editor2d', 'editor3d', 'import'], maturity: 'basic',
  },
  definition: { parts: { [TERRAIN_PART]: definePart(TerrainItemSchema) }, create: () => ({ [TERRAIN_PART]: TerrainItemSchema.parse({}) as never }) },
  outputs: terrainOutputs,
  commands: ITEM_COMMANDS.terrain.map(c => retarget('terrain', c)),
  loadCommands: bodies.load,   // the command bodies are a lazy chunk (commands.impl.ts)
  ui: { editor },
  fixtures: async () => (await import('./fixtures')).itemFixtures(terrain, 'terrain'),
});

export const surroundings = definePlugin({
  manifest: {
    id: LAND.surroundings, version: '1.0.0', name: { pl: 'Otoczenie', en: 'Surroundings' },
    description: { pl: 'Co jest wokół działki: budynki sąsiednie, drogi, drzewa i uzbrojenie (woda, prąd, gaz) – z Geoportalu, OpenStreetMap, pliku lub narysowane.', en: 'What is around the plot: neighbouring buildings, roads, trees and utilities (water, power, gas) – from the geoportal, OpenStreetMap, a file, or drawn.' },
    category: 'site', icon: 'M3 20V10l5-4 5 4v10zM13 20v-7l4-3 4 3v7M6 20v-4h4v4',
    ports: {
      inputs: [site1(PLOT_IN), input('terrain', 'Terrain', '0..1', TERRAIN_IN)],
      outputs: [
        { name: 'features', contract: 'SiteFeatures@1.0.0', cost: 'cheap', label: { pl: 'Obiekty otoczenia', en: 'Surroundings' } },
        { name: 'scene', contract: 'Scene3D@1.2.0', cost: 'heavy', label: { pl: 'Otoczenie 3D', en: 'Surroundings in 3D' } },
      ],
    },
    suggestedSources: [fromPlot(), { port: 'terrain', fromType: LAND.terrain, fromPort: 'terrain' }],
    capabilities: ['editor2d', 'editor3d', 'import'], maturity: 'basic',
  },
  definition: { parts: { [SURROUNDINGS_PART]: definePart(FeaturesItemSchema) }, create: () => ({ [SURROUNDINGS_PART]: FeaturesItemSchema.parse({}) as never }) },
  outputs: surroundingsOutputs,
  commands: ITEM_COMMANDS.surroundings.map(c => retarget('surroundings', c)),
  loadCommands: bodies.load,   // the command bodies are a lazy chunk (commands.impl.ts)
  ui: { editor },
  fixtures: async () => (await import('./fixtures')).itemFixtures(surroundings, 'surroundings'),
});

export const garden = definePlugin({
  manifest: {
    id: LAND.garden, version: '1.0.0', name: { pl: 'Ogród', en: 'Garden' },
    description: { pl: 'Projekt ogrodu na działce: podjazd, ścieżki, taras, trawnik, rabaty, ogrodzenie i drzewa.', en: 'Design the garden on the plot: driveway, paths, terrace, lawn, planting beds, fence and trees.' },
    category: 'site', icon: 'M12 21v-8M12 13c-4 0-6-3-6-7 4 0 6 3 6 7zM12 13c4 0 6-3 6-7-4 0-6 3-6 7z',
    ports: {
      inputs: [site1(PLOT_IN), input('terrain', 'Terrain', '0..1', TERRAIN_IN)],
      outputs: [
        { name: 'features', contract: 'SiteFeatures@1.0.0', cost: 'cheap', label: { pl: 'Ogród', en: 'Garden' } },
        { name: 'scene', contract: 'Scene3D@1.2.0', cost: 'heavy', label: { pl: 'Ogród 3D', en: 'Garden in 3D' } },
      ],
    },
    suggestedSources: [fromPlot(), { port: 'terrain', fromType: LAND.terrain, fromPort: 'terrain' }],
    capabilities: ['editor2d', 'editor3d'], maturity: 'basic',
  },
  definition: { parts: { [GARDEN_PART]: definePart(FeaturesItemSchema) }, create: () => ({ [GARDEN_PART]: FeaturesItemSchema.parse({}) as never }) },
  outputs: gardenOutputs,
  commands: ITEM_COMMANDS.garden.map(c => retarget('garden', c)),
  loadCommands: bodies.load,   // the command bodies are a lazy chunk (commands.impl.ts)
  ui: { editor },
  fixtures: async () => (await import('./fixtures')).itemFixtures(garden, 'garden'),
});

export const map = definePlugin({
  manifest: {
    id: LAND.map, version: '1.0.0', name: { pl: 'Mapa', en: 'Map' },
    description: { pl: 'Gdzie leży działka: podkłady mapowe do wyboru – prosta mapa, ortofotomapa, OpenStreetMap, mapa ewidencyjna, widok 3D.', en: 'Where the plot is: switchable base maps – a simple map, aerial photo, OpenStreetMap, the land registry map, a 3D view.' },
    category: 'site', icon: ICON,
    ports: {
      inputs: [site1(PLOT_IN)],
      outputs: [{ name: 'background', contract: 'MapBackground@1.0.0', cost: 'cheap', label: { pl: 'Podkład mapowy', en: 'Base map' } }],
    },
    suggestedSources: [fromPlot()],
    capabilities: ['editor2d', 'editor3d'], maturity: 'basic',
  },
  definition: { parts: { [MAP_PART]: definePart(MapItemSchema) }, create: () => ({ [MAP_PART]: MapItemSchema.parse({}) as never }) },
  outputs: mapOutputs,
  commands: ITEM_COMMANDS.map.map(c => retarget('map', c)),
  loadCommands: bodies.load,   // the command bodies are a lazy chunk (commands.impl.ts)
  ui: { editor },
  fixtures: async () => (await import('./fixtures')).itemFixtures(map, 'map'),
});
