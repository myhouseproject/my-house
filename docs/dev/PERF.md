# Performance and quality infrastructure (R1, F platform)

All measurements run on **synthetic data only** (fixtures and Start-from templates); no house data.

## CI benchmarks (E38-F02-S01) – job `bench` in `.github/workflows/app.yml`
| Metric | Budget | Where |
|---|---|---|
| pointer-up → areas (floor plan wall move, real engine) | < 150 ms | `app/src/engine/perf.test.ts` (`MYHOUSE_BENCH=1`) |
| full recompute of the synthetic workspaces | < 1 s | idem |
| staleness (`quickStatus`) | < 100 ms | idem |
| cell engine: single wall move recomputes | < 10 % of cells | idem (20×20 grid) |
| workspace page (cold navigation → table rows) | < 1.5 s | `docs/dev/perf/page-timing.mjs` |
| shell bundle (entry JS/CSS, gzip) | < 300 KB | `docs/dev/perf/bundle-size.mjs` |
| boot bundle (runtime, engine, built-in types; gzip) | < 310 KB | `docs/dev/perf/bundle-size.mjs` |
| one type's share of boot (`types/<name>`, gzip) | < 28 KB | `docs/dev/perf/bundle-size.mjs` / `boot-cost.mjs` (editor-contract.md "Boot budget") |
| reference phone wall drag | ≥ 50 fps | `docs/dev/perf/phone-profile.mjs` |

`docs/dev/perf/compare.mjs` fails the job on a budget breach or a regression > 10 % against the **main baseline**
(the last main run, kept in the Actions cache; increases under 2 % of the budget are runner noise). The trend
table (main → this run) is written to the job summary; results are uploaded as the `bench-results` artifact.

Local run:
```
cd app && npm run build && MYHOUSE_BENCH=1 MYHOUSE_BENCH_OUT=/tmp/b.json npx vitest run src/engine/perf.test.ts
cd .. && node docs/dev/perf/bundle-size.mjs app/dist /tmp/s.json
PUPPETEER_CORE=/path/to/node_modules/puppeteer-core CHROME=/usr/bin/google-chrome node docs/dev/perf/page-timing.mjs app/dist /tmp/p.json
node docs/dev/perf/merge.mjs /tmp/all.json /tmp/b.json /tmp/s.json /tmp/p.json && node docs/dev/perf/compare.mjs /tmp/all.json
```

## Boot chunk: what may be in it (boot-trim2)
Last measurement (`node docs/dev/perf/boot-cost.mjs app/dist`): boot **304.2 KB gz** (was 327.9), largest types
floorplan 25.2, cladding 19.1, model 18.6, schedule 13.4, site 12.2 KB gz. Rules (editor-contract.md "Boot budget"):
- A module the boot chunk imports keeps **every export any lazy chunk uses** in the boot chunk. Editor-only helpers
  (page rendering, slot finding, CSV/XLSX, pickers, label tables, editor strings) go into their own module imported
  by the editor directly – e.g. `types/sheet/render.ts`, `sdk/drawing/sheetPrims.ts`, `types/*/labels.ts`,
  `types/*/editorStrings.ts`. A barrel re-export is harmless as long as nothing in boot uses the module.
- Keyed string tables: compute imports only the keys it writes into outputs (`strings.ts`); the editor merges them
  with its own texts (`editorStrings.ts`).
- Compute that places labels uses `sdk/ui/pole.ts`, never the editor geometry/label kit (`sdk/ui/geom2d.ts`,
  `labels.ts`). `sdk/bootgraph.test.ts` guards these three rules.
- Build target (`app/vite.config.ts`) = the browser floor the code already needs at runtime (structuredClone:
  Chrome/Edge 98, Firefox 94, Safari 15.4). Raising it needs a reason in the code (a newer API), not just a smaller bundle.
- To find the next candidates: build, then look for boot declarations reachable only from lazy chunks (top-level
  bindings of the boot chunk not referenced from `boot.ts` or side-effect statements) and for large tables in
  compute modules.

## Reference-phone profile (E38-F02-S02)
`docs/dev/perf/phone-profile.mjs` emulates the reference phone (mid-range Android 2024): 390×844 CSS px, DPR 3, touch,
**4× CPU throttling** through the DevTools protocol (`Emulation.setCPUThrottlingRate`). It seeds a synthetic workspace
through Home → Start from → "Pomiar na miejscu", opens the floor plan editor, drags the first wall
(`[data-urn*="#W"]`, falling back to a canvas pan while the plan editor exposes no wall hooks) for 60 pointer moves
while counting `requestAnimationFrame` callbacks, and reports fps (Must ≥ 50), time to interactive (< 2.5 s) and the
settle time after pointer-up. Last local run (dev container, 4× throttle): 65 fps, interactive 519 ms.
Release procedure: run it before each release on the built app and paste the line into the release notes; a Must
budget failure blocks the release. A run on a physical device (Chrome remote debugging) uses the same script with
`CHROME` pointing at the remote browser (`puppeteer.connect`) – a manual step per release.

## Drag preview (E06-F02-S05)
`Runtime.beginInteraction(component)` / `endInteraction()` (also `frame.beginInteraction()` for editors): while a drag
is active, propagation is coalesced to **one evaluation per animation frame** over the cheap live neighbourhood of the
dragged component (live consumers whose outputs are all `cost: 'cheap'`, plus their upstream closure); pointer-up runs
the full evaluation. `frame.dispatchGrouped(type, payload, group)` merges a continuous edit into one undo step.

## Accessibility (E36-F02-S01)
`docs/dev/a11y/audit.mjs` (dependency-free, runs in the `bench` job) checks shell pages on desktop and phone:
contrast 4.5:1 / 3:1, accessible names, target size ≥ 24 px (with the 2.5.8 spacing exception), focus visible and not
obscured (first 20 Tab stops), reflow at 320 CSS px (= 400 % zoom). axe-core is requested in INTERFACE_REQUESTS.
Manual audit per release of one editor: keyboard-only walk through the floor plan editor (ribbon, pane resize with
arrows, IO panel actions, Ctrl F1, F focus mode, Alt 1…9 tabs) and a screen-reader pass (NVDA/VoiceOver) of the IO
panel and the impact dialog.

## Nightly validation (E38-F03-S01/S02) – `.github/workflows/nightly.yml`
Synthetic workspaces (one per template, fixture parts, Update all) → myhouse CLI `validate` + `compute`, full
recompute (errors, stale after Update all, broken connectors), dev-mode `dependsOn` verification, 300-step fuzz with
a date seed. Each finding opens or comments on ONE issue titled `[nightly] <fingerprint>`.
Dev mode in the browser: `localStorage.myhouseDevVerify = '1'` logs dependsOn mismatches after each evaluation.

## Command fuzz (R1 rule 3) – `app/src/sdk/fuzz.ts`
`runFuzz(plugin, { fixture, steps: 300, seed })` drives the real command bus: random valid commands (optional
per-command generator `defineCommand({ fuzz })`, else jittered `examples`), random undo/redo; asserts parts validate,
outputs compute and match their contracts, undo/redo restore byte-identical canonical YAML, rejected commands leave
state untouched, determinism (same envelope twice, and a full replay of the action log). `sdk/fuzz.test.ts` runs it
for every built-in type with commands. Plugin owners add their own runs with richer fixtures.
