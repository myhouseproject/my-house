# my-house

A home design platform modelled on Power BI Service / Microsoft Fabric. You create **workspaces**, add **items** of any type in any order (floor plan, survey, 3D model, schedule, room sheet, documents and more), and link them with typed **dependencies**. Each item has its own full-screen editor. (In code, items are still called components, and dependencies are connectors.)

This repository contains **only code**. Project data (plans, measurements, photos, PDFs) lives in the user's browser and travels as a `.myhouse.json` bundle that you import from the home page.

## Run

```sh
cd app
npm ci
npm run dev        # development server
npm test           # vitest
npm run build      # typecheck + build + check-dist (fails if house data lands in dist)
npm run cli -- validate --root <dir>   # validate | compute | impact | migrate | export | import
```

## Layout

- `app/src/core`: model, runtime and engine interfaces
- `app/src/engine`: dependency graph, hashes, freshness, impact
- `app/src/store`: local-first store, versions, bundles
- `app/src/commands`: command bus, undo/redo
- `app/src/migrate`: importer for legacy `myhouse.document/2` projects
- `app/src/contracts`: versioned data contracts between component types
- `app/src/sdk`: plugin SDK, type registry, conformance kit
- `app/src/types/*`: component types (plugins)
- `app/src/shell`: application shell
- `docs/design`: product, system and UX design (the backlog is GitHub Issues, feature map #184)
- `docs/dev`: engineering notes
