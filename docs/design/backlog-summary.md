# my-house — Product Backlog Summary

Product Owner view, 2026-12-01. Companion to `backlog.csv` (399 stories). Built from `fabric.md`, `aec.md`, `system-design.md`, `ux.md`, `docs/PRODUCT_DESIGN.md` and the current `app/src`.

**Totals:** 399 stories in 39 epics. By release: R0 74 · R1 109 · R2 71 · R3 76 · R4 52 · R5 17. By priority: Must 229 · Should 126 · Could 39 · Won't-now 5. Of these, 5 stories are fully delivered by the current app and 48 are partly delivered (marked at the start of their acceptance criteria).

The brief asked for about 20–30 epics, but it also listed each component type and editor separately. I kept the list as given (39 epics). Each component type then has its own epic that maps 1:1 to a plugin package, which is the unit of parallel work in system-design §6.

---

## 1. Epics

Story counts per release are given as R0 / R1 / R2 / R3 / R4 / R5.

| Epic | Goal (one line) | Total | R0/R1/R2/R3/R4/R5 |
|---|---|---|---|
| E01 Platform shell & navigation | Fabric-style rail, top bar, tabs, Ctrl K palette, Home, Create, Browse, deep links, PL-first vocabulary | 20 | 9/7/2/2/0/0 |
| E02 Workspaces | A workspace per property, with components list, folders, recycle bin, templates, export | 16 | 9/4/0/2/1/0 |
| E03 Component model & type registry | Thin envelope, open type registry, plugin SDK, one editor template | 14 | 9/3/1/1/0/0 |
| E04 Connectors & data contracts | Versioned contracts and consumer-owned typed connectors with live/review/pinned policy, filters, bound claims | 15 | 7/4/2/1/1/0 |
| E05 Connections canvas & lineage | One canvas: lineage (read) and wire (edit) modes, I/O panel, mapping dialog | 15 | 4/6/4/1/0/0 |
| E06 Dependency graph, recompute & impact | Exact hashes, port graph, worker engine, cell engine, impact dry-run, Problems | 19 | 10/6/1/1/1/0 |
| E07 Commands, undo/redo & drafts | Commands as the only write path, inverse-patch undo, IndexedDB drafts, rebase | 10 | 6/3/0/1/0/0 |
| E08 Storage, Git/PR, versions, variants, stages | ProjectStore, repo layout, element-level merge, history, options, branches, releases | 15 | 3/2/2/7/0/1 |
| E09 Backend | Worker + GitHub App, Access/passkeys, R2, D1, job queue, AI proxy at ≈0 PLN fixed cost | 11 | 0/0/0/6/3/2 |
| E10 Permissions & sharing | Roles enforced server-side; pinned, redacted share links with supersede and revocation | 9 | 0/0/0/7/1/1 |
| E11 Building-model kernel | Pure-TS kernel: layered walls, joins, openings, slabs, roofs, rooms, surfaces, driving dimensions, semantic model, measures | 25 | 0/22/0/0/2/1 |
| E12 Documents & photos | Evidence intake as FileSet/PdfPageSet; photos pinned to the plan | 6 | 2/0/3/0/1/0 |
| E13 Survey | Readings with provenance, phone Capture, the R07 replay, survey mode | 12 | 1/6/0/2/2/1 |
| E14 PDF underlay | pdf.js tiles, two-point calibration with residual, multi-page outputs, vector snap | 7 | 0/6/1/0/0/0 |
| E15 Floor plan editor | Display-list renderer, selection, value box, snaps, driving dimensions, room/wall/opening tools | 17 | 0/16/0/1/0/0 |
| E16 Building model 3D | Scene composer, edits routed to the owning plan, section box, roofs/slabs/stairs tools | 12 | 0/8/1/1/2/0 |
| E17 Section / elevation | Cut-line sections, façade elevations, view templates | 3 | 0/0/3/0/0/0 |
| E18 Room sheet & wall unfoldings | Everything about one room; cross/strip unfoldings from named corners in cm | 5 | 0/0/4/1/0/0 |
| E19 Cladding & tiles | TypeScript tile engine at parity with Python; start point, cuts, options, quantities, 3D, Ordered gate | 13 | 0/0/12/1/0/0 |
| E20 Furniture & fixtures | Catalogue placement, clearances, D-CEILING clash, service requests | 7 | 0/0/6/0/0/1 |
| E21 Kitchen & bathroom bundles | Composite editors and templates that own no data of their own | 4 | 0/0/3/0/1/0 |
| E22 Lighting & electrical | Points on surfaces, switching, circuits, Polish symbols | 6 | 0/0/4/2/0/0 |
| E23 Plumbing & heating | Supply/drain points and risers; UFH zones later; no engineering calcs | 4 | 0/0/2/0/1/1 |
| E24 Site / plot | PL-2000 geo-reference, plot from PZT, setbacks, Geoportal terrain, placement at 254.00 | 6 | 0/0/0/0/6/0 |
| E25 Garden | Zones, hardscape, plants, sun/season, garden quantities | 7 | 0/0/0/0/6/1 |
| E26 Schedules & quantities | Live tables over the semantic model with calculated fields and XLSX/CSV | 6 | 0/2/4/0/0/0 |
| E27 Costs & budget | Lines from live quantities, price lists, Plan→Quote→Order→Paid, "why did this change?" | 9 | 0/0/0/9/0/0 |
| E28 Drawing sheets & PDF | Sheets from views; vector PDF; tiler sheet set; pinned with stale detection; revisions | 8 | 0/0/6/2/0/0 |
| E29 Decision boards | Options as live variant references; phone card stack; choose → selections; decision log | 8 | 0/0/0/8/0/0 |
| E30 Renders & visualisation | Tile-grade realtime PBR, saved cameras, render jobs (Blender), AI render later | 6 | 0/0/2/1/2/1 |
| E31 Library | Real products with packs and dated prices; type and pattern libraries; ordered windows/doors | 9 | 0/1/5/1/1/1 |
| E32 Import & export | DXF/DWG, IFC in/out, GLB, CSV/XLSX; importers as commands | 11 | 0/0/0/1/7/3 |
| E33 AI assistant & MCP | Drafts-only assistant, tool catalogue, evidence extraction, MCP, eval suite; CLI in R0 | 15 | 1/0/0/0/14/0 |
| E34 Mobile, offline & PWA | Phone shell, capability matrix, offline-first, share target | 9 | 0/1/1/7/0/0 |
| E35 Collaboration | Anchored comments, approvals hub, notifications | 8 | 0/0/0/5/0/3 |
| E36 Design system & accessibility | zohelo tokens, component inventory, provenance glyphs, WCAG 2.2 AA, calm-UI rules | 9 | 4/5/0/0/0/0 |
| E37 Security & privacy | Private house data out of the public build and history; repo split; CSP | 7 | 4/1/0/2/0/0 |
| E38 Quality, testing & performance | Conformance kit, contract tests, perf budgets, reference phone, nightly validation | 9 | 2/4/2/1/0/0 |
| E39 Data migration | document/2 → component folders; connectors; blob manifest; Python retirement | 7 | 3/2/0/2/0/0 |

---

## 2. Release plan

The releases follow the system-design roadmap. First build the spine and three reference types (survey, floor plan, model) end-to-end. After that, every other type can be built in parallel against stable contracts and reference-house fixtures.

### R0 Platform core (system P0) — 74 stories
**Goal:** today's app runs on the new spine and the house data is private.
**Scope:** envelope, registry, plugin SDK and template, contracts and fixtures, connectors with validation, policies and cycle check, port graph, hashing, worker engine, impact dry-run, command bus, inverse-patch undo, IndexedDB drafts, ProjectStore, repo layout, migration of `document/2`, shell (rail, top bar, Create, Browse, lineage and wire canvas, connector pane), `myhouse` CLI, tokens, conformance kit, and removing private data from the public build.
**Exit criteria:**
1. Every current-app feature (documents, survey, schedule, plan move-by-dimension, save-as-PR) works on migrated component folders, and the round trip is byte-stable.
2. Changing a Survey reading shows `plan-ground`, `model-house`, `semantic` and `interior-r07` with correct staleness and impact.
3. The same stale/fresh verdicts as `workspace.test.ts` on the real data.
4. A trivial new type is built from the template in under 1 hour.
5. No project YAML, sources or prices are in the public Pages output or the public history.

### R1 Kernel + Survey + Floor plan + Model (P1, plus underlay from P2a) — 109 stories
**Goal:** correct the real house by measurement, on a phone, in minutes.
**Scope:** kernel (wall types, wall graph, joins, openings, slabs, roofs, rooms by seed, surfaces with stable URNs, claims, driving dimensions, over-constraint problems, semantic model, measure language, standard measures, parity suite), cell engine, survey plugin and phone Capture, PDF underlay calibration, floor plan editor (display list, selection, value box, snaps, driving dimensions, room, wall and opening tools, move/copy/rotate/mirror/array, annotations), slab, roof and stair tools, section box, building model 3D with routed edits, schedule plugin, I/O panel, mapping dialog, editor template, phone shell, WCAG baseline, perf budgets.
**Exit criteria:**
1. **R07 replay:** S1 = 75+100+90 cm, S2/S4 = 422 cm, DR12 750 mm from N1, P12 = 150 mm recorded on the reference phone in under 5 minutes. Geometry matches `as_built.overrides` within 0.1 mm, saved as one readable change.
2. Parity with legacy Python: areas ± 0.01 m², positions ± 0.1 mm.
3. A 300-step command fuzz passes for every plugin.
4. Wall drag holds ≥ 50 fps on the phone, and pointer-up to areas takes < 150 ms on desktop.
5. The 1:50 ground plan is calibrated with < 5 mm residual over 10 m.

### R2 Interiors & documentation (P2a–P2d) — 71 stories
**Goal:** the MVP. The couple chooses R07 tiles from real options, and the tiler receives a correct, version-stamped cut plan.
**Scope:** library (products, patterns, GLB), room sheet and unfoldings, the TypeScript tile engine and cladding editor, component options, furniture, lighting and plumbing points, bathroom and kitchen bundles, sections and elevations, sheets and vector PDF with the tiler sheet set, tile-grade realtime materials, version compare, tablet layout, E2E tests.
**Exit criteria:**
1. Options A/B/C quantities and cut lists equal the Python engine on every surface, and the Python tile engine is deleted.
2. The R07 sheet set generates in ≤ 10 s, is vector and true to scale, and **the real tiler confirms he can work from it**.
3. A 10 mm width change after publishing flags the sheets stale within 1 s.
4. D-CEILING and D-ART-DR11 are detected by checks.
5. An option switch updates 3D in ≤ 300 ms on the phone.

### R3 Costs, decisions & collaboration (P3 backend v1 + P4) — 76 stories
**Goal:** my wife decides on her phone, the contractor opens a safe link, and money is tracked.
**Scope:** Worker with GitHub App, sign-in, R2, D1, roles, share links, costs, decision boards with the phone card stack, comments, approvals, notifications, element-level merge, variants (branches) with compare and merge, releases and stage gates, the Ordered gate, PWA offline with sync, survey mode, repo-asset move to R2.
**Exit criteria:**
1. My wife completes an A/B/C comparison unaided in < 3 min, with no GitHub account.
2. No repository credential in browser storage.
3. A contractor link opens in ≤ 3 s on 4G with no prices, and revocation takes ≤ 1 min.
4. Two offline devices editing different rooms sync without conflict.
5. Promotion to Ordered is blocked while plaster thickness is assumed.
6. Fixed running cost ≈ 0 PLN.

### R4 Site, garden, AI & exchange (P2e, P5, P6) — 52 stories
**Goal:** place the house on its plot, add the AI colleague, and open exchange with architects.
**Scope:** geo-reference, Site and Garden, sun study, AI assistant (drafts only), tool catalogue, evidence extraction, MCP, evaluation suite, DXF/IFC/GLB, render jobs, Podczele workspace template.
**Exit criteria:**
1. The building is placed on Geoportal terrain at the PZT entrance level 254.00.
2. ≥ 80 % of R07 sketch readings are proposed correctly, and none touches geometry before confirmation.
3. The eval suite passes ≥ 85 %, guardrails pass 100 %, and the spend cap is enforced.
4. IFC export validates.

### R5 Later — 17 stories
These are the Could and Won't-now items: as-built dossier, presence, save coordinator, Fabric-shaped REST API, BCF, Speckle, AI render, irrigation, a general constraint solver, governance features.

---

## 3. Critical path

The critical path is computed from story dependencies, weighted by size.

1. **Contracts first** (E04-F01-S01). Every plugin, fixture and the kernel depend on it.
2. **Spine:** envelope → registry → plugin SDK → connector model → port graph → worker engine → impact dry-run (E03, E04, E06). In parallel: command bus → undo → drafts (E07), ProjectStore → repo layout → migration (E08, E39).
3. **Kernel chain (longest, 36 size-points to the R1 measures):** kernel package → wall types → wall graph → layer-aware joins → rooms by seed → surfaces with URNs → semantic model → measure language → standard measures. This chain gates the floor plan, the model plugin, schedules, room sheets and cladding.
4. **R1 acceptance chain:** survey plugin + phone shell → Capture → bound claims + mapping dialog + driving dimensions → **R07 replay**.
5. **MVP chain (R2, 44 points):** semantic model → model plugin → room sheet → unfoldings → **tiler sheet set**. It runs alongside the **tile engine (XL)** → cuts → quantities. The tile engine is the largest single item and the most likely to slip.
6. **R3 chain:** tile quantities → costs → decision board → phone card stack → choose. Separately: GitHub App Worker → sign-in/R2/D1 → roles → share links.
7. **Privacy** (priv-build → repo split → history purge) is short but has to finish early in R0. It does not depend on anything else.

**Parallelisation:** once R1 publishes `Measurements`, `Geometry.Level`, `RoomSet`, `SurfaceSet`, `SemanticModel`, `Scene3D` and `Drawing2D` with fixtures, the R2 streams can be given to separate agents: interiors (E18/E19/E31), delivery (E26/E28), fixtures and services (E20–E23), and evidence (E12/E14). The cladding plugin can start in late R0 against the fixtures.

---

## 4. Top 15 risks and open questions

| # | Risk / question | Mitigation or default |
|---|---|---|
| 1 | **Private data is exposed today.** The Pages build copies `project/` (address, plans, prices) into a public site. | R0 Must stories E37-F01-S01…S03. Treat this as the first sprint. |
| 2 | **Scope versus the real house.** Tool-building could crowd out the bathroom. When does the tiler start on R07? | If the tiler starts within about 4 weeks, produce the cut plan with the Python engine now and validate R2 against it. |
| 3 | **Over-engineering:** a Fabric-grade platform for one family. | The spine is limited to scenario-backed abstractions. Governance features are Won't-now. No marketplace. |
| 4 | **Connector mode vocabulary conflict:** UX says Live/Pinned/Manual, system says live/review/pinned. | The backlog adopts system's three policies. Manual is a separate Could (E04-F02-S08). The owner should confirm. |
| 5 | **Wall-drawing timing:** PRODUCT_DESIGN puts it in phase 5; system P1 includes only Move/Dimension. | Wall tool is Should in R2 (E15-F03-S02), and pulled earlier if Podczele design starts sooner. |
| 6 | **Kernel robustness:** joins, room detection, and non-orthogonal Podczele walls. | Integer topology, property tests, frozen fallback, parity suite. |
| 7 | **Tile engine parity (XL)** may take longer than planned. | Fixtures-first development in late R0. Keep Python until parity is green. |
| 8 | **Contract churn** blocking parallel streams. | Contracts-first PRs, semver plus adapters, a single contract owner. |
| 9 | Wrong `dependsOn` declarations could show stale data as fresh. | Dev-mode verification and a nightly full recompute (E38). |
| 10 | Is an attic level (L1) needed for reference-house in R1? | Default: ground floor only in R1. Stairs are in R2. |
| 11 | Who besides the owner and his wife needs write access in the next 6 months? | This sets the R3 backend date. Default: owner and wife only. |
| 12 | Revision scheme for issued sheets: letters (A/B/C) or date + hash? | Default: letters plus a hash stamp (E28-F02-S01). |
| 13 | Will Podczele start from an architect's DWG/IFC? | If yes, move IFC reference import (E32) from R4 to R2. |
| 14 | Should the library be a separate workspace shared by both houses? | Default: yes. Cross-workspace references are pinned (E04-F03-S01). |
| 15 | Phone precision and partner adoption. | Phone is limited to capture, review and decide. Journey B is tested with the partner at the end of R2, before R3 is built. The AI must never create measured claims (bus-enforced). |

---

## 5. Definition of Ready

A story can enter a sprint when:
1. It follows the "As a <role>…" format and has 2–4 testable acceptance criteria, with real reference-house references (R07, P12, W05) where geometry is involved.
2. Every contract it consumes or produces exists in `@myhouse/contracts` with a fixture. If one does not, the contract PR is a listed dependency.
3. All Must dependencies are Done, or are scheduled earlier in the same sprint.
4. Its component type, ownership of data ("which component owns this fact?") and default connector policy are stated.
5. UX has been checked against ux.md: the screen or panel is identified, the empty state is defined, and phone behaviour follows the capability matrix.
6. Size is S/M/L. XL stories are split, or are explicitly accepted as a spike plus build.
7. Open questions that block it have an owner decision or an agreed default recorded.

## 6. Definition of Done

A story is Done when:
1. All acceptance criteria pass and are demonstrated on the deployed app with the real (private) project data.
2. Every change goes through registered commands. Apply/revert identity and replay determinism tests pass, and the plugin fuzz is green.
3. The plugin conformance kit and contract tests pass. No type-to-type imports exist, and compute stays pure (lint).
4. Performance budgets affected by the change pass in CI benchmarks. Phone-facing stories are checked on the reference phone.
5. PL and EN strings are complete and use builder vocabulary. Provenance glyphs appear wherever values are shown. Automated axe checks pass, and drag interactions have keyboard alternatives.
6. Saving produces a readable diff that touches only the expected component files, and the PR body includes the impact summary.
7. Nothing private ends up in public artefacts. No credentials are in browser storage beyond the agreed transitional PAT rules.
8. Any legacy Python replaced by the story is archived only after its parity test is green, and AGENTS.md and docs are updated where workflows change.
9. Product Owner acceptance is complete. For real-world acceptance tests (tiler sheet, partner decision), the real person has confirmed.


> Owner-review adjustment (2026-12-01): full authoring tools (wall, opening, move/copy/rotate/mirror/array, annotations, slab, roof, stair, section box) moved to R1 Must — authoring is core, not deferred.
