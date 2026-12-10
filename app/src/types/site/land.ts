// Land items (2026-12-10): how the Map, Terrain, Surroundings and Garden items see the Plot, and their outputs.
// Each item keeps its own data in grid coordinates (like the Plot) and publishes in project coordinates through the
// placement the Plot publishes (SitePlacement.geo – the one in force, following the floor plan's north). Without a
// connected Plot an item has no placement yet and publishes nothing placed (the same as a Plot that is not on the map).
// Pure and deterministic; outputs read only their own part and their inputs.
import type { OutputDef, Parts } from '../../sdk';
import { readPart } from '../../sdk';
import { projectToGrid, type XY } from '../../contracts/geo';
import type { SiteFeatures, SitePlacement, Terrain } from '../../contracts/site';
import { background, featuresOut, sceneOut, shapedTerrain, type FeatureRing } from './compute';
import {
  FeaturesItemSchema, GARDEN_PART, MAP_PART, MapItemSchema, SURROUNDINGS_PART, SitePartSchema, TERRAIN_PART, TerrainItemSchema,
  type FeaturePart, type FeaturesItem, type GeoPart, type MapItem, type ParcelPart, type SitePart, type TerrainItem,
} from './model';

type Inputs = Record<string, { payload: unknown }[]>;
const first = <T>(inputs: Inputs, port: string): T | null => (inputs[port]?.[0]?.payload as T | undefined) ?? null;
const all = <T>(inputs: Inputs, port: string): T[] => (inputs[port] ?? []).map(x => x.payload as T).filter(Boolean);
const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;

/** The placement the Plot publishes, as a stored placement. */
export function geoOfSite(site: Pick<SitePlacement, 'geo'> | null | undefined): GeoPart | null {
  const g = site?.geo;
  return g ? { crs: g.crs, origin: { e: g.origin.e, n: g.origin.n, h: g.origin.h }, rotationDeg: g.rotationDeg, ...(g.source ? { source: g.source } : {}) } : null;
}

/** The Plot as an item sees it: the placement, and the plots back in grid metres (for the flat ground's extent and the
 *  editors' context). `footprint` – the building outline in project coordinates (mm). */
export function plotOfSite(site: SitePlacement | null | undefined): { geo: GeoPart | null; parcels: ParcelPart[]; footprint: XY[] | null } {
  const geo = geoOfSite(site);
  const parcels: ParcelPart[] = geo ? (site?.parcels ?? []).filter(p => Array.isArray(p.outline) && p.outline.length >= 3).map(p => ({
    id: p.id, crs: geo.crs, outline: p.outline.map(q => projectToGrid(geo, q as XY).map(r3) as XY), role: p.role === 'neighbour' ? 'neighbour' as const : 'own' as const,
    ...(p.number ? { number: p.number } : {}), status: p.status === 'project' || p.status === 'assumed' || p.status === 'to_verify' ? p.status : 'measured' as const,
  })) : [];
  const fp = site?.footprint as XY[] | undefined;
  return { geo, parcels, footprint: Array.isArray(fp) && fp.length >= 3 ? fp : null };
}

/** A whole-site view for the shared compute: the Plot's placement and plots plus the item's own fields. */
export function virtualSite(site: SitePlacement | null | undefined, own: Partial<Pick<SitePart, 'features' | 'terrain' | 'pads' | 'layers'>>): { part: SitePart; footprint: XY[] | null } {
  const { geo, parcels, footprint } = plotOfSite(site);
  const part = SitePartSchema.parse({});
  return { part: { ...part, geo, parcels, ...own } as SitePart, footprint };
}

export const terrainItem = (parts: Readonly<Parts>): TerrainItem => TerrainItemSchema.parse(readPart<unknown>(parts, TERRAIN_PART) ?? {});
export const surroundingsItem = (parts: Readonly<Parts>): FeaturesItem => FeaturesItemSchema.parse(readPart<unknown>(parts, SURROUNDINGS_PART) ?? {});
export const gardenItem = (parts: Readonly<Parts>): FeaturesItem => FeaturesItemSchema.parse(readPart<unknown>(parts, GARDEN_PART) ?? {});
export const mapItem = (parts: Readonly<Parts>): MapItem => MapItemSchema.parse(readPart<unknown>(parts, MAP_PART) ?? {});

/** Outline (project mm) of a surface the Garden publishes – what a level area 'feature:<id>' stands on. */
export const ringsOf = (lists: SiteFeatures[]): FeatureRing => id => {
  for (const l of lists) for (const f of l.features ?? []) if (f.id === id && f.geometry.type === 'polygon') return f.geometry.coords as XY[];
  return undefined;
};

/** The Terrain item: the height grid in project coordinates with the level areas applied; flat around the plot when no
 *  heights are loaded. Level areas stand on the building (the Plot's footprint) or on a Garden surface. */
export function terrainOfItem(own: TerrainItem, site: SitePlacement | null, garden: SiteFeatures[]): { terrain: Terrain; earthworks: { cut_m3: number; fill_m3: number } } {
  const v = virtualSite(site, { terrain: own.terrain, pads: own.pads });
  return shapedTerrain(v.part, v.footprint, ringsOf(garden));
}

export const terrainOutputs: Record<string, OutputDef> = {
  terrain: { dependsOn: { parts: [TERRAIN_PART], inputs: ['site', 'features'] },
    compute: (_ctx, parts, inputs) => terrainOfItem(terrainItem(parts), first<SitePlacement>(inputs, 'site'), all<SiteFeatures>(inputs, 'features')).terrain },
};

export const surroundingsOutputs: Record<string, OutputDef> = {
  features: { dependsOn: { parts: [SURROUNDINGS_PART], inputs: ['site', 'terrain'] },
    compute: (ctx, parts, inputs) => featuresOut(virtualSite(first(inputs, 'site'), { features: surroundingsItem(parts).features }).part, ctx.workspace, ctx.componentId, first<Terrain>(inputs, 'terrain')) },
  scene: { dependsOn: { parts: [SURROUNDINGS_PART], inputs: ['site', 'terrain'] },
    compute: (ctx, parts, inputs) => { const v = virtualSite(first(inputs, 'site'), { features: surroundingsItem(parts).features }); return sceneOut(v.part, ctx.workspace, ctx.componentId, v.footprint, first<Terrain>(inputs, 'terrain'), { parcels: false }); } },
};

export const gardenOutputs: Record<string, OutputDef> = {
  // no base heights: the Terrain item reads these surfaces for its level areas, so they cannot depend on the terrain
  features: { dependsOn: { parts: [GARDEN_PART], inputs: ['site'] },
    compute: (ctx, parts, inputs) => featuresOut(virtualSite(first(inputs, 'site'), { features: gardenItem(parts).features }).part, ctx.workspace, ctx.componentId, null) },
  scene: { dependsOn: { parts: [GARDEN_PART], inputs: ['site', 'terrain'] },
    compute: (ctx, parts, inputs) => { const v = virtualSite(first(inputs, 'site'), { features: gardenItem(parts).features }); return sceneOut(v.part, ctx.workspace, ctx.componentId, v.footprint, first<Terrain>(inputs, 'terrain'), { parcels: false }); } },
};

export const mapOutputs: Record<string, OutputDef> = {
  background: { dependsOn: { parts: [MAP_PART], inputs: ['site'] },
    compute: (_ctx, parts, inputs) => background(virtualSite(first(inputs, 'site'), { layers: mapItem(parts).layers }).part) },
};

/** Published features (project mm) back in grid metres – the Plot counts the Garden's lawns on its plots and the
 *  editors draw the other items' features. Ids keep their owner in `urn`. */
export function featuresToGrid(geo: GeoPart | null, lists: SiteFeatures[]): (FeaturePart & { urn: string })[] {
  if (!geo) return [];
  const g = (q: XY) => projectToGrid(geo, q).map(r3) as XY;
  return lists.flatMap(l => l.features ?? []).filter(f => f && f.geometry).map(f => {
    const G = f.geometry;
    const geometry = G.type === 'point' ? { type: 'point' as const, coords: g(G.coords as XY) }
      : G.type === 'line' ? { type: 'line' as const, coords: (G.coords as XY[]).map(g) }
        : { type: 'polygon' as const, coords: (G.coords as XY[]).map(g) };
    return {
      id: f.id, urn: f.urn, kind: f.kind, crs: geo.crs, geometry, attrs: { ...f.attrs },
      ...(f.height_mm !== undefined ? { height_m: f.height_mm / 1000 } : {}), ...(f.name ? { name: f.name } : {}),
      ...(f.source ? { source: f.source } : {}), status: f.status === 'derived' || f.status === 'ordered' || !f.status ? 'assumed' as const : f.status,
    };
  });
}

/** Plot balance as a table (Plot output 'balance'): the check of the local plan's limits reads it. */
export function balanceTable(n: { plot_m2: number | null; paved_m2: number; green_m2: number; drawn: boolean }, footprint_m2: number | null) {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const row = (id: string, label: string, v: number | null) => ({ id, cells: { item: label, area_m2: v === null ? null : r2(v) } });
  return {
    columns: [{ id: 'item', label: 'Item', type: 'string' as const }, { id: 'area_m2', label: 'Area', type: 'number' as const, unit: 'm²' }],
    rows: [row('plot', 'Plot area', n.plot_m2), row('footprint', 'Building footprint', footprint_m2), row('green', 'Green area (drawn)', n.drawn ? n.green_m2 : null), row('paved', 'Paved surfaces (drawn)', n.drawn ? n.paved_m2 : null)],
    status: 'derived' as const,
  };
}
