# AEC / BIM / Home-Design Feature Inventory (late 2026)

**Purpose:** a domain-analyst inventory to scope "my-house", a browser platform for designing and finishing one single-family house: architecture, interiors and landscape. Its platform and UX follow Power BI Service / Microsoft Fabric: workspaces, items, and items linked to each other.
**Date of research:** 30 Nov 2026.
**Method:** web search plus direct reading of vendor release notes, help pages, app-store listings and trade press (AEC Magazine, Architosh). Each source used is listed at the end.

**Confidence markers used in this document**
- No marker: confirmed on a page I opened during this research (2025–2026 sources).
- **[est.]**: long-established product behaviour I know from the domain but did **not** re-confirm on a 2026 page in this pass. Treat it as very likely, not verified.
- **[unclear]**: the source was vague or silent. Do not build a requirement on it without checking.

---

## 0. Executive findings

1. **Desktop BIM is turning into a cloud-connected "assistant + data" platform.** Revit 2027 ships *Autodesk Assistant* (Tech Preview). It can query the model, create views and schedules, edit parameters and manage rooms. In 2027.3/2027.4 it gained a *Revit Public MCP Server* and *DynamoMCP*, so external AI clients (Claude Desktop, Cursor) can read and write the model and build Dynamo graphs from a prompt. AI edits are labelled in Undo and logged in the journal. Archicad 29 has an AI Assistant (beta) that filters and highlights elements. Rhino 9 lets Claude, Codex or local models connect to an open Rhino/Grasshopper document, limited to tools the user permits. SketchUp AI adds an assistant and "Generate Object". **Implication:** an MCP-style tool surface over the my-house object model is now table stakes. The safety pattern to copy is permissioned tools, labelled undo, a run log and a stop button.
2. **Browser-native challengers have proven the Figma pattern in AEC.** Arcol offers multiplayer, live-synced presentation "Boards", metrics and an editable history graph. Snaptrude has an AI agent that runs plan, then approve, then execute. Rayon is a Figma-like 2D CAD that is moving into 3D, with an agent that turns PDFs into drawings. Forma Building Design is browser schematic design with sun/daylight/carbon analysis and a live link to Revit. None of them covers the full span from survey to tile cut list.
3. **The connector paradigm already exists and works.** Grasshopper and Dynamo use typed-port node graphs. Speckle stores versioned *objects* (not files) in models inside projects inside workspaces, with connectors to about 20 apps, Power BI and Fabric, and *Automate* functions that run on every new version. Archicad and Grasshopper have a bidirectional live connection. Fabric's own lineage view (items as cards, upstream/downstream, impact analysis) maps almost one-to-one onto "a house as a graph of linked items".
4. **Home tools win on automation and catalogues, not on rigour.** Chief Architect has auto roofs, auto framing, NKBA cabinets, materials list with costs and electrical auto-placement. Cedreo has auto roofs and a cloud render in under 5 minutes. Homestyler and Planner 5D lean on AI (stager, planner, render, restyle) and large furniture libraries. Their weak spots are openBIM, real phasing, parametric control and proper documentation.
5. **Tile and finish layout is badly served by general BIM.** Dedicated tools exist: Maticad DomuS3D/TilePlanner, NedGraphics Tiling, Coohom/Homestyler tile tools. They offer patterns, gap/joint, start point, rotation, borders and quantity with waste %. Revit, Archicad and SketchUp have nothing comparable natively **[est.]**. This is a clear differentiation opportunity for my-house.
6. **Phone scanning is commodity; scan-to-BIM is a service.** magicplan, Polycam (RoomPlan, LiDAR, splats, DXF) and RoomSketcher capture the space. Canvas, now **Twindo**, sells human-assisted 2D/3D as-builts per square foot.
7. **openBIM is in transition.** IFC 4.3.2 is the near-term requirement (Archicad 29 supports IFC 4.3). IFC5 "is still taking shape", aiming at modular, API-based, cloud exchange aligned with IDS and bsDD. BCF is the openBIM issue format and has both a file form and an API form.

---

## 0.1 Cross-cutting: node and connector paradigms (priority topic)

The owner wants components that are created independently and integrated through connectors, with no forced order. Five reference implementations exist, each at a different granularity.

| Paradigm | Unit of composition | Connection mechanism | Order/coupling | What to borrow |
|---|---|---|---|---|
| **Grasshopper (Rhino)** | Component with typed input/output *parameters* | Wires carry data; data is structured as *data trees*, "an ordered collection of lists", each list addressed by a path such as {2;4;6} | Dataflow: recomputes downstream when inputs change; left-to-right is convention, not a requirement | Typed ports; item/list/tree matching; the **component taxonomy 1:1, 1:N, N:1, N:N** from McNeel's data-tree guide |
| **Grasshopper 2 (Rhino 9 beta)** | Same, rewritten | Components run in parallel on all CPU cores; long solves can be cancelled; **clusters can feed results back into themselves** (loops); "values carry their own level, zone, or layer through a definition, so no extra wires are needed"; GH1 components work on the GH2 canvas | Dataflow plus feedback loops | **Metadata travels with values** (a wall knows its level/zone without extra wiring). Cancellable, parallel solves |
| **Dynamo (Revit)** | Node (incl. Code Block, Python) | Wires between ports; Node Autocomplete suggests compatible nodes per port, with ghosted previews (3.6) | Dataflow; graph runs once per batch of edits (4.2.2) | Port-aware autocomplete; frozen groups; **AI builds the graph from a prompt (DynamoMCP)** |
| **Generative Design in Revit** | *Study type* = a Dynamo graph | Inputs, then outcomes ("design alternatives that you can explore") | Batch exploration | Turn any graph into an explorable option space |
| **Archicad ↔ Grasshopper Live Connection** | Grasshopper definition driving Archicad elements | "Bi-directional connection – no need to export/import file"; real-time feedback in both apps | Live coupling of two apps | Proof that a parametric graph can drive native BIM elements |
| **Rhino.Compute** | Grasshopper definition as service | Stateless REST API, now also on Linux servers (Rhino 9) | Headless | **Run graphs server-side** in a browser product |
| **Speckle** | Object (schema + properties) inside a model version | Connectors publish and load objects; "objects are linked by typed relations covering containment, connectivity, and systems"; `applicationId` keeps source identity; geometry stored as binary SGEO | Each change makes a **version**; any app can load any version | Object-level versioning; source-ID preservation; federation across apps; **Automate** runs a function on each new version of a chosen model |
| **Fabric lineage** | Item (card) inside a workspace | Upstream/downstream edges; impact analysis | Any order; dependencies are discovered, not imposed | The UX shell: workspace canvas, item cards, highlight lineage, impact analysis |

**Synthesis for my-house:** model the house as a **graph of independently created items** (Site, Survey Scan, Building Model, Room Finish Spec, Tile Layout, Kitchen, Planting Plan, Cost Estimate, Render Scene, Sheet Set). Each item exposes **typed ports**: for example, a Tile Layout *consumes* "wall surfaces + openings" and *produces* "cut list + quantities". Items connect through **connectors**, which are versioned subscriptions to another item's outputs, as in Speckle. They can be created in any order. An unconnected port simply shows "no source". When an upstream item changes, its dependants are flagged stale and can be recomputed, which is Grasshopper semantics at item scale. Fabric-style lineage and impact views make this understandable.

---

## 1. Site and survey

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Geolocation from address/map | Revit 2027.3 *Draft Geolocation* (Forma Connected Client, Tech Preview); Forma Building Design | Enter an address or pick a map point; a custom coordinate system is created and saved to the Survey Point (lat/long, rotation, elevation). Forma sets up "a geolocated site with automatic contextual data" | Correct sun, north and context with zero surveying knowledge |
| Context import (terrain, buildings, parcels, roads) | Forma → Revit 2027.4 selective conversion; Forma Roads | Convert only the terrain/building/parcel/road items you need; the rest stays as reference. Roads load as a coordination model following topography | Neighbour massing and roads for setbacks and access |
| Terrain solids | Revit Toposolids (2026) | Solid terrain with sub-divisions, recessed sub-divisions, cut voids; point limit 20k by default (50k configurable); Civil 3D link | Real cut/fill and layered ground |
| Terrain relative to building | Chief Architect X17 | Terrain elevation defined relative to subfloor using a marker | Home-builder-friendly datum handling |
| Terrain from data/sculpt | Realtime Landscaping Architect | Import elevation data, height grids/maps, height painter, grade areas/paths, contour lines | Quick, visual terrain shaping for gardens |
| Plot boundaries / parcels | Forma (parcels as context data); Vectorworks Site Modeling **[est.]** | Parcel geometry from context data or survey | Setback and coverage checks |
| Point clouds | SketchUp Scan Essentials (2026) | Scene Manager for point-cloud visibility, Texture Projection, Surface Mesh tools, reset to original georeferenced coordinates | Model existing house or plot over real scan data |
| Mesh from reality capture | Revit ReCap Pro Mesh plugin (2026) | Add mesh data, toggle layers, create families from linked mesh | Use photogrammetry meshes directly in BIM |
| Phone LiDAR/AR room scan | magicplan; Polycam; RoomPlan-based apps | magicplan: AR/LiDAR scan, Autoscan detects partial walls (2026.31), objects, photos, notes, 360° panoramas. Polycam: LiDAR floor-plan layers, RoomPlan multi-storey capture | Existing-condition plans in minutes |
| Photogrammetry / Gaussian splats / drone | Polycam | Models from photos/video, Gaussian splats, drone capture for roofs and site; exports OBJ, DAE, FBX, STL, DXF, PLY, ESX | Exterior and site capture without a surveyor |
| Scan-to-CAD service | Canvas → **Twindo** | Scan with LiDAR iPhone/iPad; order 2D drawings (from $0.18/sqft) or 3D as-builts / measurement reports (from $0.26/sqft). Output formats are not listed on the page **[unclear]**; reviewers mention Revit models | Survey-grade output without owning BIM skills |
| Measure/annotate on scans | Polycam | Measure, annotate, crop, rescale, label; volume tool | Check dimensions remotely |
| PDF underlay scale + trace | Revit (Insert > Import PDF, then Align + Scale graphically); Cedreo (JPG/PNG/PDF/DXF/DWG backgrounds to trace); Rayon (DWG/PDF import; AI agent converts PDFs into editable drawings) | Import as raster underlay, calibrate by picking two known points, trace with snaps | Start from the architect's PDF (e.g. the owner's *Projekt budowlany* PDF) |
| AI floor-plan recognition | Planner 5D (AI floor plan recognition; B2B API); Rayon agent | Image/PDF plan → editable walls/rooms | Removes tedious redraw |
| Design over photo / satellite | Realtime Landscaping Architect | Design over a photo, overlay or satellite image | Garden design from a photo of the actual yard |

**Implication for my-house.**
**MVP:** a *Site* item with address-based geolocation, north and sun. A calibrated **PDF/image underlay** (two-point scale, rotate, opacity, lock) for tracing the existing construction drawings. Manual plot boundary polygon with setbacks. Simple terrain from contour lines or a spot-height grid.
**Should:** import phone scans: RoomPlan USDZ/JSON (exact formats to verify), magicplan/Polycam DXF/OBJ, point-cloud PLY as a reference layer. AI "PDF plan to walls" recognition. Context buildings and roads from open map data.
**Could:** Gaussian-splat viewing as context, drone photogrammetry import, survey-grade toposolid with sub-divisions, ordering a scan-to-BIM service.
Make *Survey Scan* and *Site* separate items. A Building Model connects to the Site's coordinate system through a connector, so the house can be designed before the survey exists and snapped to it later.

---

## 2. Building modelling

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Levels and grids | Revit, Archicad **[est.]** | Named datums; elements hosted to levels; heights propagate | Change a storey height once |
| Layered compound walls | Revit, Archicad (composites/complex profiles) **[est.]**; Revit 2026 adds **customisable layer priority** for walls, floors, roofs | Wall type = ordered layers (structure, insulation, finish) with functions and priorities that drive joins | Correct thicknesses, U-values, finish quantities |
| Wall creation shortcuts | Revit 2026 (walls by room or by segment); Revit 2027 (walls hosted on walls) | Pick a room to wrap walls; host a wall on another wall | Faster finish/lining walls (e.g. tile backer layer) |
| Slabs/floors | All BIM; Revit copy/paste points and lines for floors/roofs/toposolids (2026) | Sketch-based slabs with layered types | Floor build-ups per room |
| **Auto roofs** | **Chief Architect** (gable, hip, shed, gambrel, mansard, per-eave settings, dormers, skylights, ridge caps, auto-rebuild); **Cedreo** (roofs and valleys generated automatically, dormers) | Roof derived from exterior walls with per-edge pitch; rebuilds as walls move | The single biggest time-saver for houses |
| Roof framing | Chief Architect (auto framing of floors, walls, ceilings, roofs, trusses; shoe plate option; EasyFrame export) | Framing generated from the model | Timber quantities |
| Stairs/railings | Chief Architect (auto L/U, winders, wrap-around, ramps by slope, display on floor above); Forma Building Design (adaptive stairs keep consistent risers when floor heights change; conflict flags); Revit 2027 (tread numbering via type) | Rule-based stair generator between levels | Code-compliant stairs without manual maths |
| Columns/beams | Revit, Archicad **[est.]** | Structural families on grids | Structure for open-plan houses |
| Openings | Archicad 29: direct input of openings in section/elevation (rect/circle/polygon, numeric depth); Chief X17: library objects (skylights, recessed lights) cut holes in roofs, floors, walls, ceilings | Void elements hosted to walls/slabs | Penetrations for skylights, ducts, niches |
| Parametric doors/windows | Revit families **[est.]**; Vectorworks 2026 **door/window assembly tool** combining doors, windows, panels into one parametric object; Archicad GDL library **[est.]** | Families with type and instance parameters | Real product sizes; schedules stay correct |
| Rooms/zones | Revit rooms, Archicad zones **[est.]**; Forma unit-level GFA/NFA | Bounded spaces carrying name, area, finishes | Area tables; finish-per-room logic |
| Curtain walls | Revit, Archicad **[est.]** | Grid + panels + mullions | Large glazing / winter garden |
| **Phases** (existing / demolition / new) | Revit phasing ("Revit tracks the phase in which views or elements are created or demolished"; phase filters control what appears in views and schedules); Archicad 29 renovation status now applies to sections, elevations, interior elevations, details, worksheets | Each element has created/demolished phase; views filter and style by status | Renovation and as-built vs proposed drawings |
| **Design options / variants** | Archicad Design Options (options, sets, combinations; view-based; merge chosen option into main model; option-based graphic overrides; schedules per option); Revit Design Options (more consistent views in 2027) | Alternatives coexist in one model; views pick a combination | Compare kitchen A vs B or roof variants without file copies |
| Schematic layouts & facades | Forma Building Design (plans and modular facades in a few clicks, update across views, groups of windows/doors/balconies) | Rule-based layout objects | Fast early design |
| Free-form + history | Arcol (lofts, push/pull, sweeps, Booleans, editable history graph); Rhino 9 SubD | Feature-history graph | Non-orthogonal architecture |
| Ready residential content | Revit 2026.2 Residential Content Pack (100+ families incl. barn doors, kitchen casework, bathroom fixtures, fireplaces) | Downloadable library | Out-of-box house content |

**Implication for my-house.**
**MVP:** levels; layered wall/slab/roof *types* with layer functions and join priority; doors and windows as parametric types driven by real dimensions (the owner has window and door specification PDFs); rooms with automatic area; **auto-roof from footprint with per-edge pitch**; a stair generator with riser/tread rules; openings.
**Should:** **phases** (existing/demolished/new, minimum three statuses with view filters) and **design options as first-class variants**. Branch a part of the house (kitchen, roof) and compare. This maps naturally onto Fabric-like item versions. Curtain walls, beams, columns.
**Could:** framing generation, SubD/free-form, facade modules.
Treat element *types* (wall types, window types) as shareable **library items** in the workspace, consumed by the Building Model through connectors. Changing the type updates every model linked to it, the way Fabric semantic models are shared across reports.

---

## 3. Views and documentation

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Plans/sections/elevations from one model | All BIM; Forma section slicing from the elevation minimap; Rayon beta 3D (plans/sections/elevations update from 3D) | Live views cut from the model | Always-consistent drawings |
| Interior elevations / wall unfoldings | Archicad Interior Elevations **[est.]** (renovation status now applies to them in AC29); DomuS3D "technical prints of plans and elevations" (unfolding not stated **[unclear]**) | Automatic room-perimeter elevations | Essential for tiling, kitchens, electrical heights |
| 3D views, cameras, scenes | SketchUp scenes (undoable updates in 2026); Chief walkthrough keyframes | Saved camera + style + visibility | Repeatable presentation views |
| View templates | Revit: apply/create/manage templates; templates control visibility/graphics, scale, shadows, phase status; changing a template updates every view using it; temporary view properties | Named bundle of view settings | Consistent drawing style across sheets |
| Sheets/layouts | Revit (View to Sheet positioning/automated placement 2026; title-block scale override); Chief (drag views from Project Browser to layout pages; multi-page sets with revision tables); SketchUp LayOut (new Trim/Extend/Fillet/Chamfer; Architecture scrapbooks; per-page DWG export) | Viewports on title-block sheets, live-linked | Permit- and contractor-ready sets |
| Dimensions | Chief X17 dimensions auto-pick electrical items by type; Cedreo auto-dimensioning | Associative dimensions | Fewer errors on site |
| Annotation/tags/keynotes | Revit 2027 rule-based numbering, Isolate Annotations (2027.3); Archicad 29 keynote formatting, master layout keynotes | Tags read element data | Labels never out of date |
| Revisions | Chief revision tables; Revit revisions **[est.]** | Revision clouds + table | Track changes to issued drawings |
| PDF/DWG export | Revit background PDF export (2026.2); LayOut pages as separate DWGs; SketchUp 3D DWG export keeps section planes | Batch export | Share with builder |
| PDF page replacement | Archicad 29 *Replace PDF Pages* (update one page of a linked multi-page PDF) | Linked PDF management | Keep consultant PDFs current |

**Implication for my-house.**
**MVP:** live plan/section/elevation/3D views generated from the model. **Automatic interior elevations per room wall**, which the tile, kitchen and electrical workflows depend on. Dimensions, room tags, area labels. A *Sheet Set* item that places views on title-block sheets and exports PDF.
**Should:** view templates ("Permit", "Electrical", "Tiling", "Client"), phase-aware styles, revision tracking, DWG export, keynotes and tags driven by data.
**Could:** rule-based numbering, PDF page replacement, construction-detail libraries.
In Fabric terms, a *View* is like a report visual on a dataset: model it as a lightweight item bound to the Building Model by a connector, and allow many sheets per model.

---

## 4. Interiors

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| PBR materials & editing | Chief X17 (Substance files into Material Builder; interactive 3D scale/rotation/origin; anisotropic; emissive; animated water); SketchUp 2026 (invert roughness map) | PBR maps; placement tools | Realistic finishes |
| **Tile layout** | **Maticad DomuS3D / TilePlanner** (complex tiling installs; material amount with **waste %**; manufacturer library updated daily; plans + elevations); **NedGraphics Tiling** (herringbone, basket weave, windmill, checkerboard, petal, custom/combined patterns; offset/gap settings; usage in m²/ft²); **Coohom/Homestyler** (grid scheme + pattern; **Gap**; **Add Start Point**; Rotate; chair-rail/border at height); Chief X17 (custom tile materials with grout colour change) | Surface → pattern → joint → start point → cut → quantity | Exact cut list and box count; fewer site surprises |
| Cabinetry/kitchens | Chief Architect (parametric framed/frameless/curved cabinets, countertops, backsplashes, NKBA display/dimensioning; X17: box material thickness, under-counter appliances with counter, built-in appliance offsets); Archicad 29 (parametric cabinets up to five drawers); IKEA planners (METOD/ENHET/KNOXHULT: place oven/hood/fridge first, choose room shape, add floor/wall/high cabinets, worktops, save named copies, book specialist; design locks once ordered) | Rule-based cabinet runs on walls | Buildable kitchens with real modules |
| Bathrooms | Revit residential pack (bathroom fixtures); DomuS3D bathroom/tile focus | Fixture families + tile | Complete wet-room design |
| Furniture libraries & brand catalogues | Homestyler (Model Library; "For Brands & Retailers"); Planner 5D (linked furniture shop; enterprise Product Configurator); DomuS3D (thousands of items, updated daily; upload own tiles/models); Rayon libraries; Chief libraries | Catalogue objects with SKUs | Real products, priced and orderable |
| Lighting design | Chief X17 (dim lights at switches / Adjust Lights; emissive maps); Realtime Landscaping lighting library; Vectorworks Spotlight (MVRxchange; entertainment-oriented) | Light objects with photometry/intensity | Mood and functional lighting |
| Electrical & plumbing points | Chief (lights, switches, outlets, wiring, circuits; auto GFCI in kitchens/baths; ganged boxes); see §11 | Point objects with heights, circuits | Electrician-ready plan |
| Colour schemes / moodboards | Homestyler AI Moodboard; Planner 5D mood boards and AI palettes; Arcol Boards (mood images + live 3D + data) | Boards linking images, swatches, live views | Align with partner and client before modelling |
| AI furnishing/restyling | Homestyler AI Stager/Decor/Painter/Texturer; Planner 5D AI Studio (furnish empty plans, restyle keeping structure, repaint/remove items in a render) | Diffusion/agentic generation | Quick variants to discuss |

**Implication for my-house.**
**MVP:** PBR material library; finishes assigned per room surface (floor, each wall, ceiling). A **Tile Layout item**: choose surfaces (from interior elevations or the floor), tile size, pattern (grid, offset/running bond, herringbone, at least), joint width and colour, **start point / alignment** (centre, corner, axis of an opening), rotation, borders/listello at height, auto-cut around openings, **cut list + tile count + boxes with waste %**. A parametric cabinet run tool for kitchens. Electrical and plumbing points with mounting heights.
**Should:** brand catalogues (tiles, sanitaryware, IKEA-like modular cabinets) with SKU, price and link. Moodboard item linked to materials and views. Lighting with switch groups.
**Could:** AI restyle/furnish, product configurators, waterjet/mosaic patterns, a direct IKEA order basket.
Tile layout is where my-house can beat every incumbent. Make it a connector-driven item: input surfaces from the Building Model, output quantities to the Cost item and a drawing to the Sheet Set.

---

## 5. Landscape

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Planting with data | Vectorworks Landmark 2026 (Plant Style Manager spreadsheet workspace with batch edit; Copy External Data pulls spread, height, images from partner nurseries; Create Plant Styles from List; redesigned Plant tool for hedges; Existing Tree tool with 8-direction canopy) | Plant *styles* with data, placed as instances | Accurate plant schedules and growth |
| Plant libraries | Realtime Landscaping (6,000+ plants with age and season); Chief (4,000+ plants, hardiness-zone filter); Homestyler AI Planter | Library + seasonal/age visuals | See the garden in 5 years and in winter |
| Terrain grading | Landmark 2026 Grade object (tangent, arc, cubic, Bezier, terrain-following polylines; elevation Data Tags incl. above sea level); Realtime Landscaping grading and contours | Grade objects modify a site model | Drainage and level patios |
| Hardscape | Landmark hardscape (offset from the drawn line); Realtime Landscaping decks, fences, gates, pools with infinity edges, spillways; Chief driveways, sidewalks, retaining walls, fences, decks | Path/area objects with build-ups | Terraces, paths, driveway quantities |
| Irrigation | Realtime Landscaping (sprinkler lines, heads with spray angle and radius); Chief (sprinkler layouts); Landmark has had dedicated irrigation tools in earlier versions **[est.]**; Landmark 2026 adds irrigation/maintenance plant fields | Heads + pipes + zones | Watering plan for the installer |
| Sustainability metrics | Landmark/Vectorworks 2026 Sustainability Dashboard (embodied carbon, Urban Greening Factor, biomass density, Biodiversity Net Gain) | Live metrics from model data | Greener garden, compliance where required |
| Garden furniture/lighting | Realtime Landscaping (landscape, accent, string, strip, pool lights; animated characters); Chief libraries | Library objects | Complete outdoor scenes |
| Estimates | Realtime Landscaping project material list with total cost | Aggregated quantities | Budget the garden |

**Implication for my-house.**
**MVP:** a *Landscape* item linked to the Site. Planting from a library with mature size; areas (lawn, beds, gravel) with materials; paths and terraces; fences; simple grading by spot heights; a plant schedule.
**Should:** seasonal and age display, an irrigation layout (heads, radius, zones), garden lighting, quantities into Cost.
**Could:** nursery-data import, sustainability metrics, pools/ponds.
The landscape item should consume the Site terrain and Building footprint through connectors, so it can be drafted before the house is final.

---

## 6. Data and quantities

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Schedules | Revit (panel schedules browser organisation; Assistant creates schedules; 2027.3 plain-language edits to filters, grouping, sorting); Archicad 29 schedule formatting (background colours, rule-based styling, units/custom text); Vectorworks worksheets (ribbon, slicing, pinned headers) | Tables bound to model categories | Door/window/finish lists that never drift |
| Quantity takeoff & materials list | Chief (auto materials list with unit costs, markup, labour; whole plan or area); Realtime Landscaping material list; DomuS3D tile quantity + waste % | Aggregation from element geometry and types | Know what to buy |
| Cost estimating | Chief; Arcol (cost per unit/floor); Planner 5D Home Repair Estimator; magicplan price lists & estimates (Xactimate integration) | Unit price × quantity | Budget control |
| Area metrics | Forma (unit GFA/NFA, function breakdowns); Arcol (FAR, unit counts, parking) | Live metrics panel | Permit and value checks |
| Energy / carbon | Revit 2027 material Carbon parameter; Forma Carbon Insights (embodied + operational; 2027.4 adds 50/60/100-year lifespans); Forma total carbon (US only) | LCA from material quantities | Lower-carbon choices |
| Daylight / sun | Forma sun hours, daylight potential; Revit 2027.4 Daylight Potential heatmap; Chief sun-angle shadows and time-lapses | Simulation on façade/rooms | Window sizing, comfort |
| Wind/microclimate | Forma via Connected Client (wind, microclimate heatmaps in Revit canvas) | Cloud CFD | Terrace placement (relevant on the Baltic coast) |
| Code/model checks | Archicad 29 AI Assistant filters elements by criteria (e.g. doors under 36"); Revit Model Analytics (model health); Speckle Automate validation functions; Snaptrude Agent to firm standards | Rule queries over model data | Catch errors early |
| BI over BIM | Speckle → Power BI / Fabric / Databricks / Snowflake | Model objects become tables | Dashboards over the house: costs, areas, finishes |

**Implication for my-house.**
**MVP:** schedules (rooms, doors, windows, finishes, tiles) as live tables; a *Bill of Quantities* item aggregating from all connected items; a *Cost Estimate* item with a user price list (PLN) and totals by trade/room; a sun/shadow study.
**Should:** semantic-model-like **data model over the house**: the platform's Fabric heritage makes the house's data queryable with Power-BI-style visuals and export. Simple rule checks (min door width, stair rules, room heights per Polish WT 2021 — to verify), carbon per material.
**Could:** daylight factor, energy certificate estimate (Polish *świadectwo charakterystyki energetycznej* — scope to verify), wind.

---

## 7. Visualization

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Real-time rendering | Chief X17 PBR with real-time DLSS denoising; Twinmotion 2026.1 (Lumen; terrains contribute to GI; autosoft edges); Revit Accelerated Graphics (production in 2027) | GPU raster/RT hybrid | Instant feedback |
| Path tracing | Twinmotion Path tracer; Chief GPU ray tracing | Physically based offline | Photoreal stills |
| Cloud render | Cedreo (photoreal in under 5 minutes, cloud engine); DomuS3D V-Ray with background Render Manager | Server-side render queue | High quality on any laptop/browser |
| **AI render** | SketchUp AI Render (model + prompt; reference images, inpainting, negative prompts; edit colours, materials, entourage); Archicad AI Visualizer 2.0 (creativity slider, paintbrush, image/material references, seamless textures); Homestyler AI Render/Animator; Planner 5D AI Studio; Rayon AI rendering studio; Rhino 9 presentation display mode | Diffusion conditioned on model views | Mood images in seconds |
| VR/AR | Chief VR headset viewing; Planner 5D AR projecting and visionOS; Realtime Landscaping Oculus support (older) | Headset/phone | Feel the space |
| Walkthrough video & 360 | Chief (keyframes, freeze frames, timestamps; 360° up to 8192×4096); Realtime Landscaping camera paths; Planner 5D videos/360/flyovers; RoomSketcher Live 3D, 3D photos, 360 views; Homestyler video rendering | Camera path animation | Share with family/builder |
| Sun/shadow | Chief sun & shadow time-lapse from a stationary walkthrough; sun angle from a selected frame | Animated sun position | Garden and terrace planning |
| Viewer apps | BIMx (cut planes, parallel projection); SketchUp share-by-link viewers who can navigate, measure, comment | Lightweight web/mobile viewer | Non-designers can review |

**Implication for my-house.**
**MVP:** a fast WebGL/WebGPU real-time PBR view with sun position from the Site geolocation; saved cameras; shareable link viewer.
**Should:** cloud path-traced stills (queue as a *Render* item with history); **AI render from a saved camera with prompt plus inpainting**, keeping geometry; 360° panoramas; walkthrough video.
**Could:** WebXR VR/AR on site (place the house on the plot), sun time-lapse.

---

## 8. Collaboration and lifecycle

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Real-time multiplayer | Arcol (browser, built on Liveblocks); Rayon Studio co-editing; Snaptrude | CRDT/presence sync | Designer, partner and builder in one model |
| Comments in 3D | SketchUp 2026 Comment tool (threads, images, links, camera positions); Arcol comment bubbles with sidebar threads; Rayon mobile commenting | Anchored threads | Feedback in context |
| Share links & permissions | SketchUp private invite / public link; Polycam private/public links; Fabric workspace roles (Viewer can't see data sources) | Role-based access | Safe sharing with builder |
| Versioning / history | Speckle (each change is a version; compare versions); Arcol editable history graph; Archicad Project Compare | Immutable versions | Undo decisions, audit trail |
| Branching / variants | Archicad & Revit design options; Speckle models/versions **[branching semantics not confirmed on 2026 page — unclear]** | Parallel alternatives | Try ideas safely |
| Issue tracking / BCF | BCF (openBIM issue format; file and BCF API forms; authoring vs coordination tools); Revit 2027 *Issues for Revit* synced with Forma; Archicad 29 Bluebeam Sessions markups become native issues | Issue = viewpoint + elements + thread | Builder/inspector issues tied to the model |
| Client presentation boards | Arcol Boards (live-synced layouts with 3D views, data, mood images, briefs, shared by link); Forma Board; Cedreo presentation PDFs; Planner 5D presentations | Board items that update with the model | Always-current presentation |
| Approvals | IKEA design lock after order; Snaptrude Agent approve-the-plan step **[no full approval workflow found in home tools]** | State change | Clear "agreed" baseline |
| Viewer apps | BIMx; Speckle web viewer (no design licence needed); Polycam Web | Lightweight viewer | Anyone can look |

**Implication for my-house.**
**MVP:** workspace + roles (owner, partner/co-decider, designer, contractor viewer); share links; 3D-anchored comments; version history per item with restore.
**Should:** live multiplayer; **variants as branches** with compare and merge-into-main (Archicad option semantics); approval states per item ("Draft, Proposed, Approved by owner and partner, Issued to contractor"), which suits a household where both spouses co-decide; BCF import/export for contractors; live Boards.
**Could:** Fabric-style deployment pipelines (Design, Approved, As-built), lineage/impact analysis UI ("changing window type W3 affects: 3 elevations, tile layout R07, cost estimate").

---

## 9. Automation and AI

| Capability | Best-in-class tool(s) | How it works | User value |
|---|---|---|---|
| Visual programming | Grasshopper / GH2 (parallel, loops, metadata-carrying values); Dynamo 3.6/4.2 (port autocomplete); Vectorworks Marionette (Python-powered nodes, Python libraries) | Node graphs with typed ports | Parametric control without code |
| Scripting | Rhino ScriptEditor (Python 3 / CPython 3.13, C#, .NET 10); Dynamo Python; Revit/Archicad APIs **[est.]** | Text scripts | Power-user extensibility |
| Headless compute | Rhino.Compute (REST, Linux) | Server graph execution | Browser-side parametrics |
| Generative design | Generative Design in Revit (study types such as Massing, Maximize window views, Randomize object placement; custom types in Dynamo); Snaptrude Agent (hundreds of massing options from site analysis) | Explore option space against goals | Many good options fast |
| Agentic BIM | Snaptrude Agent (plan → approve/steer → execute; massing → "LoD 400 BIM"; drawing sets to firm standards; models missing components from vendor spec sheets); Rayon agent (PDF → drawings, zones, furniture, schedules); Autodesk Assistant (views, schedules, parameters, rooms, graphic overrides; saved prompts) | LLM agent with model tools | Delegate tedious tasks |
| AI via MCP | Revit Public MCP Server (Read/Write/Experimental); DynamoMCP; Rhino 9 AI connection (permitted tools only); Archicad plans MCP for numerical analysis | Standard tool protocol | Any AI client can operate the model |
| AI help/learning | Archicad AI Assistant (learning, best practice; UK regulations only); SketchUp AI Assistant; Archicad Learning Center | Chat over docs | Lower learning curve |
| Event automation | Speckle Automate (function runs when a new version of a watched model is published; results recorded; Enterprise only) | CI/CD for models | Auto-checks on every save |
| Safety/traceability | Revit Assistant: journal logging, AI changes labelled in Undo, Stop button | Guardrails | Trust in AI edits |

**Implication for my-house.**
**MVP:** an **item-graph engine** (typed ports, connectors, staleness, recompute). A built-in AI assistant operating through a documented tool API (MCP-compatible) that can query and edit items, with labelled undo, a run log and stop.
**Should:** a user-facing **node editor** for parametric rules inside items (stair rules, tile patterns, cabinet runs, custom quantity formulas), with Grasshopper-style typed ports and item/list matching; *Automations* that run checks when an item version changes (Speckle Automate semantics); AI "PDF to model" and "describe a room, get a furnished variant".
**Could:** generative studies (roof forms, window-to-view optimisation), a public plugin SDK, server-side Python.

---

## 10. Interoperability

| Format / channel | Who supports it (verified examples) | Notes for my-house |
|---|---|---|
| **IFC 2x3 / 4 / 4.3** | Archicad 29 (IFC 4.3 + OBJ); SketchUp 2026 (IFC 2x3/4 merged option); Revit 2026 IFC link orientation, 2027 improved IFC mapping; Vectorworks Data Manager IFC mapping across versions | IFC 4.3.2 is the last file-based IFC; Finland requires it |
| **IFC5** | In development (modular, API-based, aligned with IDS and bsDD) | Watch; design the internal model as typed objects + relations so IFC5 mapping is natural |
| **BCF** | File and API forms; ArchiCAD, Tekla, Navisworks as authors; BIMcollab, OpenProject as coordinators | Issues interchange with contractors |
| **DWG/DXF** | SketchUp 2026 (layer-based groups, hatches, 3D DWG with section planes); LayOut per-page DWG; Revit links imported CAD; Cedreo/Rayon import; Polycam DXF export; Chief DXF/DWG | Must import (underlays) and export (sheets) |
| **SKP** | Chief exports SKP; Snaptrude imports SketchUp | Large hobbyist library (3D Warehouse) |
| **OBJ / FBX / GLB / glTF** | Arcol glTF export; Polycam OBJ/FBX/DAE/STL/PLY; Twinmotion Interchange FBX/OBJ; Chief OBJ/3DS/STL/DAE | Furniture import; web viewer interchange |
| **USD** | Revit Accelerated Graphics is USD/Hydra-based (2026 preview) | Likely future render interchange **[direction, not a confirmed exchange format in home tools]** |
| **PDF** | Universal underlay/export; Archicad replace pages; Revit background export | MVP |
| **Speckle streams** | Revit, Rhino, Grasshopper, SketchUp, Archicad, Vectorworks, Blender, AutoCAD, Navisworks, Civil 3D, Tekla, ETABS, Solibri, IFC, Power BI, Fabric, Databricks, Snowflake, Forma, Trimble Connect, ProjectWise, SharePoint | A Speckle connector gives my-house access to almost every AEC tool at once |
| **Direct links** | Twinmotion Datasmith/Direct Link; Forma ↔ Revit via Forma Industry Cloud; Archicad ↔ Grasshopper live | Live sync beats file export |
| **Reality capture** | Polycam ESX, PLY; magicplan → Xactimate | Import as reference |

**Implication for my-house.**
**MVP:** PDF/image import (underlay), DWG/DXF import (underlay) and DWG/PDF export (sheets), GLB/OBJ import for furniture, GLB export.
**Should:** IFC 4.x import and export (for the architect and for permits where requested); a **Speckle connector** (publish my-house items as Speckle models and load from Revit/Archicad/SketchUp/Rhino); BCF.
**Could:** SKP import, USD export, IFC5 when stable, Twinmotion/Enscape link.

---

## 11. MEP basics in home tools

| Capability | Tool(s) | How it works | User value |
|---|---|---|---|
| Electrical points & circuits | Chief Architect (lights, switches, outlets, wiring, circuit connections, lighting sets, auto GFCI, ganged boxes, dimension pickup by type) | Symbols at mounting heights, wired to switches | Electrician plan + light switching logic |
| Plumbing | Chief (plumbing plans mentioned without detail **[unclear]**); Revit residential fixtures | Fixture families | Drain/supply locations for bathroom/kitchen |
| HVAC | Chief (heating/ventilation plans in same toolset); Revit 2027 system-level HVAC (zoning, loads, equipment sizing) | Zone/system objects | Underfloor heating zones, ventilation (recuperation) layouts |
| Conductors/cables | Revit 2026 globalised conductors | Cable type/size | Mostly pro-level |
| Scan + MEP inventory | magicplan (objects and equipment on plans, forms, checklists) | Annotated survey | Existing installations record |

**Implication for my-house.**
**MVP:** electrical points (socket, switch, light, data, TV) and plumbing points (supply, drain, WC, shower) with heights. They show on interior elevations, which is critical for tile cuts around sockets, and in an Electrical/Plumbing view template.
**Should:** circuits and switch groups, underfloor-heating zones per room, heat-pump and recuperator placement.
**Could:** routing, load calcs.

---

## 12. Product coverage quick-reference

| Product | Category | Standout 2025–2026 capabilities verified here |
|---|---|---|
| Autodesk Revit 2026–2027.4 | Pro BIM | Toposolid upgrades; walls by room; layer priority; residential pack; Assistant (TP) + Public MCP + DynamoMCP; Accelerated Graphics; Forma Connected Client (geolocation, roads, daylight); Issues; carbon |
| Graphisoft Archicad 29 | Pro BIM | AI Assistant beta; openings in section; 5-drawer cabinets; schedule formatting; renovation on all views; Bluebeam Sessions → issues; IFC 4.3; AI Visualizer 2.0; Design Options (since 27) |
| Vectorworks 2026 / Landmark | BIM + landscape | Plant Style Manager; nursery data; Grade objects; Sustainability Dashboard; door/window assemblies; Marionette Python nodes; cloud IFC/Revit import |
| SketchUp 2026 + LayOut | Modeller + docs | Share links, 3D comments; Scan Essentials; DWG/IFC; LayOut drafting tools, architecture scrapbooks; SketchUp AI (Render, Assistant, Generate Object) |
| Chief Architect X17 | Residential BIM | Auto roofs/framing; cabinets; electrical; terrain marker; DLSS; walkthrough sun time-lapse; Substance materials; tile grout materials |
| Rhino 9 + Grasshopper 2 | Modeller + VPL | GH2 parallel/loops/metadata; ScriptEditor; Rhino.Compute on Linux; AI connection to Claude/Codex/local |
| Dynamo 3.6–4.2 | VPL | Port autocomplete; faster loading; DynamoMCP; batch run |
| Autodesk Forma | Cloud early design | Building Design (layouts, facades, adaptive stairs, section slicing, unit GFA, sun/daylight/carbon, Revit link) |
| Speckle | Data platform | Workspaces/projects/models/versions; object model with typed relations; ~20+ connectors incl. Power BI & Fabric; Automate |
| Snaptrude | Browser BIM | Agent (plan/approve/execute, massing → LoD 400, drawing sets, Revit transfer) |
| Arcol | Browser BIM | Multiplayer; Boards; metrics incl. cost; history graph; Revit masses, glTF |
| Rayon | Browser CAD | Figma-like 2D, 3D beta, agent (PDF → drawings), AI rendering, mobile review |
| Homestyler | Consumer interior | AI Studio (Stager, Moodboard, Planter, Planner, Render, Animator, Painter, Modeler, Decor, Texturer, Agent); model library; brands |
| Planner 5D | Consumer interior | AI floor-plan recognition, Smart Wizard, Design Generator, AR, visionOS, AI Studio, estimator, API |
| Cedreo | Builder sales tool | Auto roofs, plan import/trace, terrain, <5-min cloud render, presentation PDFs |
| RoomSketcher | Consumer plans | 2D/3D plans, 3D photos, 360, Live 3D, measurement wizards |
| magicplan | Scan + estimate | LiDAR/AR, Autoscan partial walls, estimates, reports, Xactimate |
| Canvas → Twindo / Polycam | Scanning | Twindo scan-to-CAD service; Polycam LiDAR/photogrammetry/splats/drone, DXF/OBJ/PLY |
| IKEA planners | Kitchen config | METOD/ENHET/KNOXHULT; appliance-first flow; worktops; save copies; specialist booking |
| DomuS3D / NedGraphics / Coohom | Tile | Patterns, gap, start point, rotation, borders, quantities + waste %, catalogues, V-Ray |
| Realtime Landscaping Architect | Landscape | Terrain sculpt/grade, 6,000+ plants, pools, decks, fences, irrigation heads, lighting, photo-based design, material list |
| Twinmotion 2026 | Visualization | Path tracer + Lumen, terrain GI, Datasmith/Direct Link, cloud presentations |

---

## 13. Consolidated MVP / Should / Could for my-house

**MVP (to beat Homestyler/RoomSketcher and match the essentials of Chief Architect for one house)**
1. Workspace with items + lineage canvas (Fabric shell); roles; share links; version history.
2. Site (geolocation, north, sun, plot polygon, simple terrain) + calibrated PDF/DWG underlay.
3. Building Model: levels, layered wall/slab/roof types, auto roof, stairs, doors/windows from real specs, openings, rooms.
4. Views: plans, sections, elevations, **automatic interior elevations**, 3D; Sheet Set → PDF.
5. Finishes per surface + **Tile Layout item** (pattern, joint, start point, cuts, quantities with waste).
6. Kitchen cabinet runs; furniture/GLB library; electrical and plumbing points.
7. Landscape basics (plants, areas, paths, fences, plant schedule).
8. Schedules + Bill of Quantities + Cost Estimate (user price list).
9. Real-time PBR viewer with sun; saved cameras.
10. Item-graph engine with typed connectors + AI assistant over a tool API with guardrails.

**Should:** phases; variants as branches with compare/merge; approvals; multiplayer; 3D comments; BCF; IFC import/export; Speckle connector; scan imports (RoomPlan/Polycam/magicplan); AI PDF to model; AI render with inpainting; cloud path tracing; node editor for in-item rules; automations on version change; brand catalogues; irrigation; lighting/switch groups; view templates; DWG export; carbon per material.

**Could:** generative studies; WebXR on-site AR; Gaussian splats; framing; wind/daylight simulation; USD; IFC5; nursery data; IKEA basket; public SDK/marketplace.

---

## 14. Open questions / uncertainties to resolve

- Exact RoomPlan export formats accepted by third parties (USDZ vs JSON) and Twindo output formats: not stated on the pages consulted.
- Whether Vectorworks Landmark 2026 still ships the full legacy irrigation toolset (hydraulic calcs): not confirmed in this pass.
- Archicad Interior Elevation and Revit compound-wall specifics were not re-read on 2026 pages (marked [est.]).
- Speckle branching semantics in the 2026.9 data format: only versions/bundles confirmed.
- Polish regulatory checks (WT 2021, energy certificate) are a domain assumption; separate legal research needed.
- No dedicated tile-layout capability found in Revit/Archicad/SketchUp help in this pass. The "gap" claim rests on absence of evidence plus domain knowledge **[est.]**.

---

## Sources

1. Autodesk — What's New in Revit 2026 — https://www.autodesk.com/blogs/aec/2025/04/02/whats-new-in-revit-2026/
2. Autodesk — What's New in Revit 2026.2: Residential Content and Productivity — https://www.autodesk.com/blogs/aec/2025/07/09/whats-new-in-revit-2026-2-residential-content-and-productivity-enhancements/
3. Autodesk — What's New in Revit 2027 — https://www.autodesk.com/blogs/aec/2026/04/07/whats-new-in-revit-2027/
4. Autodesk — What's New in Revit 2027.3 and 2027.4 — https://www.autodesk.com/blogs/aec/2026/11/10/whats-new-in-revit-2027-3-and-2027-4/
5. Autodesk Help — About Phasing (Revit) — https://help.autodesk.com/cloudhelp/2023/ENU/Revit-DocumentPresent/files/GUID-BDCE1B94-58D0-401B-863B-2708D36D54EA.htm
6. Autodesk Help — View Templates (Revit 2026) — https://help.autodesk.com/cloudhelp/2026/ENU/Revit-HaveYouTried/files/GUID-DD1AF833-EAA0-4C91-8CF3-EA8BB8B5C3D5.htm
7. Autodesk Learn — Importing PDFs (Revit) — https://www.autodesk.com/learn/ondemand/module/moving-from-2d-to-3d/unit/6UhJszdFes3VpgEjtkKdIZ
8. Autodesk Help — What's New in Dynamo for Revit 3.6 — https://help.autodesk.com/cloudhelp/2026/ENU/RevitDynamo/files/RevitDynamo_Whats_New_in_Dynamo_for_Revit_html.html
9. Autodesk Help — About Generative Design Studies — https://help.autodesk.com/cloudhelp/2023/ENU/Revit-GDiR/files/GUID-A4EA49F3-8C92-4A4D-B846-F9413AC883A5.htm
10. Autodesk Forma Blog — Forma Building Design: Explore more ideas before it's time for BIM — https://blogs.autodesk.com/forma/2026/04/07/introduction-to-forma-building-design/
11. Autodesk Forma Blog — What's new in Forma Building Design: stairs, section slicing, and unit-level GFA — https://blogs.autodesk.com/forma/2026/07/13/whats-new-in-forma-building-design-stairs-section-slicing-and-unit-level-gfa/
12. Architosh — Product Review: Archicad 29 with AI Assistant (beta) — https://architosh.com/2026/02/product-review-archicad-29-with-ai-assistant-beta/
13. Graphisoft Help — Design Options (Archicad 27) — https://help.graphisoft.com/START/27/INT/_AC27_Help/071_DesignOptions/071_DesignOptions-1.htm
14. Graphisoft — Read Me First: Grasshopper–Archicad Live Connection — https://graphisoft.com/downloads/readMes/Read_Me_First-GH-ACLiveConnection
15. Vectorworks — Landmark 2026 features — https://www.vectorworks.net/newsroom/landmark-2026-features
16. AEC Magazine — Vectorworks 2026 — https://aecmag.com/bim/vectorworks-2026/
17. Vectorworks — What is irrigation design — https://www.vectorworks.net/newsroom/what-is-irrigation-design
18. SketchUp Help — SketchUp Desktop 2026.0 release notes — https://help.sketchup.com/en/release-notes/sketchup-desktop-20260
19. Trimble — Trimble Launches SketchUp AI — https://news.trimble.com/Trimble-Launches-SketchUp-AI-a-New-Suite-of-AI-Powered-Modeling-Visualization-and-Help-Tools
20. Chief Architect — X17 New Features (PDF) — https://cloud.chiefarchitect.com/1/pdf/marketing/x17-new-features.pdf
21. Chief Architect — X17 Detailed Features List (PDF) — https://cloud.chiefarchitect.com/1/pdf/marketing/x17-detailed-features-list.pdf
22. McNeel — New in Rhino 9 — https://www.rhino3d.com/9/new/
23. McNeel Developer — The Why and How of Data Trees — https://developer.rhino3d.com/guides/grasshopper/the-why-and-how-of-data-trees/
24. Speckle Docs — Key concepts — https://docs.speckle.systems/developers/key-concepts
25. Speckle Docs — Automate introduction — https://docs.speckle.systems/developers/automate/introduction
26. Speckle — Connectors / integrations — https://www.speckle.systems/connectors
27. AEC Magazine — Snaptrude Agent launches for BIM workflows — https://aecmag.com/bim/snaptrude-agent-launches-for-bim-workflows/
28. AEC Magazine — Arcol unleashed: BIM 2.0 — https://aecmag.com/bim/arcol-unleashed-bim-2-0/
29. AEC Magazine — Rayon V4: a different bet on the future of CAD — https://aecmag.com/cad/rayon-v4-a-different-bet-on-the-future-of-cad/
30. Homestyler — AI Studio — https://www.homestyler.com/en/ai-studio
31. Planner 5D — Introducing AI Studio — https://planner5d.com/blog/ai-studio-interior-design-workflow/
32. Cedreo — Features — https://www.cedreo.com/features
33. Apple App Store — RoomSketcher — https://apps.apple.com/us/app/roomsketcher/id1082324789
34. Apple App Store — magicplan — https://apps.apple.com/us/app/magicplan/id427424432
35. Apple App Store — Canvas (now Twindo): LiDAR 3D Measurements — https://apps.apple.com/us/app/canvas-lidar-3d-measurements/id1169235377
36. Apple App Store — Polycam 3D Scanner, LiDAR, 360 — https://apps.apple.com/app/id1532482376
37. IKEA — How do the IKEA kitchen planners work? — https://www.ikea.com/ch/en/customer-service/knowledge/articles/f9212eab-5e1c-493a-aa38-a84dc0362c8a.html
38. NedGraphics — Tiling CAD Software — https://www.nedgraphics.com/product/tiling/
39. Maticad — DomuS3D features — https://maticad.com/en/domus3d/features
40. Coohom Help Center — Wall design: ceramic tile wall design guide — https://www.coohom.com/es/helpcenter/wall-design-ceramic-tile-wall-design-guide
41. TechRadar — Realtime Landscaping Pro review — https://www.techradar.com/reviews/realtime-landscaping-pro
42. Idea Spectrum — Realtime Landscaping Architect — https://ideaspectrum.com/?p=2091
43. Epic Games — Twinmotion 2026.1 release notes — https://dev.epicgames.com/documentation/twinmotion/twinmotion-2026-1-release-notes
44. NordicBIM — What IFC5 means for the construction industry — https://www.nordicbim.com/en/insights/what-ifc5-means-for-the-construction-industry
45. Wikipedia — BIM Collaboration Format — https://en.wikipedia.org/wiki/BIM_Collaboration_Format
46. Microsoft Learn — Lineage in Fabric — https://learn.microsoft.com/en-us/fabric/governance/lineage
