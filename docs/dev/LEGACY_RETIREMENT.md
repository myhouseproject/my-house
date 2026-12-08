# Legacy Python pipeline – retirement plan (E39-F01-S07)

Owner decision 2026-12-01: this repository holds **code only**. The legacy Python pipeline (generators, tile engine,
importer, Blender render workflows, the old portal) was removed from the repository in commit `9f164cd` together with
the house data. It survives only as the owner's **private legacy checkout outside the repo**, used locally for parity
and replay checks (R1-PLAN rule 1). Nothing from it is built, imported or published by the app any more.

"Retired" therefore means: the TypeScript component that replaces a legacy part passes its parity/acceptance test,
after which the legacy part is moved to `archive/` **in the private checkout** with a pointer file naming its
replacement, and is no longer used even locally. We never maintain two engines longer than that test takes to pass.

| Legacy part (private checkout) | Replaced by | Retirement gate (must be green) | Release | Status |
|---|---|---|---|---|
| `project.py` / `content.py` importer: `myhouse.document/2` → app data | `app/src/migrate/legacy.ts` (document/2 → component folders, connectors with accepted hashes, blob manifest) + `npm run cli -- migrate` | `migrate/migrate.test.ts`, `migrate/integration.test.ts` (synthetic document/2 → engine: legacy-fresh stays fresh); local replay on the private bundle byte-stable | R0 | **Retired from runtime and build** (importer is CLI-only; the app never reads document/2) |
| Geometry of plan, walls, openings, rooms (areas, positions) | `kernel/` (agent A) + `types/floorplan`, `types/model` | E11-F05-S04 parity suite: areas ± 0.01 m², positions ± 0.1 mm against the legacy outputs (local, `MYHOUSE_BUNDLE` set; not in public CI); R07 replay < 5 min on the phone layout | R1 | Pending parity run (kernel lands in R1) |
| Room schedule / area tables | `types/schedule` (Table@1.1) from `SemanticModel` | schedule fixture equals legacy table on the synthetic plan; private-bundle comparison local | R1 | Pending (with the kernel parity) |
| `tile_layout.py` tile engine + Blender tile atlas, `render-bathroom-tiles` workflow | `types/cladding` TypeScript tile engine (E19-F01-S01) running in a worker | Options A/B/C counts and cut lists equal the Python engine on every surface; 5 000 tiles < 1 s desktop | R2 | Keep Python **until parity is green**, then delete (backlog-summary §R2 exit 1) |
| Interior generators (bathroom, bedroom, small bathroom) | `types/bathroom`, `types/furnishing`, `types/kitchen` type instances (E20-F01-S06) | visual comparison against the legacy renders | R2 | Archive with a note after the comparison |
| `fetch_geoportal_terrain.py` | `types/site` terrain (E24-F01-S04) | contour preview, heights in EVRF2007 | R4 | Frozen: legacy terrain shown as **view-only context** until replaced |
| `buduj_ogrod.py` garden | `types/garden` (E25-F01-S06) | garden component reproduces the legacy layout | R4 | Frozen view-only context; archive note links to Garden |
| `eksportuj_google_earth.py` KMZ export | Site export using GeoReference with embedded GLB (E24-F01-S06) | export opens in Google Earth at the right position | R4 | Ported later; not used meanwhile |
| Old portal + `rebuild-portal` / `render-view` workflows | the app shell (`app/`), published by `.github/workflows/app.yml` | `check-dist` (no house data in dist), shell CI benchmarks and a11y checks | R0 | **Retired** (removed in `9f164cd`) |

## Procedure for each retirement
1. The replacing component's parity/acceptance test runs green (locally against the private checkout where the test
   needs house data; such tests are skipped unless `MYHOUSE_BUNDLE` is set and nothing derived is committed).
2. In the private checkout: `git mv <script> archive/<script>` and add `archive/<script>.REPLACED_BY.md` naming the
   component, the test and the release.
3. Here: update this table (status + date) and any workflow notes in `AGENTS.md`/`docs/dev`.
4. Python deletion PRs (for anything that might come back into a repo) require a green parity run (E11-F05-S04).

## Legacy UI code in the app – retired by the ux-v2 rework (S7, 2026-12-08)
The pre-v2 UI paths inside `app/` are gone; each replacement was in place and covered by its tests before deletion
(details, kept items and follow-ups: `docs/dev/INTERFACE_REQUESTS.md` › "UXV2-S7 – cleanup").

| Legacy UI part | Replaced by | Status |
|---|---|---|
| `ds/` shim (S1a) | `sdk/ui/kit` (one kit for shell and editors) | **Retired** (deleted) |
| Kit `Ribbon` (v1 editor ribbon) | v2 frame ribbon `shell/editor/v2/RibbonV2.tsx` | **Retired** |
| Legacy adapter, `frame.setRibbon` / `setStatus` | editor contract `useEditorChrome` (`sdk/chrome.ts` 1.0) | **Retired** (SDK members removed) |
| Host options bar (`OptionsBar`) | variants inside the tile layout editor (S6b) | **Retired** |
| Phone `CommandPalette` dialog, phone editing branches | phone shell (S6p), read-only part viewer | **Retired** |
| v1 hub routes `#/browse`, `#/library`, `#/approvals`, `#/sources` | Projects, Catalog, Home, Settings › Data sources | **Retired** (old hashes still redirect) |
| v1 page CSS and 241 unused string keys | v2 pages (S1b–S6e) | **Retired** |
| `shell/i18n/legacy.ts` (`[pl, en]` tuples still used by v1 workspace screens) | English-only v2 keys | Pending (follow-up 3) |
| `.mh-editor .btn` / `.icon-btn` aliases | kit `Button` / `IconButton` | Pending (follow-up 1, visual check) |

Guards against regressions: `app/src/deadcode.test.ts` (import graph, unused i18n keys) and
`app/src/sdk/ui/css-lint.test.ts` (tokens, prefixes, legacy classes).
