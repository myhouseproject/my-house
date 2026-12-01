// Connector registry + browser-local source store + the ExternalSources service (contracts/external.ts port).
// Storage: localStorage key 'myhouse.external.sources.v1' (non-secret source settings) and
// 'myhouse.external.secrets.v1' (API keys) – both only in this browser; never exported with a project.
import type { ExternalSources, KmlExport, SourceCapability, SourceInfo } from '../contracts/external';
import { importGeoFile } from './files';
import { writeKml, writeKmz } from './files/kml';
import { createHttp, type Http } from './http';
import { filesConnector } from './providers/files';
import { GOOGLE_CONNECTORS } from './providers/google';
import { GUGIK_CONNECTORS } from './providers/gugik';
import { OSM_CONNECTORS } from './providers/osm';
import type { ConnectorContext, ConnectorDef, SourceConfig, TestResult } from './types';

export const SOURCES_KEY = 'myhouse.external.sources.v1';
export const SECRETS_KEY = 'myhouse.external.secrets.v1';

const BUILTIN: ConnectorDef[] = [...GUGIK_CONNECTORS, ...GOOGLE_CONNECTORS, ...OSM_CONNECTORS, filesConnector];
const extra = new Map<string, ConnectorDef>();
/** Register an additional connector (supplier catalogues, BIM servers… – other agents/types). */
export function registerConnector(c: ConnectorDef): void { if (BUILTIN.some(b => b.id === c.id)) throw new Error(`Connector ${c.id} already built in`); extra.set(c.id, c); }
export const connectors = (): ConnectorDef[] => [...BUILTIN, ...extra.values()];
export const connectorOf = (id: string): ConnectorDef | undefined => connectors().find(c => c.id === id);

/** Sources created on first use: every keyless connector once (Google needs the user's key, so it is added by hand). */
const SEED = ['gugik.orto', 'gugik.kieg', 'gugik.uldk', 'gugik.uug', 'gugik.nmt', 'gugik.mpzp', 'gugik.kiut', 'gugik.topo', 'gugik.buildings', 'osm.tiles', 'osm.overpass', 'file.geo'];
/** What the first seed (before `seededIds` was stored) contained: browsers seeded then get only the newer ones. */
const SEED_V1 = SEED.filter(id => id !== 'gugik.uug');

type KV = Pick<Storage, 'getItem' | 'setItem'>;
const memoryStorage = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

export interface SourceManager extends ExternalSources {
  connectors(): ConnectorDef[];
  sources(): SourceConfig[];
  source(id: string): SourceConfig | undefined;
  add(connector: string, name?: string, config?: Record<string, string>): SourceConfig;
  update(id: string, patch: Partial<Pick<SourceConfig, 'name' | 'config' | 'enabled'>>): void;
  remove(id: string): void;
  setSecret(id: string, key: string, value: string | null): void;
  hasSecret(id: string, key: string): boolean;
  test(id: string): Promise<TestResult>;
  /** Fetch WMS layer names (configuration help). */
  info(id: string): SourceInfo | undefined;
}

export function createExternalSources(opts: { storage?: KV | null; fetchImpl?: (u: string, i?: RequestInit) => Promise<Response>; now?: () => string; seed?: boolean; openManager?: () => void } = {}): SourceManager {
  const storage: KV = opts.storage ?? (typeof localStorage !== 'undefined' ? localStorage : memoryStorage());
  const http: Http = createHttp(opts.fetchImpl);
  const now = opts.now ?? (() => new Date().toISOString());
  const listeners = new Set<() => void>();
  const read = <T,>(k: string, d: T): T => { try { const v = storage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
  let state = read<{ sources: SourceConfig[]; seeded?: boolean; seededIds?: string[] }>(SOURCES_KEY, { sources: [] });
  let secrets = read<Record<string, Record<string, string>>>(SECRETS_KEY, {});
  const save = () => { try { storage.setItem(SOURCES_KEY, JSON.stringify(state)); storage.setItem(SECRETS_KEY, JSON.stringify(secrets)); } catch { /* quota/private mode */ } listeners.forEach(l => l()); };
  const newId = (connector: string) => { const base = connector.replace(/[^a-z0-9]+/gi, '-'); let n = 1; while (state.sources.some(s => s.id === `${base}-${n}`)) n++; return `${base}-${n}`; };

  const add = (connector: string, name?: string, config?: Record<string, string>): SourceConfig => {
    const c = connectorOf(connector);
    if (!c) throw new Error(`Nieznany łącznik ${connector}`);
    const s: SourceConfig = { id: newId(connector), connector, name: name ?? c.title, config: { ...c.defaults, ...(config ?? {}) }, enabled: true, created: now() };
    state = { ...state, sources: [...state.sources, s] };
    save();
    return s;
  };
  if (opts.seed !== false) {
    // each keyless connector is seeded once per browser; one the user removed later is not brought back
    const done = new Set(state.seededIds ?? (state.seeded ? SEED_V1 : []));
    const todo = SEED.filter(id => !done.has(id));
    if (todo.length) {
      state = { ...state, seeded: true, seededIds: [...new Set([...done, ...SEED])] };
      for (const id of todo) if (connectorOf(id) && !state.sources.some(s => s.connector === id)) add(id);
      save();
    }
  }

  const ctxOf = (s: SourceConfig): ConnectorContext => ({ config: s.config, secret: k => secrets[s.id]?.[k], http });
  const must = (id: string) => {
    const s = state.sources.find(x => x.id === id);
    if (!s) throw new Error(`Nie ma źródła ${id} w tej przeglądarce – dodaj je w „Źródła danych”.`);
    if (!s.enabled) throw new Error(`Źródło „${s.name}” jest wyłączone.`);
    const c = connectorOf(s.connector);
    if (!c) throw new Error(`Nieznany łącznik ${s.connector}`);
    return { s, c, ctx: ctxOf(s) };
  };
  const ready = (s: SourceConfig, c: ConnectorDef) => s.enabled && c.fields.filter(f => f.kind === 'secret' && f.required).every(f => !!secrets[s.id]?.[f.key]);
  const info = (s: SourceConfig): SourceInfo | undefined => {
    const c = connectorOf(s.connector);
    if (!c) return undefined;
    return { id: s.id, name: s.name, connector: c.id, connectorTitle: c.title, provider: c.provider, provides: c.provides, policies: c.policies, attribution: c.attribution(s.config), licence: c.licence, ready: ready(s, c), ...(c.layers ? { layers: c.layers(s.config) } : {}), ...(c.corsNote ? { note: c.corsNote } : {}) };
  };
  const capable = <K extends keyof ConnectorDef>(id: string, k: K) => {
    const r = must(id);
    if (!r.c[k]) throw new Error(`Źródło „${r.s.name}” nie dostarcza tego rodzaju danych.`);
    return r;
  };

  const mgr: SourceManager = {
    connectors,
    sources: () => state.sources,
    source: id => state.sources.find(s => s.id === id),
    add,
    update(id, patch) { state = { ...state, sources: state.sources.map(s => (s.id === id ? { ...s, ...patch, config: { ...s.config, ...(patch.config ?? {}) } } : s)) }; save(); },
    remove(id) { state = { ...state, sources: state.sources.filter(s => s.id !== id) }; const { [id]: _drop, ...rest } = secrets; secrets = rest; save(); },
    setSecret(id, key, value) { const cur = { ...(secrets[id] ?? {}) }; if (value) cur[key] = value; else delete cur[key]; secrets = { ...secrets, [id]: cur }; save(); },
    hasSecret: (id, key) => !!secrets[id]?.[key],
    async test(id) {
      const s = state.sources.find(x => x.id === id), c = s && connectorOf(s.connector);
      if (!s || !c) return { ok: false, message: 'Nie ma takiego źródła' };
      let r: TestResult;
      try { r = await c.test(ctxOf(s)); } catch (e) { r = { ok: false, message: (e as Error).message }; }
      state = { ...state, sources: state.sources.map(x => (x.id === id ? { ...x, lastTest: { at: now(), ok: r.ok, message: r.message } } : x)) };
      save();
      return r;
    },
    info: id => { const s = state.sources.find(x => x.id === id); return s ? info(s) : undefined; },
    list(capability?: SourceCapability, o?: { readyOnly?: boolean }) {
      return state.sources.map(info).filter((x): x is SourceInfo => !!x && (!capability || x.provides.includes(capability)) && (!o?.readyOnly || x.ready));
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    async raster(id, req) { const { c, ctx } = capable(id, 'raster'); return c.raster!(ctx, req); },
    async parcels(id, q) { const { c, ctx } = capable(id, 'parcels'); return c.parcels!(ctx, q); },
    async geocode(id, q) { const { c, ctx } = capable(id, 'geocode'); return c.geocode!(ctx, q); },
    async elevation(id, req) { const { c, ctx } = capable(id, 'elevation'); return c.elevation!(ctx, req); },
    async features(id, req) { const { c, ctx } = capable(id, 'features'); return c.features!(ctx, req); },
    async featureInfo(id, req) { const { c, ctx } = capable(id, 'featureInfo'); return c.featureInfo!(ctx, req); },
    async mountTiles3d(id, mount) { const { c, ctx } = capable(id, 'tiles3d'); return c.tiles3d!(ctx, mount); },
    importFile: file => importGeoFile(file),
    exportKmz: async (doc: KmlExport) => writeKmz(doc),
    exportKml: (doc: KmlExport) => writeKml(doc),
    ...(opts.openManager ? { openManager: opts.openManager } : {}),
  };
  return mgr;
}
