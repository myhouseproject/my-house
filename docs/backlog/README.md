# Feature backlog

The single list of everything the app does, does partly, or is meant to do: one **atomic item** per behaviour that can
be built and tested on its own. Work starts from an item here, never from an unwritten assumption.

- One YAML file per module: [land.yaml](land.yaml), …, [tools.yaml](tools.yaml).
- [OVERVIEW.md](OVERVIEW.md): counts by module, area and status, the **Ready to build** list and every open question.
- [backlog.csv](backlog.csv): one row per item, for Power BI or Excel.

Both generated files come from `node scripts/backlog.mjs` (in `app/`). `src/backlog.test.ts` fails CI when an item is
invalid or the generated files are stale. The older story lists `docs/design/backlog.csv` (v1) and
`docs/design/backlog-v2.csv` are frozen history; items here cite them as `v2:E13-F01-S01`.

## Item fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | `PREFIX-AREA-NNN`, for example `LND-PLOT-003`. Stable for ever: never renumbered, never reused. |
| `area` | yes | One of the file's `areas` codes; the id's middle part. |
| `title` | yes | The behaviour in a few words. |
| `status` | yes | `done`, `partial`, `in-progress` or `planned` (below). |
| `behaviour` | | One or two sentences: what the user sees happen. |
| `acceptance` | yes | Testable criteria. Each one can be checked by a test or by a person in the app. |
| `evidence` | done, partial | Files in the repo that prove it: `path` or `path › text that must appear in it` (a test name, usually). CI checks both. |
| `gaps` | partial | What is still missing. |
| `depends` | | Ids that must be `done` first. |
| `open` | | Questions nobody has decided. **Never answer one by assumption**: an item with an open question is not ready. |
| `suggestions` | | Claude's proposals. They are not decisions until Radek confirms them. |
| `priority` | | `P1`, `P2` or `P3`. Set by Radek only. Unset = not prioritised. |
| `sources` | | Where the item comes from: `memory:<file>`, `usability:round9#3`, `v2:<id>`, `PR 135`, a chat date. |
| `notes` | | Anything else, including decisions taken ("Decided by Radek 2026-12-13: …"). |

## Status

- **done**: works today, with evidence in code or tests. A done item is also a regression guard.
- **partial**: some of the acceptance criteria hold; `gaps` lists the rest.
- **in-progress**: an open PR is building it.
- **planned**: agreed, suggested or reported, but not built.

An item is **ready** when it is planned or partial, has no open question, and every item in `depends` is done.
The generator lists ready items in priority order.

## How work is picked (spec first)

1. **Every new ask goes into the backlog first.** Before any code, write it as atomic items: acceptance criteria,
   dependencies, Claude's suggestions in `suggestions`, and every unclear point in `open`. Merge that PR on its own.
2. **Open questions go to Radek a few at a time**, never as a wall. His answer is recorded in `notes` with the date,
   the question is removed from `open`, and acceptance criteria are adjusted to the answer.
3. **Build only ready items.** Take the first ready item by priority (then by id). If something comes up while
   building that the item does not cover, add a new item (with an open question if needed) instead of guessing.
4. **The PR that builds an item updates it**: status, evidence (the new tests), and gaps if it stays partial. CI keeps
   the generated files in sync.
5. A usability finding or bug report becomes an item too (or a gap on an existing one), with its source.
