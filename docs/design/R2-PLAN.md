# R2 – Interiors & documentation: work plan for the agent team

Goal (revised by the owner 2026-12-01): **fit out and document any room end to end – real products to contractor-ready
drawings.** Finishes are first-class and broad (floors, walls, ceilings: paint, plaster, wallpaper, panels and slats,
boards, laminate/LVT, stone, microcement, tiles, suspended/plasterboard ceilings, skirting, cornices, trims); tiles are
one finish among many. 71 stories + the finishes extension below. Base branch: `feature/r2`. Read first: `docs/design/system-design.md`,
`docs/design/ux.md`, the R2 rows of `docs/design/backlog.csv` for your epics, `docs/design/R1-PLAN.md` (rules still
apply) and `docs/dev/*` (R1 notes, INTERFACE_REQUESTS.md, PERF.md).

## Frozen interfaces
- `app/src/contracts/r2.ts` – **FinishLayout@1** (cladding result per surface and option: bands, clipped pieces with
  cut analysis, quantities; surface frame, mm). Producer: cladding. Consumers: sheets/room sheet (tiler sheet set,
  unfoldings), 3D model (tiles on surfaces), schedules, costs.
- Existing contracts (`SurfaceSet`, `RoomSet`, `ProductRef`, `PatternLibrary`, `PlacementSet`, `ServicePointSet`,
  `Quantities`, `Drawing2D`, `VariantSet`, `Scene3D`, …) evolve additively only; agent B is the contracts owner.
- R1 interfaces (kernel api, floor plan command catalogue, EditorProps incl. `frame`, `dispatchTo`, `openComponent`)
  stay frozen; requests via `docs/dev/INTERFACE_REQUESTS.md` ("R2 – <agent>").

## Team and folder ownership

| Agent | Owns | Stories |
|---|---|---|
| **A tiles** | `kernel/tiles/` (pure tile engine), `types/cladding/` | E19-F01-S01..S02, E19-F02-S01..S07, E19-F03-S01, E19-F03-S03, E31-F01-S04 |
| **B library-docs** | `types/library/`, `types/documents/`, `types/photos/`, `types/underlay/`, `types/schedule/`, `contracts/` (additive) | E31-F01-S01, S02, S05, S06, E12-F01-S03, S04, E12-F02-S01, E14-F01-S07, E26-F01-S03..S06 |
| **C drawings** | `types/room/`, `types/section/`, `types/sheet/`, `sdk/drawing/` (new: Drawing2D helpers, vector PDF writer, fonts) | E18-F01-S01..S04, E17-F01-S01..S03, E28-F01-S01..S06 |
| **D interiors** | `types/furnishing/`, `types/lighting/`, `types/plumbing/`, `types/bathroom/`, `types/kitchen/` | E20-F01-S01..S06, E21-F01-S01..S02, E21-F02-S01, E22-F01-S01..S04, E23-F01-S01..S02 |
| **E model-render** | `types/model/` (all), `types/render/` | E16-F02-S04, E19-F03-S02, E30-F01-S01..S02 (+ option switch ≤ 300 ms on phone, furniture GLB in the model) |
| **F platform** | `shell/`, `ds/`, `engine/`, `runtime/`, `commands/`, `store/`, `migrate/`, `sdk/` except `sdk/ui/` and `sdk/drawing/`, `kernel/` except `kernel/tiles/`, `types/floorplan/`, `sdk/ui/`, CI, `docs/dev/` | E01-F01-S05..S06, E03-F03-S04, E04-F02-S07, E04-F03-S01, E05-F01-S02..S03, E05-F02-S07, E05-F03-S01, E06-F02-S10, E08-F02-S03, E08-F03-S01, E34-F01-S02, E38-F03-S03..S04 |

## Rules (as R1, plus)
1. Code only in the repo. The owner's private bundle and the legacy source tree (tile engine `tile_layout.py`,
   furnished-room generators, decisions) live outside the repo; locations are given to agents privately. Importers
   and parity scripts take paths as arguments and write their output outside the repo.
2. Options A/B/C are a platform concept (F: E08-F03-S01 → VariantSet); cladding uses it first.

## Exit criteria (revised by the owner 2026-12-01)
1. In any room: finishes of every kind on floors, walls and ceilings (see goal) with build-ups, quantities and costs;
   furniture, lighting, sockets and plumbing points; options A/B/C for any component, visible in 3D.
2. Room sheet with wall unfoldings, sections, façade elevations and sheet sets (electrician, plumber, finishes/tiler,
   permit) as true-to-scale vector PDF.
3. An upstream change (wall 10 mm wider) flags affected drawings stale within 1 s.
4. Checks find the known issues (D-CEILING, D-ART-DR11, clearances, clashes).
5. Products from the library, documents and photos linked to the house; 'why is this value' traces every number.
Regression only: tile layouts equal the legacy Python engine (proven: 119/119).
