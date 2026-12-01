# Authoring modes – one rule for every component and every element (owner decision 2026-12-01)

Every component type – and every element inside it (wall, opening, room, finish, furniture item, light, pipe, tree,
fence, parcel, …) – can be authored in any of these ways, and they all write the SAME canonical data:

| Mode | What the user does | Platform mechanism |
|---|---|---|
| **File** | upload a file (PDF, DXF, IFC, CSV/XLSX, GeoTIFF, KML/KMZ, GLB, photos, …) | importer registry: `(type, file kind) → commands` (parsed, previewed, applied as one changeset); the file stays as evidence |
| **YAML** | write/edit the dedicated declarative format | every type's parts are versioned YAML with a published schema; a generic YAML tab in every editor (validation, autocomplete from the schema, diff preview), applied through commands |
| **Drawing** | draw/edit graphically in 2D/3D | the type's editor tools (display list, snaps, value box) |
| **Other interaction** | forms/inspector, phone capture, keypad, templates, assistant (natural language), voice, photo/scan | each writes through the same commands |
| **External connector** | link a data source (Geoportal, Google, OSM, supplier catalogue, BIM server, sensors…) | data-source connectors (`external/`) with two policies like Power BI: **Import** (snapshot into parts, refresh on demand) or **Live** (consumed as an input, cached per provider terms) |

Rules:
1. One canonical model per type (parts YAML + commands). Modes are views/adapters over it, never separate data.
2. Every mode keeps provenance (file + page, YAML author, drawn, measured, imported from source X at time T).
3. A type declares the modes it supports in its manifest (`authoring`), so the shell offers them consistently
   ("Nowy składnik → z pliku / z YAML / rysuj / formularz / ze źródła").
4. Mixed authoring is normal: e.g. walls from a PDF trace, corrected by drawing, dimensions from survey, finishes
   from YAML, products from a supplier connector.

## Standalone components, custom lineage, optional workflows (owner decision 2026-12-01)
5. **Every component is a standalone artifact.** It can be created on its own and is fully usable without any
   connection: all inputs are optional, and anything an input would provide can also be authored locally through the
   modes above (e.g. a Finishes component with free-form walls, a Floor plan without a survey, a Sheet with uploaded
   views). Connections only enrich, they never gate.
6. **Integration is the user's choice:** components are wired freely with typed connections; the connections canvas
   (lineage) is the source of truth for how a workspace fits together – this IS the custom workflow.
7. **Predefined workflows (task flows) are an optional overlay** on top of that: a guided arrangement of tasks with
   recommended components and connections. They never restrict what can be created or connected, and a workspace
   can have none, one or several.
Conformance: the plugin kit checks that a type computes and opens its editor with no inputs connected (empty state
offers the authoring modes), and that no input port is required for the type to be usable.
