# Backlog additions – standards, catalogue, experience modes, learning, spatial development

Product Owner view, 2026-12-01. Companion to `backlog-additions.csv` (227 stories, same columns as `docs/design/backlog.csv`). Epics continue from E40.
Inputs: `STANDARDS.md` and `rules/*.yaml` (rule packs), research notes 01–05 (esp. the element-catalogue gap list G01–G39), `AUTHORING-MODES.md`, `EXPERIENCE-MODES.md`, `R2-PLAN.md`, `backlog-summary.md`, `system-design.md`.

**Totals:** 227 stories in 23 epics (E40–E62). By release: R3 91 · R4 105 · R5 31. By priority: Must 87 · Should 102 · Could 38. By size: M 134 · S 62 · L 31 (no XL). All `Depends on` IDs exist in `backlog.csv` or in this file.

Decisions applied: Poland first, then EU/EN; WT2026 (Dz.U. 2026 poz. 1579, in force 2026-12-01) is the default legal basis and WT2002T is opt-in per project (art. 102a–102c PB until 2028-03-20, or §394); every component standalone with all inputs optional; authoring by file / YAML / drawing / other interaction / external connector (Import or Live); predefined workflows as an optional overlay; finishes of every kind first-class; site context from Geoportal / Google / OSM; separate heating and ventilation types; new types energy, casework, roofing, site-utilities; structure in the kernel; driveways and parking in site, paths and terraces in garden; a detached garage is a second building model; a classification code on every element.

---

## 1. Epics

| Epic | Goal | Stories | R3 / R4 / R5 | Must / Should / Could |
|---|---|---|---|---|
| E40 Rule engine & legal basis | Evaluate the rule packs (WT2026 default / WT2002T opt-in, PB, planning, PN-HD 60364, PN-EN, practice) on every component with legal basis, confidence and fixes | 21 | 15 / 5 / 1 | 11 / 9 / 1 |
| E41 Structure & thermal envelope in the kernel | Foundations, frame elements, chimneys, railings, ceilings and the thermal envelope as kernel elements of the building model, with every layer | 19 | 14 / 2 / 3 | 10 / 6 / 3 |
| E42 Roof shapes & roofing | Every common roof shape with full build-up, dormers and roof openings, plus a roofing component for covering, accessories and rainwater | 10 | 5 / 5 / 0 | 3 / 6 / 1 |
| E43 Openings in detail | Windows, doors and gates with sash operations, accessories, installation and schedules | 10 | 8 / 2 / 0 | 5 / 5 / 0 |
| E44 Finishes of every kind | Floors, walls, ceilings, façades, trims and build-ups as first-class finishes with layout logic, checks and schedules | 10 | 8 / 2 / 0 | 6 / 4 / 0 |
| E45 Heating (new component type) | Heat sources, emitters, UFH, DHW and fireplaces as a standalone heating component | 10 | 0 / 9 / 1 | 3 / 5 / 2 |
| E46 Ventilation (new component type) | Gravity and mechanical ventilation with airflows, terminals and ducts as a standalone component | 6 | 0 / 6 / 0 | 3 / 3 / 0 |
| E47 Energy (new component type) | PV, batteries, EV charging, earthing and lightning protection as a standalone energy component | 6 | 0 / 5 / 1 | 2 / 3 / 1 |
| E48 Casework (new component type) | Built-in joinery – kitchens, wardrobes, vanities, shelving – as runs with modules | 5 | 0 / 5 / 0 | 0 / 5 / 0 |
| E49 Electrical, low current & safety | Distribution boards, protective devices, circuits, bathroom zones, install zones, low-current and detectors per PN-HD 60364 | 8 | 7 / 1 / 0 | 3 / 5 / 0 |
| E50 Site extensions & site utilities | Plan limits, access, parking, existing context, proposed terrain, several buildings and the site-utilities component | 13 | 0 / 13 / 0 | 7 / 5 / 1 |
| E51 Landscape elements | Hardscape with courses, steps, retaining walls, hedges, light structures, water, outdoor living and garden drawings | 9 | 0 / 8 / 1 | 0 / 7 / 2 |
| E52 Learning layer | Optional popups, predefined schemas from real layers, short animations, self-explaining checks, glossary and guided lessons – value first | 15 | 6 / 7 / 2 | 5 / 6 / 4 |
| E53 Experience modes: Basic & Detailed | One canonical model shown as Basic (quick start) or Detailed (full PAB/PT element set and documents) | 11 | 5 / 6 / 0 | 8 / 3 / 0 |
| E54 Building mode ("The Sims") | A playful way to build on real plot data – neighbourhood, several buildings, walk-through, budget, quests and a construction timeline – on the same real model | 12 | 0 / 9 / 3 | 0 / 9 / 3 |
| E55 Spatial development (planning) | Neighbourhood-scale work: plan ogólny zones, MPZP with plan lines and indices, streets, plot subdivision, massing, sun/view studies and checks of house projects | 15 | 0 / 0 / 15 | 0 / 1 / 14 |
| E56 Authoring modes for every component | File / YAML / drawing / other interaction / external connector for every type and element, all writing the same canonical data | 9 | 8 / 0 / 1 | 6 / 2 / 1 |
| E57 External data sources | Geoportal, BDOT10k, OSM, Google, suppliers and climate data through connectors with Import or Live policies | 9 | 0 / 9 / 0 | 4 / 4 / 1 |
| E58 Predefined workflows | Optional task flows over the connections canvas: guided steps with recommended components, never restricting | 5 | 1 / 2 / 2 | 0 / 3 / 2 |
| E59 Heights & parameters UX | Fast, rule-aware editing of levels, heights and parameters across views | 7 | 6 / 1 / 0 | 3 / 4 / 0 |
| E60 Classification & zones | Classification code on every element, zones and room-type requirement templates | 5 | 4 / 1 / 0 | 2 / 2 / 1 |
| E61 Drawing symbols & annotation kit | Polish drawing conventions for levels, marks, hatches and installation symbols | 6 | 4 / 2 / 0 | 3 / 3 / 0 |
| E62 Projekt budowlany documentation | PZT, PAB and PT deliverables driven by the rule packs' drawing requirements | 6 | 0 / 5 / 1 | 3 / 2 / 1 |
| **Total** | | **227** | **91 / 105 / 31** | **87 / 102 / 38** |
### Epic notes
- **E40 Rule engine & legal basis** is the backbone. It turns the 13 rule packs (760 rules, 218 defaults, 31 drawing requirements) into Problems, defaults, procedure classification and sheet pre-flight. Legal-basis selection (E40-F02) puts WT2026 / WT2002T into the product, including the 2028-03-20 deadline and the pack-diff impact view.
- **E41–E44** close the catalogue gaps in the building itself: structure in the kernel (Option A, G01–G04, G08–G10, G36), roof shapes and the roofing type (G05–G06), openings in detail (G11, G34), and finishes of every kind (G07, G12, G13, ceilings, build-ups).
- **E45–E49** are the services: new types heating, ventilation, energy and casework, plus the electrical and low-current extension of the lighting component (G14–G20). The gas installation stays in plumbing, and the gas connection goes to site-utilities (G17).
- **E50–E51** cover the site and the landscape: MPZP / WZ limits, access and parking, existing context, proposed terrain (earthworks inside site), several buildings, the site-utilities type, and garden elements (G21–G30, G38).
- **E52 Learning layer**, ordered by value: (1) popups and self-explaining checks, (2) schemas generated from the project's real layers, (3) short animations, (4) glossary and guided lessons.
- **E53 Basic / Detailed** keeps one canonical model. Basic hides and generates; Detailed adds the full PAB/PT element set (foundations with all layers, floor on ground, wall and roof build-ups, lintels, ring beams, chimneys, the thermal envelope) and the documents (opis techniczny, zestawienia, PAB and PT sets).
- **E54 Building mode** puts the "Sims" experience on real data: a real parcel and terrain, the neighbourhood, several buildings, a first-person walk, a budget meter, rules as quests and a construction timeline.
- **E55 Spatial development** covers plan area, MPZP, street, parcel set, massing and networks components; sun and view studies; checking a house against the plan; and the workflows "Projekt MPZP", "Koncepcja osiedla" and "Podział działek". It is all Could / R5, except "check my house against the MPZP of my plot" (Should, R5). That check is also partly delivered by E50-F01-S01 in R4.
- **E56–E59** are the cross-cutting UX. Authoring modes for every type: manifest declaration, a YAML tab, schemas, an importer registry and the conformance check that every type is usable with no inputs. Also external data connectors, workflows, and height and parameter editing.
- **E60–E62** cover classification and zones (G31, G32, G37), drawing symbols and the annotation kit (G33, G39), and the projekt budowlany deliverables (PZT, PAB, PT).

### Catalogue gap coverage (05-element-catalogue §16.2)
Every gap G01–G39 has at least one story:

| Gap | Stories |
|---|---|
| G01 | E41-F01-S01 |
| G02 | E41-F02-S01, E41-F02-S02 |
| G03 | E41-F03-S01, E41-F03-S02 |
| G04 | E41-F03-S03 |
| G05 | E42-F01-S01, E42-F01-S02, E42-F01-S03, E42-F01-S04 |
| G06 | E42-F02-S01, E42-F02-S02, E42-F02-S03, E42-F02-S04, E42-F02-S05 |
| G07 | E44-F01-S04 |
| G08 | E41-F04-S01 |
| G09 | E41-F04-S02 |
| G10 | E41-F04-S03 |
| G11 | E43-F01-S01, E43-F01-S02, E43-F01-S03, E43-F01-S04, E43-F01-S05, E43-F01-S07 |
| G12 | E44-F01-S02 |
| G13 | E44-F01-S05 |
| G14 | E48-F01-S01, E48-F01-S02, E48-F01-S03, E48-F01-S04 |
| G15 | E45-F01-S01, E45-F01-S03 |
| G16 | E46-F01-S01 |
| G17 | E45-F01-S09, E50-F02-S05 |
| G18 | E47-F01-S01 |
| G19 | E49-F01-S01 |
| G20 | E49-F01-S05, E49-F01-S06 |
| G21 | E42-F02-S03, E50-F02-S01, E50-F02-S02 |
| G22 | E50-F01-S04 |
| G23 | E50-F01-S02, E51-F01-S01 |
| G24 | E50-F01-S01 |
| G25 | E50-F01-S05, E51-F01-S04 |
| G26 | E51-F01-S05 |
| G27 | E51-F01-S06 |
| G28 | E50-F01-S03, E51-F01-S03 |
| G29 | E49-F01-S08 |
| G30 | E51-F01-S02 |
| G31 | E60-F01-S03 |
| G32 | E60-F01-S04 |
| G33 | E61-F01-S01 |
| G34 | E43-F01-S08 |
| G35 | E41-F03-S04 |
| G36 | E41-F04-S04 |
| G37 | E60-F01-S01 |
| G38 | E50-F01-S03 |
| G39 | E61-F01-S02, E61-F01-S03 |
---

## 2. Proposed R3–R5 plan

Size points (S = 1, M = 2, L = 4): additions R3 171 · R4 209 · R5 74. For comparison, the existing backlog has R1 227 · R2 157 · R3 142 · R4 111. Adding everything to the existing R3 and R4 would double them, so the plan re-scopes the releases. **This needs an owner decision (see §4).**

### R3 – Rules & complete building (+ existing decisions/costs scope)
**Goal:** the model is a complete building (structure, roof, openings, finishes, electrical) and the platform checks it against the selected legal basis and explains why.
**Scope:** the existing R3 (76 stories: backend, sharing, costs, decision boards, variants, PWA) plus the **60 new R3 Musts**: E40-F01..F03 core, E41 (foundations, frame, chimneys, railings, ceilings, U-values), E42-F01 roof shapes and build-ups, E43 openings, E44 finishes, E49 boards / zones / detectors, E52-F01 popups and seed content, E52-F02-S01 build-up schemas, E53-F01 Basic / Detailed framework and default generator, E56 authoring framework, E59 heights, E60 classification and room types, E61 annotation kit. The 31 new R3 Shoulds are a stretch; whatever does not fit moves first in line to R4.
**Pull forward from the existing R4 into R3** (dependencies of new R3 stories): E24-F01-S01 / S02 (geo-reference, plot boundary – needed by the boundary-distance rules, E40-F01-S05) and E32-F01-S01 (importers as commands – needed by the importer registry, E56-F01-S04).
**Exit criteria:**
1. All 13 packs load, and evaluating them on the reference house takes < 1 s. Each Problem shows severity, confidence, legal basis and a fix.
2. Switching WT2026 ↔ WT2002T shows the pack-diff impact view. A WT2002T project with an application date after 2028-03-20 is blocked.
3. A Basic-mode house opens in Detailed mode with generated foundations, lintels, ring beams and build-ups marked *assumed*, without redrawing.
4. Every element carries a classification code, and every type passes the "usable with no inputs" conformance test and offers a YAML tab.
5. The "Dowiedz się" popups cover the 40 seed topics, and build-up schemas are generated from the real layers.

### R4 – Services, site, permit documents & Building mode
**Goal:** a permit-ready single-family house design (PZT + PAB + PT basics) on a real plot, with services, and the playful Building mode on the same model.
**Scope:** the existing R4 (52: site, garden, AI assistant, IFC / DXF exchange, renders) plus the 105 new R4 stories plus the R3 spill. We recommend splitting it into two milestones:
- **R4a – Design-complete:** E45 heating, E46 ventilation, E47 energy, E49-F01-S08, E50 site and site-utilities, E57 external data (Geoportal EGiB / MPZP / KIUT / NMT, BDOT10k / OSM, climate), E53-F02 Detailed documents, E62 PZT / PAB, E40-F03-S03 drawing requirements, E42-F02 roofing.
- **R4b – Experience:** E54 Building mode, E52-F02..F04 schemas / animations / lessons, E58 workflows, E48 casework, E51 landscape elements, E61 remaining symbol sets, E40-F04 rules hub and verification workflow.
**Exit criteria:**
1. The parcel, terrain and planning layers come from Geoportal. The house, a detached garage (second building model) and the utilities are placed, and the pl-planning and WT site rules pass or are waived.
2. The PZT (1:500, 0.01 m) and the PAB set pass the drawing-requirements pre-flight, and the opis techniczny states the legal basis.
3. Heating (source, emitters, UFH), ventilation (gravity or MVHR with balance), PV and electrical boards are designed with their rules evaluated.
4. In Building mode a new user places a house on a real parcel, walks through it and sees the budget meter and rule quests within 15 minutes.

### R5 – Neighbourhood & play
**Goal:** go beyond one plot (spatial development) and finish the playful and learning experience.
**Scope:** the existing R5 (17) plus the 31 new: E55 spatial development (plan area, MPZP, street, parcel set, massing, networks, studies, three workflows, APP / GML exchange), E54 construction timeline and touch controls, E52 physics clips and progress, E41 framing / ramps / EP estimate, E40-F01 EU / EN jurisdiction layering, E51 pools, E58 user workflows, E56 voice / photo capture.
**Exit criteria:**
1. A small estate concept (streets, 10+ parcels, massing) is drafted, and its sunlight and indices are computed.
2. A house project is checked against an MPZP with a pass / fail report per plan parameter.
3. The construction timeline plays from the model.

---

## 3. Critical path for the additions
1. **E40-F01-S01 → S02 → S04** (pack loader → evaluator → Problems with confidence). Everything that checks or explains depends on these.
2. **E40-F02-S01** legal basis: small, but every legal result depends on it. Do it in the first R3 sprint.
3. **E41-F01-S01 (footings) → E53-F01-S03 (default generator) → E53-F01-S04 (Basic → Detailed)**: the longest chain in R3 (L + L + M).
4. **E56-F01-S03 schemas → S02 YAML tab / S05 forms**. Every new type (E45–E48, E50-F02) builds on the scaffold plus schemas, so the new types can be built in parallel in R4.
5. **E57-F01-S01 connector framework → EGiB / MPZP / NMT → E54-F01-S02 real-parcel start**: the Building mode depends on the data connectors.
6. **E52-F01-S03 content format** comes before any learning content, schema or animation.

---

## 4. Items needing owner input
1. **Release re-plan:** accept "R3 = existing R3 + new R3 Musts" and the R4a / R4b split? Alternatively, move the existing R3 collaboration scope (backend, share links, decision boards) after "Rules & complete building".
2. **Pull-forward:** move E24-F01-S01 / S02 (geo-reference, plot) and E32-F01-S01 (importers as commands) from R4 to R3?
3. **Cheap-now candidates for R2:** the classification field on elements (E60-F01-S01; the catalogue rates it "cheap now, expensive later") and the opening-type schema v2 (E43-F01-S01, a breaking change to TypeLibrary). Should they be added to R2 as additive contract changes?
4. **Practice severity defaults:** slip resistance (R10 in bathrooms) and other practice rules are warnings. Confirm that no practice rule may ever block issued sheets.
5. **Google 3D tiles:** Live only, with the user's own API key and off by default (E57-F01-S06). Confirm, or drop it in favour of BDOT10k / OSM only.
6. **Spatial development priority:** keep the whole of E55 as Could / R5, or raise "check my house against the plot's MPZP" (E55-F02-S04) to R4?
7. **Learning content:** who writes and reviews the 40 seed topics (E52-F01-S04) and the 200-term glossary? Is AI-drafted content plus owner review acceptable?
8. **Units on sheets:** cm on plans and mm on details by default (E59-F01-S07)?
9. **Verification of WT2026 rows marked *verify*** (20 rows, see `STANDARDS.md` §8): do it before E40 ships them as hard checks, or ship them as warnings with the "Do weryfikacji" badge (the current policy)?

---

## 5. Definition of Ready / Done additions
- **Ready:** a rule-checking story names the rule ids or packs it evaluates. A new type story names its manifest `authoring` modes and confirms that all its inputs are optional.
- **Done:** new element kinds have a classification default and a learning-topic stub. Rules on new attributes are declared in the component vocabulary. PL / EN strings exist for every rule message the story surfaces.
