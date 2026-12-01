# External data sources (`app/src/external`)

Authoring mode **External connector** (docs/design/AUTHORING-MODES.md), built the way Power BI/Fabric data source
connections work: a **connector** is code for one provider service; a **source** is a configured connector instance
kept in the browser's local settings. Component types reach sources only through the port in
`contracts/external.ts` (`externalSources()`), installed by the shell (`shell/sources/install.ts`).

- **Import** – the type fetches through the port and writes a snapshot into its parts with a command; every record
  carries a `SourceStamp` (connector, source name, time, licence, request) → "imported from X at T". Refresh = repeat.
- **Live** – the type stores only a binding (source id + sub-layer); viewers fetch at display time.
- **Secrets** – API keys are stored under `localStorage['myhouse.external.secrets.v1']`, separate from the non-secret
  source settings (`myhouse.external.sources.v1`). They never enter parts, payloads, exports or the repository.
- **Caching** – each connector declares a `CachePolicy` (`none` / `memory` / `persistent` Cache Storage, max-age,
  prefetch, snapshot allowed); `http.ts` enforces it and never keeps longer than the response's own `max-age`.
- **Bindings** – `registerSourceBinding({ typeId, capability, policy, command })` tells the shell which command of a
  type receives which capability ("Nowy składnik → ze źródła"). Site bindings are registered in `bindings.ts`.

## Connectors

| id | Provider service | Provides | Policies | Default endpoint |
|---|---|---|---|---|
| `gugik.orto` | Ortofotomapa WMS (standard / high-res / true ortho) | raster | live, import | `mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution` (`HighResolution`, `TrueOrtho`), layer `Raster` |
| `gugik.topo` | Rastrowa mapa topograficzna, BDOT10k, cieniowanie NMT | raster | live, import | `…/wss/service/img/guest/TOPO/MapServer/WMSServer`, `…/pub/guest/kompozycja_BDOT10k_WMS/MapServer/WMSServer`, `…/PZGIK/NMT/GRID1/WMS/ShadedRelief` |
| `gugik.kieg` | Krajowa Integracja Ewidencji Gruntów | raster, featureInfo | live, import | `integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow` (`dzialki,numery_dzialek,budynki`) |
| `gugik.uldk` | ULDK – parcel by id, by region + number, by point | parcels | import | `uldk.gugik.gov.pl/` (`GetParcelById`, `GetParcelByIdOrNr`, `GetParcelByXY`, `srid=2180`) |
| `gugik.nmt` | NMT (LIDAR, 1 m, PL-EVRF2007-NH) | elevation | import | points: `services.gugik.gov.pl/nmt/?request=GetHByPointList` (≤ 400 points per request, "N E" pairs); or WCS GeoTIFF `…/PZGIK/NMT/GRID1/WCS/DigitalTerrainModelFormatTIFF` |
| `gugik.buildings` | EGiB buildings WFS (usługa zbiorcza) | features | import | `…/PZGIK/EGIB/WFS/UslugaZbiorcza`, `ms:budynki` (GML 3.2, northing first) |
| `gugik.kiut` | Krajowa Integracja Uzbrojenia Terenu | raster, featureInfo | live, import | `integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaUzbrojeniaTerenu` |
| `gugik.mpzp` | Krajowa Integracja MPZP (KIMP) | raster, featureInfo | live, import | `mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego` |
| `google.tiles2d` | Google Map Tiles API – 2D satellite / roadmap | raster | **live only** | `tile.googleapis.com/v1/createSession`, `/v1/2dtiles/{z}/{x}/{y}`, `/tile/v1/viewport` |
| `google.tiles3d` | Google Photorealistic 3D Tiles | tiles3d | **live only** | `tile.googleapis.com/v1/3dtiles/root.json` (rendered with `3d-tiles-renderer`, loaded on demand) |
| `osm.tiles` | OpenStreetMap standard tiles | raster | live | `tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `osm.overpass` | Overpass API – buildings, roads, trees, water, fences, power | features | import | `overpass-api.de/api/interpreter` |
| `file.geo` | Files: KML/KMZ, GeoJSON, GeoTIFF/COG, ASC/XYZ, DXF, GML, SHP, ZIP | files | import | – (offline) |

Endpoints were checked against geoportal.gov.pl "Usługi przeglądania WMS i WMTS" and uldk.gugik.gov.pl/opis.html
(December 2026). Layer names that GUGiK does not document per service are discovered with GetCapabilities
("Pobierz listę warstw" / "Testuj połączenie"); an empty layer field means "all layers of the service".

## Browser access (CORS) and fallbacks

The development sandbox could not reach these hosts (egress proxy), so CORS was **not verified live**; the code is
written for both outcomes:
- Map images (`raster`) are drawn with `<img>`, which needs no CORS – WMS/WMTS/XYZ display always works.
- Data requests (ULDK, NMT points, WFS, GetFeatureInfo, GetCapabilities, Overpass, Google session) need CORS. A
  blocked request raises `CorsBlockedError` with a Polish message and the **file fallback**: GML/SHP/DXF of parcels and
  buildings from the county resource or Geoportal downloads, ASC/XYZ/GeoTIFF NMT sheets, KML from Google Earth.
- Draping imagery on the 3D terrain needs CORS-enabled images; without them the terrain keeps a plain colour.
- "Testuj połączenie" reports `cors: ok | blocked` and, when data is blocked, probes whether the map image loads.

## Provider terms (summary – read the full terms linked in each source)

- **GUGiK / Geoportal (PZGiK)** – free of charge (Prawo geodezyjne i kartograficzne, art. 40a); snapshots in the
  project allowed; show "Źródło: Geoportal.gov.pl (GUGiK)". ULDK limits: 200 req/min (06–18), 40 req/min otherwise,
  10 000/day per IP without whitelisting. No bulk harvesting.
- **Google Map Tiles API** (developers.google.com/maps/documentation/tile/policies) – the user's own API key and
  billing; display only; no pre-fetching, indexing, storing or caching outside the service except as Cache-Control
  allows; no geodata extraction, image analysis or offline use → Live only, never Import, nothing written to the
  project. Attribution: Google Maps logo (or "Google Maps" text) plus data attributions – 2D from the viewport
  endpoint, 3D aggregated and sorted from visible tiles' copyright – the logo must not hide them.
- **Google Earth** – KML/KMZ files the user exports from Google Earth are imported as files; our KMZ export contains
  only project data (parcels, building volume, neighbours), no Google content.
- **OpenStreetMap** – data © OpenStreetMap contributors, ODbL 1.0 (attribution; share-alike for derived databases).
  Tile usage policy: light interactive use, no bulk download/prefetch/offline, honour caching headers. Overpass: small
  areas, fair use.

## Adding a connector

Implement `ConnectorDef` (types.ts): `provides`, `policies`, config `fields` (`kind: 'secret'` for keys), `terms`,
`cache`, `test()`, and the capability methods (`raster`, `parcels`, `elevation`, `features`, `featureInfo`,
`tiles3d`). Register with `registerConnector()`; add a binding with `registerSourceBinding()` for the types that
consume it. Unit-test URL builders and parsers with mocked `fetch` (see `external.test.ts`).
