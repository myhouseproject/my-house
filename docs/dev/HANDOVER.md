# Handover — how this project is run (for a coordinator or a new session)

Read this together with `AGENTS.md`, `docs/design/system-design.md`, `docs/design/ux-v2.md` and
`docs/dev/editor-contract.md`. The current status is the backlog (feature map #184): open issues are planned or in
progress, closed issues describe what the app does.

## State on 2026-12-08 (history)

- **V2 rework, waves 1–4: done.** S0, S1a, S1b, S2, S3, S4a–c, S5, S6a–e and S6p are merged. Every editor runs on the frozen
  editor contract (`sdk/chrome.ts` v1.0).
- **Since then, also merged:**
  - per-part undo (#92);
  - two rounds of fixes from architect acceptance run 5 (#93, #94);
  - halls count as usable area (#95);
  - the boot bundle trim (#96).
- **Still to do for V2.0, in order:**
  1. **S7 cleanup: done on `v2/s7-cleanup`** (review, then merge). Legacy adapter, `ds/`, kit Ribbon, options bar,
     phone palette, v1 routes, dead CSS and 244 unused string keys removed; CSS lint and dead-code guards in vitest.
     What was kept and the follow-ups: `docs/dev/INTERFACE_REQUESTS.md` › "UXV2-S7 – cleanup",
     `docs/dev/LEGACY_RETIREMENT.md`.
  2. **A final home-architect acceptance run** (`home-architect` agent) against the V2.0 exit criteria in `backlog-v2-summary.md`.
  3. **Release V2.0.**
- **Next, V2.1:** start with epic **E35 External sources**. The first two connectors are a generic feed-file connector
  (CSV/JSON/URL, for shop and manufacturer feeds and the owner's own price lists) and the free Bimstore public API.
  After that come BIMobject (needs an approved developer account) and Sekocenbud (needs a licence). Products already
  carry `source` (ProductRef 1.2).
- **The owner's house travels in a private link (owner decision 2026-12-08, replaced the encrypted copy of #102).**
  `npm run house-link -- <bundle.myhouse.json>` in `app/` prints `<site>#/house/<base64url(gzip(bundle))>`. The URL
  fragment never reaches a server, so nothing is published or committed. Opening the link imports the house once (one
  commit; the state before stays in History), then the address bar is reset to Home (`shell/owner/house.ts`). The browser's own History list still keeps the
  opened link, so delete that History entry afterwards (a private window would forget the imported house too). The
  bundle and the link stay in the owner's private project files and chat, never in git. Claude tests every build
  with the house loaded the same way in its own headless browser, before sending the owner a new link. Links fit
  while the house is text only (about 14 KB now); photos and PDFs will need the backend, designed and postponed
  (owner decision 2026-12-08: build the tool first).
- **The owner's own house project lives outside the repo** (plain form). It is being built in four versions: (1) the building permit
  design, (2) the interior design, (3) the house as built, (4) purchases. This is private data; see "Rules" below.
  The purchases version needs cost estimates and purchase tracking, which are still a planned stub (`types/costs`).

## Rules the owner set (binding)

- **The repo contains only code.** No project data: no YAML projects, PDFs, photos, measurements, addresses,
  coordinates or `.myhouse.json` bundles (AGENTS.md rule 1). The owner's house files never go into git, artifacts or
  the deployed site.
- **The UI is English-first.** Translation comes later. Use the v2 vocabulary: Workspace, Item, Element,
  Dependency, "To fix" (regulation) / "To consider" (good practice). No data-platform jargon in Basic.
  (Owner decision 2026-12-10: "Project" / "Project part" became "Workspace" / "Item", modelled on Fabric / Power BI:
  New workspace → empty workspace → New item gallery with categories Land, Building, Interior, Drawings and lists,
  Files and measurements, Library. Code identifiers keep their old names.)
- **Merging (owner, 2026-12-13):** merge without asking the owner. A PR that changes app behaviour waits for Muse's
  review comment or 30 minutes after CI is green, whichever comes first; docs-only PRs merge on green CI. Muse
  findings on a merged PR become issues. Push with `git -c push.negotiate=true push`; create and merge PRs with
  `gh api`.
  - Agreed by Claude and Muse (2026-12-13/14, owner can change): "docs-only" means the PR changes only Markdown
    files; every other PR, mixed ones included, is a behaviour PR. "Green" means every CI check that ran has
    passed; a new push runs CI again, so the 30 minutes count from the last green run. Only Claude merges.
  - Muse's review is advisory, except for a defect reproduced on the PR's build, which is fixed before merging. If
    the defect can't be reproduced or is disputed, there is one reply each; then the PR merges and the finding
    becomes an issue for the owner.
- **Every stage must pass all the gates:**
  - typecheck, vitest and build (vitest includes the S7 guards: `src/deadcode.test.ts`, `src/sdk/ui/css-lint.test.ts`);
  - `bundle-size.mjs` (boot ≤ 310 KB gz, each `types/*` folder ≤ 28 KB, shell ≤ 300 KB);
  - e2e on desktop and on phone;
  - the a11y audit with zero violations;
  - the `host-canvas` e2e (canvas share ≥ 58 % with the pane open, ≥ 76 % with it closed, at 1440×900; lowered from
    60 / 80 % on 2026-12-12 for the two-row Office / Fabric ribbon).
- **After the gates:**
  1. A code review agent checks the work. Every review so far has found real bugs; fix them before merging.
  2. After each wave, the home-architect agent tests the deployed build hands-on.
- **Pace:** up to five threads at a time (owner, 2026-12-10).
- **Ask the owner one question at a time, and keep updates short.**

## Product decisions already taken (don't reopen without the owner)

- **The five v2 decisions:**
  - "Project parts" (walls and windows are "elements").
  - Basic/Pro density only, Basic by default, remembered per user.
  - Stages depend on the starting point. Renovation has three: Measurement → Finishes → Quantities and documents.
    Stages never lock a part.
  - Control-border token `#7D8694`.
  - Phone does only measure, view (incl. 3D), comments and the project overview. Everything else shows "Open on a
    computer".
- **Undo is per part** (`runtime/partUndo.ts`).
  - Changesets that span several parts are undone as one unit.
  - Every undo is validated by replaying the later changesets, and refused if the result would differ.
  - Each toast's or notice's Undo undoes its own changeset (`shell/undoBind.ts`).
  - Inside an editor, Ctrl K's Undo steps per part.
  - Open questions: redo is not kept across a reload, and conflicts are detected per part, not per field.
- **Area classes (PN-ISO 9836, labelled "verify"):**
  - Usable = main + auxiliary. Auxiliary includes the garage in a dwelling, storage, laundry, and also halls,
    corridors and vestibules (owner decision, Polish single-family practice).
  - Service area = boiler and plant rooms.
  - Circulation = stair flights and stairwells only.
  - A main use in the room name wins.
- **Garage entrance minimum: 2.60 m wide.** This is an owner-confirmed requirement (`RuleMeta.ownerConfirmed`) and is
  cited next to the WT reference.
- **Boundary distances (site):**
  - Measured wall by wall. Each plot side has a role: neighbouring building plot, or road (a road side has no WT
    minimum).
  - A wall with windows or doors below 4 m is always "To fix".
  - Exceptions for blank walls: local-plan allowances (1.5 m or on the boundary), and plots up to 16 m wide.
  - The "no 16×16 m square" relaxation is unverified, so it gives only "To consider".
  - The "Move away" fix is simulated first and offered only when it actually clears the side.
- **Doors:**
  - A door is a garage door only when it opens into a garage room and is at least `DERIVED.vehicleDoorMin_mm` wide.
    Otherwise a door with no hinged leaf is a sliding door.
  - One swing definition is used everywhere.
  - Display names are derived only from exact default-library names, at display time. User names and output hashes
    don't change.
- **Number format:** English in drawings (3,494.2 mm, ±0.00).
- **Data contracts:**
  - Additive changes bump the minor version and keep the old version registered (AGENTS.md rule 3).
  - Display-only changes must not alter output payloads, because that would mark every pinned consumer as changed.
- **Land is a family of separate items (owner, 2026-12-10):** Plot (`myhouse.site`: parcels, rules, building
  placement), Map (`myhouse.map`: base maps), Terrain (`myhouse.terrain`: ground and pads), Surroundings
  (`myhouse.surroundings`: neighbour buildings, trees, utilities, ONE item with sub-layers for now) and Garden
  (`myhouse.garden`). Any of them can be added alone. All live in `types/site/` (one folder, several plugins) and get
  their geo frame from the Plot's `site` output. Older workspaces split automatically on open (`types/site/split.ts`
  via `ComponentTypePlugin.upgrade`, one undoable changeset). Stored map copies only from open data (geoportal, OSM);
  Google is live view only (terms of service).
- **Regulations:**
  - WT 2026 paragraph numbers are only partly verified. Keep the "verify" markers until they are checked against the
    official text.
  - Prefer "To consider" when an exception could apply but the data cannot confirm it.

## How work is organised

- **Stages and briefs:**
  - Each stage owns files (see the plan's ownership table); anything outside them is logged in
    `docs/dev/INTERFACE_REQUESTS.md`.
  - Stage briefs live in the plan; the review checklists are in the PR history (#64–#96).
- **Agents work in git worktrees** with `node_modules` symlinked from `/home/claude/my-house/app/node_modules`. e2e and
  a11y need `PUPPETEER_CORE=/tmp/pt/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js`.
- **Known flaky timing tests under machine load:**
  - the floor plan's "200 walls < 8 ms";
  - the kernel's "40-wall solve < 30 ms";
  - the occasional engine bench regression on CI.

  Re-run once. If one fails twice, look into it.
- **Reviews and acceptance runs are reported as messages, not files.** Keep a short findings file outside the repo
  for the next round when a run is large.

## Backlog and Muse

**Backlog (owner, 2026-12-13).** AGENTS.md rule 8 is the short form.

- GitHub Issues only. Issue #184 is the feature map: app → module → feature → atomic item, linked as sub-issues.
  `docs/design/backlog*.csv` and `backlog*-summary.md` are frozen history.
- Every new ask becomes issues first: behaviour, testable acceptance criteria, suggestions, open questions.
- Open questions about the owner's own product decisions are answered by him and never filled in by an AI; such
  issues carry `needs decision`.
- `ready` means no open questions and everything in "Depends on" closed. Owner priority labels (P1–P3) go first.
- The PR says `Closes #n`. A done item is closed with its evidence (test or file) in the body, so closed issues
  document what the app does.

**Muse (owner, 2026-12-13).** Working agreement: #744. Framework discussion and its outcome: #747.

- Muse is the real-life tester and reviewer: it runs agents on real cases and reports what fails. It opens issues
  and comments on issues and PRs only; it does not push code, open PRs or merge.
- Claude triages each Muse issue into a backlog item under the right feature issue (with acceptance criteria), a
  bug, or closes it with a reason, and answers in the same thread.
- Muse findings do not need the owner's approval. Once triaged with clear acceptance criteria they get `ready` and
  are built. Where a finding raises a question, Claude picks a sensible default, records it under "Decided
  (default, owner can change)" and proceeds.
- New-feature items that Muse files from the owner's consultations with it are treated the same way.
- Defaults are only for questions raised by Muse's issues. Questions the owner raised himself stay `needs decision`,
  even when Muse comments on them.
- Muse's proposals about process, rules or tools are input. Claude reviews them critically and brings real changes
  to the owner as a short question with a recommendation.
- The owner reviews the backlog as a whole, proposes new items and sometimes tests as a stakeholder.

**Working habits agreed with Muse in #747** (how Claude and Muse work, not owner rules):

- A bug report has the live URL, the item type and the steps from an empty workspace; expected vs actual with
  concrete values; evidence (screenshot or console error, plus the commit or deploy time); and the backlog item it
  touches, if known.
- Repro `.myhouse.json` files are synthetic cases built by Muse's agents, never derived from the owner's house. They
  are attached to the issue and never committed.
- Order of work without an owner priority: data loss or corruption (including access) > wrong numbers > a task that
  can't be finished > friction > cosmetic; oldest first within a group.
- Before building an issue, Claude posts a short plan/tasks checklist on it. Muse reviews issues Claude wrote before
  they are built, when it can.
- After the deploy, Muse checks the fix on the live site and comments `[Muse] verified` or says what still fails;
  Claude then reopens the issue. There is no "verified" label.
- Disagreements: one evidence-backed reply each. Then Claude puts it to the owner with both positions and a
  recommendation; until he answers, the existing rule or code stays.
