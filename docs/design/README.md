# my-house – design v1 (2026-12-01)

Specifications prepared by a team of agents before any further development. Nothing here is built yet; development starts after the owner approves the design and the backlog.

| File | Content |
|---|---|
| `fabric.md` | Power BI Service / Microsoft Fabric teardown and what my-house takes from it |
| `aec.md` | Architecture, BIM and home-design tools by capability domain |
| `system-design.md` | Target architecture: components, typed connectors, data contracts, kernel, recompute and impact engine, storage, plugins, roadmap |
| `ux.md` | Information architecture, wireframes for every screen and editor, flows, interaction patterns, design system, mobile |
| `backlog.csv` | Product Backlog: 399 stories in 39 epics (release, priority, size, dependencies, acceptance criteria) |
| `backlog-summary.md` | Epics, release plan with gates, critical path, risks, definition of ready and done |

Principles agreed with the owner:
- Fabric model of work: workspaces → components (items) of many types → integrated through typed connectors.
- No forced order: components are created in any order; a missing input makes a component incomplete, never blocked. The earlier phase order in `docs/PRODUCT_DESIGN.md` is a build priority only, not a product sequence.
- Editing is core; full authoring tools (walls, openings, slabs, roofs, stairs) are in R1.
- Native construction vocabulary in the UI.
