# R2 – Interiors & documentation: work plan for the agent team

Goal (backlog-summary §2, R2): **the MVP. The couple chooses R07 tiles from real options, and the tiler receives a
correct, version-stamped cut plan.** 71 stories. Base branch: `feature/r2`. Read first: `docs/design/system-design.md`,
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

## Exit criteria (backlog-summary §2, R2)
1. Options A/B/C quantities and cut lists equal the legacy Python engine on every surface (local parity), and the
   Python tile engine is retired (already removed from the repo; parity proven against the private legacy copy).
2. The R07 sheet set generates in ≤ 10 s, vector and true to scale (the real tiler confirming it is the owner's step).
3. A 10 mm width change after publishing flags the sheets stale within 1 s.
4. D-CEILING (cabinet vs ceiling height) and D-ART-DR11 (wall-mounted item in front of a door opening) are detected by checks.
5. An option switch updates 3D in ≤ 300 ms on the phone profile.
