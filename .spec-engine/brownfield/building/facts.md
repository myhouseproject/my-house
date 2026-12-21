# Building: inventory facts (generated, no AI)

Source: GitHub Issues under #197 and the code at commit `a11afa803db404cf5a9fd091efc8ebd047a2f902` (main, 2026-12-21). Every number is a count from a script; nothing here is interpreted.

- Issues crawled: 181 (levels: category 1, item types 2, features, atomic items)
- Atomic items: 155 (85 closed, 70 open)
- Open issues labelled `needs decision`: 6
- Code files in Building scope (types/floorplan, types/model, types/room, types/section, kernel/building, shell/rooms, engine/rules.ts): 242
- Of those, cited by path in at least one Building issue: 188; not cited: 53

## Features

| Feature | Issue | State | Items closed/open | needs decision | Files cited | Test files cited |
|---|---|---|---|---|---|---|
| [BLD-WALL] Walls | #198 | open | 15/6 | 0 | 7 | 7 |
| [BLD-WTYPE] Wall types and layers | #199 | open | 5/4 | 0 | 4 | 3 |
| [BLD-OPEN] Doors and windows | #200 | open | 7/8 | 1 | 3 | 3 |
| [BLD-STOREY] Storeys and heights | #202 | open | 4/7 | 1 | 5 | 4 |
| [BLD-DIM] Dimensions and annotations | #203 | open | 4/4 | 0 | 3 | 3 |
| [BLD-EDIT] Selection and transforms | #204 | open | 6/6 | 1 | 4 | 4 |
| [BLD-TRACE] Drawing over an underlay | #205 | open | 3/1 | 0 | 2 | 2 |
| [BLD-ROOF] Roofs | #206 | open | 5/8 | 1 | 6 | 6 |
| [BLD-STAIR] Stairs | #207 | open | 3/2 | 0 | 4 | 4 |
| [BLD-STRUCT] Structure and other elements | #208 | open | 3/8 | 1 | 4 | 4 |
| [BLD-VIEW3D] 3D model view | #209 | open | 6/4 | 0 | 7 | 7 |
| [BLD-STAGE] Construction stages | #211 | open | 2/3 | 0 | 2 | 2 |
| [LIB-TYPE] Wall and opening types | #227 | closed | 2/0 | 0 | 1 | 1 |
| [BLD-BLDG-001] Many Building items per workspace | #796 | open | 0/0 | 0 | 0 | 0 |
| [BLD-BLDG-002] Merge one building drawn in pieces | #797 | open | 0/0 | 0 | 0 | 0 |
| [BLD-BLDG-003] Building holds no rooms | #798 | open | 0/0 | 0 | 0 | 0 |
| [BLD-VMODE] View modes | #823 | open | 7/1 | 0 | 0 | 0 |
| [BLD-BLDG-004] One Building card; 2D and 3D are view modes, not item types | #962 | open | 0/0 | 0 | 0 | 0 |
| [BLD-ROOM] Rooms | #201 | open | 13/4 | 0 | 7 | 7 |
| [BLD-SPACE] Spaces | #801 | open | 0/4 | 0 | 0 | 0 |
| [BLD-ROOMS-001] One Rooms item per building | #802 | open | 0/0 | 0 | 0 | 0 |
| [BLD-ROOMS-002] A room is a point inside plus a level | #803 | open | 0/0 | 0 | 0 | 0 |
| [BLD-ROOMS-003] Rooms: own gallery card or only inside Building? | #963 | open | 0/0 | 1 | 0 | 0 |

## Open issues needing a decision

- #381 [BLD-OPEN-014] Import an ordered window specification
- #397 [BLD-STOREY-003] Copy walls to the storey above
- #417 [BLD-EDIT-007] Contextual ribbon tab on selection
- #433 [BLD-ROOF-012] Default roof is not a 38° gable
- #440 [BLD-STRUCT-001] Railings on stairs and drawn paths
- #963 [BLD-ROOMS-003] Rooms: own gallery card or only inside Building?

## Code in Building scope not cited by any Building issue (by path)

- `app/src/shell/rooms/BriefRoom.tsx`
- `app/src/shell/rooms/RoomStart.tsx`
- `app/src/shell/rooms/aiKey.ts`
- `app/src/shell/rooms/assistantAi.ts`
- `app/src/shell/rooms/bathroom-set.test.ts`
- `app/src/shell/rooms/brief.test.ts`
- `app/src/shell/rooms/brief.ts`
- `app/src/shell/rooms/bring.test.ts`
- `app/src/shell/rooms/bring.ts`
- `app/src/shell/rooms/fromsource.test.ts`
- `app/src/shell/rooms/fromsource.ts`
- `app/src/shell/rooms/inspirations.test.ts`
- `app/src/shell/rooms/inspirations.ts`
- `app/src/shell/rooms/join.test.ts`
- `app/src/shell/rooms/join.ts`
- `app/src/shell/rooms/kinds.ts`
- `app/src/shell/rooms/plan.ts`
- `app/src/shell/rooms/rooms.test.ts`
- `app/src/shell/rooms/shapes.ts`
- `app/src/shell/rooms/walltable.test.ts`
- `app/src/types/room/bulk.ts`
- `app/src/types/room/commands.impl.ts`
- `app/src/types/room/commands.ts`
- `app/src/types/room/compute.ts`
- `app/src/types/room/draft.test.ts`
- `app/src/types/room/draft.ts`
- `app/src/types/room/editor.tsx`
- `app/src/types/room/elevation.test.ts`
- `app/src/types/room/finishes.ts`
- `app/src/types/room/fixture-rooms.json`
- `app/src/types/room/fixture-surfaces.json`
- `app/src/types/room/fixtures.ts`
- `app/src/types/room/index.ts`
- `app/src/types/room/model.ts`
- `app/src/types/room/room.css`
- `app/src/types/room/room.test.ts`
- `app/src/types/section/commands.impl.ts`
- `app/src/types/section/commands.ts`
- `app/src/types/section/compute.ts`
- `app/src/types/section/editor.tsx`
- `app/src/types/section/editorStrings.ts`
- `app/src/types/section/fixture-building-2.json`
- `app/src/types/section/fixture-building.json`
- `app/src/types/section/fixtures.ts`
- `app/src/types/section/index.ts`
- `app/src/types/section/model.ts`
- `app/src/types/section/naming.test.ts`
- `app/src/types/section/roof.test.ts`
- `app/src/types/section/roof.ts`
- `app/src/types/section/section.css`
- `app/src/types/section/section.test.ts`
- `app/src/types/section/snap.ts`
- `app/src/types/section/strings.ts`
