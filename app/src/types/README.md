# Component types (plugins)

Each folder here is one component type – a plugin against the narrow SDK in `app/src/sdk`
(contract: `app/src/sdk/plugin.ts`, design: `docs/design/system-design.md` §1.4, §6).

```
types/<name>/
  index.ts      manifest + definition (parts, create, validate) + outputs + commands; default export = the plugin
  model.ts      part zod schemas, constants, and the PRIVATE shapes of the contracts it consumes/produces
  commands.ts   pure commands (defineCommand) with `examples` for the conformance kit
  compute.ts    pure, deterministic outputs (one per output port), checks, measures
  editor.tsx    React editor – loaded lazily via `ui.editor: () => import('./editor')`
  fixtures.ts   SYNTHETIC, anonymised fixture cases (never real house data – owner decision 2026-12-01)
  <name>.test.ts behaviour tests
```

## Rules (enforced by `src/sdk/boundaries.test.ts`)

- A type imports only: its own folder, `../../sdk` (and `../../sdk/ui` from editors), `../../contracts`,
  `../../core`, and shared libraries (`react`, `react-dom`, `three`, `zod`, `js-yaml`). Tests may also use
  `vitest` and `node:*`.
- **Never another type**, never `shell/`, `ui/`, `doc/`, `store/`, `engine/`, `runtime/`. Types couple only
  through data contracts: declare a port with a contract ref string (`'RoomSet@^1'` in, `'RoomSet@1.0.0'` out,
  names as in system-design §1.5 – use the `input()` / `output()` helpers) and keep the payload shape you need
  as a private TypeScript type in `model.ts`. If you need code from another type, copy it (or move it into
  `sdk/` when it is genuinely shared, like claims, expressions, URNs, viewport).
- Only `src/sdk/catalog.ts` imports types; the shell and the engine reach types through the registry.
- Editors read `component.parts`, `inputs` and `outputs` from `EditorProps` and write **only** through
  `dispatch(type, payload, { claim })`. No global stores, no direct writes.
- Commands and compute are pure: no `Date`, `Math.random`, network or mutation of their inputs; dates come from
  `ApplyContext.at`, authors from `ApplyContext.author`, ids are derived deterministically from the data.
- Part schema changes bump `PartDecl.version` and add `migrate[n]` (n → n+1). Ship a fixture at the old version
  (`PartRef.schema = '<part>/<n>'`) so the kit proves the chain (see `survey/fixtures.ts`).

## Add a type in under an hour

```bash
cd app
npx vite-node scripts/new-type.ts heating --pl "Ogrzewanie" --en "Heating" --category services
npx vitest run src/types/heating   # conformance kit + behaviour test – green out of the box
npx tsc -b
```

The scaffold writes a working trivial type (one part `heating.yaml`, one output `table: Table@1.0.0`, one
command `heating.addEntry`, a lazy editor, a synthetic fixture with expected output, a test) and registers it
in `src/sdk/catalog.ts` at the `@scaffold` markers. Then:

1. Rename/extend the part schema in `model.ts` (keep `create()` valid for it).
2. Declare real ports in `index.ts` (`input('rooms', 'RoomSet', '1', …)`, `output(…)`); set `maturity`.
3. Write compute in `compute.ts`, commands in `commands.ts` (each with `examples`), the editor in `editor.tsx`
   using primitives from `sdk/ui` (Viewport, ValueBox, ParamRow, InspectorRows, ProvenanceGlyph, Icon, L).
4. Put a realistic **synthetic** case in `fixtures.ts`, with `expected` payloads where you can.
5. `npx vitest run src/types/<name> src/sdk && npx tsc -b`.

A placeholder (catalogue entry + ports, no editor yet) is one call: `definePlannedPlugin({...})` – see
`types/cladding/index.ts`.

## Conformance kit (`src/sdk/conformance.ts`)

Runs for every registered type in `src/sdk/conformance.test.ts`: manifest and cross references · `create()`
parses every part schema · migration chains complete, fixtures at old versions migrate · every command has
examples, payloads pass the schema, `apply` is pure (frozen input, run twice → equal) and the result passes the
part schemas · compute deterministic and clock/random-free, payload is plain JSON of the declared contract shape
(and equals `expected`) · checks and measures run · the editor module resolves and renders every fixture
server-side in PL and EN.

## Built-in types

| Folder | Type | Maturity | In → Out |
|---|---|---|---|
| documents | Dokumentacja / Documents | ready | — → `files: FileSet`, `pages: PdfPageSet` |
| survey | Inwentaryzacja / Survey | ready | `evidence: FileSet 0..n` → `measurements: Measurements` |
| floorplan | Rzut kondygnacji / Floor plan | basic | `measurements: Measurements 0..n` → `level: Geometry.Level`, `rooms: RoomSet` |
| model | Model budynku / Building model | basic | `levels: Geometry.Level 1..n` → `rooms`, `surfaces: SurfaceSet`, `semantic: SemanticModel`, `scene: Scene3D` |
| schedule | Zestawienie / Schedule | ready | `semantic 0..1` or `rooms 0..1` → `table: Table` |
| room | Karta pomieszczenia / Room sheet | basic | `rooms: RoomSet 1 (element filter)`, `measurements 0..n` → `room: RoomSheet` |
| site (Land family) | Działka / Plot · Mapa / Map · Teren / Terrain · Otoczenie / Surroundings · Ogród / Garden | ready | Plot: `plan`, `features 0..n`, `terrain 0..1` → `site: SitePlacement`, `scene`, `drawing`, `balance: Table`; each other item: `site 0..1` → its own contract (`background`, `terrain`, `features`, `scene`). Several plugins in one folder so they share the canvas |
| underlay, photos, section, cladding, furnishing, kitchen, bathroom, lighting, plumbing, costs, sheet, decision, render, assistant, library | placeholders | planned | ports per system-design §1.4 |
