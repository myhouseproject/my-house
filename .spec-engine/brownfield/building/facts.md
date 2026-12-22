# Building: inventory facts (generated, no AI)

Source: GitHub Issues under #197 and the code at commit `a11afa803db404cf5a9fd091efc8ebd047a2f902` (main, 2026-12-21). Every number is a count from a script; nothing here is interpreted.

- Issues crawled: 181 (levels: category 1, item types 2, features, atomic items)
- Atomic items: 155 (85 closed, 70 open)
- Open issues labelled `needs decision`: 6
- Correction (2026-12-22): an earlier version listed 53 code files as not cited by any Building issue. They belong to Interior (`types/room`, `shell/rooms`) and Documents (`types/section`), and issues there cover them. Path citation by folder cannot detect unspecified behaviour, so that measure was dropped. See `gaps.md` for the test-based measure.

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

