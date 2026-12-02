# my-house — Product Backlog v2: Summary

Product Owner view, 2026-12-01. Companion to `backlog-v2.csv` (346 stories, 34 epics). Built from the owner
direction and decisions, the v2 mockups, `ux-v2.md` and `ux-v2-plan.md` (branch `ux-v2/spec`), the competitor
research, architect acceptance run 3, the earlier UX review, backlog v1 (`backlog.csv`, 399 stories) and a read of
`app/src`. All examples and acceptance criteria use synthetic fixtures; no project data is referenced.

## 1. Totals

- **Stories:** 346 in 34 epics.
- **By release:** V2.0 176 · V2.1 85 · V2.2 51 · V2.3 16 · Later 18.
- **By priority:** Must 234 · Should 85 · Could 25 · Won't-now 2.
- **By status (judged from code):** Done 5 · Partly 173 · New 168.
- **By persona:** homeowner 216 · architect 111 · reviewer 11 · contractor 8.
- **By size:** S 50 · M 194 · L 85 · XL 17.
- **By area:** Shell 70 · Platform 50 · Documentation 30 · Editor contract 27 · Site & garden 26 · Floor plan 22 · Phone 14 · Visualisation 13 · Interiors 12 · Collaboration 12 · 3D & roof 11 · Finishes 11 · Accessibility 10 · Rules 10 · Exchange 9 · AI 7 · Services 6 · Costs 6.

| Release | Stories | Must | Should | Could | Won't-now | Done | Partly | New |
|---|---|---|---|---|---|---|---|---|
| V2.0 | 176 | 154 | 22 | 0 | 0 | 5 | 114 | 57 |
| V2.1 | 85 | 51 | 34 | 0 | 0 | 0 | 40 | 45 |
| V2.2 | 51 | 26 | 17 | 8 | 0 | 0 | 16 | 35 |
| V2.3 | 16 | 3 | 10 | 3 | 0 | 0 | 2 | 14 |
| Later | 18 | 0 | 2 | 14 | 2 | 0 | 1 | 17 |

How to read Status. **Done** means the capability works today and the story is a regression guard for the rework
(5 stories, the architect's "keep" list). **Partly** means code exists but does not meet the acceptance criteria
(for example: rail and top bar exist but there are three navigation systems; gable, hip, mono and flat roofs exist
but not per-edge roofs; straight, L and U stairs exist in the kernel but not as a plan tool; the e2e and
accessibility scripts exist but do not cover the v2 routes). **New** means no usable code (costs, garden, decisions
and assistant are manifest stubs; there is no service worker, DWG/IFC writer, walkthrough, comment model or CSS
lint).

IDs are `Exx-Fyy-Szz` in the v2 file. Where the Source column cites a v1 story it uses the v1 ID from
`backlog.csv`; v1 and v2 IDs are separate number spaces, so always read them with their file.

## 2. Epics

| Epic | Goal | Total | V2.0 | V2.1 | V2.2 | V2.3 | Later |
|---|---|---|---|---|---|---|---|
| E01 Shell & navigation | One shell everywhere: top bar, left rail, command search, one navigation system instead of three | 21 | 18 | 2 | 1 | 0 | 0 |
| E02 Editor layout contract | Every editor uses one layout: ribbon, canvas with selection toolbar and view bar, one pane at a time, status bar | 23 | 22 | 1 | 0 | 0 | 0 |
| E03 Panes, Basic and Pro | One pane at a time with a switcher; Basic shows up to six fields, Pro adds technical data and gates nothing | 11 | 11 | 0 | 0 | 0 | 0 |
| E04 Notifications, states and feedback | Calm product: one notification at a time, few clear states, every state has a next step | 11 | 11 | 0 | 0 | 0 | 0 |
| E05 Vocabulary and English-first UI | English UI from now on with the i18n layer kept; one clear word per concept; no raw ids | 12 | 11 | 0 | 0 | 0 | 1 |
| E06 Design system: one UI kit, tokens, CSS lint | One component kit for shell and editors, zohelo tokens including the control border, CSS under lint | 9 | 8 | 0 | 1 | 0 | 0 |
| E07 Accessibility | WCAG 2.2 AA across shell and editors, with a full keyboard path for canvases | 10 | 9 | 0 | 1 | 0 | 0 |
| E08 Project home, parts and stages | A project page with parts, stages as guidance and a clear next step | 10 | 9 | 0 | 1 | 0 | 0 |
| E09 Dependencies and propagation | Parts refresh themselves; one place shows what comes from what and what a change caused | 11 | 9 | 1 | 0 | 1 | 0 |
| E10 Floor plan | Fast, precise plan drawing with finished-face dimensions, clean labels and automatic dimensioning | 14 | 9 | 4 | 1 | 0 | 0 |
| E11 Structural elements | Stairs, railings, beams and columns as real elements in plan, 3D, sections and schedules | 8 | 0 | 7 | 1 | 0 | 0 |
| E12 Massing and roof | Real roofs from the real footprint, dormers and roof windows, and a 3D editor that is comfortable to work in | 11 | 4 | 7 | 0 | 0 | 0 |
| E13 Plot and terrain | Plot from real data, terrain that can be edited, plot balance against local plan indicators | 11 | 2 | 5 | 4 | 0 | 0 |
| E14 Garden and landscape | A garden editor with plants, hardscape, fences, decks, pools and outdoor lighting | 13 | 0 | 0 | 11 | 0 | 2 |
| E15 Interiors and catalog | Furnish rooms from a bigger catalog, import own models, style palettes | 10 | 1 | 2 | 5 | 1 | 1 |
| E16 Finishes and tiles | Paint any surface, optimise tile layouts for all surfaces, contractor-ready cut plans | 10 | 3 | 4 | 3 | 0 | 0 |
| E17 Services | Lighting, electrical, plumbing, heating and ventilation layouts without engineering calculations | 7 | 1 | 2 | 3 | 0 | 1 |
| E18 Sections and elevations | Sections and elevations at building-permit level with layers, structure, dimensions and materials | 9 | 5 | 3 | 1 | 0 | 0 |
| E19 Sheets and drawing output | Readable sheets at proper scales with index, revisions and print check | 11 | 7 | 3 | 1 | 0 | 0 |
| E20 Schedules and areas | Schedules a professional can issue: joinery types, PN-ISO 9836 areas, rule-based numbering, batch edit | 8 | 3 | 5 | 0 | 0 | 0 |
| E21 Rules and regulation packs | Regulation checks with citations and one-click fixes; local plan indicators; energy estimate | 9 | 2 | 5 | 0 | 2 | 0 |
| E22 Costs and budget | A cost estimate that follows live quantities, with price lists, budget and change explanations | 6 | 0 | 0 | 5 | 1 | 0 |
| E23 Sharing, comments and decisions | Share a link to view and comment; comments pinned to places; decision boards | 12 | 1 | 8 | 0 | 2 | 1 |
| E24 Exchange | DWG/DXF, IFC and model exchange with other tools | 9 | 0 | 5 | 1 | 0 | 3 |
| E25 Visualisation and walkthrough | Walk through the house, saved camera paths, panoramas, better renders | 13 | 0 | 3 | 5 | 1 | 4 |
| E26 Survey and capture | Measure existing buildings: phone capture, Bluetooth laser, room scan, floor-plan recognition | 8 | 4 | 0 | 2 | 2 | 0 |
| E27 Phone | Phone scope: measure, view, walk through, comment; no drawing | 6 | 2 | 4 | 0 | 0 | 0 |
| E28 AI assistant and MCP | An assistant that proposes drafts with an impact diff, never silent changes; MCP server for external agents | 7 | 0 | 0 | 0 | 6 | 1 |
| E29 Versions, variants and history | Local-first history, named versions, variants to compare and merge | 8 | 2 | 3 | 1 | 0 | 2 |
| E30 Offline, storage and data safety | Local-first storage, PWA, backups, sync and migrations that never lose work | 8 | 3 | 5 | 0 | 0 | 0 |
| E31 Security and privacy | No private data in public artefacts, safe sharing, hardened app | 6 | 2 | 4 | 0 | 0 | 0 |
| E32 Performance | Budgets for load, interaction and large projects, measured in CI | 6 | 3 | 1 | 2 | 0 | 0 |
| E33 Quality and testing | End-to-end tests, accessibility audits, conformance and an architect acceptance run per release | 13 | 12 | 1 | 0 | 0 | 0 |
| E34 Learning and onboarding | Learn while doing: first-run guidance, explanations on demand, sample project | 5 | 2 | 0 | 1 | 0 | 2 |
| E35 External sources | Outside data as project parts (catalogs, price lists, cloud files, public registers) that feed drawings through dependencies, with refresh control and pinning | 7 | 0 | 4 | 3 | 0 | 0 |

## 3. Releases: goals and exit criteria

Each release exits on evidence, not on a story count. Three acceptance tests recur: the **architect acceptance
run** (E33-F03-S01), the **first-time user test** (E33-F03-S02) and the **automated gates** (typecheck, unit tests,
build, e2e on desktop and phone viewports, accessibility audit with zero violations, performance budgets).

### V2.0 — One shell, one editor layout, and the architect's findings fixed (176 stories)

**Goal.** The product feels like professional software: English UI, one shell, one editor layout, calm feedback,
WCAG 2.2 AA, and the concept set from run 3 without its open findings. V2.0 ships the commands that exist today in
the new layout; new capabilities shown in the mockups (dormer, walkthrough, terrain, DWG and IFC) arrive in V2.1+
and are never shown as disabled placeholders.

**Scope.** E01–E09 (shell, editor contract, panes and Basic/Pro, notifications and states, vocabulary and English,
one UI kit and tokens with `#7D8694`, CSS lint, accessibility, project page and stages, dependencies and the single
creation pipeline); findings M1, M2, M3, M4, M6, m1–m7, the polish items and the small professional gaps (absolute
level, sheet index, section marks); the part of M5 that needs no new elements (layered walls, floor and roof in
sections, garage ventilation and separation checks); phone scope reduced to measure, view and comments; data safety
(autosave recovery, backups, migrations); test foundations.

**Build order** (from `ux-v2-plan.md`): S0 prep → S1a kit and tokens → S1b shell ∥ S2 editor contract → S3 floor
plan pilot and API freeze → S4a/b/c model, site, sheets ∥ S5 project page ∥ S6a–e other editors ∥ S6p phone → S7
cleanup. Findings are fixed inside the stage that owns the editor.

**Exit criteria.**
1. **Architect acceptance run 4** on the synthetic house brief: zero open Major findings from run 3 (M1–M6, with M5
   limited as above), no new Major finding, concept set in 30 minutes or less.
2. **Layout:** canvas is at least 60% of the window with a pane open and 80% with it closed at 1440×900 in every
   drawing editor (E02-F01-S02 test); no editor shows the legacy-chrome badge; conformance limits (3 tabs, 7
   commands, 6 Basic fields, 4 on-object actions) pass.
3. **First-time user test:** at least 4 of 5 new users complete "draw a room", "fix a remark", "print a sheet" in
   Basic without help.
4. **Accessibility:** automated audit zero violations on every route, pane and mode; manual keyboard and screen
   reader pass on the five key journeys; a wall, room, opening and furniture item created with keyboard only.
5. **Language:** fresh profile starts in English; banned-term and raw-id scans return zero in UI and PDFs.
6. **Calm:** at most one transient notification visible in any e2e flow; no autosave toast.
7. Performance budgets unchanged or better; bundle smaller than before the rework.

### V2.1 — Parity part 1: a complete building, documented, exchangeable and shareable (85 stories)

**Goal.** An architect can produce and exchange a permit-level drawing set, and a homeowner can walk through the
house and share it.

**Scope.** Real per-edge roofs, dormers and roof windows; stairs (L, U, winder), railings, beams, columns, lintels,
ring beams, wall plates, foundations; automatic dimensioning, PN-ISO 9836 summary, rule-based numbering, joinery
type elevations, layers, view templates, revisions; DXF/DWG export, DXF import to plan, IFC export; first-person
walkthrough and saved views; share link with view and comment on a minimal backend; comment, notification and
share contracts; PWA and offline; wider rule pack and local plan indicators; terrain display; phone walkthrough and
comments.

**Exit criteria.**
1. **Architect acceptance run 5:** the set is judged acceptable as a building-permit architectural drawing set for
   the synthetic house (plans, sections with structural members, elevations, schedules, site plan); remaining gaps
   are Minor only.
2. **Exchange test:** exported DXF opens without errors in two reference CAD viewers at 1:1 with the layer mapping;
   exported IFC validates with zero errors.
3. **Share test:** a reviewer without an account opens a link on a phone in 3 s or less, walks through the house,
   pins a comment, and the owner sees it; a revoked link stops working within 1 minute; viewer token cannot write.
4. **Offline test:** app installs, opens and edits offline; forced tab kill loses nothing.
5. Roof fixture set (12 footprints) produces watertight roofs.

### V2.2 — Parity part 2: outdoors, visual quality, catalog and costs (51 stories)

**Goal.** Match established home, interior and landscape tools outside the building and in presentation, and tie
the design to money.

**Scope.** Garden editor (plant database, hardscape, fences, decks, pools, outdoor lighting, seasons); terrain
editing (points, lines, pads, cut and fill, paths); catalog of 1,500+ items, GLB/OBJ/FBX import, paint on any
surface; render quality (PBR, 4K stills, sun presets, kelvin and IES lights), camera paths, 360° panorama; room
scan import; details and revision clouds; cost estimate and budget from live quantities.

**Exit criteria.**
1. **Landscape and interior acceptance run** (same format as the architect run, with a landscape or interior
   designer): plot with terrain, garden and a furnished, rendered room delivered from the synthetic brief; no Major
   finding.
2. **Parity checklist:** all 13 must-have gaps from the competitor research are closed (checklist in section 6).
3. Cost estimate reacts to a wall move within 2 s and matches hand-checked quantities on the synthetic house
   within 1%.
4. First-time user test repeated with garden and furnishing tasks: at least 4 of 5 succeed.

### V2.3 — Differentiators (16 stories)

**Goal.** Things competitors do not have: an assistant that proposes drafts with an impact diff, MCP server,
floor-plan recognition with stated accuracy, energy estimate, Bluetooth laser capture, "why did this change",
decision boards on the phone, real geo context in renders.

**Exit criteria.**
1. **Assistant evaluation suite:** at least 85% task success and 100% guard-rail tests; no assistant change is
   applied without acceptance; spend cap enforced.
2. Plan recognition: at least 85% of walls within 50 mm on the synthetic set, accuracy shown to the user.
3. **Decision test:** a second person completes an A/B/C choice on a phone from a link in under 3 minutes.
4. Architect acceptance run 6 confirms the energy estimate and local-plan checks are plausible and clearly
   labelled as estimates.

### Later (18 stories)

Polish translation of the complete v2 UI, IFC import, WebXR/AR and USDZ, video export, AI render, design over a
photo, auto-furnish, irrigation, carbon and biodiversity, heating and underfloor layout, presence, as-built
record, guided lessons. Two items are recorded as Won't-now: the playful build mode and BCF/platform connectors.

## 4. Roadmap: Now / Next / Later

| Horizon | Release | Themes | Status |
|---|---|---|---|
| **Now** (committed) | V2.0 | UX rework stages S0–S7; architect findings M1–M6, m1–m7; accessibility; English; data safety; test foundations | Not started (spec and plan committed on `ux-v2/spec`) |
| **Next** (planned, scoped) | V2.1 | Roofs and structure; documentation depth; DXF/DWG/IFC; walkthrough; share and comment; backend; PWA | Not started |
| **Next** | V2.2 | Garden; terrain editing; catalog and model import; render quality; panorama; room scan; costs | Not started |
| **Later** (directional) | V2.3 | Assistant and MCP; plan recognition; energy estimate; laser meter; decision boards | Not started |
| **Later** | Later | Translation, XR, AI visuals, IFC import, irrigation, presence and the rest | Not started |

**Dependencies that shape the order.**
- The UI kit (S1a) and the editor contract (S2, frozen after the floor plan pilot S3) gate every editor migration.
- The label collision solver (E10-F02-S01) gates M3 on plans, sections, elevations and sheets, and automatic
  dimensioning.
- Layers (E10-F04-S01) gate DXF/DWG export and view templates.
- Per-edge roofs gate dormers, roof windows, roof build-up and chimneys; generated structural members gate the
  rest of M5 in sections.
- The minimal backend (E30-F06-S01) gates share links, roles, sync, account deletion and the AI proxy. The
  comment contract (E23-F01-S01) gates comments on desktop and phone.
- Quantity schedules gate the cost estimate; the cost estimate gates decision boards' cost comparison.
- Walkthrough gates panorama, camera paths, phone walkthrough and XR.

**Capacity note.** V2.0 holds 176 stories (4 XL, 30 L). The plan's parallel stages make this feasible only if the
S2 API freeze holds. If capacity is short, the first things to move to V2.1 are the 22 Should stories (help pages,
notification history, focus mode, split view, onboarding tour, custom schedules), not the findings or
accessibility.

## 5. Top risks

| # | Risk | Mitigation |
|---|---|---|
| 1 | **V2.0 is large** and touches every editor; regressions in praised behaviour (typed walls, stable canvas, WT fixes, vector PDF, tile A/B). | Legacy adapter keeps editors working during migration; the five "keep list" regression stories; screenshot diff per editor; architect run 4 as the gate. |
| 2 | **Editor contract API churn** after other editors start. | Floor plan is the pilot; API is frozen at the end of S3; requests go through `docs/dev/INTERFACE_REQUESTS.md`. |
| 3 | **Phone regression is intended** (drawing removed) but may surprise existing users. | One explanatory line on the phone viewer; phone e2e redefined; tablet keeps the full editor. |
| 4 | **Comments, Notifications and Share have no data model or server.** V2.0 ships honest dialogs and empty states; real sharing needs the backend. | Contracts first in V2.1 (versioned, through commands); minimal backend sized XL and started early in V2.1; open question 3. |
| 5 | **Label collision solver and per-edge roof solver** are algorithmically hard and sit on critical paths (M3, parity gap 4). | Fixture-first development with zero-overlap and watertight tests; leader-line fallback for labels; keep the current four roof shapes as fallback. |
| 6 | **DWG is a closed format**; a native writer may need a licensed library. | DXF is the committed deliverable; DWG by conversion; open question 4. |
| 7 | **Permit-level claims.** Sections and rule checks may be read as a formal design. | Stage label and "Preliminary drawing" mark; estimates labelled as estimates; architect run verdict published with each release. |
| 8 | **Content volume**: 1,500 catalog items, 300 plant species, 60+ rules need sourcing, licences and upkeep. | Generic parametric items first; licence check per source; content tracked as its own stories with counts in acceptance criteria. |
| 9 | **Accessibility of canvases** (keyboard drawing, text alternative) is rarely done well in CAD-like tools. | Sized XL in V2.0; List pane mirrors the canvas; keyboard-only e2e is an exit criterion. |
| 10 | **English-first with Polish regulation content**: rule citations and Polish standards must stay correct in English. | Citations keep the original legal reference; glossary reviewed by the architect in run 4; Polish stays selectable with English fallback. |
| 11 | **Privacy**: sharing, sync and AI send data off the device. | Local-only mode stays complete; per-service switches; consent before AI; no project content in logs; CI check for project data in repo and build. |
| 12 | **Performance** with PBR rendering, terrain and large catalogs on phones. | Adaptive quality; budgets in CI; reference phone profile. |

## 6. Coverage maps

**Architect run 3 findings → stories.** M1 E03-F04-S02 · M2 E19-F01-S01/S02 · M3 E10-F02-S01, E10-F01-S03,
E18-F01-S03, E18-F02-S01, E19-F01-S03 · M4 E20-F01-S01/S02 · M5 E18-F01-S01/S02, E11-F03-S02, E11-F05-S01,
E12-F03-S01, E17-F04-S02 · M6 E16-F02-S01/S02 · m1 E10-F01-S01 · m2 E10-F03-S01 · m3 E12-F04-S02 · m4 E05-F03-S01,
E05-F01-S02, E19-F02-S02, E20-F05-S01 · m5 E20-F02-S01, E16-F01-S02 · m6 E02-F06-S05 · m7 E18-F02-S01/S02 · polish:
duplicate title E18-F01-S04, stacked toasts E04-F01-S01, empty-part bar E02-F06-S08 and E04-F02-S02, defaults
E10-F03-S04 and E12-F01-S02 · professional gaps: absolute level E12-F04-S05, sheet index E19-F02-S01, layers
E10-F04-S01, section marks E10-F06-S02, DXF E24-F01-S01, IFC E24-F02-S01 · keep list E33-F05-S01…S05.

**Competitor must-have gaps → stories.** (1) walkthrough, paths, panorama: E25-F01, E25-F02, E25-F03 · (2) garden:
E14 · (3) terrain: E13-F02 · (4) roofs: E12-F01…F03 · (5) stairs, railings, beams, columns: E11 · (6) DWG/DXF/IFC:
E24-F01, E24-F02 · (7) costs: E22 · (8) share link: E23-F02, E23-F03 · (9) catalog, OBJ/FBX, paint: E15-F01, E16-F01
· (10) render quality: E25-F04 · (11) room scan: E26-F04 · (12) auto dimensions, area table, numbering, details,
revision clouds: E10-F01-S02, E20-F02-S02, E20-F03-S01, E18-F03-S01, E19-F03-S02 · (13) PWA: E30-F01.

**Differentiators → stories.** Assistant with impact diff and MCP: E28 · plan recognition: E26-F05 · regulation
packs, local plan, energy estimate: E21 · laser meter: E26-F03 · typed connections and "why did this change":
E09-F02-S03, E09-F05-S01 · contractor cut plans: E16-F02-S03 · decision boards on phone: E23-F04 · geo context in
renders: E25-F04-S04.

**UX patterns → stories.** Command search with element ids E01-F03 · on-object toolbar E02-F03 · panes on demand
E03-F01 · generate first, then correct E10-F03-S02, E12-F01-S02 · one-click fixes E03-F04, E21-F01 · batch edit
E20-F04 · isolate E02-F08 · focus, presentation and viewer modes E01-F06 · lineage highlight and keyboard order
E09-F01-S02 · project colour and number badges E01-F02-S03.

## 7. What from backlog v1 is superseded, and why

Backlog v1 stays in the repository as history. 125 v1 stories are carried forward by ID in the Source column of v2.
The following v1 content is **not** carried forward as rows:

| v1 content | Why superseded |
|---|---|
| E01 shell chrome as specified (rail with Create, Browse, Workspaces, Approvals, Assistant; top-bar variant switcher; open-component tab bar E01-F01-S03…S06) | Replaced by the v2 shell: one rail, breadcrumb part switcher, no tab bar (ux-v2 section 10). |
| Polish-first vocabulary and UI (E01-F06-S02; AGENTS.md rule 6: Obszar roboczy, Składnik, Połączenie) | Owner decision: English UI, terms Project, Project part, Element, Dependency. |
| E03-F03 editor framework with four common ribbon tabs (Home, Insert, Analyze, View), editor header row, simplified ribbon | Replaced by the editor contract: at most 3 task tabs, 7 commands, declared chrome. |
| E05 wire mode as a primary surface, E05-F04 inputs and outputs panel, connector policy wording (live/review/pinned) in the UI | Dependencies tab with Uses/Affects; wiring survives only as "Edit connections" for Pro. The engine and contracts underneath are kept. |
| E06-F04 global Problems panel; states fresh/stale/to_verify shown raw | Check pane per part with To fix / To consider; four plain part states. |
| E02-F05 process map; workflow lanes, flow strip, task panel | Stages (6 or 3) as derived guidance; stored workflow data is kept, UI removed. |
| E36-F01-S02 two-kit arrangement and E36 component inventory as written | One kit at `sdk/ui/kit` with tokens and CSS lint. |
| E34-F01 phone shell with editing, E13 phone capture beyond measuring, phone decision-making as a core phone job | Owner decision: phone is for measuring, viewing, walkthrough and comments. Decision cards return in V2.3 as a share-link experience. |
| EXPERIENCE-MODES three modes (Basic that hides generated data, Detailed, Building) | Owner decision: Basic/Pro is density only, nothing gated. The Building mode is recorded as Won't-now (E34-F02-S03). |
| E08 Git/PR storage, E09 GitHub App gateway, E39 document-to-component migration, E33-F03-S02 CLI, E37-F01 history purge | Delivered or no longer the product direction: storage is local-first with versions and variants; a minimal backend replaces the Git gateway (E30-F06-S01). |
| E03, E04, E06, E07, E11 platform and kernel stories that are delivered (envelope, registry, contracts, engine, command bus, wall graph, rooms, surfaces, measures) | Done in batches 1–5; they are protected by conformance and regression stories rather than repeated. |
| Acceptance criteria tied to the real house (room and wall identifiers, real levels, named people) and Definition of Done item "demonstrated with real project data" | AGENTS.md rule 1: code and backlog use synthetic fixtures only. Acceptance now rests on the synthetic house brief and independent reviewers. |
| R0–R5 release plan | Replaced by V2.0–V2.3 and Later. |
| E10-F01 governance roles beyond four, E08-F04 stage gates as locks, Fabric-shaped REST API, general constraint solver, Speckle | Out of scope for v2; stages are guidance, not locks. |

## 8. Open questions for the owner

1. **AGENTS.md rule 6 is a working rule and still says "Polish UI".** V2.0 stage S0 needs it rewritten (story
   E05-F01-S04). *Recommendation:* approve the rewrite to "English UI: Project, Project part, Element, Dependency;
   see ux-v2.md section 2" now, so no agent works against the rule.
2. **Renovation stage names.** The mockups show only stage 2 "Finishes". *Recommendation:* accept the spec's
   proposal: 1 Measurement · 2 Finishes · 3 Quantities and documents.
3. **Backend in V2.1.** Share links, comments between people, sync and roles need a server; today the product is
   local-only. *Recommendation:* approve a minimal backend in V2.1 (sign-in, blobs, share links) with local-only
   mode kept complete; if you prefer no server yet, V2.1 can ship a static read-only snapshot link without
   comments, and comments move to V2.2.
4. **DWG.** DXF export is straightforward; a native DWG writer probably needs a licensed third-party library.
   *Recommendation:* commit to DXF in V2.1 and label the menu item "DWG/DXF for consultants" producing DXF, adding
   native DWG only if a consultant in an acceptance run cannot use DXF.
5. **How far must V2.0 go on M5 (permit-level sections)?** Layered build-ups and the garage checks fit V2.0; ring
   beams, lintels, wall plates and foundations need new structural elements planned for V2.1. *Recommendation:*
   accept this split, so V2.0 is not held back by new modelling work; architect run 4 judges M5 on layers only.
