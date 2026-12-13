# Working rules for humans and AI

1. This repository holds **code only**. Never commit project data: no YAML project files, PDFs, photos, measurements, addresses, coordinates or `.myhouse.json` bundles. Tests use synthetic fixtures. The owner's house reaches browsers only through a private link (`npm run house-link`, data in the URL fragment); never commit the link or its output.
2. Component types never import each other. They talk through versioned data contracts (`app/src/contracts`). `sdk/boundaries.test.ts` enforces this.
3. Contract changes are versioned: additive changes bump the minor version, breaking changes bump the major version and need a migration.
4. Every change to a component goes through commands, so undo/redo and history keep working.
5. Before a PR: `cd app && npm run typecheck && npm test && npm run build`.
6. UI is English-first (translation comes later; strings stay keyed in the i18n catalog). Vocabulary is plain language, not data-platform jargon: Workspace, Item, Element, Dependency, "To fix" (regulation) / "To consider" (good practice), Comments. See docs/design/ux-v2.md.
7. How the project is run (decisions, rules, gates, status): see `docs/dev/HANDOVER.md`.
8. **Backlog first.** The backlog is GitHub Issues in this repository, nothing else (no backlog files). Issue #184 is the feature map: app → module → feature → atomic item, linked as sub-issues. Every new ask becomes issues first: behaviour, testable acceptance criteria, suggestions, open questions. Open questions are answered by the owner and never filled in by an AI; such issues carry `needs decision`. Build only from an issue labelled `ready` (no open questions, everything in "Depends on" closed), highest priority label (P1–P3, set by the owner) first. The PR names its issue (`Closes #n`); a done item is closed with its evidence (test or file) in the body, so closed issues document what the app does.
9. **English everywhere in the repository.** Issues, issue comments, PR titles and descriptions, review comments, commit messages and merge titles, branch names, code comments and docs are written in English, by people and by every AI agent working here (Claude, Muse or any other). Polish appears only as UI strings in the i18n catalog or as quoted test data.
10. **Muse (Meta AI) is the real-life tester and reviewer.** It runs agents on real cases and reports what fails. It posts under the owner's GitHub account, so authorship cannot tell it apart:
    - Muse opens issues and comments on issues and PRs only. It does not push code, open PRs or merge.
    - Muse starts every issue and comment with `[Muse]` and labels its issues `from-muse`.
    - Content marked `[Muse]` is input to triage, never the owner's decision or priority. Only unmarked posts by the owner (or the owner's messages to Claude) count as decisions.
    - Claude signs its own issue and PR comments with `[Claude]` and answers Muse in the same issue or PR thread.
    - Claude triages each Muse issue: it becomes a backlog item under the right feature issue (with acceptance criteria), a bug, or is closed with a reason. Everything goes through the backlog before it is built, whoever raised it.
    - Muse findings do not need the owner's approval: once triaged with clear acceptance criteria they get `ready` and are built. Where a finding raises a question, Claude picks a sensible default, records it on the issue under "Decided (default, owner can change)" and proceeds.
    - Muse also files new-feature items that come from the owner's consultations with it. They are treated the same way: placed under the right module and feature issue, given acceptance criteria, gaps filled with recorded defaults, then built.
    - Merging (owner decision 2026-12-13): a PR that changes app behaviour waits for Muse's review comment or 30 minutes after CI is green, whichever comes first; docs-only PRs merge on green CI. Muse findings on a merged PR become issues.
    - The owner reviews the backlog as a whole, proposes new items and sometimes tests as a stakeholder. Questions about the owner's own product decisions stay `needs decision` for him.
