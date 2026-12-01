// Allow-list for the "standalone" conformance rule (docs/design/AUTHORING-MODES.md §5: every component is usable with
// NO inputs connected; no input port may be required). Each entry is a CURRENT offender with the reason – integration
// burns this list down (make the port optional and author the data locally / offer an empty state). Do not add types.
export const REQUIRED_INPUT_ALLOWLIST: Record<string, { ports: string[]; reason: string; owner: string }> = {
  'myhouse.model': { ports: ['levels'], owner: 'E/B', reason: 'assembles storeys from floor plans; needs local levels (LevelDefs part) to stand alone' },
  'myhouse.section': { ports: ['building'], owner: 'C', reason: 'cuts the building model; standalone = free-drawn section' },
  'myhouse.room': { ports: ['rooms'], owner: 'C', reason: 'room sheet of one RoomSet room; standalone = locally authored room outline' },
  'myhouse.furnishing': { ports: ['rooms'], owner: 'D', reason: 'places items in plan rooms; standalone = free canvas / local room outline' },
  'myhouse.kitchen': { ports: ['rooms'], owner: 'D', reason: 'kitchen run along room walls; standalone = local wall lengths' },
  'myhouse.bathroom': { ports: ['rooms'], owner: 'D', reason: 'façade over one room; standalone = local room scope' },
  'myhouse.lighting': { ports: ['rooms'], owner: 'D', reason: 'electrical plan on the room plan; standalone = free canvas' },
  'myhouse.plumbing': { ports: ['rooms'], owner: 'D', reason: 'plumbing points on room walls; standalone = local wall list' },
  'myhouse.garden': { ports: ['site'], owner: 'planned (R5)', reason: 'planned type – manifest only' },
  'myhouse.decision': { ports: ['variants'], owner: 'planned', reason: 'decision board over options; standalone = locally listed options' },
  'myhouse.render': { ports: ['scene'], owner: 'E (planned)', reason: 'renders a Scene3D; standalone = uploaded GLB' },
};

/** Types whose outputs still THROW when computed with no inputs (must return a clean empty state instead). */
export const STANDALONE_COMPUTE_ALLOWLIST: Record<string, { ports: string[]; reason: string; owner: string }> = {
  'myhouse.render': { ports: ['image'], owner: 'E', reason: 'no rendered shot yet throws "Brak obrazu"; return undefined (E-R9: no output yet) instead' },
  'myhouse.underlay': { ports: ['underlay'], owner: 'B', reason: 'blank underlay throws "no pages – connect a PDF"; should publish an empty page list with status/problem instead' },
};
