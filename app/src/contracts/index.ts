// @myhouse/contracts – the v1 contract catalogue and its registry (system-design.md §1.5).
// Contracts are the only coupling between component type plugins.
import type { DataContract } from './types';
import { parseContractRef, satisfies } from './types';
import { FileSet, Image, Measurements, PdfDocument, PdfPageSet, ScaledUnderlay } from './sources';
import { GeometryBuilding, GeometryLevel, LevelDefs, RoomSet, SemanticModel, SurfaceSet } from './building';
import { PatternLibrary, ProductRef, TypeLibrary } from './library';
import { PlacementSet, ServicePointSet } from './interiors';
import { Budget, Quantities } from './money';
import { Decision, Drawing2D, Scene3D, Table, VariantSet } from './deliverables';

export * from './types';
export * from './common';
export * from './sources';
export * from './building';
export * from './library';
export * from './interiors';
export * from './money';
export * from './deliverables';

export interface ContractRegistry {
  /** Latest registered version of a contract id, or the exact version when given. */
  get(id: string, version?: string): DataContract | undefined;
  /** Highest registered version satisfying a ref: 'Measurements@^1', 'RoomSet@1.0.0', 'FileSet'. */
  resolve(ref: string): DataContract | undefined;
  list(): DataContract[];
  register(contract: DataContract): void;
}

function cmpSemver(a: string, b: string): number {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export function createContractRegistry(initial: DataContract[] = []): ContractRegistry {
  const byId = new Map<string, DataContract[]>();
  const reg: ContractRegistry = {
    register(c) {
      const list = byId.get(c.id) ?? [];
      if (list.some(x => x.version === c.version)) throw new Error(`contract ${c.id}@${c.version} registered twice`);
      list.push(c);
      list.sort((a, b) => cmpSemver(b.version, a.version));      // newest first
      byId.set(c.id, list);
    },
    get(id, version) {
      const list = byId.get(id);
      return version ? list?.find(c => c.version === version) : list?.[0];
    },
    resolve(ref) {
      const { id, range } = parseContractRef(ref);
      return byId.get(id)?.find(c => satisfies(c.version, range));
    },
    list() {
      return [...byId.values()].flat().sort((a, b) => a.id.localeCompare(b.id) || cmpSemver(a.version, b.version));
    },
  };
  for (const c of initial) reg.register(c);
  return reg;
}

/** The v1 catalogue, in the order of system-design.md §1.5. */
export const CATALOGUE_V1: DataContract[] = [
  FileSet, PdfPageSet, Measurements, ScaledUnderlay, LevelDefs, GeometryLevel, GeometryBuilding, RoomSet, SurfaceSet,
  SemanticModel, ProductRef, TypeLibrary, PatternLibrary, PlacementSet, ServicePointSet, Quantities, Budget,
  Drawing2D, Table, Scene3D, VariantSet, Decision, Image, PdfDocument,
] as DataContract[];

/** Default registry with the full v1 catalogue. */
export const contracts: ContractRegistry = createContractRegistry(CATALOGUE_V1);

/** Per-contract changelog (MAJOR bumps require adapters or a coordinated migration). */
export const CHANGELOG: Record<string, { version: string; note: string }[]> = Object.fromEntries(
  CATALOGUE_V1.map(c => [c.id, [{ version: c.version, note: 'Initial v1 catalogue (R0).' }]]),
);
