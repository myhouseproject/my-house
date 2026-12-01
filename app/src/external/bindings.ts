// Source bindings – how a component type consumes a capability (AUTHORING-MODES "External connector", agreed with
// agent F in INTERFACE_REQUESTS "R2 – G site-context"). The shell's "Nowy składnik → ze źródła" and the editors'
// "Dodaj ze źródła" list the bindings whose capability a configured source provides; choosing one either
//   Import: runs the request, turns the result into ONE changeset of the type's own commands (provenance stamped),
//   Live:   dispatches the type's command that stores the binding (source id + request), viewers fetch at display.
// Types declare bindings by data (no code import): `registerSourceBinding` is called by the shell for each type's
// manifest entry, or – for the built-in Site type – here.
import type { SourceCapability, SourcePolicy } from '../contracts/external';

export interface SourceBinding {
  typeId: string;                         // 'myhouse.site'
  capability: SourceCapability;
  policy: SourcePolicy;
  label: string;                          // Polish: 'Granica działki (import)'
  /** Command that receives the result (Import) or the binding (Live). Payload shapes are the type's own. */
  command: string;
  /** Short help shown in the picker. */
  help?: string;
}

const bindings: SourceBinding[] = [];
export function registerSourceBinding(b: SourceBinding): void {
  if (bindings.some(x => x.typeId === b.typeId && x.capability === b.capability && x.policy === b.policy)) return;
  bindings.push(b);
}
export const sourceBindings = (typeId?: string, capability?: SourceCapability): SourceBinding[] =>
  bindings.filter(b => (!typeId || b.typeId === typeId) && (!capability || b.capability === capability));

// Built-in: Site context (Otoczenie działki)
for (const b of [
  { capability: 'raster', policy: 'live', label: 'Podkład mapowy (na żywo)', command: 'site.addLayer', help: 'Ortofotomapa, mapa, działki, MPZP, uzbrojenie, OSM, Google 2D.' },
  { capability: 'tiles3d', policy: 'live', label: 'Otoczenie 3D (na żywo)', command: 'site.addLayer', help: 'Fotorealistyczne kafelki Google 3D jako tło modelu.' },
  { capability: 'parcels', policy: 'import', label: 'Granica działki (import)', command: 'site.importParcels', help: 'ULDK: po numerze działki lub kliknięciu na mapie.' },
  { capability: 'elevation', policy: 'import', label: 'Teren – siatka wysokości (import)', command: 'site.setTerrain', help: 'NMT z LIDAR, siatka wokół działki.' },
  { capability: 'features', policy: 'import', label: 'Budynki, drogi, drzewa wokół (import)', command: 'site.importFeatures' },
  { capability: 'featureInfo', policy: 'import', label: 'Ustalenia planu / informacje (import)', command: 'site.addZoning' },
  { capability: 'files', policy: 'import', label: 'Z pliku (KML/KMZ, GeoJSON, GeoTIFF, ASC/XYZ, DXF, GML, SHP)', command: 'site.importFeatures' },
] as const) registerSourceBinding({ typeId: 'myhouse.site', ...b });
