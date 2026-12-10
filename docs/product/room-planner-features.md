# Room planner features from the tool review (2026-12-10)

Ten features learned from a review of room planners (Geberit/Compusoft Design@Web, Roomle, Homestyler, IKEA Kreativ,
Planner 5D, SketchUp). Nothing is copied: each one is rebuilt on our own concepts (authored facts + derived semantic
layer, parts and commands, one changeset = one undo step). This file is the working plan; status is at the end of
each section. Defaults were taken without the owner (he asked to keep moving) and can be changed.

Shared rules for all ten: English-first UI with the Polish overlay where the room start already has it; no project
data in the repo; every write is a plain command of an existing part type inside ONE `runtime.transact`; editor-only
code stays out of the boot chunk (boot ≤ 310 KB, each `types/*` folder ≤ 28 KB).

## 1. Room-first start (shape + wall table, own blank floor)

Base: PR 128 (room cards in New item › Interior, own floor plan "<Room> · walls", shape library rect/L/U/T/cut,
sizes in cells + YAML, walls lettered A, B, C).

Adds:
- **Wall table per wall**: length (cm), angle to the next wall (°, default 90/135 from the shape), height (cm,
  default = ceiling) and thickness (cm, default 12). Editing a length or angle switches the shape to **Custom** and
  rebuilds the outline from the table (turtle walk: start at 0,0, each wall turns by 180° − angle).
- **Closing check**: a custom outline must close. The last wall's length and angle are derived (shown greyed, "auto")
  so the polygon always closes; if the derived wall would be shorter than 30 cm or self-intersect, the row shows
  "The walls don't close – change a length or an angle".
- Settings: thickness and height per wall are written to the floor plan walls (`thickness_mm`, wall `height_mm` when
  it differs from the level). YAML gets `walls: [{len, angle, height, thickness}]` for custom shapes.
- Not now: curved walls, sloped ceilings (roof windows exist in Building).

Status: built (PR 130). Custom shape from the wall table; last wall closes the room; per-wall height/thickness become `floorplan.setWallHeights` / `setThickness`.

## 2. Simple step flow: Start → Shape → Furnish → View

A thin guide over the editors for a room item, not a new editor.
- **Step bar** at the top of every editor of a room folder (the room's own floor plan, its tool, its 3D view):
  `1 Shape · 2 Style · 3 Furnish · 4 View`. Each step opens the right editor with the right panel (Shape → room start /
  floor plan; Style → style picker (§3); Furnish → the room's tool with the catalogue open; View → the 3D model of
  the room's floor). A step is ticked from the data (walls exist; a style is set; at least one item placed; a camera
  exists), never by hand, and never locks anything.
- **Next** button on the right ("Next: Furnish"). Hidden in Pro density? No: shown in both, closable per room
  (remembered in the room's tool settings `myhouse.room.steps: false`).
- Fixes the open issue from PR 128: a room-only workspace no longer shows "Next step: Plot" – a workspace whose items
  are all rooms gets the stage set `room` (Shape, Furnish, View).

Status: built (PR 130). Step bar `shell/rooms/RoomStepsBar.tsx`; View creates "<Room> · 3D" (building model fed by the room's floor plan and furniture). Stage set `room` (Shape, Furnish, View); a workspace whose parts all sit in room folders uses it even if 'new-house' was recorded.

## 3. Pick a style first

- **Styles** (built in, editor-only data): Scandinavian, Modern, Japandi, Industrial, Classic, Boho. Each style =
  a palette (floor, walls, accent, fronts, worktop, metal), one material per finish slot (floor product kind and
  colour, wall paint colour, ceiling colour), a furniture variant per catalogue key (colour + label suffix, e.g.
  "Sofa · oak & linen") and a price level (budget / mid / premium multipliers for generic prices).
- **Where**: the style picker is the Style step (§2) and a "Style" field on the room tool; stored in the room's tool
  settings `myhouse.room.style`. Changing the style later re-colours what the style placed, not what the person
  chose by hand (items carry `styled: true` until edited).
- **Furnish this room** (Interior 5) reads the style: same standard set, styled variants and colours; kitchen gets
  front and worktop colours; finishes get the floor and wall colours of the style for that room.
- Not now: shop-specific product ranges per style (comes with E35 feeds).

Status: built (PR 130) for Furniture and Kitchen (styles in `kernel/interiors/styles.ts`). Finishes (floor/wall colours on the model) not yet: the room's own floor plan has no finishes part; comes with the Cladding link.

## 4. Scan, photo or plan into an editable room

Free parts first, all ending as the same room spec / floor plan commands as §1:
- **From a plan image or PDF page**: drop the image, set the scale with two clicks and a typed length (reuses
  `underlay/calibrate.ts`), click the room's corners; the corners become a custom outline (§1) with lengths and
  angles filled in; doors/windows are added by clicking on a wall afterwards.
- **From a scan**: import an Apple RoomPlan export (`CapturedRoom` JSON – walls with dimensions and transforms,
  doors, windows, openings) from any iPhone/iPad scanning app that exports RoomPlan JSON. Walls are projected to the
  floor, snapped (angles to 1°, lengths to 1 cm), and openings mapped to door/window with width and sill.
- **From a photo** (one photo of the room): needs an AI vision model → only with the AI connection (§5); the model
  returns the same wall table as JSON for the person to correct.
- Settings: snap angle (1°/5°/off), units, which wall is A.

Status: built (PR 131): trace a plan picture (scale + corners) and import an Apple RoomPlan JSON scan, both into the wall table. Photo-to-room needs an AI vision API and is not built.

## 5. AI agent that builds an editable design

- **What it writes**: never pixels – a *design draft*: a list of plain actions in our own schema
  (`room.create {kind, shape, sizes}`, `room.style {style}`, `furnish.place {key, wall, at}`, `furnish.room`,
  `finish.set {surface, colour}`); validated with zod, previewed as a list ("will create a 4.0 × 3.5 m bedroom,
  Scandinavian, bed on wall A…") and applied as ONE changeset (one undo).
- **Offline brief** (no API): a rule-based parser for short briefs in Polish or English ("sypialnia 4x3,5
  skandynawska z szafą", "kitchen 3.6 x 3 L-shaped modern") → the same draft. Always available.
- **AI brief** (with a key): the model gets the action schema as tools plus the current room facts (walls, openings,
  items) and returns actions; the same validation and preview. Provider: Anthropic Messages API from the browser with
  the owner's own key (kept only in this browser, never in the project or a link). Model `claude-sonnet-5-5`.
- Lives in the existing planned type `myhouse.assistant` (becomes a real editor) and as "Describe your room" on the
  room start.

Status: built (PR 132): "Describe your room" on the room start, offline parser (PL/EN) plus "Ask AI" with the owner's own Anthropic key (`claude-opus-5-5`, structured output, checked with the same schema). Not yet a `myhouse.assistant` editor, and the AI brief does not see an existing room's facts yet.

## 6. Live price total while furnishing

- **Price chip** in the Furniture and Kitchen editors' status bar: "Total 12 480 zł · 9 items · 2 without price";
  updates on every change (computed from the part's own items + catalogue prices, same rules as the Shopping list:
  `price` per piece, built-ins by section count, kitchen runs by unit price).
- Click opens a small breakdown by category with "Open shopping list" (the Interior 4 schedule) and "Set price"
  for items without one (writes a project product price).
- Style price level (§3) applies to generic prices only; real products keep their own price.
- Settings: currency from the price (PLN default), show/hide the chip (density Basic shows it).

Status: built (PR 129): Furniture chip + Price section; Kitchen estimate per metre with own rates.

## 7. Locked room templates / inspiration library

- **Inspiration rooms**: built-in finished rooms (spec + style + furnishing set), e.g. "Scandinavian bedroom
  4 × 3.5", "Modern L kitchen 3.6 × 3", "Japandi living room 5.5 × 4.5", "Small bathroom 2.5 × 2.2", "Kids' room
  3.8 × 3.2", "Home office 3.5 × 3". Shown as cards with a generated plan thumbnail in New item › Interior
  ("Inspirations" row) and on the room start ("Start from an inspiration").
- **Use it**: creates the room the same way as a room card, then applies the template's draft (§5 action list) in
  the same changeset. The created room is **locked** (`myhouse.room.locked: <template id>`): editors open read-only
  with a banner "From the inspiration ‹name› – Unlock to change". Unlock is one click and stays in History.
- Own templates: "Save as inspiration" on any room stores its draft in the browser's library (local, private).

Status: built (PR 130): 6 inspirations (`shell/rooms/inspirations.ts`) in the room start view for furniture and kitchen rooms; "Save as inspiration" not yet.

## 8. Auto-fit for every wall item

Extends built-ins' Fit to wall (Interior 1) to every wall-mounted or against-the-wall item:
- **On drop near a wall**, the item snaps to the wall face, turns to face the room and, when its catalogue entry is
  *stretchable* (built-ins, worktops, shelves, wall panels, kitchen runs, radiators, curtains), offers "Fit to wall"
  inline; non-stretchable items snap into the nearest corner or centre of the free span (magnetic points: corner,
  centre, next to the neighbour).
- **Fit to wall** for any stretchable item: width = free span between corners / openings / neighbours (minus a 50 mm
  margin), clamped to the catalogue `fit: {min, max, step}`; height to ceiling when the item allows it.
- **Refit on change**: items marked `fit: 'wall'` refit when the wall length or an opening changes (a "To consider"
  remark when the span becomes smaller than the item's minimum).
- Settings: magnetic snap on/off, margin (default 50 mm).

Status: built (PR 129). Kitchen runs keep their module widths (no stretch).

## 9. Share by link or code without an account

- **Share link** for any workspace (generalises the owner's house link, PR 103): Share › "Copy link" encodes the
  workspace bundle in the URL fragment (`#/open/<base64url(gzip)>`) – it never reaches a server, nothing is stored.
  Opening it imports a *copy* into the receiver's browser, marked "Shared copy" with the sender's name if given.
- **Read-only view** option: the link carries `ro=1`, the copy opens locked (as §7) with "Make my own copy".
- **Size**: text-only bundles; photos/PDFs are left out with a note. A link over 60 KB warns "Long link – some apps
  cut it; send the file instead" with a Download button (.myhouse.json).
- **Code**: a short code needs a server to hold the bundle → comes with the backend (B3), postponed by the owner.
  Until then "Share by code" shows a QR code of the link (works across devices with no server).
- Privacy note in the dialog: "Anyone with the link can open this copy. Nothing is uploaded."

Status: built (PR 131): Share › Share by link (one workspace, no pictures, optional view-only and sender name) and opening a link imports a copy; links over 60 000 characters offer a file. Share by code (short code) needs a server and is not built.

## 10. AI photo-real render in a chosen style

- **Input**: a render of the room from the Render type (WebGL) plus, from the same camera, a depth image and an
  outline image so the AI keeps the geometry; the style (§3) and its palette build the prompt ("photo-real
  Scandinavian bedroom, oak floor, white walls, linen…").
- **Output**: a new image stored next to the shot as `aiImage` (blob, provider, prompt, time), shown beside the
  plain render with "AI image – not to scale" so it is never mistaken for the design.
- **Provider**: an image model with structure control (depth/edge) through an HTTP API with the owner's own key,
  kept in this browser. Candidates: fal.ai (Flux + depth control), Replicate, OpenAI image edits. No sign-up without
  the owner.
- Without a key the panel shows the prompt and the depth/outline images to download, so any external tool can be
  used by hand.

Status: built (PR 133): Render › Properties › AI image (style, own words, prompt, outline download); with the owner's fal.ai key the picture is redrawn by FLUX.1 [pro] Canny (edges kept) and stored with the shot as `ai`, captioned "not to scale". The depth image is not made yet (edge control only).

## Build order

Two streams at a time, one PR per feature unless two are small:
8 Auto-fit → 6 Price total → 3 Styles → 7 Inspirations → 1 Wall table + 2 Step flow (after PR 128) → 9 Share →
4 Plan/scan import → 5 Agent (offline brief, then AI) → 10 AI render.
