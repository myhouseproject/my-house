// One room = one item (owner rule 2026-12-12): the parts a room item adds for itself (its own walls, its 3D view, a
// bathroom's tiles, fixtures, plumbing and lighting) each keep their own data – one owner per fact – but they are
// LAYERS of that room item, not items of their own. A layer carries this setting with the id of its room item; the
// sidebar and the workspace item list show the room item once, with its layers beneath it.
export const LAYER_OF = 'myhouse.layerOf';

/** The room item a component is a layer of (undefined for an item of its own). */
export function layerOf(settings: Record<string, unknown> | undefined): string | undefined {
  const v = settings?.[LAYER_OF];
  return typeof v === 'string' && v ? v : undefined;
}
