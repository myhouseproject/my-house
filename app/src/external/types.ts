// External data sources – connector framework types (authoring mode "External connector").
// A CONNECTOR is code (one per provider service: GUGiK orthophoto WMS, ULDK, Google 2D tiles, Overpass, …).
// A SOURCE is a configured connector instance kept in the browser's local settings (endpoint, layer, CRS; secrets
// such as API keys in a separate local store – never in project files, payloads or the repository).
import type {
  ElevationRequest, ElevationResult, FeatureInfo, FeatureInfoRequest, FeaturesRequest, GeoFeature, GeocodeQuery, GeocodeResult, ParcelQuery, ParcelRecord,
  RasterPiece, RasterRequest, SourceCapability, SourcePolicy, Tiles3dHandle, Tiles3dMount,
} from '../contracts/external';
import type { Http } from './http';

export interface ConfigField {
  key: string;
  label: string;                         // Polish UI label
  kind: 'text' | 'url' | 'select' | 'secret' | 'number';
  options?: { value: string; label: string }[];
  help?: string;
  required?: boolean;
}

/** How responses may be kept, per provider terms. */
export interface CachePolicy {
  /** none = never kept beyond the request; memory = this tab only, honouring max-age; persistent = Cache Storage. */
  store: 'none' | 'memory' | 'persistent';
  maxAge_s: number;
  prefetch: boolean;                     // may tiles around the view be fetched ahead of time?
  /** Import snapshots (data written into the project) allowed by the terms? */
  snapshot: boolean;
  note: string;                          // Polish one-liner shown in the source details
}

export interface ConnectorContext {
  config: Record<string, string>;
  secret(key: string): string | undefined;
  http: Http;
}

export interface TestResult { ok: boolean; message: string; detail?: string; cors?: 'ok' | 'blocked' | 'unknown' }

export interface ConnectorDef {
  id: string;                            // 'gugik.orto'
  title: string;                         // Polish
  provider: 'geoportal' | 'google' | 'osm' | 'file' | 'custom';
  description: string;
  provides: SourceCapability[];
  policies: SourcePolicy[];
  fields: ConfigField[];
  defaults: Record<string, string>;
  attribution(config: Record<string, string>): string;
  licence: string;
  /** Polish summary of the provider's terms that matter here (shown before saving a source). */
  terms: string;
  termsUrl?: string;
  cache: CachePolicy;
  /** Browser access caveat (CORS) and the offline/file fallback. */
  corsNote?: string;
  layers?(config: Record<string, string>): { id: string; title: string }[];
  test(ctx: ConnectorContext): Promise<TestResult>;
  raster?(ctx: ConnectorContext, req: RasterRequest): Promise<RasterPiece[]>;
  parcels?(ctx: ConnectorContext, q: ParcelQuery): Promise<ParcelRecord[]>;
  geocode?(ctx: ConnectorContext, q: GeocodeQuery): Promise<GeocodeResult[]>;
  elevation?(ctx: ConnectorContext, req: ElevationRequest): Promise<ElevationResult>;
  features?(ctx: ConnectorContext, req: FeaturesRequest): Promise<GeoFeature[]>;
  featureInfo?(ctx: ConnectorContext, req: FeatureInfoRequest): Promise<FeatureInfo[]>;
  tiles3d?(ctx: ConnectorContext, mount: Tiles3dMount): Promise<Tiles3dHandle>;
}

export interface SourceConfig {
  id: string;
  connector: string;
  name: string;
  config: Record<string, string>;        // non-secret settings only
  enabled: boolean;
  created: string;
  lastTest?: { at: string; ok: boolean; message: string };
}
