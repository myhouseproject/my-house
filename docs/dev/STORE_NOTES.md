# Store, commands, migration, runtime, CLI – R0 notes

Code: `app/src/store/`, `app/src/commands/`, `app/src/migrate/`, `app/src/runtime/`, `app/scripts/{cli,build-bundle,legacy-io}.ts`,
`app/scripts/{copy-project,check-dist}.mjs`. Tests: `store/store.test.ts`, `commands/commands.test.ts`,
`migrate/migrate.test.ts`, `runtime/runtime.test.ts` (all synthetic, no house data). `cd app && npx tsc -b && npx vitest run`.
New dev dependency: `fake-indexeddb` (tests only).

## Layout (same in IndexedDB, memory, a folder and a bundle)

```
tenant.yaml                                         myhouse.tenant/1
workspaces/<ws>/workspace.yaml                      myhouse.workspace/1 (zod-validated on load)
workspaces/<ws>/components/<id>/component.yaml      myhouse.component/1 (zod-validated; folder name = id)
workspaces/<ws>/components/<id>/<part>.yaml         parts listed in component.parts (path, schema '<stem>/<version>')
workspaces/<ws>/.recycle/<id>/…                     lifecycle.deleted set (the date is in the stamp, not the path)
blobs/manifest.yaml                                 myhouse.blobs/1: blobs[] {sha256, path, size, mime, name} + sources{} (legacy evidence ids)
blobs/<sha256>                                      binary files, content-addressed (staged uploads get the same path)
```

## Canonical YAML (`store/yaml.ts`, `store/layout.ts`)
- `toCanonicalYaml(value, { quantize, header })`, `parseYaml` (CORE schema: dates stay strings), `canonicalize`.
- Key order: envelope keys first (`path, schema, id, workspace, type, name, …, lifecycle, state`), then the document/2
  order from `doc/yaml.ts`, then alphabetical. Scalar lists inline, number matrices one row per line.
- Numbers: parts `walls|openings|rooms|levels|readings` → everything rounded to 0.1 (mm, as in document/2).
  Elsewhere, keys ending in `_mm` → 0.1, all other numbers → 6 decimals (m², PLN and ratios stay exact).
- Dates, ISO times, `yes/no/on/off`, numeric-looking strings, hex and `:`/`#` strings are quoted. Keys stay plain where safe.
- `serializeState(state)` gives all files of one workspace. `deserializeState(ws, files)` validates (folder/id/workspace
  agreement, recycle ↔ `lifecycle.deleted`, part paths). `diffFiles(before, after)` gives the commit payload (null = delete).
  `referencedBlobs(state)` returns every `blobs/<sha>` string in parts and settings.

## Stores
| | versions | binaries | use |
|---|---|---|---|
| `BrowserStore({ dbName? })` | full history, branches | yes | the app (IndexedDB `myhouse-store`: objects, commits, refs, blobs, drafts) |
| `MemoryStore()` | full history, branches | yes | tests, scripts |
| `LocalFsStore(root)` (Node, `store/localfs.ts`) | working tree only; log in `.myhouse/log.jsonl`; branch `main` only | yes | CLI, agents |

- `VersionedStore` = content-addressed objects (`sha256:` over bytes) + commits (full tree map path → object, parent,
  message, at, changed paths) + refs. A commit stores only the new objects. A no-op commit returns the base.
  `commit(branch, base, …)` rejects with `StoreConflictError` when the branch moved (optimistic concurrency, serialised
  per instance, checked again inside the IndexedDB transaction). A missing branch is created from `base`. `changes(commit)` gives the changed paths.
- Paths are checked (`..`, absolute, `\`, empty segments rejected).
- Blob stores: `BrowserBlobStore` (staged uploads in IndexedDB until saved; `url()` is synchronous, loads committed
  bytes lazily through `fallback` and notifies `subscribe`), `MemoryBlobStore`.
- One contract suite runs against all three stores.

## Bundles (`store/bundle.ts`)
`exportBundle(store, commit)` → `ProjectBundle` (text files + base64 binaries with mime). `stringifyBundle` uses a stable
key order. `parseBundle` validates the format and paths (binaries only under `blobs/`). `importBundle(store, branch, bundle,
{ mode })` is one commit; by default workspaces in the bundle replace same-id workspaces, and others stay.
`bundleFileName(name)` → `<slug>.myhouse.json`.

## Migration (`migrate/legacy.ts`)
`migrateLegacy({ projectFiles, manifestYaml, readFile, at, includeUnreferenced? })` →
`{ states, files, binaries, report }`. Mapping (one component per item, type `myhouse.<type>@1.0.0`):

| item type | parts | notes |
|---|---|---|
| documents | `files.yaml` (files/1: `path, name, mime, size, sha256, source?, status?, added?`) | only files that exist. Every source id is in `component.evidence` and `blobs/manifest.yaml`. Unavailable ones are in `report.missingSources` |
| survey | `readings.yaml` (readings/2: `evidence` blob path, `note`, `readings[]` with `value_mm`) | `spec.source` → `component.evidence` |
| floorplan (`plan-ground`, else the first) | `levels.yaml`, `walls.yaml` (walls + frozen_walls), `openings.yaml`, `rooms.yaml`, `issues.yaml` | `settings.level = L0` |
| model | `model.yaml` `{ cut_mm: 1600, surfaceDatum: core }` (plugin default) | legacy project id/name → `workspace.settings.legacyProject` |
| room | `room.yaml` `{ room }` (from `settings.room`) | |
| schedule | `schedule.yaml` `{ sort: number, title: <name> }` | |
| site / garden (planned) | none | `lifecycle.planned: true` |

Connectors from `inputs[]`, all `policy: review`. Id `c-<port>`, or `c-<port>-<source>` when a port has several.
Ports: survey ← documents.files on `evidence` · floorplan ← survey.measurements on `measurements` · model ←
floorplan.level on `levels` · schedule ← model.semantic on `semantic` · room ← model.rooms on `rooms`, ← survey.measurements
on `measurements` · site ← documents.files on `files` · garden ← site.site on `site`.
Legacy folders become `workspace.folders` (slug ids).

`refreshed` becomes `connector.accepted = { outputHash: 'legacy-fnv1a:<hex>', at, by }`. This is a marker: the legacy hash
covered all inputs of the item together. `rehashAccepted(state, freshIds, engine, registry)` replaces it with the engine's
input hash for components the legacy app considered fresh (`legacyFreshIds()` uses `doc/workspace.ts`), so today's
verdicts are kept. `build-bundle` does this automatically when `src/engine` and `src/sdk/catalog.ts` are present (after
integration). In this clone it reports "skipped".

`toDocument(states)` is the reverse mapping. The tests and `build-bundle` check that the migration is lossless and byte-stable.

**Real data** (run on this clone, output only outside the repo): `/home/claude/research/przykladowa.myhouse.json`, 36 MB.
1 workspace, 12 components, 11 connectors, 29 text files, 11 blobs (27 MB), all 53 manifest ids, missing:
`geoportal-services` (an external service). The round trip is byte-identical and the reverse mapping gives the same document/2.
42 manifest sources nobody references are not bundled. `--all-sources` adds the repository ones (about 88 MB).
With the plugins clone, every migrated part validates against the plugin part schemas.

## Command bus (`commands/`)
- `applyCommand(state, envelope, ctx)` is pure. It resolves the target (`<ws>/` or `<ws>/<id>`, and it must be the open
  workspace), checks rights, parses the payload with zod and runs a core or plugin command. Plugin commands come from
  the target component's type in the registry. Unknown types are read-only and unknown commands are rejected. New parts
  get `<stem>/<PartDecl.version>` refs, and `lifecycle.modified` is stamped from the envelope.
- Rights: human role rank `viewer < contractor < assistant < editor < owner`. `agent:*` needs `aiAllowed` and is never
  owner-only. AI claims cannot be `measured`/`ordered`. `forbidsStatuses` applies to `claim.status`. Locked components accept
  only rename/move (or an owner). `rightsOf(ctx, type)` gives the metadata for UI and AI tool schemas.
- Core commands: `createComponent` (parts from `definition.create` unless given; `planned` allowed for unknown types),
  `renameComponent`, `moveComponent`, `updateSettings`, `setTags`, `deleteComponent` (→ `lifecycle.deleted`, `.recycle/`),
  `restoreComponent`, `purgeComponent` (owner, must be deleted first), `duplicateComponent`, `changeId` (rewrites every
  connector), `connect` (existence, ports, contract `satisfies`, cardinality, pin required for pinned, cycle via
  `ctx.validateConnect` → `engine.wouldCycle`), `updateConnector` (null clears filter/mapping/options; leaving pinned
  drops the pin), `disconnect`, `refresh` (`{ accepted: { connectorId: hash } }`), `pin`, `updateWorkspace`,
  `createFolder`, `renameFolder`, `deleteFolder` (contents move to the parent).
- Changesets: `applyChangeset` is atomic and gives `{ forward, inverse }` patches from a structural diff (`commands/patch.ts`:
  objects per key, equal-length arrays per index, otherwise whole-array replace). Undo/redo applies patches.
- `createEnvelopes({ author, clock, ids })` makes ULIDs (`commands/ulid.ts`, monotonic) and caller-supplied timestamps.
- Drafts: `{ workspace, branch, baseVersion, changesets, conflicted?, updatedAt }` in `IdbDraftStore` (IndexedDB `drafts`)
  or `MemoryDraftStore`. `replayDraft` replays the draft. When the head moved it is a rebase: failing changesets are moved
  to `conflicted`, the rest apply.
- Property tests: apply/revert identity per changeset, replay determinism, and a 300-step random fuzz over core and
  plugin commands with undo/redo (3 seeds). Every 25 steps and at the end the state is checked to round-trip through
  canonical files, and undoing all steps returns the base.

## Runtime (`runtime/`)
`createRuntime({ store, blobs, registry, engine, drafts?, branch?, user?, role?, clock?, ids?, locale? })` implements
`core/runtime.ts` plus `ready`, `conflicts()`, `idle()` and `dispose()`. `createBrowserRuntime({ registry, engine })` wires BrowserStore,
BrowserBlobStore and IdbDraftStore. React: `RuntimeProvider`, `useRuntime()` (snapshot via `useSyncExternalStore`),
`useRuntimeApi()`, `useRuntimeSelector()`.
- First run: `snapshot.workspaces = []` and `current = null`. The shell offers `importBundle(file)` or `createWorkspace`.
- Every change persists the draft, emits a new snapshot and starts `engine.evaluate`. Newer runs supersede older ones,
  and `AbortError` is ignored. `openWorkspace` shows `quickStatus` first.
- `dispatch(cmd, { group })` merges commands with the same group into one undo step (drags). `transact` runs one
  changeset. `createComponent` takes connectors and makes a single changeset.
- `save(message?)` waits for pending work, writes `Component.state`, commits the file diff plus staged blobs that are
  referenced, updates `blobs/manifest.yaml`, then clears the draft and the staged blobs. When the branch moved but this
  workspace's files did not (another workspace, an import), it fast-forwards. Otherwise it throws "reopen to rebase". A
  save with nothing to save returns the current version.
- `stageFile` → `blobs/<sha256>` (the documents plugin adds the entry with its own command). `blobUrl` → the blob store.
- `exportBundle()` holds the saved version (not the draft). `importBundle(file)` reloads the list and the open workspace.
- `find(q)` searches component names/ids and element ids/names in parts (URN `<ws>/<component>#<id>`), up to 50 results.
- `test fakes`: `runtime/fakes.ts` (`fakeRegistry`, `FakeEngine`, `FakeEngineEx` with the approved extras).

## CLI
`npm run cli -- <cmd> [--root dir | $MYHOUSE_ROOT | cwd] [--ws id] [--json]`
`validate` (envelopes, connectors, part schemas and `definition.validate` when the plugin registry exists, blob refs, blob
manifest) · `compute` · `impact --ws id --commands file.json` · `migrate <legacy-root> [--all-sources]` · `export [--out]` ·
`import <bundle>`. Exit codes: 0 ok, 1 errors, 2 usage or refused, 3 engine/registry missing. The engine
(`src/engine/index.ts createEngine`) and the registry (`src/sdk/catalog.ts createBuiltinRegistry`) are imported lazily,
so `validate`, `migrate`, `export` and `import` work without them. `migrate`/`export`/`build-bundle` refuse to write
inside a git repository unless `--force` is given.
`npm run build-bundle -- <legacy-root> <out.myhouse.json> [--all-sources]` does the one-off conversion and checks it.

## Privacy (E37-F01-S01)
`copy-project.mjs` no longer copies `project/` or the manifest. It only deletes a stale `public/project/`.
`npm run build` ends with `check-dist.mjs`, which fails on YAML, PDF, photos, `project/`, `sources/`, `blobs/` or bundles in `dist/`.
The old UI (`App.tsx`) still fetches `project/`, so it now starts without data until the shell switches to the runtime.
The root Pages workflow still publishes the Python build. See `DATA_FOLDERS.md`.

## Old tests
None removed. `doc/doc.test.ts` and `doc/workspace.test.ts` (old UI code, still used) read `project/*.yaml`. They must be
deleted or moved to synthetic data when the data folders go. `migrate/fixture.ts` has a synthetic document/2 for that.

## Limits
- LocalFsStore has no history reads. Branches only in Browser/Memory stores. No merge driver (R1). No release manifests.
- Patches replace whole arrays when the length changes (correct, not minimal). Drafts store commands, not patches.
- The recycle bin has no 30-day purge job yet. Dependents' "broken" state is derived by the engine, not stored.
- `Component.state.computedWith` falls back to `definitionHash` when the engine has no `stateFor`.
- The blob manifest only grows (unreferenced blobs are not garbage-collected).
- The bundle is one JSON string in memory. That is fine for tens of MB. Hundreds of MB will need streaming or a zip.
