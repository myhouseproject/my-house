# Building: baseline spec (draft)

One scenario per closed Building item, written by AI from the issue's behaviour and acceptance criteria. The issue stays the owner of the ticket (follow its number).

Tags: `observed` = the closed item has a passing test or code evidence. The tag covers the item; it does not prove that each acceptance criterion has its own test. `inferred` = AI reading. `confirmed` = owner answer (none yet).

Behaviour found only in tests is below: user-visible behaviour became closed issues, internal behaviour is recorded here only (owner, 2026-12-22).


## [BLD-WALL] Walls (#198)

### S-342: Draw walls as a click chain with typed length and angle (#342) `observed`
Given the Wall tool is armed  
When I click a chain and type a length and angle per segment  
Then each end lands exactly there and face-snapped ends record the snap; Enter on an empty length ends the chain  
Evidence: `src/types/floorplan/editor/editor.test.ts`, `src/types/floorplan/ux-plan.test.ts`

### S-343: Typed wall ends are kept where typed (#343) `observed`
Given a wall is near the typed end  
When I type a length that stops well short, a few cm short, or reaches the plaster face  
Then the end stays where typed; a few cm short it also closes the room; at the face it attaches  
Evidence: `src/types/floorplan/wall-drawing.test.ts`

### S-344: Close a wall chain on its start (#344) `observed`
Given a chain of at least two walls  
When I click near its start, or a typed rectangle returns to it  
Then the chain closes with no extra wall  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-345: Default wall type by context (#345) `observed`
Given an empty plan or an open outline  
When I draw walls, then walls inside the closed outline  
Then the first are exterior and the inner ones partitions; the tool remembers the last chosen type  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-346: Refuse walls shorter than 50 mm (#346) `observed`
Given the Wall tool is armed  
When I enter a wall shorter than 50 mm  
Then it is refused and the reason is shown  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-347: Ortho lock (F8) (#347) `observed`
Given F8 ortho is on  
When I click off-axis  
Then the point lands on the nearest axis  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-348: Location line follows the drawing direction (#348) `observed`
Given walls drawn clockwise  
When the outline closes  
Then the right side is inside, insulation faces outside and earlier walls are re-sided  
Evidence: `src/types/floorplan/reference.test.ts`

### S-350: Slanted (general) walls (#350) `observed`
Given two wall faces  
When I draw a wall between them at an angle  
Then it keeps its direction and joins both walls  
Evidence: `src/types/floorplan/commands.test.ts`, `src/types/floorplan/wall-drawing.test.ts`

### S-351: Typed edits keep wall joins (#351) `observed`
Given an L corner or T joint  
When I type a new wall length  
Then neighbours move or trim, the outline stays closed, a partition never drags an exterior wall; one changeset  
Evidence: `src/types/floorplan/joins.test.ts`

### S-352: Drag a wall end (#352) `observed`
Given a selected wall  
When I drag an end handle  
Then it snaps to a wall face, else the grid; a typed length keeps the start  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-353: Move a wall by drag or typed distance (#353) `observed`
Given a selected wall  
When I drag it or type a distance  
Then one move is committed, snapped to faces or 10 mm; a typed value replaces the drag  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-354: Split a wall (#354) `observed`
Given a wall with openings  
When I split it  
Then openings beyond the cut move to the new wall  
Evidence: `src/types/floorplan/commands.test.ts`

### S-355: Delete walls with their openings (#355) `observed`
Given a wall with openings and attached walls  
When I delete it  
Then openings go with it, attached ends become coordinates and merged rooms keep the lower number  
Evidence: `src/types/floorplan/commands.test.ts`, `src/types/floorplan/ux-plan.test.ts`

### S-356: Wall numbering stays put (#356) `observed`
Given numbered walls  
When I add a door to another wall  
Then wall names S1, S2 stay the same  
Evidence: `src/types/floorplan/editor/roomsize.test.ts`

### S-359: Wall heights per wall (#359) `observed`
Given a wall with the derived top  
When the storey height changes  
Then its top follows; a wall with an explicit top keeps it  
Evidence: `src/types/floorplan/commands.test.ts`

## [BLD-WTYPE] Wall types and layers (#199)

### S-360: Draw walls with a Catalog wall type (#360) `observed`
Given a Catalog wall type  
When I draw with it the first time  
Then its definition is copied into the plan; an unknown type without a definition is refused  
Evidence: `src/types/floorplan/walltypes-house.test.ts`

### S-361: Switch a wall to another type (#361) `observed`
Given an existing wall  
When I switch its type  
Then the type changes and overrides for missing layers are dropped  
Evidence: `src/types/floorplan/walltypes-house.test.ts`

### S-362: Change insulation thickness for one wall or for all walls of its type (#362) `observed`
Given walls of one type  
When I change the insulation thickness of one  
Then only that wall changes, and applying it to all walls of the type is offered as one step  
Evidence: `src/types/floorplan/walltypes-house.test.ts`

### S-363: Save a wall's build-up as a new wall type (#363) `observed`
Given a selected wall  
When I choose "Save as a wall type"  
Then its layers become a named type in one undo step  
Evidence: `src/types/floorplan/editor/walltype-save.test.tsx`

### S-364: Wall types have one owner across storeys (#364) `observed`
Given two storeys  
When I edit a wall type  
Then walls on both storeys change; a room's own floor plan never owns the types  
Evidence: `src/runtime/walltypes-shared.test.ts`, `src/sdk/storeys.test.ts`

## [BLD-OPEN] Doors and windows (#200)

### S-368: Place a door or window on a wall (#368) `observed`
Given the Door or Window tool  
When I click a wall or type a corner offset  
Then the opening is centred on the cursor on a 10 mm grid, or placed at the typed offset  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-369: Typed door/window size in the tool (#369) `observed`
Given an armed window preset  
When I type a size  
Then the preset is renamed to that size  
Evidence: `src/types/floorplan/commands.test.ts`

### S-371: Move an opening along its wall (#371) `observed`
Given an opening  
When I drag it  
Then it moves along its host wall and stays on it  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-372: Flip a door's swing (#372) `observed`
Given a door  
When I flip it  
Then the swing changes in one undoable command, the same in plan and interiors  
Evidence: `src/types/floorplan/commands.test.ts`

### S-373: One door symbol definition (#373) `observed`
Given a door on a plan  
When it is drawn  
Then hinged doors show a leaf and quarter arc; sliding and garage doors show no swing sector  
Evidence: `src/types/floorplan/doors.test.ts`

### S-374: Door width field means the wall opening width (#374) `observed`
Given the Door tool  
When I place the default door  
Then the field reads "Wall opening width", the width is 80 and no rule remark appears  
Evidence: `src/types/floorplan/doors.test.ts`

### S-375: Door display names follow their size (#375) `observed`
Given a library door "Interior door 80"  
When I resize it to 90  
Then the name reads 90; a user-given name stays  
Evidence: `src/types/floorplan/doors.test.ts`

## [BLD-ROOM] Rooms (#201)

### S-383: Rooms are derived by clicking inside closed walls (#383) `observed`
Given closed walls  
When I click inside with the Room tool  
Then a room is created; clicking an existing room selects it  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-384: Rooms follow wall edits in the same undo step (#384) `observed`
Given a room  
When a partition splits it  
Then the larger part keeps the room and a new room is added, in the same undo step  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-385: Add a room by inside size (#385) `observed`
Given the "Add a room by size" action  
When I type 2.40 × 3.00 m  
Then one named 7.20 m² room with walls is built  
Evidence: `src/types/floorplan/editor/roomsize.test.ts`

### S-386: Room name, use and ventilation (#386) `observed`
Given a selected room  
When I set name, use and ventilation  
Then use writes the classification and ventilation is published to the level; new rooms are named "Room"  
Evidence: `src/types/floorplan/commands.test.ts`, `src/types/floorplan/editor/chrome.test.tsx`

### S-388: Rooms numbered per storey (#388) `observed`
Given storey L1  
When I create its first room  
Then it is numbered 101 / R101  
Evidence: `src/types/floorplan/editor/roomsize.test.ts`

### S-389: Room separator for open plans (#389) `observed`
Given an open plan  
When I draw a room separator  
Then two rooms exist without a wall and are lit together  
Evidence: `src/engine/rules.test.ts`, `src/types/floorplan/commands.test.ts`

### S-390: Move a room with its walls (#390) `observed`
Given a room with openings  
When I move it  
Then its walls move, size and openings are kept; a shared wall asks for both rooms  
Evidence: `src/types/floorplan/commands.test.ts`, `src/types/floorplan/editor/editor.test.ts`

### S-391: Room quick fixes (#391) `observed`
Given two rooms in one outline, or a closed area with none  
When problems are listed  
Then each offers a fix; other problems offer none  
Evidence: `src/types/floorplan/problemfix.test.ts`

### S-392: Room on-object actions (#392) `observed`
Given a selected room  
When I look at its actions  
Then Rename, Clear height, Add window, Split, then More ending with Delete  
Evidence: `src/types/floorplan/editor/chrome.test.tsx`

### S-393: Room labels on the plan never overlap and wrap long names (#393) `observed`
Given rooms with long names  
When I zoom in and out  
Then labels never overlap; long names wrap or shrink; a label with no free spot is left out  
Evidence: `src/types/floorplan/editor/chrome.test.tsx`, `src/types/floorplan/editor/editor.test.ts`

### S-394: Stable room ids, numbers as labels (#394) `observed`
Given items referencing room R07  
When rooms are renumbered  
Then references still work  
Evidence: `src/types/floorplan/ux-plan.test.ts`

### S-861: Editing a dimension moves a wall but the room separator does not follow — a room drops to 0 m2 (#861) `observed`
Given a separator ending on a wall  
When that wall moves  
Then the separator follows and both rooms keep their areas  
Evidence: `src/types/floorplan/joins.test.ts`

### S-901: Deleting a room used by items is not blocked and leaves orphaned items with a technical error (#901) `observed`
Given a room used by other items  
When I delete it  
Then I am asked to undo with the items named, and an orphaned item says so in plain words  
Evidence: `src/runtime/orphan-room.test.ts`

## [BLD-STOREY] Storeys and heights (#202)

### S-395: Add a storey above (#395) `observed`
Given a floor plan  
When I choose "+ Add a storey above"  
Then a plan with the next level id and elevation is created and connected once to consumers  
Evidence: `src/sdk/storeys.test.ts`

### S-396: Storey name (#396) `observed`
Given two storeys both called L0 from an older workspace  
When they are listed  
Then their names keep them apart  
Evidence: `src/types/schedule/schedule.test.ts`

### S-398: Ghost of the storey below (#398) `observed`
Given a storey above another  
When I edit it  
Then the storey below is drawn at 15 % and cannot be picked  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-399: Room clear height - level default, room override, measured (#399) `observed`
Given a room shown in 3D  
When I edit its height  
Then the edit is routed to the owning floor plan  
Evidence: `src/types/model/scene/heights.test.ts`

## [BLD-DIM] Dimensions and annotations (#203)

### S-404: Driving dimensions (#404) `observed`
Given a stored wall-to-wall dimension  
When I edit it  
Then the lower-priority wall end moves and any residual is warned  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-405: Associative annotation dimensions (#405) `observed`
Given a dimension bound to a wall face  
When the wall moves  
Then the dimension end follows  
Evidence: `src/types/floorplan/editor/assocdim.test.ts`

### S-406: Automatic exterior dimension chains (#406) `observed`
Given a plan drawing  
When it is generated  
Then exterior chains sum to the overall (three chains for an L), with room dimensions, north arrow and scale bar  
Evidence: `src/types/floorplan/drawing.test.ts`

### S-407: Text notes (#407) `observed`
Given a floor plan  
When I add a text note  
Then it is placed and editable  
Evidence: `src/types/floorplan/editor/editor.test.ts`

## [BLD-EDIT] Selection and transforms (#204)

### S-411: Move, copy, rotate, mirror, array (#411) `observed`
Given selected elements  
When I move, copy, rotate, mirror or array with typed values  
Then one transform command is made; mirroring the house keeps areas, faces and joins  
Evidence: `src/types/floorplan/editor/editor.test.ts`, `src/types/floorplan/wall-drawing.test.ts`

### S-412: Band and shift selection (#412) `observed`
Given a plan with elements  
When I shift-click or drag a band  
Then shift adds; left-to-right selects inside, right-to-left selects crossing  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-413: Match properties (#413) `observed`
Given two walls or two openings  
When I match properties  
Then the target takes the source's type or size  
Evidence: `src/types/floorplan/editor/editor.test.ts`

### S-414: Keyboard drawing with a crosshair (#414) `observed`
Given keyboard crosshair drawing  
When I press Enter, or click the mouse  
Then Enter places a point at the crosshair; a click deactivates the crosshair  
Evidence: `src/types/floorplan/editor/drafts.test.ts`

### S-416: On-object actions per selection (#416) `observed`
Given a selected wall, door, window or several  
When I look at on-object actions  
Then at most four undoable actions show; read-only disables writes with a reason  
Evidence: `src/types/floorplan/editor/chrome.test.tsx`

### S-908: Move with a typed distance teleported a wall to the other side of the room without warning (#908) `observed`
Given a wall selected for Move  
When the move would pass the wall across the room, or the base point is far from the wall  
Then the tool asks for the same move again, or names the far base point  
Evidence: `src/types/floorplan/editor/editor.test.ts`

## [BLD-TRACE] Drawing over an underlay (#205)

### S-418: Trace walls over a PDF underlay (#418) `observed`
Given a PDF underlay with line pairs  
When I use Trace  
Then one wall is emitted on the axis or face, using the second line at wall thickness  
Evidence: `src/types/floorplan/editor/trace.test.ts`

### S-419: Snap to underlay lines (#419) `observed`
Given an underlay with up to 20,000 segments  
When I move the cursor near a line end  
Then both ends snap, under 4 ms  
Evidence: `src/types/floorplan/editor/trace.test.ts`

### S-420: Correcting the underlay scale rescales traced walls (#420) `observed`
Given walls traced on an underlay  
When I correct its scale  
Then the walls are rescaled and stay on the same page points  
Evidence: `src/types/floorplan/editor/rescale.test.ts`

## [BLD-ROOF] Roofs (#206)

### S-422: Roof by shape name (#422) `observed`
Given a footprint  
When I pick gable, hip, mono-pitch or flat  
Then the ridge runs along the longer side; a pitch change alters slope area, not footprint  
Evidence: `src/types/model/editor/chrome.test.tsx`, `src/types/model/model.test.ts`

### S-423: Per-side roof slopes and overhangs (#423) `observed`
Given a roof  
When I set pitch and overhang per side  
Then the ridge moves toward the steeper side and per-side data is kept on later edits  
Evidence: `src/types/model/editor/chrome.test.tsx`, `src/types/model/r2.test.ts`

### S-425: Flat roof with build-up and parapet (#425) `observed`
Given a flat roof  
When I edit it  
Then build-up and parapet are kept, including on stepped thick walls  
Evidence: `src/types/model/roofshape.test.ts`

### S-426: Roof windows (#426) `observed`
Given a roof plane  
When I add a roof window  
Then it cuts the roof, shows glass in 3D and is scheduled; off-slope windows are reported, not drawn  
Evidence: `src/types/model/roofwindows.test.ts`

### S-429: Roof plan drawing (#429) `observed`
Given a roof  
When the roof plan is drawn  
Then edges, fall arrows, pitches and dashed walls under the overhang show; a parapet shows its inner face  
Evidence: `src/types/model/roofplan.test.ts`

## [BLD-STAIR] Stairs (#207)

### S-435: Straight, L and U stairs (#435) `observed`
Given the stair tool  
When I make a straight, L or U stair  
Then risers are at most 180 mm, path length is treads times going, L and U split around a landing  
Evidence: `src/types/model/scene/tools.test.ts`

### S-436: Stairs drawn on the floor plan (#436) `observed`
Given a model with stairs  
When I open the floor plan  
Then treads, the 1.00 m cut, walking line and arrow are drawn per storey  
Evidence: `src/types/floorplan/editor/plot.test.ts`, `src/types/floorplan/stairs.test.ts`

### S-437: Stair opening in the slab (#437) `observed`
Given a stair under a slab  
When the model is built  
Then the slab above has a void that the 3D cap does not cover  
Evidence: `src/types/model/model.test.ts`

## [BLD-STRUCT] Structure and other elements (#208)

### S-440: Railings on stairs and drawn paths (#440) `observed`
Given a stair or a drawn path  
When a railing is derived or drawn  
Then free sides get railings, wall sides none unless forced, posts at corners and at most 1.5 m apart  
Evidence: `src/types/model/railings.test.ts`

### S-441: Posts and columns (#441) `observed`
Given a level in the model  
When I place, change or remove a square or round post  
Then it reaches the wall top or given height and ids stay unique  
Evidence: `src/types/model/posts.test.ts`

### S-442: Slabs from room outlines (#442) `observed`
Given a slab linked to a room outline  
When the room is removed  
Then the slab has no outline, since it references rather than copies  
Evidence: `src/kernel/building/building.test.ts`, `src/types/model/model.test.ts`

## [BLD-VIEW3D] 3D model view (#209)

### S-451: 3D model of the building from the floor plans (#451) `observed`
Given a floor plan drawn from scratch  
When the model item computes  
Then the scene has walls cut at openings, glass, floors, slabs, roofs and stairs; garage doors are one panel  
Evidence: `src/types/model/openings3d.test.ts`, `src/types/model/scratch-plan.test.ts`

### S-452: Orbit, pan, zoom and view cube (#452) `observed`
Given the 3D view  
When I orbit, pan, zoom or click the view cube  
Then the camera moves; 54 cube cells map to 26 directions; reduced motion is instant  
Evidence: `src/types/model/scene/tools.test.ts`

### S-453: Saved views (#453) `observed`
Given a 3D camera position  
When I save or delete a view  
Then both are undoable commands and malformed views are rejected  
Evidence: `src/types/model/r2.test.ts`

### S-454: Edit elements from 3D (#454) `observed`
Given a wall, opening or room selected in 3D  
When I edit it  
Then the edit goes to the owning floor plan, or the view says why not  
Evidence: `src/types/model/scene/tools.test.ts`

### S-457: Site context in the building 3D (#457) `observed`
Given Land connected to the building  
When I open 3D  
Then terrain, neighbours and backdrop show, and the published building scene does not depend on them  
Evidence: `src/types/model/scene/site.test.ts`

### S-458: Phones get a lighter 3D (#458) `observed`
Given a phone  
When I open 3D  
Then reduced quality is used; desktop and tablet keep full quality  
Evidence: `src/types/model/scene/tier.test.ts`

## [BLD-STAGE] Construction stages (#211)

### S-477: Stage tags on walls, wall layers and openings (#477) `observed`
Given walls, layers and openings  
When I set a stage tag or clear it  
Then the tag is carried in the solution; clearing returns the default by kind  
Evidence: `src/types/floorplan/commands.test.ts`

### S-478: Stage of 3D model elements (#478) `observed`
Given a 3D node without its own stage  
When stages are read  
Then it shows its kind's default  
Evidence: `src/types/model/editor/stage.test.ts`

## [LIB-TYPE] Wall and opening types (#227)

### S-569: Wall types with custom build-ups (#569) `observed`
Given a custom wall type with layers  
When I save it in the Catalog  
Then thickness and U are computed and it is published as a wall type  
Evidence: `src/types/library/library.test.ts`

### S-570: Real Polish wall types (#570) `observed`
Given the Catalog  
When I look for Polish wall build-ups  
Then common ones are offered  
Evidence: `src/types/floorplan/editor/walltype-catalog.test.ts`

## [BLD-VMODE] View modes (#823)

### S-824: View mode switcher in Building, Installations and Interior (#824) `observed`
Given a Building, Installations or Interior item  
When I open it and switch view mode  
Then six modes are offered, Plan is default, the mode is saved per item; a room-less Unfolded room falls back to Plan  
Evidence: `docs/dev/e2e/run.mjs` flow `view-modes` (passes in CI)

### S-825: Plan mode (#825) `observed`
Given an item in Plan mode  
When it draws  
Then walls, openings, dimensions and rooms of the current level show and no 3D engine loads  
Evidence: `docs/dev/e2e/run.mjs` flow `view-modes` (passes in CI)

### S-826: Plan + wall mode (#826) `observed`
Given Plan + wall mode  
When I click a wall or press next / previous  
Then its elevation shows beside the plan, walking the room clockwise, without 3D  
Evidence: `src/shell/wallViews.test.ts`

### S-827: Unfolded room mode (#827) `observed`
Given a selected room  
When I choose Unfolded room  
Then the plan and all labelled wall elevations show on one screen; without a room the mode is disabled  
Evidence: `src/shell/wallViews.test.ts`

### S-828: Split 2D/3D mode (#828) `observed`
Given Split 2D/3D mode  
When I select in one view  
Then the other selects it too; 3D draws only the current level at lower quality  
Evidence: `docs/dev/e2e/run.mjs` flow `view-modes` (passes in CI). Not asserted by any test: 3D draws only the current level at lower quality

### S-829: 3D mode (#829) `observed`
Given an item  
When I choose 3D  
Then every level shows and the engine loads only now  
Evidence: `docs/dev/e2e/run.mjs` flow `view-modes` (passes in CI). Not asserted by any test: every level shows

### S-831: View modes stay fast (#831) `observed`
Given only 2D modes used  
When I work and switch back from 3D  
Then no 3D code is downloaded in 2D, the canvas is freed and the boot size gate holds  
Evidence: `docs/dev/e2e/run.mjs` flows `view-modes` and `wall-views` (pass in CI)

## Recorded from tests (new closed issues)

### S-990: Typed lengths accept expressions, units, decimal comma and relative values (#990) `observed`
Given a length field  
When I type `75+100+90cm`, `2,65 m` or `+52,6`  
Then it is read as a length, a signed value changing the current one; bad input gives a PL/EN message  
Evidence: tests listed in #990

### S-991: Changing a measured or ordered value asks first (#991) `observed`
Given a value measured on site or of an ordered element  
When I edit it  
Then it is not replaced until I say the change is planned or a correction  
Evidence: tests listed in #991

### S-992: Change the finish or another non-core layer of one wall side (#992) `observed`
Given a wall with non-core layers  
When I set the finish thickness of one side  
Then that face moves and the room outline follows  
Evidence: tests listed in #992

### S-993: The plan drawing hatches walls by material, with a legend (#993) `observed`
Given a floor plan  
When its drawing is generated  
Then walls are hatched by material and a legend lists the hatches  
Evidence: tests listed in #993

### S-994: The plan drawing tags openings and rooms (#994) `observed`
Given a floor plan  
When its drawing is generated  
Then openings are tagged with size and rooms with number, name, area and level  
Evidence: tests listed in #994

### S-995: Room height labels in 3D never overlap (#995) `observed`
Given rooms in the 3D view  
When their height labels collide  
Then the larger room's label stays and a selected room's always shows  
Evidence: tests listed in #995

### S-996: List and search the elements of the floor plan (#996) `observed`
Given the floor plan List pane  
When I search  
Then rooms, windows, doors and walls are grouped with counts and filtered  
Evidence: tests listed in #996

## Internal behaviour (spec only, no issues)

### S-INT-01: Room geometry from walls `observed`
Given any set of closed walls, in any input order  
When the plan is solved  
Then rooms are closed with exact areas, the result is the same on every run and tiny misalignments create no sliver rooms  
Evidence: `src/kernel/__tests__/property.test.ts`, `src/kernel/__tests__/solve.test.ts`

### S-INT-02: Gaps and near joins `observed`
Given a wall ending just short of another  
When the plan is solved  
Then a small gap still closes the room, a larger one leaves the wall free  
Evidence: `src/kernel/__tests__/near-tee.test.ts`, `src/kernel/__tests__/corner-gap.test.ts`

### S-INT-03: Bad input `observed`
Given broken references, zero lengths or overlapping openings  
When the model is solved  
Then problems are listed and nothing throws  
Evidence: `src/kernel/__tests__/solve.test.ts`, `src/kernel/building/building.test.ts`

### S-INT-04: Reference line `observed`
Given a chain drawn clockwise or counter-clockwise on any reference line  
When it closes  
Then interior areas match the chosen reference and exterior layers face outside  
Evidence: `src/types/floorplan/reference.test.ts`

### S-INT-05: Slabs, roofs and stairs geometry `observed`
Given storeys with roofs and stairs  
When the building is derived  
Then outlines, voids and roof planes are closed and consistent  
Evidence: `src/kernel/building/building.test.ts`

### S-INT-06: Published data `observed`
Given a plan or model  
When it publishes its outputs  
Then outputs validate against their contracts, ids are unique and every row carries a status  
Evidence: `src/types/model/model.test.ts`, `src/kernel/semantic/semantic.test.ts`

### S-INT-07: Older data `observed`
Given a stored plan or model of an older version  
When it is opened  
Then it is migrated once and areas are kept  
Evidence: `src/types/floorplan/floorplan.test.ts`, `src/types/model/model.test.ts`

### S-INT-08: Undo and invariants `observed`
Given hundreds of random commands with undo and redo  
When they run  
Then every invariant holds  
Evidence: `src/types/floorplan/fuzz.test.ts`, `src/types/model/model.test.ts`

### S-INT-09: 3D scene upkeep `observed`
Given repeated re-renders  
When elements change  
Then only changed meshes are rebuilt and nothing leaks  
Evidence: `src/types/model/scene/scene.test.ts`, `src/types/model/r2.test.ts`

### S-INT-10: Properties limits `observed`
Given any selection  
When Properties are shown  
Then Basic shows at most 6 main fields with the same commands as Pro, and read-only disables writes  
Evidence: `src/types/floorplan/editor/chrome.test.tsx`, `src/types/model/editor/chrome.test.tsx`
