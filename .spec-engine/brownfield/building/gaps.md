# Building: gaps (draft)

## 1. Tests that no issue refers to

Run: `src/types/floorplan`, `src/types/model`, `src/kernel`: 692 tests, all passing. 516 of them are referred to by no issue in the repository (by test title or `#number`). This does not mean they are unspecified: closed items cite only a few tests each. Reading them is needed to tell which describe behaviour missing from the backlog. This count excludes `engine/rules.ts`.

| Test file | Tests with no issue reference |
|---|---|
| `src/kernel/__tests__/property.test.ts` | 43 |
| `src/kernel/building/building.test.ts` | 31 |
| `src/types/model/editor/chrome.test.tsx` | 26 |
| `src/types/model/r2.test.ts` | 25 |
| `src/kernel/tiles/tiles.test.ts` | 23 |
| `src/types/floorplan/editor/chrome.test.tsx` | 22 |
| `src/types/model/scene/tools.test.ts` | 20 |
| `src/types/floorplan/wall-drawing.test.ts` | 17 |
| `src/types/model/scene/scene.test.ts` | 17 |
| `src/kernel/__tests__/solve.test.ts` | 15 |
| `src/types/floorplan/editor/editor.test.ts` | 15 |
| `src/kernel/measure/measure.test.ts` | 14 |
| `src/types/floorplan/reference.test.ts` | 14 |
| `src/types/model/model.test.ts` | 14 |
| `src/kernel/__tests__/constraints.test.ts` | 12 |
| `src/types/floorplan/drawing.test.ts` | 12 |
| `src/types/floorplan/doors.test.ts` | 11 |
| `src/types/floorplan/floorplan.test.ts` | 11 |
| `src/types/floorplan/ux-plan.test.ts` | 11 |
| `src/types/floorplan/walltypes-house.test.ts` | 11 |
| `src/types/floorplan/commands.test.ts` | 10 |
| `src/kernel/semantic/semantic.test.ts` | 9 |
| `src/types/model/finishes.test.ts` | 9 |
| `src/types/model/roofwindows.test.ts` | 9 |
| `src/kernel/__tests__/misc.test.ts` | 8 |
| `src/types/floorplan/editor/drafts.test.ts` | 8 |
| `src/types/floorplan/joins.test.ts` | 6 |
| `src/types/floorplan/stairs.test.ts` | 6 |
| `src/types/model/railings.test.ts` | 6 |
| `src/types/floorplan/editor/trace.test.ts` | 6 |
| `src/types/model/scene/site.test.ts` | 6 |
| `src/kernel/measure/narrow.test.ts` | 5 |
| `src/types/model/chain.test.ts` | 5 |
| `src/types/model/scene/heights.test.ts` | 5 |
| `src/types/model/scene/labels.test.ts` | 5 |
| `src/kernel/__tests__/near-tee.test.ts` | 4 |
| `src/types/model/openings3d.test.ts` | 4 |
| `src/types/floorplan/editor/plot.test.ts` | 4 |
| `src/kernel/__tests__/length.test.ts` | 3 |
| `src/kernel/interiors/hostwall.test.ts` | 3 |
| `src/types/model/roofplan.test.ts` | 3 |
| `src/types/floorplan/editor/rescale.test.ts` | 3 |
| `src/types/floorplan/editor/snapshots.test.ts` | 3 |
| `src/kernel/__tests__/corner-gap.test.ts` | 2 |
| `src/types/floorplan/fuzz.test.ts` | 2 |
| `src/types/floorplan/problemfix.test.ts` | 2 |
| `src/types/model/scratch-plan.test.ts` | 2 |
| `src/types/floorplan/editor/floorFinish.test.ts` | 2 |
| `src/types/floorplan/editor/roomsize.test.ts` | 2 |
| `src/types/model/scene/tier.test.ts` | 2 |
| `src/kernel/__tests__/libraryNames.test.ts` | 1 |
| `src/types/floorplan/finishes.test.ts` | 1 |
| `src/types/floorplan/furniture.test.ts` | 1 |
| `src/types/model/posts.test.ts` | 1 |
| `src/types/model/roofshape.test.ts` | 1 |
| `src/types/model/roomname.test.ts` | 1 |
| `src/types/model/scene/furniture.test.ts` | 1 |
| `src/types/model/scene/viewer.test.ts` | 1 |

## 2. Scenarios not yet observed

- #824, #825, #828, #829, #831 (view modes): no unit test found by item number. `docs/dev/e2e/run.mjs` has view-mode flows that were not run here.
- #570 (Polish wall types): the only criterion is a tester opinion.
- #363 (save as wall type): code evidence only, no test.

## 3. Backlog records that disagree with themselves

- #908, #861, #901: closed, fixed with tests, but acceptance boxes are unchecked and no evidence section.
- #440: closed as done, yet has an open question (railing height 1.10 m in the plan, 0.90 m in the test).

## 4. Questions for the owner

**Q1. Behaviour that has tests but no issue: where is it recorded?** A) In the baseline spec only, as observed scenarios with no new issues. B) Also as closed issues, one per behaviour. C) Closed issues only for behaviour a user can see; the rest in the spec. D) Leave it as a test list. E) Custom.

Already open in the backlog, asked next one at a time: #397, #417, #963, #433, #381, #440.
