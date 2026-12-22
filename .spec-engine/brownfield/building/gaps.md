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

- #439 (stair checks) is open, but tests already assert the stair warnings (riser, width, 2h+s, short run).
- #455 (section box) is open, but the 3D ribbon tests already list a Section box tool.

## 4. Questions for the owner

**Q1. Behaviour with tests but no issue.** Answered 2026-12-22 (`confirmed`): closed issues for user-visible behaviour only; internals stay in the spec.

Already open in the backlog, asked next one at a time: #397, #417, #963, #433, #381, #440.
