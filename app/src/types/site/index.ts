// Land – Plot (Działka), the first of the Land items (2026-12-10: Land split into layer items; ./items.ts has the Map,
// Terrain, Surroundings and Garden). The Plot holds the parcels (one or more), where the building stands on them
// (geo-reference, PL-2000/PL-1992), setback lines, the local plan's notes and limits, and the sun study settings. It
// publishes the placement and parcels (SitePlacement) that every other Land item and the floor plan read, the plots in
// 3D, the site plan for sheets and the plot balance. It reads the floor plan (footprint, north) and, for the site plan,
// the balance and the 3D heights, the Surroundings, the Garden and the Terrain.
import { definePart, definePlugin, input } from '../../sdk';
import { bodies, commands } from './commands';
import { houseOf, levelsOf, sceneOut, siteInForce, sitePart, sitePlacement } from './compute';
import { siteDrawing, type PcsFeature } from './drawing';
import { checks } from './checks';
import { plotNumbers } from './garden';
import { balanceTable, featuresToGrid } from './land';
import { polygonArea, type XY } from '../../contracts/geo';
import type { SiteFeatures, Terrain } from '../../contracts/site';
import { ICON, SITE, SitePartSchema } from './model';

type Inputs = Record<string, { payload: unknown }[]>;
const featureLists = (inputs: Inputs) => (inputs.features ?? []).map(x => x.payload as SiteFeatures).filter(x => x && Array.isArray(x.features));
const siteOf = (parts: Parameters<typeof sitePart>[0], inputs: Inputs) => siteInForce(sitePart(parts), levelsOf(inputs));

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.site', version: '1.0.0',
    name: { pl: 'Działka', en: 'Plot' },
    description: {
      pl: 'Działka (jedna lub kilka) i gdzie stoi na niej budynek: granice z ULDK, z pliku, narysowane lub wpisane; linie zabudowy, ustalenia planu, odległości od granic, bilans działki, nasłonecznienie.',
      en: 'Your plot (one or more parcels) and where the building stands on it: boundaries from the land registry, a file, drawn or typed; setback lines, the local plan, distances to the boundaries, the plot balance, sun.',
    },
    category: 'site', icon: ICON,
    ports: {
      inputs: [
        input('plan', 'Geometry.Level', '0..n', { pl: 'Rzut (obrys budynku)', en: 'Plan (building footprint)' }),
        input('files', 'FileSet', '0..n', { pl: 'Pliki (mapy, KML, GML, NMT)', en: 'Files (maps, KML, GML, DEM)' }),
        // Land items: drawn on the site plan and counted in the plot balance; the Terrain lifts the plots in 3D
        input('features', 'SiteFeatures', '0..n', { pl: 'Otoczenie i ogród', en: 'Surroundings and garden' }),
        input('terrain', 'Terrain', '0..1', { pl: 'Teren', en: 'Terrain' }),
      ],
      outputs: [
        { name: 'site', contract: 'SitePlacement@1.1.0', cost: 'cheap', label: { pl: 'Położenie i działki', en: 'Placement & parcels' } },
        { name: 'scene', contract: 'Scene3D@1.2.0', cost: 'heavy', label: { pl: 'Działka 3D', en: 'Plot in 3D' } },
        // rebuild bug 3: the site plan placed on sheets
        { name: 'drawing', contract: 'Drawing2D@1.2.0', cost: 'cheap', label: { pl: 'Plan zagospodarowania', en: 'Site plan' } },
        { name: 'balance', contract: 'Table@1.0.0', cost: 'cheap', label: { pl: 'Bilans działki', en: 'Plot balance' } },
      ],
    },
    suggestedSources: [
      { port: 'plan', fromType: 'myhouse.floorplan', fromPort: 'level' },
      { port: 'files', fromType: 'myhouse.documents', fromPort: 'files' },
      { port: 'features', fromType: 'myhouse.surroundings', fromPort: 'features' },
      { port: 'terrain', fromType: 'myhouse.terrain', fromPort: 'terrain' },
    ],
    capabilities: ['editor2d', 'editor3d', 'import', 'export'], maturity: 'basic',
  },
  definition: {
    parts: { [SITE]: definePart(SitePartSchema) },
    create: () => ({ [SITE]: SitePartSchema.parse({}) as never }),
  },
  outputs: {
    site: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (ctx, parts, inputs) => sitePlacement(siteOf(parts, inputs), ctx.workspace, ctx.componentId, levelsOf(inputs)) },
    scene: { dependsOn: { parts: [SITE], inputs: ['plan', 'terrain'] }, compute: (ctx, parts, inputs) =>
      sceneOut(siteOf(parts, inputs), ctx.workspace, ctx.componentId, houseOf(levelsOf(inputs)), (inputs.terrain?.[0]?.payload as Terrain | undefined) ?? undefined) },
    drawing: { dependsOn: { parts: [SITE], inputs: ['plan', 'features'] }, compute: (ctx, parts, inputs) => {
      const levels = levelsOf(inputs);
      return siteDrawing(siteOf(parts, inputs), levels, ctx.workspace, ctx.componentId, 500, featureLists(inputs).flatMap(l => l.features) as PcsFeature[]);
    } },
    balance: { dependsOn: { parts: [SITE], inputs: ['plan', 'features'] }, compute: (_ctx, parts, inputs) => {
      const p = siteOf(parts, inputs), house = houseOf(levelsOf(inputs));
      const n = plotNumbers({ ...p, features: [...p.features, ...featuresToGrid(p.geo, featureLists(inputs))] });
      return balanceTable(n, house ? Math.abs(polygonArea(house as XY[])) / 1e6 : null);
    } },
  },
  commands,
  loadCommands: bodies.load,   // the bodies are a lazy chunk (commands.impl.ts), loaded with the editor or right after a workspace opens
  checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
  // loaded on demand: the split code stays out of the startup bundle
  upgrade: async state => (await import('./split')).splitPlan(state),
});

export default plugin;
export { garden, map, surroundings, terrain } from './items';
