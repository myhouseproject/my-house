# my-house — Product, Platform, UX and Architecture Design

> **Update 2026-12-01:** superseded in parts by `docs/design/` (Fabric-style workspaces, components and typed connectors, no forced order). Where this document describes a phase order, read it as build priority only.


| | |
|---|---|
| Status | Proposal v1 — 2026-11-30 |
| Scope | Product vision, concept model, UX, platform architecture, roadmap. No application code. |
| Grounded in | `docs/PROJECT_PLAN.md`, `docs/HANDOVER.md`, `AGENTS.md`, `project.yaml`, `config/decisions.yaml`, `sources/manifest.yaml`, `modules/*`, `app/src/model/schema.ts`, `scripts/export_document.py` |
| Relation to `PROJECT_PLAN.md` | Extends it. Where the two disagree, section 11 lists the deltas and why. |
| UI language | Polish first (all users and contractors are Polish), English second. This document is in English; a UI glossary is in section 4.8. |
| Figures | Numbers quoted with an id (`P12`, `D-CEILING`, 2680 mm, 52.6 mm …) come from the repository. Quantities, prices and counts inside wireframes and journey examples are placeholders, not project data. |

---

## 0. The thesis on one page

**A house project is a data problem wearing a geometry costume.**

The mistakes that cost money in a fit-out are rarely modelling mistakes. They are *truth* mistakes:

- the PDF says the bathroom core is 2627.4 mm wide, the wall on site gives 2680 mm;
- the tiler works from last week's drawing;
- a 2900 mm cabinet is designed under a 2850 mm ceiling (`D-CEILING`);
- the quantity that was ordered was computed from a dimension nobody ever measured;
- nobody remembers why a value is what it is.

Every mainstream design tool treats geometry as the truth and everything else as annotation. Data platforms solved exactly this class of problem years ago: raw evidence kept apart from curated truth, lineage, tests, measures defined once, environments, versioning, governed sharing.

**So we build the lakehouse of a house, and put a SketchUp-grade editor in front of it.**

This repo already has the hard cultural part: five provenance statuses, 53 registered sources (files hashed), a decision register with 10 open decisions, a rule that fabrication requires resolved measurements. What it lacks is a product that makes that discipline *effortless* instead of something maintained by hand in YAML.

### Five bets

| # | Bet | What it means in practice |
|---|---|---|
| 1 | **Truth-aware geometry** | Every dimension knows its source, its confidence and what depends on it. A measurement is a locked constraint, not a comment. |
| 2 | **Edit by intent, at the precision of a tape measure** | Typed dimensions, inference snapping and driving dimensions on desktop and phone. You type `75+100+90` exactly as the contractor wrote it on the wall. |
| 3 | **Quantities and cost are live measures** | Defined once, always current, traceable to inputs. Never a spreadsheet exported on Tuesday. |
| 4 | **Alternatives are cheap, comparison is the default** | Options A/B/C per scope, side by side, with deltas in cost, quantities and problems. |
| 5 | **Outputs for trades are first-class and version-stamped** | A tiler's cut plan is a published, pinned artefact that knows when it has gone stale. |

### Honest pushback, up front

1. **"Better than SketchUp, Homestyler and CAD" is not achievable in general and should not be the goal.** One owner plus AI agents will not out-model SketchUp at free-form geometry, out-render Homestyler, or out-BIM Revit. The achievable claim: *for finishing and furnishing a real single-family house in Poland, with real measurements and real products, nothing else answers "is this right, what does it cost, and what do I hand the contractor" as well.* Everything in this document is in service of that sentence.
2. **Drawing walls from scratch is the showiest editing feature and the least valuable one right now.** The Częstochowa house already has 27 walls, 25 openings and 15 rooms. What it needs is *correcting* geometry by typed dimension (the R07 as-built correction was an agent session of YAML edits; it should take a few minutes on a phone). Draw-from-scratch becomes essential for the Kołobrzeg house, so it is built second, on the same engine.
3. **About half of the data-platform patterns are theatre for a household.** Workspaces with admin, row-level security, notebooks, alerting, sensitivity labels, capacity metrics — these exist because enterprises have hundreds of people who do not trust each other's data. You have two people and a tiler. Section 6 gives a verdict for each: ten adopted, ten adopted late or in reduced form, ten rejected.
4. **Real-time co-editing (Yjs, currently "later" in the plan) should be dropped, not deferred.** Two spouses do not edit the same wall at the same second. Element-level merge of saved changesets covers the real need at a tenth of the complexity.
5. **A backend is needed sooner than the current plan implies, but a much smaller one.** A personal access token in a browser is tolerable for the owner and unacceptable on a second person's phone. The answer is one stateless edge Worker, not a database platform (section 8.3).

---

## 1. Product vision and principles

### 1.1 Vision

> A browser tool where a couple designs, decides and builds the interior of a real house — where every number can be trusted or is visibly not yet trustworthy, every alternative can be compared in money and material, and every contractor receives exactly the current truth.

### 1.2 Principles

| # | Principle | Consequence |
|---|---|---|
| P1 | **The document is the source of truth; everything else is derived.** | Views, 3D, quantities, sheets, checks are derivations. Nothing derived is ever edited by hand (already rule 3 in `AGENTS.md`). |
| P2 | **Every change is a command.** | UI, AI and import all go through the same command bus: undo, history, preview, review come for free. |
| P3 | **Evidence is immutable; truth is a resolution over evidence.** | We never overwrite what a source said. We add a claim and let a resolution rule pick the effective value. |
| P4 | **Uncertainty is displayed, never hidden.** | An assumed value looks different from a measured one everywhere — plan, inspector, sheet, cost report. |
| P5 | **Checks inform while designing and gate only at promotion.** | Never block an edit. Block "send to order" when its inputs are assumptions. |
| P6 | **One focus at a time.** | A focus scope (house → level → room → surface) dims everything else. No modal dialogs. One "next up" suggestion, not a dashboard. |
| P7 | **Progressive disclosure by role, not by settings.** | Owner sees the workbench; partner sees decisions; contractor sees a package. Same model, three front doors. |
| P8 | **Direct manipulation first, forms second, YAML last.** | YAML remains readable and diffable, but nobody should need to open it. The previous editor was judged too weak precisely because it was a form over YAML. |
| P9 | **Phone is a first-class surface with a different job.** | Phone: survey, decide, pick, nudge, review, share. Desktop/tablet: draw, lay out, document. Both can do everything; each is optimised for its job. |
| P10 | **Zero fixed running cost, no lock-in.** | Static hosting, git as database, free-tier edge functions, pay-per-use AI with a cap. The whole project must be cloneable and buildable offline. |
| P11 | **Small team rules.** | Prefer one mechanism used four ways over four mechanisms. If a feature needs an operator, we do not build it. |

### 1.3 What we will NOT do

| Non-goal | Why |
|---|---|
| Free-form solid modelling (push/pull on arbitrary meshes, organic shapes) | It is SketchUp's core and a multi-year kernel project. A house interior is walls, openings, slabs, surfaces and placed objects; we model those semantically. Imported GLB/OBJ covers the odd shape. |
| Structural, energy, HVAC or electrical engineering calculations | Liability and expertise. We record points (water, drain, socket) as locations only. |
| Permit-grade construction documentation / full BIM (IFC authoring) | That is Archicad/Revit and the architect's job. We *export* IFC/DXF later; we do not author to that standard. |
| Photoreal rendering as a differentiator | Good enough to choose tiles, yes. Competing with dedicated renderers, no. Blender in CI already covers hero shots. |
| A bundled catalogue of manufacturers' products | Licensing (section 8.9). We capture products one at a time, user-initiated, with a source link. |
| Marketplace, third-party plugins, social feed, templates gallery | No audience, pure maintenance cost. |
| Real-time multiplayer cursors | See pushback 4. |
| A formula language for user-defined measures | A registry of well-defined measures beats a mini-DAX nobody will learn. Revisit only if a real need appears three times. |
| Enterprise governance (RBAC matrix, sensitivity labels, audit dashboards) | Two users. Git history is the audit log. |
| Native mobile apps | PWA is sufficient; one codebase. |

### 1.4 Positioning

| Tool | What it is best at | Where it fails this household | What we take from it |
|---|---|---|---|
| **SketchUp** | Fast free-form modelling; the inference engine and the typed measurements box are the best drawing interaction ever shipped | Geometry has no meaning (a wall is faces), no provenance, quantities and documents need extra products or extensions, weak on phone, no notion of "measured vs designed" | Inference snapping, axis locks, type-a-number-any-time, double-click to enter a group, components |
| **Homestyler / Planner 5D** | Furnish and render quickly from a huge generic catalogue | Precision and as-built reality are afterthoughts; generic or foreign products; no cut plans, no trustworthy quantities; your data lives in their cloud | Drag-from-catalogue ease, instant 2D/3D toggle, phone friendliness |
| **Revit / Archicad** | True BIM: types and instances, phases, design options, schedules, sheets | Cost, desktop-only weight, months of learning; built for firms; a homeowner and a tiler cannot use them | Type/instance, phases (existing vs new), design options, schedules as live views of the model, sheets |
| **CAD Decor (CAD Projekt K&A)** | Widely used for tile and bathroom design in Polish showrooms, with manufacturer databases | Windows desktop, paid, showroom-designer workflow, closed data, no homeowner collaboration or provenance | Proof that tile layout plus real Polish products is the real job-to-be-done; its feature list is our parity checklist for the tile wedge |
| **Figma** | Multiplayer design, components with overrides, comments pinned to canvas, branching, a calm shell | Not a building tool | Shell layout, component/instance override semantics, comment pins, "share a link, no install" |
| **Databricks / Fabric / Power BI / dbt** | Trust in data at scale: lineage, tests, semantic models, stages, catalogues | Not a design tool | The trust machinery (section 6) |

**Position:** the semantic precision of BIM, the interaction feel of SketchUp, the shell and collaboration of Figma, the trust machinery of a lakehouse — restricted to the scope of finishing a house. The wedge is **tiles and bathrooms with real Polish products**, because that is where money, irreversibility and contractor communication meet.

### 1.5 How we will know it works

For a personal tool, vanity metrics are useless. Four that matter:

| Metric | Target |
|---|---|
| Time from a site measurement to an updated, saved model (on phone) | under 5 minutes |
| Time from "option chosen" to a tiler-ready sheet with quantities | under 1 minute |
| Share of ordered quantities whose lineage contains zero `assumed` inputs | 100% |
| Re-orders or re-work caused by a wrong number from the tool | 0 |

---

## 2. Personas, jobs and journeys

### 2.1 Personas

| Persona | Context | Wants | Must never experience |
|---|---|---|---|
| **Owner (Radek)** — builder of the model | Desktop evenings, phone on site. Data-platform professional; thinks in sources, lineage, measures. Direct; dislikes padding. Loses the thread when the UI offers too many parallel things. Coordinates contractors, does no hands-on work. | Precision, traceability, speed, keyboard, one clear focus, honest warnings | Modal mazes, silent data loss, "computer says no" without a reason, a wall of red badges |
| **Partner (wife)** — co-decider | Phone, short sessions, often one-handed. Non-technical. Cares about how it looks and what it costs. | See real options with real products, compare, say yes/no/"more like this", leave a remark | Jargon (branch, commit, provenance), having to navigate a model tree, anything that looks like CAD |
| **Contractor (tiler, builder, joiner)** | Phone on site, dusty hands, WhatsApp, paper. Thinks in cm, from finished faces, from a named corner. | One unambiguous drawing: where to start, what to cut, how many boxes | Logging in, outdated drawings, dimensions from a datum he cannot find on the wall |
| **AI agent** (Claude sessions, in-app copilot) | Works through commands and files | Stable schema, deterministic validation, explicit provenance rules | Being able to mark a guess as measured |
| *Later:* buyer/tenant, architect | Read-only | An as-built dossier of the house | — |

### 2.2 Top jobs-to-be-done

| # | When… | I want to… | So that… | Primary persona |
|---|---|---|---|---|
| J1 | reality differs from the drawing | correct the model from a measurement in minutes | everything downstream is right again | Owner |
| J2 | we must choose a finish | see 2–3 real options with price and consequences | we decide once, together, without regret | Partner + Owner |
| J3 | a trade starts work | hand over a drawing and quantities that are certainly current | nothing is built or ordered from stale numbers | Owner → Contractor |
| J4 | I change anything | see what else it affects before I commit | I do not break a room I am not looking at | Owner |
| J5 | I am about to order | know which numbers are still assumptions | I do not pay for a guess | Owner |
| J6 | I come back after two weeks | see where I was and the single next thing to do | I do not spend the session re-orienting | Owner |
| J7 | I am on site with a tape | be told exactly what to measure and record it with a photo | open decisions close | Owner / Contractor |
| J8 | I start the next house | reuse types, products, checks and habits | the second project starts at 60%, not 0% | Owner |

### 2.3 Journey A — from a contractor's sketch photo to an updated model

Real precedent: `IMG-20261119-WA0000.jpg`, the R07 survey. Today this took an agent session editing overrides in YAML.

```mermaid
flowchart LR
  A[Photo arrives on WhatsApp] --> B[Share to app / drop into Evidence]
  B --> C[Evidence item: hashed, dated, untrusted]
  C --> D[Pin readings on the photo<br/>manual now, AI-proposed later]
  D --> E[Link each reading to a model dimension<br/>tap dimension on plan]
  E --> F[Claims created: status measured, source = photo region]
  F --> G[Model re-solves: driving dimensions move walls]
  G --> H[Impact summary: rooms, surfaces, quantities, cost, new problems]
  H --> I{Accept?}
  I -- yes --> J[Save changeset 'R07 as-built from survey 2026-11']
  I -- adjust --> E
  J --> K[Stale flags raised on affected sheets and shares]
```

| Step | Screen | Detail |
|---|---|---|
| 1 | Phone share sheet → app (PWA share target) | Photo lands in **Evidence** as *unprocessed*. Hash computed locally. |
| 2 | Evidence viewer | Tap a handwritten number → a reading pin `265 cm`. Typed as written: `75+100+90`. Unit defaults to the contractor's (cm). |
| 3 | Split: photo left, plan right | Tap the plan dimension it refers to. The app asks one question: *between which faces?* (finished / core). Default: finished, because that is what a tape touches. |
| 4 | Plan | The dimension becomes green-locked (measured). The solver moves what is free: P12 shifts 52.6 mm. Ghost of the old position stays visible until accepted. |
| 5 | Bottom panel → **Impact** | "3 rooms changed (R07 +, R05 −, R06 −) · 2 openings moved · 6 surfaces · tile quantities +0.2 m² · 2 new problems: R05 east wall offset is assumed; P12/DR06 junction unmeasured". |
| 6 | Save | One sentence message proposed; the two new problems become **survey tasks** (J7). |

**Acceptance for this journey:** reproduce the actual R07 correction (S1 = 2650 finished, S2/S4 = 4220, DR12 750 mm from N1, P12 thickness 150) from the photo, on a phone, in under five minutes, producing the same geometry as the current `as_built.overrides`.

### 2.4 Journey B — choosing bathroom tiles with the partner on a phone

| Step | Who | What happens |
|---|---|---|
| 1 | Owner (desktop) | In focus scope R07 creates options A/B/C for the work package *R07 tiling*: product, pattern, orientation, start point per surface. Each option shows cost, boxes, cut count, narrow-cut warnings. |
| 2 | Owner | Taps **Ask for decision**. A decision card is created with the three options and a question: "Which floor and wall layout for the main bathroom?" |
| 3 | Partner (phone) | Opens the link. Sees one card, full-bleed 3D from a saved viewpoint. Swipes A → B → C; the camera does not move, only the finish changes. Below: price difference in PLN, one line of plain-language trade-offs ("B: herringbone, +15% waste, 14 more cuts, 2 slivers under 10 cm at the door"). |
| 4 | Partner | Can walk the room (drag to look), tap a surface to see the product photo and name, leave a pin ("too busy next to the window"), and vote: *this one* / *not this* / *show me something else*. |
| 5 | Owner | Gets the vote and pins. Adjusts B′ (start point centred on the door). Re-asks. |
| 6 | Both | Approve. Package stage moves Idea → Approved. Losing options are archived, not deleted. Decision record stores who, when, what was compared, and the cost at that time. |

Design rules for this journey: no model tree, no inspector, no jargon; one card per screen; the camera is locked across options so the eye compares finish, not viewpoint; cost is shown as a *difference* from the current pick.

### 2.5 Journey C — sending the tiler a cut plan

| Step | What happens |
|---|---|
| 1 | Package *R07 tiling* is Approved. Owner presses **Publish for contractor**. |
| 2 | Gate check runs (section 6, pattern 7): any `assumed` input in the lineage of the quantities? If yes, the app lists them ("plaster thickness 15 mm is assumed on S3") and offers *measure first* or *publish anyway, marked provisional*. |
| 3 | A sheet set is generated: one page per surface (FLOOR, S1–S4, niches), in cm, dimensioned **from finished faces and from a named corner** (N1…N4, the convention already agreed for R07), start tile highlighted, cut pieces labelled (C1, C2 …) with a cut list, grout width, product name and SKU, boxes to order including waste, batch/tone reminder. |
| 4 | Output: a PDF for WhatsApp and paper, plus a read-only link. Every page carries a version stamp and a QR code. |
| 5 | The tiler scans the QR on site: the link shows either *current* or *superseded on 12 Dec — open the new version*. |
| 6 | When the model later changes in a way that touches those surfaces, the share is flagged **stale** in the owner's Problems panel with one action: *republish and notify*. |

### 2.6 Journey D — comparing the cost of option A and option B

| Step | What happens |
|---|---|
| 1 | Open **Compare** for a package (or for the whole house between two versions). |
| 2 | Left/right synced views; the middle column is a measure diff: area, tile count, boxes, waste, cut count, material cost, labour estimate (if rate set), total. Rows expand to room → surface → product. |
| 3 | Each number has a provenance dot. Hovering a price shows retailer, date captured, link. A price older than 30 days shows a stale mark. |
| 4 | "What drives the difference" lists the three largest contributors (for example: herringbone waste 15% vs 10%; 120×60 price per m²; 14 extra cuts). |
| 5 | Export as a one-page PDF or attach to the decision card. |

### 2.7 Journey E — survey mode on site (J7)

Open decisions such as `D-JOINERY`, `D-CEILING`, `D-DOOR-SWINGS` are requests for evidence. Survey mode turns them into a checklist ordered by walking route through the house: "R05 — width at window; width at bed. R06 — width; junction at DR06." Each item shows the plan with the dimension highlighted and the faces to measure between. Enter value, optional photo, done. Works offline; syncs later. Closing the last measurement of a decision prompts to resolve it.

---

## 3. Core concept model

### 3.1 The nouns

```mermaid
erDiagram
  WORKSPACE ||--o{ PROJECT : contains
  WORKSPACE ||--o{ LIBRARY : shares
  PROJECT ||--|| MODEL : has
  PROJECT ||--o{ SOURCE : keeps
  PROJECT ||--o{ DECISION : tracks
  PROJECT ||--o{ PACKAGE : organises
  PROJECT ||--o{ VERSION : records
  MODEL ||--o{ ELEMENT : contains
  ELEMENT ||--o{ PARAMETER : has
  PARAMETER ||--o{ CLAIM : "resolved from"
  CLAIM }o--|| SOURCE : cites
  ELEMENT }o--o| TYPE : "instance of"
  TYPE }o--o| PRODUCT : "backed by"
  LIBRARY ||--o{ TYPE : defines
  LIBRARY ||--o{ PRODUCT : lists
  ELEMENT ||--o{ SURFACE : exposes
  SURFACE ||--o| FINISH : "covered by"
  FINISH }o--|| PRODUCT : uses
  PACKAGE ||--o{ OPTION : "alternatives"
  OPTION ||--o{ FINISH : "sets"
  PACKAGE }o--o{ ELEMENT : scopes
  DECISION }o--o{ ELEMENT : affects
  DECISION }o--o| PACKAGE : gates
  CHECK }o--o{ ELEMENT : evaluates
  MEASURE }o--o{ ELEMENT : aggregates
  SHEET }o--o{ VIEW : composes
  REPORT }o--o{ MEASURE : shows
  SHARE }o--|| VERSION : pins
  SHARE }o--o{ SHEET : publishes
```

### 3.2 Definitions and data-platform analogues

| Concept | Definition in the house world | Data-platform analogue | Notes / opinion |
|---|---|---|---|
| **Workspace** | The household: people, shared libraries, settings | Fabric workspace / Databricks workspace | One workspace now. No admin UI. It exists so the second house does not require a rewrite. |
| **Project** | One real property: Częstochowa house; later Kołobrzeg | Lakehouse / dbt project | One git repository per project (private). The app is a separate, public repository (section 8.2). |
| **Model (document)** | The set of elements describing the building and its contents, `myhouse.document/N` | Gold tables + semantic model | The single source of truth. Stored as a folder of canonical YAML. |
| **Level, Room (space)** | Storey; a bounded space derived from walls | Dimension tables (conformed dimensions) | Rooms are **derived** from the wall graph, with a stable id and name attached by containment. Stored room polygons become evidence, not truth. |
| **Element** | Anything with identity: wall, opening, slab/ceiling, niche, fixture, furniture item, MEP point | A row in a gold entity table | Human ids stay (`P12`, `DR12`, `W05`, `R07`): they are the shared language with contractors. |
| **Parameter** | A named value of an element (thickness, sill height, offset from corner) | A column value | Carries status and a claim stack. |
| **Claim** | "Source X says parameter P is V" — with date, author, method, optional uncertainty and datum | A record in bronze/silver with source lineage; an MDM source record | Never deleted. |
| **Effective value** | The claim chosen by the resolution rule (measured > ordered > project > assumed) or an explicit override | MDM golden record / survivorship rule | This is the formalisation of today's `as_built.overrides` + `project_values`. |
| **Source / Evidence** | A hashed file, a service, or a person's statement, with availability and trust status | Bronze layer; external table; data source in Purview | Exists today as `sources/manifest.yaml`. Gains regions (a rectangle on a photo, a page of a PDF). |
| **Measurement** | A claim with status `measured`, captured in a survey session, tied to two faces or points | Silver: validated, typed, deduplicated record | A measurement is also a **locked driving dimension** in the editor. |
| **Type (component / family)** | A reusable definition with parameters: wall type (layer build-up), door type, vanity 120, shower set | Table schema / dbt model / a Power BI template | Versioned. Instances reference a type and may override allowed parameters (Figma semantics). |
| **Assembly** | A type composed of other types with internal rules: wall build-up (core + plaster + adhesive + tile), kitchen run, shower enclosure | A dbt package / composite model | Wall build-up is the important one: it is what makes "finished face vs core" explicit. |
| **Surface** | A face of an element that can receive a finish: a wall side within a room, a floor, a ceiling, a niche reveal | A derived table (materialised view) | Derived, with stable ids (`R07.S2`, `R07.FLOOR`, `R07.W05.reveal-left`). |
| **Finish** | What covers a surface: paint, tile layout (product, pattern, orientation, start point, grout), flooring | A transformation with parameters | The tile layout engine (`tile_layout`) is the first finish implementation. |
| **Product** | A purchasable item with manufacturer, collection, SKU, nominal and actual size, pack data, price observations, assets | A catalog entry: `manufacturer.collection.product@version` (Unity Catalog three-level namespace) | Lives in a library; a project *pins* the product version it uses. |
| **Library (catalog)** | Types and products reusable across projects | Unity Catalog / shared semantic model | Workspace-level. Second house inherits it. |
| **Decision** | A question that needs a human answer or a measurement, with affected elements and required evidence | Data-quality incident / issue with owner; ADR | Exists today as `config/decisions.yaml`. Gains options, votes and a resolution record. |
| **Package (work package)** | A scope of work for one trade: *R07 tiling*, *kitchen joinery*, *interior doors* | A deployable unit / a data product | **The unit of options, stages, approval and sharing.** This is the most important new noun. |
| **Option** | One of several alternatives inside a package, all living in the same document | What-if parameter / scenario; Revit "design option" | For *comparing designs*. Exists today as `variants` + `active_variant` in the tile YAML. |
| **Proposal (branch)** | A set of changes awaiting review before becoming the shared truth | Feature branch + pull request | For *reviewing changes*. Not for comparing designs. |
| **Version** | A named, immutable snapshot of the whole project | Delta table version / git tag / release | Shares pin a version. |
| **Stage** | Lifecycle position of a package: Idea → Approved → Ordered → Built → Verified | Deployment pipeline stages (Dev → Test → Prod) | Per package, not per document: a house is never "deployed" all at once. |
| **Check** | A rule evaluated against the model, with severity and scope | dbt test / DLT expectation / Great Expectations | Results appear in the Problems panel; gates read them. |
| **Measure** | A named, defined aggregation over the model: net floor area, tile boxes incl. waste, cost by room | Power BI measure in a semantic model | Defined once in a registry; used by inspector, reports, compare, sheets. |
| **View** | A saved way of looking: camera, visibility, focus scope, option, colour mode | Power BI bookmark / saved filter | Cheap, powerful, used by decision cards and sheets. |
| **Sheet** | A paper-sized, scaled composition of views, dimensions, tables | Paginated report | The contractor's deliverable. |
| **Report** | An interactive page of measures: quantities, budget, problems, measurement coverage | Power BI report | Few, curated; not a report builder. |
| **Share** | A published, scoped, read-only snapshot (link and/or PDF) pinned to a version | Published app / "publish to web" / data contract with a consumer | Knows when it is stale. |
| **Job** | A long-running or scheduled computation: HQ render, sheet set export, price re-check | Pipeline / job run | Runs in GitHub Actions; surfaced as a run list. |
| **Command / Changeset** | An atomic, invertible edit / a saved group of them with a message | Transaction in the Delta log / commit | The audit trail. |

### 3.3 The value model: claims and effective values

This is the one piece of the data model worth spelling out, because it is what lets editing and provenance coexist.

Every parameter that matters stores an **effective value** plus the **claims** behind it. Illustration with the real R07 chain (data shape, not final syntax):

```yaml
# R07, clear width between finished faces of S4 and S2
dimension: R07.width.finished
value: 2650            # effective
status: measured
datum: finished-face   # what the tape touched
claims:
  - value: 2650
    status: measured
    source: bathroom-r07-survey-2026-11   # photo region: "75 + 100 + 90"
    expression: "75+100+90 cm"
    confirmed_by: owner
    on: 2026-11-29
drives:                # this dimension is driving; these are solved from it
  - P12.position
depends_on:
  - R07.S2.buildup.plaster_mm   # 15, status assumed  -> see D-FINISHES
  - R07.S4.buildup.plaster_mm   # 15, status assumed
derived:
  R07.width.core:
    value: 2680                 # = 2650 + 15 + 15
    status: derived             # weakest input: assumed (plaster)
    other_claims:
      - {value: 2627.4, status: project, source: architecture-primary}
```

Rules:

1. **Resolution order:** `measured` > `ordered` > `project` > `assumed`. `derived` is computed, never chosen. An explicit override is allowed but recorded as a decision.
2. **A derived value inherits the weakest status among its inputs for gating purposes.** The core width above is derived from a measurement *and* an assumption, so anything ordered on the basis of the core width is flagged. This single rule implements `fabrication_requires_resolved_measurements` generically.
3. **Datum is part of the claim.** "265 cm" means nothing until we know it is between finished plaster faces. The existing 15 mm discrepancy between S4 (reaching core at y = 4250) and S2 (ending at the face, 4235) is precisely a datum bug; the model must make it impossible to express.
4. **Claims are append-only.** Correcting a measurement adds a newer claim; the old one stays visible in history.

### 3.4 Three mechanisms that must not be confused

| Need | Mechanism | Lives where | Analogue |
|---|---|---|---|
| "Which of these designs do we want?" | **Options** inside a package | Same document, side by side | What-if scenarios / Revit design options |
| "Please look at my changes before they become the truth" | **Proposal** | Branch + pull request | Feature branch + PR |
| "How far along is this piece of work?" | **Stage** of a package | A field with gated transitions | Deployment pipeline |
| "What did it look like on 1 December?" | **Version** | Tag / commit | Delta time travel |

Most tools conflate the first two and make comparison painful (you cannot see two branches at once without two checkouts). Keeping options *in* the document means the compare view, the measures and the checks can evaluate all options simultaneously.

### 3.5 Medallion flow, in house terms

```mermaid
flowchart LR
  subgraph Evidence["Evidence (bronze) — immutable, hashed"]
    E1[Building PDF]
    E2[Interior design PDF]
    E3[Order confirmations]
    E4[Site photos and sketches]
    E5[Owner statements]
    E6[Product pages]
  end
  subgraph Facts["Facts (silver) — typed claims with source, date, datum"]
    F1[Project dimensions]
    F2[Measurements]
    F3[Ordered product sizes]
    F4[Assumptions]
    F5[Price observations]
  end
  subgraph Model["Model (gold) — resolved, constrained, designed"]
    M1[Walls, openings, rooms]
    M2[Surfaces and finishes]
    M3[Fixtures and furniture]
  end
  subgraph Serve["Serve — derived, never edited"]
    S1[Measures and reports]
    S2[Checks]
    S3[Sheets]
    S4[Shares]
    S5[3D and renders]
  end
  Evidence --> Facts --> Model --> Serve
  Model -. "survey tasks" .-> Evidence
```

The user never sees the words bronze, silver or gold. They see **Evidence → Measurements → Model → Outputs**.

---

## 4. Information architecture and UI shell

### 4.1 Shell anatomy (desktop)

The shell follows the workbench pattern that Fabric, Databricks and VS Code converged on, with two deliberate restrictions: **at most six activities**, and **exactly one side panel open at a time**.

```
┌──┬──────────────────────────────────────────────────────────────────────────────────────┐
│  │ Gruszowa › Parter › R07 Łazienka › S2     ⌘K Search or run…      ● Draft · 3 changes │
│A ├───────────────┬──────────────────────────────────────────────────┬───────────────────┤
│C │ SIDE PANEL    │ [ Plan ] [ 3D ] [ S2 elevation ] [ Tiling A|B ] +│ INSPECTOR         │
│T │ (one of six)  │┌────────────────────────────────────────────────┐│ Wall P12          │
│I │               ││ tools:  ▸  ╱  ▭  ⌂  ↔  ◧  ✎                    ││ ───────────────   │
│V │ ▾ Parter      ││                                                ││ Thickness  150 ●  │
│I │   ▾ R07       ││                                                ││ Type  Partition   │
│T │     S1 S2 …   ││               C A N V A S                      ││ Length    4250 ◐  │
│Y │     Fixtures  ││                                                ││ ───────────────   │
│  │   ▸ R05       ││      (2D plan, 3D, elevation, compare)         ││ Finishes (2)      │
│B │   ▸ R06       ││                                                ││ Evidence (1)      │
│A │               ││                                                ││ Used in (3)       │
│R │               │└────────────────────────────────────────────────┘│                   │
│  ├───────────────┴──────────────────────────────────────────────────┴───────────────────┤
│  │ Problems 4 │ Lineage │ Impact │ Quantities │ History                      ▁ collapse │
│  │ ! R05 east wall offset is assumed (blocks: R05 flooring → Ordered)         Measure → │
│  │ ! Tile strips of 20–25 mm in option B                                         Show → │
├──┴──────────────────────────────────────────────────────────────────────────────────────┤
│ Length: 2650 ▏ snap: endpoint N2 · ∥ S4 │ mm │ Trust ○ │ Idea ▸ Approved │ ! 4 · x 0    │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

| Region | Purpose | Rules |
|---|---|---|
| **Activity bar** (left, icons) | Switch what the side panel shows | Six entries maximum. No nesting. |
| **Side panel** | Navigation and lists for the current activity | One at a time. Collapsible with one key. Width remembered. |
| **Breadcrumb** | Where am I; focus scope | Clicking a crumb widens focus. This *is* the focus control. |
| **Canvas tabs** | Views of the model: plan, 3D, elevation, compare, sheet, report | Tabs are views, never documents. Max five open; older ones collapse into a "recent" menu. Split two tabs side by side. |
| **Tool strip** | The tools valid for the current view | Never more than nine. Contextual to the view type. |
| **Inspector** (right) | Properties of the selection | Sections collapse; provenance dot beside every value; nothing here opens a modal. |
| **Bottom panel** | Problems, Lineage, Impact, Quantities, History | Collapsed by default; a status-bar counter opens it. |
| **Status bar** | Live dimension box, active snap, units, trust view toggle, package stage, problem counts, save state | The dimension box is always live (section 5.3). |
| **Command palette** `⌘K` | Run any command, jump to any element, search everything | The escape hatch that keeps the visible UI small. |

### 4.2 The six activities

| # | Activity (PL label) | Side panel shows | Analogue |
|---|---|---|---|
| 1 | **Design** (Projekt) | Outline: levels → rooms → surfaces / elements; visibility by category; saved views | Explorer |
| 2 | **Evidence** (Dowody) | Sources, unprocessed inbox, measurements by room, coverage ("R05: 2 of 6 measured") | Bronze/silver browser, data source list |
| 3 | **Library** (Katalog) | Products and types; search, filters; "used in this project" | Unity Catalog explorer |
| 4 | **Decide** (Decyzje) | Open decisions, packages with stage and options, pending approvals | Deployment pipelines + issues |
| 5 | **Outputs** (Wydruki) | Sheets, reports, shares (with stale flags), jobs/runs | Reports, apps, job runs |
| 6 | **History** (Historia) | Unsaved changes, saved changesets, proposals, versions | Source control view |

The **Copilot** is not an activity. It is a toggle that replaces the inspector column (right side), because it acts on the current selection and scope, and because a seventh icon is one too many.

Deliberately *not* activities: Checks (they live in the bottom panel and the status bar — problems should find you, not be a place you go), Measures (shown in context: inspector, Quantities tab, reports), Settings (in the palette).

### 4.3 Bottom panel tabs

| Tab | Content | Analogue |
|---|---|---|
| **Problems** | Check results for the current focus scope, grouped by severity; each row has exactly one primary action (Show / Measure / Fix / Decide) | dbt test results / VS Code Problems |
| **Lineage** | For the selected value or element: upstream ("why is this 2680?") and downstream ("what uses it?") as a compact left-to-right graph | Purview / Unity Catalog lineage |
| **Impact** | For unsaved changes: affected rooms, surfaces, measures (with deltas), sheets, shares, new or resolved problems | Impact analysis before publishing a semantic model |
| **Quantities** | Measures for the focus scope and active option; switchable to a compare table | Measures table |
| **History** | Command list of the current session, grouped into gestures; click to scrub | Transaction log |

### 4.4 Focus scope: the main cognitive-load device

Double-click a room (or press `Enter` on it) to **enter** it. Everything outside dims to 25% and stops being selectable or snappable (except as explicit reference). The breadcrumb grows by one. `Esc` goes up one level. This is SketchUp's "edit group" generalised to the house hierarchy:

`Project › Level › Room › Surface or Element`

Everything else respects the scope: Problems shows only problems in scope, Quantities sums only the scope, the outline expands only the scope, the palette ranks in-scope results first, the copilot may only change things in scope. One mechanism, used six ways.

### 4.5 Role front doors

Same model, three entry screens. Role is chosen by how you arrive (owner login, partner login, share link), not by a settings page.

| Role | Lands on | Sees | Does not see |
|---|---|---|---|
| Owner | Workbench, restored exactly as left, with a one-line **Next up** strip ("2 measurements would unblock ordering R07 tiles") | Everything | — |
| Partner | **Decide** feed: cards awaiting her, then recently decided | Decision cards, option viewer, walk-through, pins, cost differences; an *Explore* button into a simplified view of the house | Outline, inspector, problems, lineage, any git vocabulary |
| Contractor | **Package** page for one share | Sheets for his scope, 3D of his scope only, quantities, version stamp, "ask a question" pin | Prices (off by default), other rooms, anything editable |

### 4.6 Phone adaptation

```
OWNER — design, room R07          PARTNER — decision card           CONTRACTOR — package
┌───────────────────────────┐     ┌───────────────────────────┐     ┌───────────────────────────┐
│ ‹ R07 Łazienka        ⌕  ⋯│     │ Łazienka — płytki     1/2 │     │ R07 — płytki · wersja 14  │
├───────────────────────────┤     ├───────────────────────────┤     │ aktualna (stan na 30.11)  │
│                           │     │                           │     ├───────────────────────────┤
│                           │     │     3D, locked camera     │     │ ▸ Podłoga                 │
│        C A N V A S        │     │                           │     │ ▸ S1 – ściana z drzwiami  │
│       (plan or 3D)        │     │                           │     │ ▸ S2 – WC, prysznic       │
│                           │     │                           │     │ ▸ S3 – okienna            │
│                    ⊕      │     ├───────────────────────────┤     │ ▸ S4 – umywalki           │
│              (loupe)      │     │  ● A     ○ B     ○ C      │     ├───────────────────────────┤
├───────────────────────────┤     │  swipe to compare         │     │ Do zamówienia             │
│ ▸  ╱  ▭  ↔  ✎      ↶  ↷   │     ├───────────────────────────┤     │ 120×60   9 paczek         │
├───────────────────────────┤     │ B vs A:  + 1 240 zł       │     │ 120×120  5 paczek         │
│ ═══ sheet (peek) ═══      │     │ jodełka, więcej docinek   │     ├───────────────────────────┤
│ Ściana P12  150 ● 4250 ◐  │     ├───────────────────────────┤     │ [ PDF ] [ 3D ] [ Pytanie ]│
├───────────────────────────┤     │ [ Ta ] [ Nie ta ] [Uwaga] │     └───────────────────────────┘
│ Projekt Dowody Decyzje ⋯  │     └───────────────────────────┘
└───────────────────────────┘
```

| Desktop region | Phone equivalent |
|---|---|
| Activity bar | Bottom tab bar: Design, Evidence, Decide, More (Library, Outputs, History) |
| Side panel | Full-screen list pushed from the tab; breadcrumb collapses to a back chevron + current scope |
| Inspector | Bottom sheet with three detents: peek (name + two key values), half, full |
| Bottom panel | A badge on the scope title; opens a full-screen list |
| Tool strip | Horizontal strip above the sheet, five tools + overflow; undo/redo always visible |
| Command palette | Search icon → same palette, full screen |
| Canvas tabs | One canvas; a segmented control switches plan / 3D / elevation |
| Status-bar dimension box | A floating chip on the canvas; tap to open a numeric keypad sheet |

Phone rules: thumb-reachable primary actions (bottom third); never two sheets stacked; any text input replaces the sheet content rather than opening a dialog; the canvas is never fully covered while editing geometry.

### 4.7 Design rules for attention (low cognitive load, good for everyone)

| Rule | Mechanism |
|---|---|
| One thing in focus | Focus scope; a single side panel; inspector shows one selection |
| No modal juggling | No dialogs. Confirmation is an inline bar with *Undo*. Destructive actions are undoable instead of confirmed. |
| Re-entry is free | State restored per device: scope, tabs, camera, selection, bottom-panel tab. On return after more than a day, a one-line recap: "Last time: moved P12, 2 problems open." |
| One suggested next step | **Next up** strip, computed from gates: the single action that unblocks the most. Dismissible. Never a dashboard of twelve tiles. |
| Capture stray thoughts without leaving | `N` drops a note pin on anything (or a scope-level note) in two seconds; it lands in Decide → Notes. The thought is parked; the flow continues. |
| Problems accumulate quietly | A count in the status bar; no toasts, no red overlays while drawing. They gate promotion, not editing. |
| Stable layout | Panels never move by themselves; nothing auto-opens except on an explicit gate failure. |
| Finishable units | Work is organised into packages with a visible stage; "done" exists. |
| Low-noise visuals | One accent colour for selection; the five provenance colours appear only as small dots unless Trust view is on. |

### 4.8 UI vocabulary (EN → PL)

The partner and contractors must never meet developer or data jargon.

| Internal concept | UI term (EN) | UI term (PL) |
|---|---|---|
| Source / evidence | Evidence | Dowody |
| Claim with status measured | Measurement | Pomiar |
| Assumed | Assumption | Założenie |
| Package | Work package | Zakres prac |
| Option | Option A/B/C | Wariant A/B/C |
| Proposal (branch + PR) | Proposal | Propozycja zmian |
| Commit / changeset | Saved change | Zapisana zmiana |
| Version (tag) | Version | Wersja |
| Stage | Stage | Etap |
| Check result | Problem | Uwaga / Problem |
| Measure | Quantity | Zestawienie |
| Sheet | Sheet | Arkusz |
| Share | Shared link | Udostępnienie |
| Lineage | Where it comes from / What it affects | Skąd to jest / Na co wpływa |

---

## 5. Editing UX in depth

The owner judged the previous in-portal editor too weak. It was a form over YAML. The bar here is: **every common edit is done on the canvas, with a number typed at the moment it is needed.**

### 5.1 What "SketchUp-grade" means, concretely

Five interaction qualities, in priority order. If these are right, the tool feels professional; if any is missing, no feature list will compensate.

1. **Inference is always on and always explained.** The cursor says what it snapped to ("Endpoint N2", "Parallel to S4", "On face — finished").
2. **You can type a number at any time, without clicking a field.** Start a move, type `526`, press Enter.
3. **Axis locks are one key.** Arrow keys or Shift lock direction; the lock is visible.
4. **Every gesture is one undo step,** and undo is instant and unlimited.
5. **Nothing is modal.** Tools stay active until another is chosen; `Esc` always backs out one level; `Space` returns to Select.

### 5.2 Tools

Nine tools, each with a single-letter shortcut. The strip shows only those valid for the current view.

| Tool | Key | Plan | 3D | Elevation | Behaviour |
|---|---|---|---|---|---|
| **Select** | `Space` / `V` | yes | yes | yes | Click, shift-click, box (left-to-right = fully inside; right-to-left = touching). Double-click enters scope. Drag a selected element to move it. |
| **Move / Copy** | `M` | yes | yes | yes | Pick base point, pick target or type distance. `Ctrl/Alt` = copy; type `3x` for an array. |
| **Wall** | `W` | yes | – | – | Click-click chain; type length; `Tab` cycles the reference line (centre / left face / right face, core or finished). Auto-joins and splits at intersections. |
| **Opening** | `D` | yes | yes | yes | Hover a wall: a ghost opening slides along it showing both offsets from the nearest corners; type an offset; `Tab` switches which corner is the reference; type picker for door / window / passage / niche. |
| **Place** | `P` | yes | yes | yes | Place a type from the library; it attaches to floor, wall face or ceiling according to its hosting rule and snaps to faces, corners and centres. |
| **Dimension / Tape** | `T` | yes | yes | yes | Click two faces or points to read a distance. `Enter` keeps it as a permanent dimension; then it can be made driving, or recorded as a measurement. |
| **Finish** | `B` | yes | yes | yes | Bucket: apply a finish to a surface; with a tile finish active, drag the start point and rotate the pattern directly on the surface. |
| **Section / Elevation** | `S` | yes | yes | – | Click a room wall to open its elevation; draw a line for a section. |
| **Note** | `N` | yes | yes | yes | Pin a comment, question or to-do on anything. |

There is deliberately no generic Line, Rectangle, Push/Pull, Rotate or Scale tool. Rotation and resizing are parameters of placed things (handles plus typed values); walls are walls, not rectangles. A Polygon tool appears only for slabs, ceilings and zones.

### 5.3 The live dimension box

The status-bar field (a floating chip on phone) is always listening.

| You type | Meaning |
|---|---|
| `2650` | 2650 mm (project unit) |
| `265cm`, `2.65m` | Unit conversion |
| `75+100+90` | Arithmetic — contractors write chains; keep the expression in the claim |
| `75+100+90cm` | Arithmetic with unit applied to the result |
| `+52.6` / `-52.6` | Relative to the current value |
| `2650;4220` | Two values for tools that take two (rectangle-like rooms, placement offsets) |
| `=` | Equal to the last picked reference length |
| `3x` / `/3` | Array count / divide span |

The entered expression is stored with the claim, so the lineage can show "265 = 75 + 100 + 90, from the sketch".

### 5.4 Inference and snapping

| Snap | Shown as | Priority |
|---|---|---|
| Endpoint / corner | Square + label | 1 |
| Intersection (incl. virtual extension) | Cross | 2 |
| Midpoint | Triangle | 3 |
| On edge / on face | Edge highlight; face name (finished, core, centreline) | 4 |
| Perpendicular / parallel to last touched edge | Coloured guide + label | 5 |
| Axis (project X/Y, or the room's local axes) | Axis-coloured guide | 5 |
| Extension from a hovered point ("from N2") | Dotted line | 6 |
| Equal distance / centred between two faces | `=` marks | 6 |
| Grid (10 mm; 1 mm with a modifier) | Faint dots | 9 |

Design decisions:

- **Faces have names and the snap tells you which.** Finished face, core face and centreline are distinct snap targets; `Tab` cycles. This is the single most important domain-specific improvement over SketchUp, because the plaster/core confusion is where real errors come from.
- **Dwell to acquire a reference.** Hover a point for 400 ms to make it an inference origin (SketchUp's habit), so extension and alignment guides are deliberate, not noisy.
- **Snap radius is in screen pixels** (10 px mouse, 22 px touch), not model units.
- **Out-of-scope geometry is not snappable** unless a modifier is held. This removes most accidental snaps in a dense plan.
- **Measured geometry snaps "harder" visually** (green tick), so you know you are referencing reality.

### 5.5 Dimensions, constraints and parametrics

Opinion: **driving dimensions and a wall graph first; a general geometric constraint solver only if a real case demands it.**

| Layer | What it gives | When |
|---|---|---|
| **Wall graph** | Walls are edges between nodes with a type (thickness, build-up) and a reference line. Moving a node or an edge keeps joins intact; rooms are the faces of the graph. | Phase 2 |
| **Hosted elements** | Openings, niches, wall-mounted fixtures are positioned by an offset from a named corner along a host wall, plus a height. They follow the host. | Phase 2 |
| **Driving dimensions** | A dimension between two faces can be made *driving*: typing a value moves geometry. The user chooses (or the app infers) which side is free. | Phase 2 |
| **Implicit constraints** | Orthogonality, collinearity of aligned walls, "this wall stays attached to that one" are kept by default; break with a modifier. | Phase 2 |
| **Explicit simple constraints** | Equal, centred, aligned, fixed distance between elements (vanity centred under mirror; WC axis 450 mm from wall). | Phase 5 |
| **General 2D solver** | Arbitrary constraint systems (an existing sketch solver compiled to WASM is the candidate; evaluate before adopting). | Only if needed |

Conflict handling: if a typed value cannot be satisfied (two measured dimensions and a measured wall thickness that do not add up), the editor does **not** silently distribute the error. It shows the closing error ("these three measurements disagree by 8 mm") and creates a Problem. Disagreeing measurements are information about the building — or about the tape.

**A measurement is a constraint.** A dimension with status `measured` is a locked driving dimension. This is how provenance stops being metadata and starts shaping the editor: geometry that reality has pinned resists being dragged.

### 5.6 Editing and provenance: the rules

What happens when you try to change a value depends on its status.

| Status of the value | Direct edit | The editor offers |
|---|---|---|
| `measured` | Resisted — lock icon, the handle does not drag | **Correct the measurement** (new claim; asks for evidence or an explicit "I measured it" statement) · **Plan a change** (reality stays; a proposed modification is created) · **Unlock as assumption** (downgrade; logged, creates a Problem) |
| `ordered` | Allowed after an inline warning | "Ordered on 12.10 — changing this implies a re-order." Creates a decision if accepted. |
| `project` | Free | The edit becomes an `assumed` claim authored by the user (design intent); the project claim remains in the stack. |
| `assumed` | Free | — |
| `derived` | Not editable in place | **Edit what drives it** (jumps upstream) · **Make this the driver** (pins this value and frees one upstream value, chosen from a short list) |

Two more rules:

- **AI and import can never create a `measured` claim** without a human confirmation step that names the evidence.
- **Unknown stays unknown.** If a value is needed for geometry but has no claim, the app requires an explicit assumption with a note (rule 4 in `AGENTS.md`), and it shows up in survey mode.

### 5.7 As-built versus design

Two questions the model must always answer: *what is there* and *what do we intend*.

| Concept | Rule |
|---|---|
| Element state | `existing` (physically there) · `proposed` (designed, not built) · `to-remove` (existing, planned to go). A simplified version of Revit phases; no phase table. |
| Structure of this house | Walls, openings, slabs are `existing`. Their geometry changes only by better measurement (correct) or by a planned change. |
| Finishes, fixtures, furniture | `proposed` until their package reaches *Built*, then `existing`. *Verified* means a post-build measurement or photo confirms it. |
| Design value vs measured value | Both live in the claim stack of the same parameter. The **Compare → Design vs as-built** view lists every parameter where they differ, with the delta (the legitimate descendant of a deployment-pipeline "compare stages" screen). |
| Visual language | `existing` solid; `proposed` solid with accent outline when relevant; `to-remove` dashed. **Trust view** recolours everything by provenance status using the five colours already in `schema.ts`. |

### 5.8 Selection, multi-select, similar

| Feature | Behaviour |
|---|---|
| Click-through | Repeated click cycles through overlapping candidates; long-press on touch opens a pick list |
| Box select | Direction-sensitive (inside vs touching) |
| Select similar | Same type / same product / same status ("all assumed dimensions in R05") |
| Query select | From the palette: `walls status:assumed room:R05`. Filter chips appear above the outline, like slicers; the canvas highlights the result set. |
| Multi-edit | Inspector shows shared parameters; differing values show as *mixed*; an edit applies to all as one undo step |

### 5.9 Groups, components, assemblies

- **Type and instance**, with Figma's override semantics: an instance may override only the parameters the type exposes; "reset to type" per parameter; "detach" as a last resort.
- **Type versions**: editing a type updates all instances, shown first in Impact ("14 instances in 6 rooms").
- **Product-backed types**: a type may be bound to a product (a specific Cersanit basin). Swapping the product is one action; geometry, price and SKU follow.
- **Assemblies**: wall build-ups (core, plaster, adhesive, tile, each with thickness and status) and furniture runs. Wall build-up per side per room is what turns "finished face" into a computed, explainable thing.
- **Ad-hoc groups** exist only for moving several things together; they have no identity in outputs.

### 5.10 Visibility: categories, not layers

User-managed layers decay into chaos and are one more thing to keep track of. Instead:

| Control | Values |
|---|---|
| Category | Structure · Openings · Finishes · Fixtures · Furniture · Installations · Annotations |
| State | Existing · Proposed · To remove |
| Option | Which option is displayed per package |
| Colour mode | Normal · Trust (by status) · Stage · Problems |
| **Saved view** | All of the above + camera + focus scope, named. Used by decision cards, sheets and shares. |

### 5.11 Sections and elevations

- **Room elevations are automatic.** Every room wall face is an elevation view with a stable name (`R07.S2`), following the convention already agreed on site: S1 is the wall with the door, then clockwise; corners N1–N4. Tiles, niches, mirrors, sockets and cabinets are edited there.
- **Elevation editing** is the same toolset in a different plane: move an opening's sill, drag a tile start point, place a fixture at height, dimension from the finished floor.
- **Unfolded room view** (floor in the middle, walls folded out) is a sheet layout for tilers and a very good phone overview; it replaces the current six separate 2D plans.
- **Free sections** (cut line in plan, live cut in 3D): Phase 5.

### 5.12 2D and 3D together

One model, one selection, one focus scope, one undo stack. Hover and selection are mirrored. Plan is the place for geometry; 3D is the place for placement, finishes and judgement; elevation is the place for surfaces. Edits are possible in all three with the same tools. The plan has a cut height; the 3D view can hide the ceiling and near walls automatically ("dollhouse") when a room is in focus.

### 5.13 Undo, redo, history

| Level | Scope | UX |
|---|---|---|
| Gesture | One user action = one step, regardless of how many elements it touched | `⌘Z` / `⌘⇧Z`; two-finger tap / three-finger tap on touch |
| Session | Unlimited, survives reload (local draft) | History tab: labelled list, click to scrub, hover to preview |
| Saved change | A named group of commands | History activity; "revert this change" creates an inverse change |
| Version | A tagged snapshot | Compare any two; restore as a new change |

Commands are labelled in human terms ("Move wall P12 by 52.6 mm", not "patch walls[11]"). The saved-change message is proposed automatically from those labels.

### 5.14 Touch

The two real problems on a phone are finger occlusion and precision. Answers:

| Problem | Answer |
|---|---|
| The finger hides the target | **Offset cursor with loupe**: while dragging, the active point is 56 px above the finger, with a 2× magnifier showing the snap label |
| Precision | Three-step refinement: coarse drag → snap → **nudge** buttons (±1 / ±10 / ±100 mm) and the numeric keypad for the exact value. The keypad has `+`, `cm`, `m`. |
| Mode confusion | One finger = the active tool. Two fingers = pan/zoom (and orbit in 3D). Never anything else. |
| Selecting small things | Long-press opens a pick list of candidates under the finger |
| Entering scope | Double-tap; back chevron to leave |
| Undo | Always-visible undo/redo buttons; two-finger tap as accelerator |
| Fat menus | Context actions appear as a short bar above the bottom sheet, max four + overflow |

Honest positioning: on a phone, **parametric edits** (select, type, nudge, pick a product, move a start point, record a measurement) are excellent; long free-drawing sessions are possible and unpleasant, as on every phone. Tablet with a stylus is the best drawing device and gets hover inference for free.

---

## 6. The data-platform patterns, evaluated

For each: what it is in the house world, where it shows in the UI, value, cost, verdict.
**Verdict key:** NOW = by MVP (phases 2–3) · NEXT = phases 4–5 · LATER = phase 6+ or on demand · NEVER = rejected.

### 6.1 Adopted

| # | Pattern | In the house world | UX surface | Value | Cost | Verdict |
|---|---|---|---|---|---|---|
| 1 | **Medallion** (bronze → silver → gold) | Evidence → claims/measurements → resolved model → outputs | Evidence activity; claim stack in inspector; Trust view | Very high: the core trust mechanism; already half-built in the repo | Medium: the claim model | **NOW** — without the jargon |
| 2 | **MDM survivorship / golden record** | Several sources disagree about one value; a rule picks the effective one; the rest remain | "3 sources" chip beside a value; conflict problems | High: resolves PDF vs interior design vs site (`D-SOURCE-REVISION`) honestly | Low once #1 exists | **NOW** |
| 3 | **Lineage and impact analysis** | Value-level graph: source → claim → parameter → geometry → surface → layout → measure → sheet → share | Lineage and Impact tabs; pre-save impact summary | Very high: answers "why" and "what breaks" — nothing in the design-tool market does this | Low: falls out of the reactive engine's dependency tracking | **NOW** |
| 4 | **Data-quality expectations / dbt tests** | Design checks: clearances, clashes, narrow tile cuts, datum consistency, missing evidence | Problems tab, status bar, Problems colour mode | High | Low per check; a small registry | **NOW** (start with 8 checks, section 6.4) |
| 5 | **Semantic model and measures** | Quantities and costs defined once: areas, tile counts, boxes, waste, cost by room/trade/option | Quantities tab, inspector, compare, sheets, reports | Very high | Medium | **NOW** — a registry of measures, no formula language |
| 6 | **Scenarios / what-if** | Options within a package | Option switcher, compare view, decision cards | Very high | Medium | **NOW** |
| 7 | **Deployment pipeline with gates** | Package stage: Idea → Approved → Ordered → Built → Verified; transitions gated by checks and approvals | Stage chip in status bar; Decide activity as a board | High: implements `fabrication_requires_resolved_measurements` as product behaviour | Low | **NOW** (stage field + two gates), board **NEXT** |
| 8 | **Transaction log, time travel, diff** | Command log; saved changes; versions; visual and measure diff | History activity; Compare | High | Low for history (git gives it); medium for a good visual diff | Diff **NOW**, timeline scrubber **NEXT** |
| 9 | **Exposures and freshness** (dbt) | Sheets and shares are downstream consumers; they go stale when their inputs change. Prices and measurements age. | Stale badge on shares; "price captured 47 days ago" | High: kills the "tiler has last week's drawing" failure | Low: it is lineage plus a hash | **NOW** for shares; price freshness **NEXT** |
| 10 | **Catalog with namespace and versions** | Products: `tubadzin.monolith.marmo-doro@120x60-pol`; types: `wall.partition-150` | Library activity; product picker | High for the tile wedge | Medium; ingestion is the real cost | v0 **NOW** (project-local, a dozen products), shared library **NEXT** |

### 6.2 Adopted later or in reduced form

| # | Pattern | In the house world | Honest assessment | Verdict |
|---|---|---|---|---|
| 11 | **Workspace / items** | Household, projects, libraries | The item model is right as an information architecture; the workspace *product* (admin, roles, capacity) is not needed. Structure the repos and URLs for it now, build no UI. | Structure **NOW**, UI **LATER** (second house) |
| 12 | **Git integration** | Git is the storage, not an integration | Keep, and hide. Nobody but the owner should see the words branch, commit or pull request. | **NOW**, invisible |
| 13 | **PR as review** | Proposal: a set of changes someone else approves | Useful for AI-authored changes and for larger reworks. For two spouses, decisions on options matter far more than reviewing diffs. | **NEXT** |
| 14 | **Published app / data contract** | A share: scoped, read-only, pinned to a version, with an explicit promise of what it contains | The contractor's sheet set is a contract. Worth the name. | PDF **NOW**, live link **NEXT** |
| 15 | **Jobs / pipelines** | HQ renders, sheet-set export for a version, price re-check | GitHub Actions already runs these. A run list in Outputs is enough. No orchestration UI, no scheduler UI. | **NEXT** |
| 16 | **Copilot** | Assistant acting through commands with preview | High value in two places: extracting readings from evidence, and bulk or tedious edits. Low value as a chat box that replaces direct manipulation. | Evidence extraction **NEXT**, edit copilot **LATER** |
| 17 | **Schema evolution** | Versioned document schema with migrations | Mandatory hygiene. | **NOW** |
| 18 | **Slowly changing dimensions** | Price observations over time per product and retailer | Simple append-only list; needed for "cost at decision time vs now". | **NEXT** |
| 19 | **Endorsement (promoted / certified)** | "Verified on site" badge on a room: all critical dimensions measured | A coverage percentage per room is more useful than a badge. | **NEXT** (as coverage) |
| 20 | **OneLake shortcuts** | Reference manufacturer assets by link instead of copying them | The right licensing posture: link and cache per user, do not redistribute. | **NEXT** |

### 6.3 Rejected as over-engineering for a household

| Pattern | Why not |
|---|---|
| **Row-level / object-level security, RBAC matrix** | Three roles with fixed capabilities and scoped shares cover everything. A policy engine for two people and a tiler is absurd. |
| **Notebooks** | The useful kernel — a narrative that mixes text with live views and numbers — is the **decision record** (question, options, live comparison, outcome). Executable cells, kernels and a notebook UI add nothing a homeowner would use. Build decision pages; do not call them notebooks. |
| **Monitoring and alerting** (push/email on thresholds) | Problems + Next up + stale flags are the monitoring. A budget threshold is just a check. Notifications would be a distraction machine. The only notification worth sending: "a decision is waiting for you" to the partner. |
| **Purview-style governance** (classification, sensitivity labels, glossary, stewardship) | No audience. The UI glossary in section 4.8 is the whole business glossary. |
| **Capacity / usage metrics, admin portal** | No capacity, no admin. |
| **Multiple environments of the whole model** (dev/test/prod copies) | A house is not deployed atomically. Stages per package replace this. |
| **User-defined measure language (DAX-like)** | A curated registry is better for trust and for agents. |
| **Data mesh / domains as an org model** | The useful residue is technical: domain packs (section 8.4). No ownership model needed. |
| **Real-time streaming / CDC** | Nothing in a house changes at that rate. |
| **Marketplace / data sharing protocol** | No counterparties. |

### 6.4 The first checks (expectations)

Chosen because each corresponds to a real issue already in the repo.

| Check | Severity | Real precedent |
|---|---|---|
| Fabrication input is assumed (weakest-status rule) | Blocks *Ordered* | `fabrication_requires_resolved_measurements`; `D-FINISHES`, `D-JOINERY` |
| Element taller than clear height | Error | `D-CEILING`: 2900 cabinets, 2850 ceiling |
| Clash: element intrudes into an opening's clear zone | Warning | `D-ART-DR11`: picture 420 mm into DR11 |
| Tile cut narrower than threshold | Warning | `sliver_warning_mm: 100`; option B strips of 20–25 mm |
| Surface boundary datum mismatch between adjacent surfaces | Error | S4 reaching core at 4250 vs S2 at face 4235 |
| Door swing unknown where a clearance depends on it | Warning | `D-DOOR-SWINGS` |
| Measurements around a room do not close within tolerance | Warning | Generalises the R07 reconciliation |
| Derived neighbour changed without measurement | Info → survey task | R05 and R06 shrank by 52.6 mm unmeasured |

Later candidates: grout-line continuity floor-to-wall, minimum passage widths, product size does not fit the opening, price older than N days, share is stale, option has no product assigned.

### 6.5 Going beyond the analogy

Ideas that the data-platform lens suggests but no data platform has, because data has no walls:

| Idea | Description | Verdict |
|---|---|---|
| **Measurement-as-constraint** | Status changes editor physics (5.5, 5.6) | NOW |
| **Datum-aware dimensions** | Every dimension names its faces; finished/core are distinct snap targets | NOW |
| **Weakest-link status propagation** | Derived values inherit the least trustworthy input; gates read it | NOW |
| **Survey mode** | The model generates its own evidence requests, ordered as a walking route | Minimal NOW, full NEXT |
| **Trust view** | The house coloured by how much we know | NOW (cheap; colours exist) |
| **Closing-error detection** | Disagreeing measurements surface as information, not silently averaged | NEXT |
| **Offcut-aware quantities** | Reuse of cut remainders changes the real box count; show "naive" vs "optimised" | LATER |
| **Decision cost memory** | Each decision stores the measures at decision time; later drift is visible ("this option is now 600 zł dearer") | NEXT |
| **As-built dossier** | One export for a buyer or tenant: verified plans, products, colours, installation points with photos. A sale or rental asset for exactly this house. | LATER, cheap once the data exists |

---

## 7. Variants, review and collaboration

### 7.1 Packages, options and stages

A **work package** is a scope (rooms, surfaces, elements) for one trade. It is the unit at which this household actually thinks, decides, pays and hands over: *R07 tiling*, *interior doors*, *kitchen joinery*.

```mermaid
stateDiagram-v2
  [*] --> Idea
  Idea --> Approved: both approve, no errors in scope
  Approved --> Ordered: no assumed inputs, products pinned, prices dated
  Ordered --> Built: marked done (photo optional)
  Built --> Verified: as-built measurement or photo recorded
  Approved --> Idea: reopened (reason required)
  Ordered --> Approved: order cancelled (reason required)
```

| Stage | Meaning | Gate to enter | What changes in the editor |
|---|---|---|---|
| **Idea** | Exploring; any number of options | — | Everything free |
| **Approved** | One option chosen by both | No error-level problems in scope; approvals recorded | Other options archived; edits to the scope raise "this was approved" inline and reopen the package if accepted |
| **Ordered** | Money committed | Weakest-status rule passes (or explicit provisional override, recorded); every finish has a pinned product and a price observation | Values become `ordered`; edits warn about re-order |
| **Built** | Physically done | Manual | Elements become `existing` |
| **Verified** | Checked against reality | At least one post-build measurement or photo | Coverage counts it as known |

Options are stored inside the package: each option is a named set of parameter overrides on the package scope (finish assignments, start points, product choices, optionally element placements). Exactly one option is *current*; all are evaluated by measures and checks so that comparison is instant. Options from different packages combine freely (bathroom B with kitchen A), which whole-document branches cannot do.

### 7.2 Proposals (branch and pull request, hidden)

| User-facing | Under the hood |
|---|---|
| Working draft, autosaved on the device | Local operation log in browser storage |
| **Save** ("Zapisz zmianę") | One atomic commit on the user's working branch |
| **Propose** ("Zaproponuj") | Pull request |
| **Review** | A visual diff: plan overlay (removed red, added green, moved with ghost), measures delta, problems delta, list of commands |
| **Accept** | Merge |
| **Version** ("Wersja 14 — płytki R07 zatwierdzone") | Tag |

Who needs a proposal: the AI (always), larger reworks, and anything touching an Approved-or-later package. Small owner edits in Idea-stage scopes save directly to the main line; forcing a review step on a one-person edit is ceremony.

### 7.3 Comments and pins

- A pin attaches to an element, a surface point, a region of evidence, or a decision card. It has a kind: *remark*, *question*, *to-do*.
- Stored as one small file per pin in the project (`reviews/…`), so two people never conflict and the history is ordinary history.
- Threads are flat (one level of replies). Resolving a pin is a command.
- Contractor questions arrive as pins through the share link, without an account.
- No @mentions, no notification settings. The only push: "a decision is waiting for you."

### 7.4 Approvals with the partner

| Design choice | Reason |
|---|---|
| Decisions are **cards**, one per screen, with locked camera across options | Compare finish, not viewpoint; no navigation required |
| Three responses: *this one*, *not this*, *show me something else* (with optional pin) | "Something else" is the most common real answer; it must be one tap, not a failure state |
| Cost shown as difference from the current pick, rounded | Absolute budgets intimidate; deltas decide |
| Trade-offs in one plain sentence generated from measures and problems | She should not have to read a cut list to learn that B has more waste |
| Both approvals required to enter Approved; either can reopen | Mirrors how the couple actually decides |
| The decision record keeps the compared options, the measures at that time and the pins | Six months later, "why did we choose this" has an answer |

### 7.5 Contractor sharing

| Property | Design |
|---|---|
| Access | Link + QR, no account. Expiring and revocable. |
| Scope | One package; geometry outside the scope is stripped from the snapshot, not merely hidden |
| Content | Sheets, scoped 3D, quantities; prices off by default |
| Pinning | A share points to a version. Republishing creates a new version and marks the old one *superseded* with a pointer to the new one. |
| Offline / paper | PDF with version stamp and QR on every page |
| Units and datum | Per share: cm or mm; dimensions from finished faces and named corners |
| Feedback | "Ask a question" pin; "mark as done" proposes Built to the owner |

### 7.6 Offline and sync

- The app is a PWA; the project (model, library, thumbnails of evidence) is cached on the device.
- All edits go to a local operation log first. Saving syncs when online.
- Merging is **element- and parameter-level three-way merge** on the parsed document, not text merge. Two people changing different elements or different parameters of the same element merge silently. The same parameter changed on both sides becomes a Problem with both values and a one-tap choice.
- Evidence captured offline (photos, measurements) queues and uploads later; hashes are computed on the device so the manifest is correct from the start.
- No CRDT and no live presence. If two people open the same package, each sees "also open on another device" and nothing more.

---

## 8. Platform and technical architecture

Pragmatic for one owner plus AI agents: few moving parts, everything testable headlessly, git as the database.

### 8.1 Overview

```mermaid
flowchart TB
  subgraph Client["Browser PWA (TypeScript, React, Vite)"]
    Shell[UI shell: activities, panels, palette]
    Tools[Tools and inference engine]
    Bus[Command bus and history]
    Doc[Document store<br/>claims, effective values]
    Engine[Derivation engine<br/>incremental, in a worker]
    Kernel[Geometry kernel<br/>wall graph, 2D ops, manifold WASM]
    R2D[2D renderer<br/>plan, elevation, sheet]
    R3D[3D renderer<br/>three.js]
    Packs[Domain packs<br/>structure, openings, tile, fixtures…]
    Sync[Local draft, merge, sync]
    Shell --> Tools --> Bus --> Doc --> Engine
    Engine --> Kernel
    Engine --> R2D
    Engine --> R3D
    Packs -. register .-> Bus
    Packs -. register .-> Engine
    Doc <--> Sync
  end
  subgraph Edge["Edge Worker (stateless) — from phase 4"]
    Auth[Sign-in broker]
    Git[Git gateway]
    Share[Share links]
    AI[AI proxy with budget]
    Cap[Product page fetch proxy]
  end
  subgraph Stores["Storage"]
    AppRepo[(Public app repo<br/>code, static hosting)]
    ProjRepo[(Private project repo<br/>model, evidence manifest, library)]
    Blob[(Object storage<br/>large evidence, share snapshots)]
  end
  CI[CI jobs<br/>tests, sheet sets, HQ renders]
  LLM[LLM API]
  Sync <--> Git <--> ProjRepo
  Share <--> Blob
  AI <--> LLM
  ProjRepo --> CI --> Blob
  AppRepo --> CI
```

### 8.2 Repositories and storage layout

**Split code from data.** Today one repository holds the tool and the house. Recommendation: a public (or private) *platform* repository for the app, and a **private repository per project** for the data. Reasons: the project contains an address, floor plans, photos, order confirmations and prices; free static hosting generally means a public repository; and the second house needs its own project anyway. This is the workspace/item separation made physical.

Project repository layout (target):

```
project.yaml                 identity, units, datum policy, schema version
model/
  levels.yaml
  structure.yaml             wall graph: nodes, walls, wall types and build-ups
  openings.yaml
  rooms/R07/room.yaml        names, room-local settings, elevation naming
  rooms/R07/elements.yaml    fixtures, furniture, niches, installation points
  rooms/R07/finishes.yaml    surface → finish assignments (base)
packages/r07-tiling.yaml     scope, stage, options, approvals
decisions/D-CEILING.yaml     one file per decision
evidence/manifest.yaml       sources: hash, kind, availability, regions
evidence/files/…             small files in git; large ones external by hash
measurements/2026-11-r07.yaml  survey sessions (claims with status measured)
library/products/…           pinned product records with price observations
library/types/…              types and assemblies
views/ sheets/ shares/       saved views, sheet definitions, share records
reviews/…                    one file per pin
```

Storage decisions:

| Decision | Choice | Why |
|---|---|---|
| Format | YAML, written only by a **canonical serializer** (stable key order, fixed number formatting, stable element order by id) | Human-readable diffs, deterministic merges, agents can read it. Trade-off: free-form YAML comments are not preserved — notes go in `note` fields. |
| Granularity | Structure in one file; interiors per room; one file per decision, package, pin, survey | Small diffs, natural merge boundaries, no conflicts between people working in different rooms |
| Identity | Human ids kept (`P12`, `DR12`, `R07.S2`); new ids generated per type; rename is a refactoring command | Ids are spoken on site |
| Numbers | Millimetres, quantised to 0.1 mm on write | Avoids float noise in diffs; keeps values such as 2627.4 |
| Derived data | Never stored in the project. Cached locally; reproducible from the document | Rule 3 of `AGENTS.md` |
| Evidence blobs | In git while small; above a few hundred MB total move to object storage addressed by hash — the manifest's existing `availability` field already models this | Keeps the repository clonable |
| Saving | One atomic commit per saved change via the git data API (tree + commit + ref), never file-by-file | A half-saved change must be impossible |
| Database / CRDT | None | See 8.3 |

### 8.3 When a backend becomes necessary — and which one

Triggers, in the order they will occur:

| # | Trigger | Why static hosting cannot do it |
|---|---|---|
| T1 | A second person must write (partner votes, pins) | A personal access token on her phone is unacceptable; she should not need a GitHub account at all |
| T2 | Something must be shared with someone outside (contractor) with scope and expiry | Requires an unguessable, revocable URL to a filtered snapshot |
| T3 | A secret must be used (LLM API key) | Cannot ship in a client bundle |
| T4 | Project data must be private while the app is public | Needs an authenticated gateway to the private repository |

All four arrive right after the MVP. Until then: owner only, fine-grained token scoped to one repository, stored on his device.

**Recommendation: one stateless edge Worker (Cloudflare Workers or equivalent), with object storage for blobs and a key-value store for share records.** It does five dumb things: verify who you are (email one-time code or passkey via the platform's access product), mint short-lived repository credentials from a GitHub App installation and commit on the user's behalf with their name as author, serve share snapshots, proxy AI calls under a budget, and fetch a product page server-side when the user captures a product. It parses no models and holds no business logic.

**Why not Supabase/Postgres now:** the needs are proxy-shaped, not relational. A database would create a second source of truth beside git, bring migrations and access policies to maintain, and free tiers of hosted databases tend to pause idle projects — a poor fit for a house project used in bursts. Verify current free-tier terms before committing to any vendor; the architecture does not depend on one.

**When a real database and CRDT would become right:** if this turns into a product for other households (accounts, billing, shared catalogue, support), or if live co-editing proves to be a real need. The design stays compatible: commands are serialisable operations and the document is a snapshot plus a log, so both can later be fed to Postgres or to a CRDT without changing the editor.

### 8.4 Module system: domain packs

Not a third-party plugin API. An internal contract that keeps the core small and lets agents add a trade without touching the shell. A pack contributes:

| Contribution | Example (tile pack) |
|---|---|
| Element and parameter schemas | Tile finish: product, pattern, orientation, start point, grout |
| Commands | Set pattern, move start point, centre layout |
| Derivations | Layout pieces, cut list |
| Measures | Pieces, cuts, boxes, waste, cost |
| Checks | Narrow cut, grout continuity |
| Tools and inspector sections | Finish tool mode; layout section |
| Sheet templates | Unfolded room, surface sheet with cut list |
| AI tool descriptions | Generated from the command schemas |

Packs: `structure` (levels, walls, slabs, rooms), `openings`, `finishes-tile`, `finishes-flat` (paint, flooring), `fixtures-furniture`, `installations-lite` (points only), `site-context` (imports the legacy terrain/garden as a view-only reference). The seven legacy modules map onto these; the dependency order in `project.yaml` becomes pack dependencies.

### 8.5 Document model: from `document/1` to `document/2`

| Area | `document/1` (today) | `document/2` (target) | Why |
|---|---|---|---|
| Walls | Cut polygons extracted from the PDF | Wall graph: nodes, edges with type, reference line and build-up; polygon is derived | Polygons cannot be edited by dimension, joined, or given a finished face |
| Walls that do not fit | — | Kept as *frozen* polygon walls, flagged, vertex-editable | Honest migration; no silent fitting |
| Openings | World-coordinate rectangles | Hosted on a wall: offset from a named corner, width, sill, head, type | Follow the wall; match how they are measured |
| Rooms | Stored polygons | Derived faces of the wall graph with stable id by containment; stored polygon kept as evidence | Cannot drift from walls |
| Values | Element-level provenance | Parameter-level claims with datum | Section 3.3 |
| Surfaces | Hand-listed in finishes YAML | Derived from rooms, walls, openings and niches with stable ids | Niche reveals (W05/W06, 250 mm) come for free |
| Options, packages, stage | In a tile-specific file | Generic | Section 7.1 |
| Schema evolution | — | Every version has a forward migration and a test on the real project | Mandatory hygiene |

### 8.6 Geometry kernel

| Need | Choice | Note |
|---|---|---|
| 3D booleans (walls minus openings, niches) | manifold-3d (already in the app) | Runs in a worker; results cached per wall |
| 2D booleans and offsets (rooms, surfaces minus openings, tile clipping, build-up offsets) | The 2D cross-section facility of the same library (Clipper-based), instead of adding a second dependency | Evaluate numerical behaviour on the tile parity suite first |
| Wall graph, joins, room detection | Own code: planar graph with half-edges, mitre/butt join rules | Small, well-understood, heavily property-tested |
| Snapping queries | Uniform grid or R-tree over segments and points in the focus scope | Scope limits keep it tiny |
| Constraint solving | Own propagation for driving dimensions on an orthogonal-dominant graph | General solver only on demand (5.5) |
| Robustness policy | Integer-snapped coordinates at 0.1 mm for all topological decisions; tolerance constants in one place | The legacy code's decimals (2627.4, 52.6) show why |

### 8.7 Derivation engine (measures, checks, geometry)

One incremental engine computes everything that is not the document — the equivalent of materialised views with dependency tracking.

- **Nodes:** effective values → wall solids → rooms → surfaces → finish layouts → measures → check results → sheet content → share fingerprints.
- **Incremental:** each node records what it read; a command invalidates only dependants. Moving P12 recomputes three rooms and their surfaces, not the house.
- **Lineage is a by-product:** the recorded dependencies *are* the lineage graph shown in the UI. No separate lineage system to maintain.
- **Two-speed evaluation:** during a drag, a cheap preview path (2D only, no booleans, no tile layout) keeps frame rate; on release, the full path runs in a worker and results stream back.
- **Deterministic and headless:** the engine runs identically in the browser, in tests and in CI. This is what replaces the Python generators and their Python↔JS parity burden.
- **Measures registry:** each measure has an id, a definition in words, a unit, a grouping (room, package, option, product, trade) and the weakest-status rule applied to its result. Reports, compare and sheets only reference measure ids.
- **Checks registry:** id, severity, scope, message template, primary action. A check is a pure function from derived data to findings.

### 8.8 Rendering and output pipeline

| Surface | Approach |
|---|---|
| 2D plan and elevation | SVG for interactive elements and annotations; a canvas layer underneath for dense fills (thousands of tiles). Same scene description feeds screen and sheet. |
| 3D realtime | three.js; physically based materials; tile layouts rendered as generated textures or a grid shader per surface, not one mesh per tile; instancing for repeated fixtures; device pixel ratio capped on phones |
| 3D quality tiers | Phone: baked-look lighting, no shadows by default. Desktop: soft shadows, ambient occlusion. Desktop on demand: progressive path-traced preview. Hero images: Blender job in CI (exists). |
| Sheets | Vector, true to scale, generated in the browser from the same 2D scene; PDF export; CI regenerates sheet sets for tagged versions |
| Exports | GLB now; DXF and IFC later as one-way exports |

### 8.9 Product catalogue ingestion — with licensing caution

Product record: manufacturer, collection, name, SKU/EAN, category, **nominal and actual size** (120×60 is 1198×598 or 1197×597 depending on the maker — the layout engine must use actual), thickness, finish, rectified or not, number of distinct graphic faces, pieces and m² per box, weight, technical classes, price observations (retailer, date, link), asset references.

| Route | Verdict |
|---|---|
| **User-initiated capture of one product** from its page: paste a link, the app drafts a record, the user confirms; source link stored | Yes. This is the primary route. AI-assisted from phase 6a. |
| **User photos / own texture preparation** | Yes; stored in the private project |
| **Manufacturer textures and 3D files** | Reference by link and cache per user; keep inside the private project; do not redistribute or bundle |
| **Bulk scraping of manufacturer or retailer sites** | No. Terms of use, copyright on images, and the EU database right on substantial extraction all point the same way. |
| **Proprietary showroom databases** (CAD Decor bases, noted in the handover as a research lead) | No. Closed format, licensed for that software. |
| **BIM object portals** | Per-item download under their terms, for project use only |
| **Official manufacturer feeds or partnerships** | Only if this becomes a product; ask first |

This is not legal advice; if the tool is ever offered to others, get it. For a private household tool, one-at-a-time capture with attribution is the defensible, sufficient path: a house needs a few dozen products, not a catalogue.

### 8.10 AI copilot architecture

Principle: **the AI is a user of the command bus, with fewer rights than a human.**

```mermaid
sequenceDiagram
  participant U as User
  participant C as Copilot panel
  participant M as LLM (via edge proxy)
  participant S as Sandbox copy of document
  participant E as Derivation engine
  U->>C: "Centre the floor layout on the door and show the effect on cuts"
  C->>M: request + scope summary + tool list (from command schemas)
  M->>C: tool call: read measures / problems / lineage
  C->>M: results
  M->>C: tool call: propose commands [...]
  C->>S: validate against schemas and rights, apply to sandbox
  S->>E: derive
  E->>C: diff, impact, problems delta
  C->>M: outcome (for self-check, max N rounds)
  C->>U: Proposal: visual diff + measures delta + per-command accept
  U->>C: Accept / edit / reject
  C->>S: accepted commands enter the real history as one step, author = AI
```

| Aspect | Design |
|---|---|
| Tools | Read: scope summary, query elements, measures, problems, lineage, library search, view snapshot (image). Write: *propose commands* only — the same registry the UI uses, schemas generated from the command definitions. |
| Preview | Always. Nothing the AI does reaches the document without a human accept. Accepted changes are one undo step. |
| Rights | Limited to the current focus scope; cannot create `measured` or `ordered` claims; cannot touch `existing` geometry except by drafting a measurement for confirmation; cannot change stages, approvals or shares. |
| Provenance | Every AI-authored value is `assumed` with author = AI and the prompt reference in the note. |
| Evidence extraction (first AI feature) | Photo or PDF region → proposed readings with bounding boxes → user confirms each → claims. Unconfirmed readings never affect geometry. |
| Untrusted content | Text inside evidence (OCR of photos and PDFs, product pages) is data. It is passed to the model as quoted content, never as instructions, and write tools are previewed anyway. |
| Cost control | Key only in the edge proxy; per-user daily budget; hard monthly cap; context built from scope summaries, not the whole document |
| Evaluation | A fixed suite of scripted tasks taken from this project's real history (replay the R07 survey; create option D; find what blocks ordering). Run on every model or prompt change. |

### 8.11 Security

| Concern | Now (owner only) | From phase 4 |
|---|---|---|
| Repository credentials | Fine-grained token, single repository, contents + pull requests only, kept on the owner's device; never in a URL; clear on sign-out | No tokens in browsers. GitHub App installation credentials minted by the Worker, short-lived, never sent to the client |
| Sign-in | — | Email one-time code or passkey; an allow-list of two addresses |
| Shares | PDF only | Unguessable id (128-bit), expiry, revocation, scope-stripped snapshot, prices excluded by default, no directory listing |
| Project privacy | Risk if the repository and site are public (see open question 1) | Private project repository behind the gateway |
| AI key | Not present | Worker secret; budgeted |
| Client hardening | Strict content security policy; no third-party scripts; dependencies pinned; WASM from own origin | Same |
| Integrity | Evidence hashes verified on load; saved changes are signed by nothing more than git history | Same; author recorded per change |

### 8.12 Performance targets

Reference devices: a mid-range Android phone from the last three years; a laptop with integrated graphics. Reference model: this house with all interiors (order of 10² walls and openings, 10³ placed elements, 10⁴ tile pieces).

| Interaction | Target |
|---|---|
| Cold load to interactive plan (cached app, 4G) | ≤ 2.5 s phone, ≤ 1.5 s desktop |
| Initial script payload before first paint (compressed) | ≤ 400 kB; 3D and WASM loaded lazily |
| Pointer move to snap feedback | ≤ 16 ms |
| Drag preview frame rate | ≥ 50 fps phone, 60 fps desktop |
| Release to full 3D update of affected walls | ≤ 150 ms |
| Tile layout of one room, all surfaces | ≤ 60 ms |
| Option switch to updated 3D | ≤ 300 ms phone |
| Incremental checks and measures after an edit | ≤ 200 ms |
| Undo / redo | ≤ 50 ms |
| Sheet set PDF for one room | ≤ 10 s |
| Save (one atomic commit) | ≤ 3 s on 4G |

Budgets are enforced in CI on the reference model; a regression fails the build.

### 8.13 Testing strategy

| Layer | Method |
|---|---|
| Commands | For every command: apply then revert equals identity; schema-valid output; a random command-sequence fuzz (hundreds of steps) keeps the document valid and round-trippable |
| Serializer | Byte-stable round trip on the real project; migration tests from every older schema |
| Geometry | Property-based tests (wall graph invariants, room areas sum, boolean results watertight); golden values from the real house (R07 core 2680 × 4250; P12 shift 52.6) |
| Tile engine | Parity with the Python engine on all options and surfaces until the Python engine is retired; then golden files |
| Derivation engine | Incremental result equals from-scratch result after any command sequence |
| Checks and measures | Table-driven cases; each real decision in `decisions.yaml` that a check should catch becomes a fixture |
| Merge | Three-way merge matrix on parameter level; conflict surfaces as a Problem |
| UI | A small number of end-to-end journeys in a real browser at desktop and phone sizes: journeys A, B, C from section 2 |
| Sheets | Visual snapshot of generated vector output; dimension text asserted against the model |
| Performance | The budgets above on the reference model |
| AI | Scripted evaluation suite; guardrail tests (cannot produce measured claims; cannot leave scope) |

### 8.14 Fate of the legacy Python pipeline

| Part | Decision |
|---|---|
| `house_2d`, `house_3d` loaders and generators | Used once more by the importer to produce `document/2`; then archived. The app is the source of truth from the end of phase 2. |
| Interior generators (bathroom, bedroom, kids' rooms, office, wardrobe) | Kept as reference until phase 5 re-creates the rooms as instances; then archived |
| Tile engine (Python) | Parity oracle during phase 3; then removed — one engine |
| Terrain, map, garden, Google Earth export | **Frozen.** Their output is imported as a view-only site context. Not ported. Low value for finishing interiors. |
| The 146 kB portal HTML and the in-portal editor | Frozen at the current state; the site root redirects to the app after the MVP |
| Blender renders in CI | Kept; becomes a job type |
| Validation command and CI discipline | Kept and extended to the new document |

---

## 9. Roadmap

Ordered for fastest real value on the real house. Sizes are relative (S ≈ one focused agent session with owner review, M ≈ 2–3, L ≈ 4–6); they are estimates, not commitments.

| Phase | Name | Size | Outcome in one sentence |
|---|---|---|---|
| 1 | Foundations | done | Read-only 2D/3D of the house with provenance |
| 2 | **Correct**: write path and edit by dimension | L | The R07 as-built correction can be done on a phone in minutes and saved |
| 3 | **Finish**: R07 tiles to tiler sheet | L | Options compared, one approved, a tiler-ready sheet set produced — **MVP** |
| 4 | **Share and decide**: partner and contractor front doors | M–L | The partner decides on her phone; the tiler opens a live, scoped link |
| 5 | **Draw and furnish** | L+ | New geometry from scratch; fixtures, furniture, kitchen; whole-house quantities |
| 6 | **Copilot** | M | Evidence extraction, then scoped edit proposals |
| 7 | **Look** | M | Better materials and light, walk mode, render jobs |
| 8 | **Second house and exports** | M | New project from a template; DXF/IFC; as-built dossier |

### Phase 2 — Correct (write path and edit by dimension)

Deliverables:

1. `document/2`: parameter claims with datum; wall graph with types and build-ups; hosted openings; derived rooms and surfaces; migration from `/1`.
2. Importer upgrade: fit the 27 wall polygons to the graph; report any that do not fit as frozen walls.
3. Project as a folder of canonical YAML with byte-stable round trip.
4. Command registry with: set parameter, move wall, move node, move/resize opening, record measurement, make dimension driving, add note.
5. Tools: Select, Move, Dimension/Tape, Note. Live dimension box with expressions and units. Snaps: endpoint, on-face (finished/core), perpendicular, axis.
6. Inspector editing obeying the status rules of 5.6; claim stack visible.
7. Focus scope with breadcrumb; basic command palette.
8. Bottom panel: Problems (four checks), Impact (rooms, areas, openings), History.
9. Local draft surviving reload; save as one atomic commit on a branch plus pull request (existing token flow).

Acceptance criteria:

| # | Criterion |
|---|---|
| 2.1 | **R07 replay:** starting from project values, an operator records the survey readings (S1 = `75+100+90` cm finished, S2/S4 = 422 cm, DR12 750 mm from N1, P12 = 150 mm) on a phone; resulting geometry matches today's as-built model within 0.1 mm; done in under 5 minutes; saved as one change. |
| 2.2 | Every command passes apply/revert identity; a 300-step random command fuzz leaves a valid, round-trippable document. |
| 2.3 | The saved R07 change produces a diff a human can read (only the expected files; no reordering noise). |
| 2.4 | Dragging a wall holds ≥ 50 fps on the reference phone. |
| 2.5 | Editing a measured dimension is resisted and offers exactly the three choices. |
| 2.6 | Impact lists R07, R05, R06 with area deltas before saving. |
| 2.7 | The app no longer needs the Python importer at runtime or in its build. |

### Phase 3 — Finish (R07 tiles to tiler sheet) — MVP

Deliverables:

1. Automatic room elevations with the S1–S4 / N1–N4 convention; unfolded room view.
2. Wall build-ups per side; surfaces including window niche reveals (W05/W06).
3. Tile finish pack: one engine (TypeScript), five existing patterns, start point and rotation edited on the surface; Finish tool.
4. Library v0 in the project: at least six real products from the existing shortlist, with actual sizes, pack data, a price observation with source, and a texture.
5. Package *R07 tiling* with options; compare view; stage field with the Approved and Ordered gates.
6. Measures registry v1: areas, pieces, cuts, boxes, waste, material cost — by surface, room, option, product.
7. Checks: narrow cut, datum mismatch, assumed input, option without product.
8. Sheet generator: surface sheets with cut labels and cut list, unfolded overview, quantities page, version stamp; PDF.
9. Visual baseline: real product textures and lighting good enough to judge a tile on a phone.
10. Decision card view (read-only on the deployed app; the vote is recorded by the owner until phase 4).
11. Stale detection for published sheet sets.

Acceptance criteria:

| # | Criterion |
|---|---|
| 3.1 | Quantities and cut lists for options A, B, C equal the Python engine's on every surface; then the Python tile engine is deleted. |
| 3.2 | The R07 sheet set generates in ≤ 10 s, is vector and true to scale, dimensions from finished faces and named corners, and **the actual tiler confirms he can work from it** — the real acceptance test. |
| 3.3 | Changing the R07 width by 10 mm after publishing flags the sheet set stale within 1 s. |
| 3.4 | Promoting to Ordered while plaster thickness is assumed is blocked, listing the specific assumptions and one action for each. |
| 3.5 | The partner completes an A/B/C comparison on her phone, unaided, in under 3 minutes. |
| 3.6 | Option switch updates 3D in ≤ 300 ms on the reference phone. |
| 3.7 | No hand-edited YAML and no Python were needed for any step of journeys B, C and D. |

**MVP definition:** phases 2 and 3 complete. In words: *the couple chooses the main-bathroom tiles from real options on a phone, and the tiler receives a correct, version-stamped cut plan and order quantity — produced entirely in the new app.*

### Phase 4 — Share and decide

Deliverables: repository split (app / private project); edge Worker (sign-in, git gateway, share links, AI proxy stub); partner front door (decision feed, votes, pins); contractor package page with QR and supersede notice; pins as files; element-level merge; offline PWA with queued sync; proposal review with visual diff.

| # | Acceptance criterion |
|---|---|
| 4.1 | The partner votes and pins from her own phone with no GitHub account. |
| 4.2 | No repository credential exists in any browser storage. |
| 4.3 | A contractor link opens in ≤ 3 s on 4G without sign-in, contains only the package scope, and no prices. |
| 4.4 | Revoking a link takes effect within one minute; a superseded link points to its successor. |
| 4.5 | Two devices editing different rooms offline both sync without conflict; a same-parameter conflict appears as a Problem with both values. |
| 4.6 | Fixed monthly running cost remains zero. |

### Phase 5 — Draw and furnish

Deliverables: Wall, Opening and Place tools; types and instances with overrides; import of existing fixture models; kitchen run assembly; explicit simple constraints; free sections; full survey mode (walking-route checklist, offline); clearance, clash and door-swing checks; paint and flooring finishes; whole-house quantities and budget report; history scrubber; workspace-level library.

| # | Acceptance criterion |
|---|---|
| 5.1 | A six-room plan is drawn from a dimensioned sketch in under 15 minutes on desktop with numeric entry from the keyboard only. |
| 5.2 | The legacy furnished rooms are re-created as type instances; the Python interior generators are archived. |
| 5.3 | `D-CEILING` and `D-ART-DR11` are detected by checks without a hand-written register entry. |
| 5.4 | Survey mode lists the measurements needed to close every open `pending_measurement` decision and works with no network. |

### Phase 6 — Copilot

6a: evidence reading extraction; product capture from a link. 6b: scoped edit proposals.

| # | Acceptance criterion |
|---|---|
| 6.1 | On the real R07 sketch, at least 80% of readings are proposed correctly; none affects geometry before confirmation. |
| 6.2 | The scripted evaluation suite passes at ≥ 85%; guardrail tests pass at 100%. |
| 6.3 | The monthly spend cap cannot be exceeded. |

### Phases 7 and 8

Phase 7: material library, lighting presets, progressive path-traced preview on desktop, Blender render as a job with a run list, phone walk mode. Phase 8: new project from a template with inherited library and checks; project switcher; site context import; DXF/IFC export; as-built dossier.

### What to build first next session

In order; stop at the cut line if time runs out.

1. `document/2` schema: parameter with claims and datum; wall graph; hosted openings. Migration from `/1` tested on the real document.
2. Importer: wall polygons → graph, with a report of unfit walls.
3. Canonical YAML folder serializer with a byte-stable round-trip test.
4. Command registry and three commands — set parameter, move wall, move opening — each with an invertibility test.
5. Live dimension box, Move tool and on-face snap in the plan; inspector edit obeying the status rules.

— cut line —

6. Impact tab (rooms and areas) and Problems v0.
7. Save as one atomic commit plus pull request.

**Definition of done for that session:** on the live app, select P12, type `+52.6`, watch R07/R05/R06 areas change in Impact, undo, redo, reload the page and still have the draft.

---

## 10. Risks and open questions

### 10.1 Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | **Scope.** "The best home-design tool" expands without limit; the bathroom gets tiled before the tool can draw it | High | High | The wedge and the non-goals in section 1; MVP defined by one room and one trade; every phase ends in something used on the real house |
| R2 | **Tool-building displaces the house.** The interesting project crowds out the necessary one | High | High | Acceptance tests are real-world events (the tiler accepts the sheet; the partner decides on her phone). If the tiler is due before phase 3 lands, produce the cut plan with the existing engine and move on. |
| R3 | Wall-graph migration from extracted polygons is messier than expected | Medium | Medium | Frozen-polygon fallback; migrate R07 and its neighbours first; importer reports rather than guesses |
| R4 | Geometry robustness (joins, slivers, near-coincident faces) eats sessions | Medium | High | Integer-snapped topology, property tests, orthogonal-dominant assumption, one tolerance policy |
| R5 | Precision editing on a phone is frustrating despite best efforts | Medium | Medium | Phone optimised for parametric edits and survey; drawing primary on desktop/tablet; test on the real phone every phase |
| R6 | The partner does not adopt it | Medium | High | Her front door is cards, not a tool; test journey B with her at the end of phase 3, before building phase 4 |
| R7 | Privacy: address, plans, photos and prices in a public repository or site | Medium (unknown today) | High | Repository split; resolve open question 1 immediately |
| R8 | Catalogue licensing | Low for private use, high if productised | Medium–High | One-at-a-time capture, links, no redistribution |
| R9 | Free-tier terms change or a vendor disappears | Medium | Low | Stateless Worker with five small functions; git remains the database; everything exportable |
| R10 | AI produces plausible wrong numbers | Medium | High | AI cannot create measured claims; preview always; weakest-status gate before ordering |
| R11 | Single maintainer, agent-written code drifts | Medium | Medium | Small core plus packs; headless deterministic engine; budgets and tests in CI; this document and the schema as contracts |
| R12 | Over-investment in the trust machinery makes simple edits feel heavy | Medium | Medium | Checks never block editing; claims are created automatically by ordinary edits; provenance UI is a dot until asked |

### 10.2 Open questions for the owner (prioritised, seven)

| # | Question | Why it matters | Default if unanswered |
|---|---|---|---|
| 1 | **Is the repository (and therefore the deployed site with the house's address, plans and photos) public, and is that acceptable?** | Privacy and security of the property; determines whether the repository split is urgent | Treat as urgent: split and make the project private in phase 4 at the latest |
| 2 | **Do you accept "correct by dimension, then tiles, then draw from scratch" as the order** — that is, the Wall tool arrives in phase 5, not phase 2? | It is the main trade-off in this roadmap between what is impressive and what is useful now | Yes |
| 3 | **When does the tiler actually start on R07?** | Decides whether phase 3 can be the path for the real cut plan or must be a parallel track | If under about four weeks: produce the plan with the existing engine now, and validate the new sheet against it |
| 4 | **What does your wife want to do herself: only decide from prepared options, or also try things (swap a tile, move a start point)?** | Shapes the partner front door and how much editing must be phone-perfect | Decide and pin; an "explore" mode with product swap only |
| 5 | **How do contractors want to receive things: PDF over WhatsApp, paper, a link? In cm or mm?** | Determines whether live share links are worth a backend at all, and the default sheet style | PDF over WhatsApp, cm, from finished faces; link as a bonus |
| 6 | **Is a small edge backend on a free tier acceptable, and what monthly cap for AI usage?** | Triggers T1–T4; the copilot phase | Yes to the Worker; a low two-digit PLN cap to start |
| 7 | **Kołobrzeg: new build designed from scratch or an existing building, and when?** Related: is this a personal tool, or do you want to keep the door open to offering it to others? | Sets the urgency of draw-from-scratch, site context, multi-project, and how seriously to treat licensing and multi-tenancy | Personal tool; second project in a year; no multi-tenant work |

---

## 11. Deltas against `docs/PROJECT_PLAN.md`

| Topic | Current plan | This document | Reason |
|---|---|---|---|
| Phase 2 content | Drawing, moving, typed dimensions, snapping, constraints, save | Split: *correct by dimension* first (phase 2); *draw from scratch* later (phase 5) | The house exists; correction is the urgent editing job |
| Wall model | Cut polygons | Wall graph with types and build-ups; polygons derived | Editable, joinable, datum-aware |
| Provenance | Per element | Per parameter, as a claim stack with datum and resolution rule | Formalises `as_built.overrides`; enables editor rules and gates |
| Variants | "Variants" via commands | Three separate mechanisms: options (in document), proposals (branch), stages (per package) | Comparison must be simultaneous; a house is not deployed atomically |
| Phase order | Visualisation (4) before documentation and quantities (5) | Quantities and sheets in phase 3; visual polish in phase 7, with a baseline pulled into phase 3 | Value: correct numbers and a tiler sheet beat a prettier render |
| Collaboration | Yjs later | Dropped; element-level merge of saved changes | Two users, no simultaneous editing need |
| Backend | None; token in browser | One stateless edge Worker from phase 4 | Triggers T1–T4 |
| Repository | One repository | App repository + private project repository | Privacy; second house |
| AI | One assistant phase at the end | Two steps: evidence extraction first, edit proposals second | Extraction is the higher-value, lower-risk use |
| Legacy pipeline | Importer and validator until replaced | Explicit retirement points; terrain/garden frozen as view-only context | Avoid maintaining two engines |
| New concepts | — | Work package, stage gates, measures registry, checks registry, shares with staleness, focus scope, survey mode, decision cards | The data-platform patterns that survived evaluation |

---

## Appendix A — Decisions made in this document

| # | Decision |
|---|---|
| A1 | Win a narrow wedge (finishing a real house with real Polish products), not "beat SketchUp" in general. |
| A2 | Parameter-level claims with datum; effective value by resolution rule; claims append-only. |
| A3 | A measured value is a locked driving dimension; status determines edit behaviour. |
| A4 | Derived values inherit the weakest input status; gates read it. |
| A5 | Work package is the unit of options, stage, approval and sharing. |
| A6 | Options in the document; proposals as hidden branches; stages per package; versions as tags. |
| A7 | Shell: six activities, one side panel, inspector, bottom panel, palette; focus scope as the main cognitive-load device. |
| A8 | Three role front doors: workbench, decision feed, package page. |
| A9 | Nine semantic tools; no free-form modelling; live dimension box with expressions. |
| A10 | Visibility by category, state, option and saved views — no user-managed layers. |
| A11 | Wall graph with build-ups replaces cut polygons; rooms and surfaces derived. |
| A12 | One incremental derivation engine; lineage is its dependency record. |
| A13 | Measures and checks are curated registries; no formula language. |
| A14 | Git plus canonical YAML folder is the database; no CRDT; element-level merge. |
| A15 | App and project data in separate repositories; project private. |
| A16 | One stateless edge Worker when a second writer, a share, a secret or privacy requires it. |
| A17 | AI acts only through previewed command proposals, cannot assert measurements, starts with evidence extraction. |
| A18 | Catalogue by one-at-a-time capture with source links; no bulk ingestion, no redistribution of assets. |
| A19 | Legacy Python retired in steps; terrain and garden frozen as view-only context. |
| A20 | MVP = phases 2 + 3: R07 corrected by dimension, tiles chosen, tiler sheet produced. |
