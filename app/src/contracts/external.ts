// External data sources – the service PORT (authoring mode "External connector", docs/design/AUTHORING-MODES.md).
// The implementation lives in app/src/external/ (connector registry, provider adapters, caching, file importers);
// the shell installs it at boot (`installExternalSources(createExternalSources())`, see shell/sources/install.ts).
// Component types reach it ONLY through this port (types may import contracts/, not external/), and must degrade
// gracefully when it is not installed (tests, conformance, other hosts).
//
// Two policies, as in Power BI:
//   Import – the type calls the service, then writes a SNAPSHOT into its parts through a command, stamped with
//            SourceStamp (connector, source, time, licence). Refresh on demand repeats the request.
//   Live   – the type stores only a binding (source id + request); viewers call the service at display time.
//            Caching follows each provider's terms (e.g. Google content is never stored; Map Tiles API).
// API keys and other secrets never travel through this port, never land in parts, payloads or the repository:
// they stay in the browser's local settings of the external module.
import type { Crs, GridCrs, XY } from './geo';

/** What a connector can provide. Generic: map/geo capabilities first, others (catalogue, documents) for other types. */
export type SourceCapability =
  | 'raster'        // map images / tiles (orthophoto, topo, cadastre, MPZP, utilities, OSM, Google 2D)
  | 'tiles3d'       // 3D Tiles (Google Photorealistic)
  | 'parcels'       // parcel geometry by id or point (ULDK, KIEG)
  | 'geocode'       // address or place name → point (GUGiK UUG)
  | 'elevation'     // heights at points (NMT/NMPT)
  | 'features'      // vector features in a box (buildings, roads, trees, utilities)
  | 'featureInfo'   // attributes at a point (MPZP designation, utilities)
  | 'files'         // file import/export (KML/KMZ, GeoJSON, GeoTIFF, ASC/XYZ, DXF, GML, SHP)
  | 'catalogue'     // product catalogue rows (supplier connectors – later)
  | 'documents';    // documents (DMS/BIM servers – later)
export type SourcePolicy = 'import' | 'live';

export interface SourceInfo {
  id: string;                  // configured source id (browser-local)
  name: string;
  connector: string;           // 'gugik.orto', 'google.tiles2d', 'osm.overpass', …
  connectorTitle: string;
  provider: 'geoportal' | 'google' | 'osm' | 'file' | 'custom';
  provides: SourceCapability[];
  policies: SourcePolicy[];    // Google: ['live'] only (no extraction/storage)
  attribution: string;
  licence: string;
  ready: boolean;              // configured (e.g. API key present) and not disabled
  layers?: { id: string; title: string }[];   // raster sub-layers offered (e.g. ortho standard / high-res)
  note?: string;               // CORS or usage caveats shown in pickers
}

export interface RasterRequest { crs: GridCrs; bbox: [number, number, number, number]; width: number; height: number; layer?: string }
/** One image placed by three corners (top-left, top-right, bottom-left) in the request CRS. */
export interface RasterPiece { url: string; corners: [XY, XY, XY]; cors: boolean; attribution: string }

export interface ParcelQuery { id?: string; at?: XY; crs?: GridCrs }
export interface ParcelRecord {
  id: string; number?: string; region?: string; commune?: string; county?: string; voivodeship?: string; teryt?: string;
  crs: GridCrs; outline: XY[]; holes?: XY[][];
}

/** Address / place-name search. Results are points in `crs` (default EPSG:2180), best match first. */
export interface GeocodeQuery { text: string; crs?: GridCrs; limit?: number }
export interface GeocodeResult { label: string; kind: 'address' | 'street' | 'place' | 'other'; crs: GridCrs; at: XY; precise: boolean }

export interface ElevationRequest { crs: GridCrs; points: XY[]; kind?: 'dtm' | 'dsm' }
export interface ElevationResult { heights: (number | null)[]; datum: 'PL-EVRF2007-NH' | 'EGM96' | 'unknown' }

export type GeoGeometry =
  | { type: 'polygon'; coords: XY[]; holes?: XY[][] }
  | { type: 'line'; coords: XY[] }
  | { type: 'point'; coords: XY };
export interface GeoFeature {
  id: string;
  kind: 'building' | 'road' | 'tree' | 'utility' | 'water' | 'fence' | 'landuse' | 'annotation' | 'parcel' | 'other';
  geometry: GeoGeometry;       // in the request CRS (features) or the file's CRS (imports, see ImportedFile.crs)
  height_m?: number; levels?: number; name?: string; elevation_m?: number;
  attrs: Record<string, string>;
}
export interface FeaturesRequest { crs: GridCrs; bbox: [number, number, number, number]; kinds?: GeoFeature['kind'][] }
export interface FeatureInfoRequest { crs: GridCrs; at: XY; layer?: string }
export interface FeatureInfo { title: string; text: string; attrs: Record<string, string> }

/** A height grid read from a file (GeoTIFF/COG, Esri ASCII .asc, XYZ) – nodes at x0 + i·dx, y0 − j·dy (north-up). */
export interface DemGrid { crs: Crs | 'unknown'; x0: number; y0: number; dx: number; dy: number; cols: number; rows: number; z: Float32Array; nodata?: number }
export interface ImportedFile {
  name: string;
  format: 'kml' | 'kmz' | 'geojson' | 'geotiff' | 'asc' | 'xyz' | 'dxf' | 'gml' | 'shp' | 'image';
  crs: Crs | 'unknown';
  features: GeoFeature[];
  dem?: DemGrid;
  /** Georeferenced raster (KML GroundOverlay image, GeoTIFF RGB). mime 'image/x-raw-rgba' = width×height×4 bytes. */
  image?: { mime: string; bytes: Uint8Array; corners?: [XY, XY, XY]; width?: number; height?: number };
  warnings: string[];
}

export interface KmlExport {
  name: string;
  /** Polygons/lines/points in WGS84 lon/lat; heights in metres (absolute = EGM96/MSL as Google Earth expects). */
  placemarks: { name: string; geometry: GeoGeometry; extrude_m?: number; altitude_m?: number; color?: string; description?: string }[];
  lookAt?: { lon: number; lat: number; range_m: number; tilt_deg?: number; heading_deg?: number };
}

/** Handle of a mounted 3D Tiles layer in a three.js scene (Google Photorealistic 3D Tiles). */
export interface Tiles3dHandle {
  /** Call every frame (camera moved). */
  update(): void;
  /** Aggregated, sorted provider attributions of the visible tiles (must be displayed). */
  attributions(): string;
  dispose(): void;
}
export interface Tiles3dMount {
  /** three.js objects, typed loosely so contracts stay free of three. */
  scene: unknown; camera: unknown; renderer: unknown;
  /** Geo anchor that becomes the local origin (scene metres, Y up, −Z = north after `headingDeg`). */
  anchor: { lon: number; lat: number; height_m: number };
  /** Plan bearing of true north (deg) so the tiles line up with the PCS-aligned scene. */
  trueNorthDeg: number;
}

export interface ExternalSources {
  /** Configured sources, optionally filtered by capability (and ready only). */
  list(capability?: SourceCapability, opts?: { readyOnly?: boolean }): SourceInfo[];
  /** Re-render when sources are added/changed. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  raster(sourceId: string, req: RasterRequest): Promise<RasterPiece[]>;
  parcels(sourceId: string, q: ParcelQuery): Promise<ParcelRecord[]>;
  /** Address / place name → points (optional: older hosts may not offer it; callers degrade with a message). */
  geocode?(sourceId: string, q: GeocodeQuery): Promise<GeocodeResult[]>;
  elevation(sourceId: string, req: ElevationRequest): Promise<ElevationResult>;
  features(sourceId: string, req: FeaturesRequest): Promise<GeoFeature[]>;
  featureInfo(sourceId: string, req: FeatureInfoRequest): Promise<FeatureInfo[]>;
  /** Parse a file (KML/KMZ/GeoJSON/GeoTIFF/ASC/XYZ/DXF/GML/SHP); throws with a Polish message when unsupported. */
  importFile(file: { name: string; bytes: Uint8Array }): Promise<ImportedFile>;
  exportKmz(doc: KmlExport): Promise<Uint8Array>;
  exportKml(doc: KmlExport): string;
  mountTiles3d?(sourceId: string, mount: Tiles3dMount): Promise<Tiles3dHandle>;
  /** Generic escape hatch for non-geo capabilities (catalogue rows, documents). */
  query?(sourceId: string, capability: SourceCapability, request: unknown): Promise<unknown>;
  /** Open the "Źródła danych" management page (#/sources). */
  openManager?(): void;
}

let installed: ExternalSources | undefined;
/** Installed by the shell at boot (or by tests). */
export function installExternalSources(impl: ExternalSources | undefined): void { installed = impl; }
/** The installed service, or undefined (editors must degrade gracefully). */
export function externalSources(): ExternalSources | undefined { return installed; }
