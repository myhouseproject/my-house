# Top-level folders: code or house data

Owner decision 2026-12-01: the repository holds **only code**. This list is for the tech lead, who removes the data
folders in the R0 PR once the owner has agreed (history clean-up is a separate step the owner confirms).
The Store agent removed nothing.

Before anything is deleted, the data is kept outside the repo in **`/home/claude/research/gruszowa.myhouse.json`**
(36 MB). It was built with `npm run build-bundle -- <repo> <out>` from `project/*.yaml` + `sources/manifest.yaml`:
12 components, 11 connectors, 11 binary sources, all 53 manifest ids. The round trip is byte-identical and the bundle
maps back to the same `myhouse.document/2`. Sources that no component refers to are **not** in the bundle by default
(42 ids, among them `Projekt-wnetrza-2023-10-20.pdf`, the photos `daszek.jpg`, `mur.jpg`, `okna-garaz.jpg`, the textures
and the product OBJ models). Their ids and hashes stay in `blobs/manifest.yaml`. If they should travel too, rebuild with
`--all-sources` (about 88 MB of files, all repository-available sources).

Legend: **DATA** = house data (remove from the repo) · **CODE** = keep · **MIXED** = code with embedded house data (decide)

| Path | Kind | Contents |
|---|---|---|
| `app/` | CODE | the new app (React/TS). `app/public/project/` was a build copy of house data; it is no longer created (`copy-project.mjs` now only deletes it) and `.gitignore` already lists it |
| `project/` | DATA | `myhouse.document/2`: walls, openings, rooms, levels, specs (measurements), issues, workspace items. Migrated into the bundle |
| `sources/` | DATA | `manifest.yaml` (53 evidence ids with hashes and notes) + building-permit PDFs, window/door/gate order PDFs, interior-design PDF, site photos. ≈41 MB |
| `data/` | DATA | `geoportal_ortho.jpg` (orthophoto of the plot), `geoportal_teren.json` (terrain of the plot). Reveals the location |
| `geodesy/` | DATA | `README.md`, `LEVELS.md`, `provenance.json`: coordinate transforms and levels of the plot (location). The `*.tif` grids are already ignored |
| `config/decisions.yaml` | DATA | the owner's decision register |
| `modules/` | MIXED → mostly DATA | `01_map … 07_garden`: module declarations plus `extracts/*.yaml` taken from the PDFs (house geometry, finishes, tile designs). The declarations' shape is code-like, but the values are the house |
| `assets/` | MIXED | `models/` (288 files: product OBJ/MTL/textures from manufacturers: Omnires, Cersanit; generic, but licence unclear), `textures/` (tiles, generated mural), `vendor/` (JS libraries = code). ≈194 MB. Suggest: keep `vendor/`, move product models/textures into a private library (R2 later) |
| `archive/model-2026-09-24/` | DATA | old exported house model (STEP CAD, element list, checksums) |
| `docs/` | MIXED | `docs/design/*` = platform design (CODE-side docs; but `backlog.csv`/`aec.md`/`ux.md` mention the house by name and address, e.g. "Gruszowa 60"). `docs/reference/*` (ordered windows, doors, bathroom fittings), `DECYZJE_I_POMIARY.md`, `PLYTKI_CALACATTA.md`, `HANDOVER.md`, `AUDYT_REALIZACJA.md`, `docs/archive/*` = DATA (house measurements, orders, decisions) |
| `editor/` | CODE | old tile editor JS (`editor.js`, `tile_layout.js`) |
| `scripts/` | MIXED | Python pipeline (`build.py`, `export_document.py`, `package_site.py`, …) = code, but it reads the house data folders and publishes the full model |
| `tests/` | MIXED | Python tests of the legacy pipeline; they assert on real house geometry (R07, bedroom…) |
| root `*.py` (`generuj_model.py`, `bathroom_geometry.py`, `bedroom_geometry.py`, `small_bathroom_geometry.py`, `buduj_ogrod.py`, `fetch_geoportal_terrain.py`, `google_geodesy.py`, `eksportuj_google_earth.py`, …) | MIXED | legacy generators with **hard-coded house geometry/coordinates**. Treat as data |
| root `project.yaml` | MIXED | legacy pipeline configuration (module list, repository, evidence paths). No measurements, but it ties the pipeline to the house |
| root `podglad_szablon.html`, `viewer_capture.js` | CODE | legacy viewer template / capture script |
| `requirements*.txt`, `AGENTS.md`, `README.md`, `CZYTAJ_MNIE.md`, `.github/` | CODE | `AGENTS.md`/READMEs describe the house workflow and need rewriting for the code-only repo |
| `build/`, `dist/`, `__pycache__/` | generated (ignored) | `build/` (2.1 GB) and `dist/` (234 MB) hold generated house models. They are not tracked, but see CI below |

## Pages / CI (needs the tech lead)

- `app` build: `npm run build` now ends with `scripts/check-dist.mjs`. It fails if `dist/` contains YAML, PDFs, photos,
  `project/`, `sources/`, `blobs/` or bundles. The current app build passes, and a grep finds no house strings in the JS.
- **`.github/workflows/*.yml` still publishes the root `dist/`** from the Python pipeline (`python scripts/build.py
  --scope full` → full house model, GLB/KMZ, Google Earth export, viewer). The app goes in as `dist/app`. That is the
  public deployment with house data. Remove the Python build and publish job, or point Pages at `app/dist` only, and
  purge the existing deployment (E37-F01-S01 AC 3).
- The `local-model` CI job runs `scripts/export_document.py` and the Python tests on house data. It goes away together
  with the data folders.
- After `project/` is removed, the legacy app tests `app/src/doc/doc.test.ts` and `app/src/doc/workspace.test.ts`
  (they read `project/*.yaml`) must be deleted or moved to synthetic data (`app/src/migrate/fixture.ts` has a synthetic
  document/2). The same goes for `app/scripts/canonicalize.ts` and `app/scripts/migrate.ts`, and for `App.tsx`, which
  fetches `project/`. The new shell loads from the runtime.
