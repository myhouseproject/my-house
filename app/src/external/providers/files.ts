// "Pliki" connector – the File authoring mode as a source: KML/KMZ (Google Earth), GeoJSON, GeoTIFF/COG, ASC/XYZ
// (NMT from Geoportal), DXF, GML, SHP. Always available, nothing to configure, works offline – the fallback for
// every online connector a browser cannot reach.
import type { CachePolicy, ConnectorDef } from '../types';
import { FORMATS_PL } from '../files';

const NONE: CachePolicy = { store: 'none', maxAge_s: 0, prefetch: false, snapshot: true, note: 'Plik zostaje w projekcie jako dowód; dane trafiają do składnika poleceniem (jedna zmiana).' };

export const filesConnector: ConnectorDef = {
  id: 'file.geo', title: 'Pliki (KML/KMZ, GeoJSON, GeoTIFF, ASC/XYZ, DXF, GML, SHP)', provider: 'file',
  description: `Import danych z plików: ${FORMATS_PL}. Eksport do Google Earth (KML/KMZ).`,
  provides: ['files'], policies: ['import'], fields: [], defaults: {},
  attribution: () => '', licence: 'Według źródła pliku', terms: 'Za prawa do danych z pliku odpowiada użytkownik; zachowaj informację o źródle (np. „mapa do celów projektowych, geodeta …”).',
  cache: NONE,
  async test() { return { ok: true, message: 'Import plików działa bez sieci.' }; },
};
