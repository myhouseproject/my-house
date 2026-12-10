// Concise port declarations. Contract refs are strings exactly as named in system-design §1.5;
// the zod schemas live in app/src/contracts (Engine agent) – plugins never import another plugin.
import type { InputPortDecl, Localized, OutputPortDecl, RefreshPolicy } from './types';

// Versions produced (latest registered in app/src/contracts; contracts.test pins that they agree).
// SitePlacement, Terrain, MapBackground, SiteFeatures: R2 – G site-context (contracts/site.ts); SitePlacement 1.1.0 (ux-v2 S4b: optional facades); Geometry.Building 1.1.0 (ux-v2 S6d: roof kind / ridge / eave / planes).
export const C = {
  FileSet: '1.1.0', PdfPageSet: '1.0.0', Measurements: '1.1.0', ScaledUnderlay: '1.2.0', LevelDefs: '1.0.0',
  'Geometry.Level': '1.4.0', 'Geometry.Building': '1.3.0', RoomSet: '1.2.0', SurfaceSet: '1.2.0', SemanticModel: '1.1.0',
  ProductRef: '1.2.0', TypeLibrary: '1.1.0', PatternLibrary: '1.0.0', PlacementSet: '1.3.0', ServicePointSet: '1.2.0',
  Quantities: '1.0.0', Budget: '1.0.0', Drawing2D: '1.2.0', Table: '1.2.0', Scene3D: '1.4.0', VariantSet: '1.0.0',
  Decision: '1.0.0', Image: '1.0.0', PdfDocument: '1.0.0', SitePlacement: '1.1.0', Terrain: '1.0.0', RoomSheet: '1.0.0',
  FinishLayout: '1.1.0', PhotoSet: '1.0.0', MapBackground: '1.0.0', SiteFeatures: '1.0.0',
} as const;
/** Contract ids that planned types reference before any producer exists (not in the registry yet). */
export const UNREGISTERED_PLANNED: readonly ContractId[] = [];
export type ContractId = keyof typeof C;

/** 'Measurements' → 'Measurements@1.0.0' (exact version produced). */
export const produces = (id: ContractId): string => `${id}@${C[id]}`;
/** 'Measurements' → 'Measurements@^1' (compatible range consumed). */
export const consumes = (id: ContractId): string => `${id}@^${C[id].split('.')[0]}`;

export function input(name: string, contract: ContractId, cardinality: InputPortDecl['cardinality'], label: Localized,
  opts: { policy?: RefreshPolicy; filter?: InputPortDecl['filter'] } = {}): InputPortDecl {
  return {
    name, contract: consumes(contract), cardinality, required: cardinality === '1' || cardinality === '1..n',
    defaultPolicy: opts.policy ?? 'live', label, ...(opts.filter ? { filter: opts.filter } : {}),
  };
}

export function output(name: string, contract: ContractId, label: Localized, cost: OutputPortDecl['cost'] = 'cheap'): OutputPortDecl {
  return { name, contract: produces(contract), cost, label };
}
