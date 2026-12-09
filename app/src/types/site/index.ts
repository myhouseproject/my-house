// Site context (Otoczenie działki) – R2 – G site-context. Optional: the house can start from a raw canvas; when
// connected, this component pulls background context through data-source connectors (Geoportal/GUGiK, Google,
// OpenStreetMap, files – contracts/external.ts port, implemented in app/src/external) and publishes it for the
// floor plan, building model 3D, garden and sheets: geo-reference + parcels (SitePlacement), terrain (Terrain),
// background layers (MapBackground), neighbours/roads/trees (SiteFeatures) and a context scene (Scene3D).
import { definePart, definePlugin, input } from '../../sdk';
import { commands } from './commands';
import { outputs, sitePart } from './compute';
import { siteDrawing } from './drawing';
import type { LevelInput } from './model';
import { checks } from './checks';
import { ICON, SITE, SitePartSchema } from './model';

const plugin = definePlugin({
  manifest: {
    id: 'myhouse.site', version: '1.0.0',
    name: { pl: 'Otoczenie działki', en: 'Plot and surroundings' },
    description: {
      pl: 'Działka i jej otoczenie z Geoportalu, Google, OpenStreetMap lub z plików: ortofotomapa, granice działek (ULDK), teren z NMT, budynki sąsiednie, MPZP, uzbrojenie; osadzenie budynku (PL-2000/PL-1992), północ, nasłonecznienie, eksport do Google Earth.',
      en: 'Your plot and what is around it: aerial photo, plot boundaries, terrain, neighbouring buildings, zoning and utilities; where the house stands on the plot, north and sun.',
    },
    category: 'site', icon: ICON,
    ports: {
      inputs: [
        input('plan', 'Geometry.Level', '0..n', { pl: 'Rzut (obrys budynku)', en: 'Plan (building footprint)' }),
        input('files', 'FileSet', '0..n', { pl: 'Pliki (mapy, KML, GML, NMT)', en: 'Files (maps, KML, GML, DEM)' }),
      ],
      outputs: [
        { name: 'site', contract: 'SitePlacement@1.1.0', cost: 'cheap', label: { pl: 'Położenie i działki', en: 'Placement & parcels' } },
        { name: 'terrain', contract: 'Terrain@1.0.0', cost: 'heavy', label: { pl: 'Teren', en: 'Terrain' } },
        { name: 'background', contract: 'MapBackground@1.0.0', cost: 'cheap', label: { pl: 'Podkład mapowy', en: 'Map background' } },
        { name: 'features', contract: 'SiteFeatures@1.0.0', cost: 'cheap', label: { pl: 'Obiekty otoczenia', en: 'Context features' } },
        { name: 'scene', contract: 'Scene3D@1.2.0', cost: 'heavy', label: { pl: 'Scena 3D otoczenia', en: 'Context 3D scene' } },
        // rebuild bug 3: the site plan placed on sheets
        { name: 'drawing', contract: 'Drawing2D@1.2.0', cost: 'cheap', label: { pl: 'Plan zagospodarowania', en: 'Site plan' } },
      ],
    },
    suggestedSources: [
      { port: 'plan', fromType: 'myhouse.floorplan', fromPort: 'level' },
      { port: 'files', fromType: 'myhouse.documents', fromPort: 'files' },
    ],
    capabilities: ['editor2d', 'editor3d', 'import', 'export'], maturity: 'basic',
  },
  definition: {
    parts: { [SITE]: definePart(SitePartSchema) },
    create: () => ({ [SITE]: SitePartSchema.parse({}) as never }),
  },
  outputs: {
    ...outputs,
    drawing: { dependsOn: { parts: [SITE], inputs: ['plan'] }, compute: (ctx, parts, inputs) =>
      siteDrawing(sitePart(parts), (inputs.plan ?? []).map(x => x.payload as LevelInput).filter(x => x && Array.isArray(x.walls)), ctx.workspace, ctx.componentId) },
  },
  commands,
  checks,
  ui: { editor: () => import('./editor') },
  fixtures: async () => (await import('./fixtures')).fixtures(plugin)(),   // lazy: synthetic data stays out of the boot chunk
});

export default plugin;
