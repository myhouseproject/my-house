# Building: gaps (draft)

## 1. Tests that no issue referred to

516 tests had no issue reference. They were sorted by test name, with a closer read only for the candidates for new issues. User-visible behaviour not yet in the backlog became #990 to #996. Internal behaviour is in `spec.md`. The rest repeats behaviour an existing issue already describes, or belongs to another category and is left for its audit: tiling (Interior), measures and queries (Analysis), survey grids (Land).

## 2. Scenarios not yet observed

- #824, #825, #828, #829, #831 (view modes): no unit test found by item number. `docs/dev/e2e/run.mjs` has view-mode flows that were not run here.
- #570 (Polish wall types): the only criterion is a tester opinion.
- #363 (save as wall type): code evidence only, no test.

## 3. Backlog records that disagree with themselves

- #908, #861, #901: closed, fixed with tests, but acceptance boxes are unchecked and no evidence section.
- #440: closed as done, yet has an open question (railing height 1.10 m in the plan, 0.90 m in the test).

- #439 (stair checks) is open and planned, but riser, width and step-proportion warnings already exist in `kernel/building/stair.ts` with tests. Whether they show as "To fix" was not checked.
- The drawn-railing panel (`types/model/editor/Panels.tsx`) warns that a gallery, landing or balcony railing needs at least 1100 mm. Secondary sources give 0.9 m for single-family houses (`inferred`; official text not read). The owner keeps 1100 mm as the default, and chose: warn below 0.9 m, advise below 1.1 m (#999).

## 4. Questions for the owner

All answered 2026-12-22 (`confirmed`); each answer is written into its issue.

- Behaviour with tests but no issue: closed issues for user-visible behaviour only, internals in the spec.
- #397 copy walls upstairs: follow until moved or reshaped; a deleted wall below leaves the copy, unlinked.
- #417: contextual ribbon tab for every selectable element, floating buttons stay.
- #963: Rooms has no gallery card; it comes with each Building.
- #433: the roof prompt appears when the outline is closed and the user leaves wall drawing.
- #381: read a supplier PDF specification first.
- #440: keep 0.90 m on stairs and 1.10 m for drawn railings.
