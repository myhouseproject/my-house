// Plot search ("Znajdź działkę"): one field for a full parcel id, "obręb numer" or an address / place name.
// Pure orchestration over injected lookups (the editor passes the external sources port), so the heuristic and
// the messages are unit-tested without network. Tested in search.test.ts.
import type { GeocodeResult, ParcelRecord } from '../../contracts/external';
import type { GridCrs, XY } from '../../contracts/geo';

export type QueryKind = 'id' | 'regionNumber' | 'address';

/** Full id: TERYT unit (6 digits) _ type . obręb (4 digits) . number (e.g. 12/3, or with an AR_ sheet). */
const ID_RE = /^\d{6}_\d\.\d{4}\.\S+$/;
/** One word (obręb name) followed by a parcel number (123 or 123/4). */
const REGION_NUMBER_RE = /^[\p{L}][\p{L}-]*\s+\d+(?:\/\d+)?$/u;

export function classifyPlotQuery(text: string): QueryKind {
  const q = text.trim().replace(/\s+/g, ' ');
  if (ID_RE.test(q)) return 'id';
  if (REGION_NUMBER_RE.test(q)) return 'regionNumber';
  return 'address';
}

export interface PlotLookups {
  /** ULDK by id or "obręb numer"; undefined = no parcel source configured. */
  byId?(q: string): Promise<ParcelRecord[]>;
  /** ULDK by point (in `crs`). */
  byPoint?(p: XY): Promise<ParcelRecord[]>;
  /** Geocoder (address/place → points in `crs`); undefined = no geocoder configured. */
  geocode?(q: string): Promise<GeocodeResult[]>;
  crs: GridCrs;
}

export interface PlotSearchResult {
  parcels: ParcelRecord[];
  via: 'id' | 'regionNumber' | 'address' | null;
  /** Geocoded point (when the address path ran), to centre the map even if no parcel was found there. */
  point?: { at: XY; label: string };
  /** Human-readable steps taken, in Polish ("ULDK – identyfikator: brak"). */
  tried: string[];
  /** Polish message for the user: what was found, or what was tried and failed. */
  message: string;
  ok: boolean;
}

/** "Floriańska 1, Kraków" → "Kraków, Floriańska 1" (a house number before the comma, none after it); else null. */
export function townFirst(q: string): string | null {
  const i = q.lastIndexOf(',');
  if (i < 0) return null;
  const a = q.slice(0, i).trim(), b = q.slice(i + 1).trim().replace(/^\d{2}-\d{3}\s+/, '');   // drop a postcode
  return /\d/.test(a) && b && !/\d/.test(b) ? `${b}, ${a}` : null;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 160);

export async function findPlot(text: string, L: PlotLookups): Promise<PlotSearchResult> {
  const q = text.trim().replace(/\s+/g, ' ');
  const tried: string[] = [];
  if (!q) return { parcels: [], via: null, tried, ok: false, message: 'Wpisz adres, identyfikator działki albo obręb i numer działki.' };
  const kind = classifyPlotQuery(q);
  const fail = (extra = ''): PlotSearchResult => ({ parcels: [], via: null, tried, ok: false, message: `Nie znaleziono działki dla „${q}”. Sprawdzono: ${tried.join('; ')}.${extra}` });

  const uldk = async (label: string): Promise<ParcelRecord[] | null> => {
    if (!L.byId) { tried.push(`${label}: brak źródła działek (ULDK)`); return null; }
    try { const rs = await L.byId(q); tried.push(`${label}: ${rs.length ? `${rs.length} wynik(i)` : 'brak wyników'}`); return rs; }
    catch (e) { tried.push(`${label}: błąd – ${errText(e)}`); return null; }
  };

  if (kind === 'id') {
    const rs = await uldk('ULDK – identyfikator działki');
    if (rs?.length) return { parcels: rs, via: 'id', tried, ok: true, message: rs.length > 1 ? `Znaleziono ${rs.length} działek.` : `Wczytano działkę ${rs[0].id}.` };
    return fail(' Sprawdź identyfikator (format WWPPGG_R.OOOO.NR).');
  }
  if (kind === 'regionNumber') {
    const rs = await uldk('ULDK – obręb i numer działki');
    if (rs?.length) return { parcels: rs, via: 'regionNumber', tried, ok: true, message: rs.length > 1 ? `Znaleziono ${rs.length} działek – usuń zbędne na liście.` : `Wczytano działkę ${rs[0].id}.` };
  }

  // address / place name → point → parcel at that point
  if (!L.geocode) { tried.push('wyszukiwarka adresów: brak źródła (dodaj „Geoportal – wyszukiwarka adresów (UUG)” w Źródłach danych)'); return fail(); }
  let hits: GeocodeResult[];
  try {
    hits = await L.geocode(q);
    // round 9: the geocoder wants "Town, street number"; people type "street number, town" – try that order too
    const alt = townFirst(q);
    if (!hits.length && alt) hits = await L.geocode(alt);
  }
  catch (e) { tried.push(`wyszukiwarka adresów (UUG): błąd – ${errText(e)}`); return fail(' Możesz też wskazać działkę na mapie (narzędzie „Wskaż działkę”).'); }
  if (!hits.length) { tried.push('wyszukiwarka adresów (UUG): brak wyników'); return fail(' Spróbuj w formie „Miejscowość, ulica numer” albo wskaż działkę na mapie.'); }
  const hit = hits[0];
  tried.push(`wyszukiwarka adresów (UUG): ${hit.label}`);
  const point = { at: hit.at, label: hit.label };
  if (!L.byPoint) { tried.push('ULDK – działka w punkcie: brak źródła działek'); return { ...fail(), point }; }
  try {
    const rs = await L.byPoint(hit.at);
    tried.push(`ULDK – działka w punkcie adresu: ${rs.length ? rs[0].id : 'brak'}`);
    if (rs.length) {
      const approx = hit.precise ? '' : ' Adres był przybliżony (miejscowość lub ulica) – sprawdź, czy to właściwa działka.';
      return { parcels: rs.slice(0, 1), via: 'address', point, tried, ok: true, message: `Adres „${hit.label}” → działka ${rs[0].id}.${approx}` };
    }
  } catch (e) { tried.push(`ULDK – działka w punkcie adresu: błąd – ${errText(e)}`); }
  return { ...fail(' Mapa pokazuje znaleziony adres – wskaż działkę kliknięciem.'), point };
}
