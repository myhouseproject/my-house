// Shared interiors editor (ux-v2 S6a): one canvas, one chrome builder, one plan background for furnishing,
// kitchen, bathroom, lighting and plumbing. Editor-only (React) – import it from editor modules, never from a
// type's index.ts / compute.ts (boot budget).
export { InteriorsEditor, type IkAdapter, type IkEntry, type IkObject, type IkRequest, type IkResult } from './InteriorsEditor';
export { buildIkChrome, IK_ICON, type IkCaps, type IkChromeDef, type IkShortcut } from './chrome';
export { Drawing2DView, RoomsPlan, planBounds, pts, roomLabel } from './KitView';
export { ALL_CAPS, POINT_CAPS, FocusMark, ok, fail } from './helpers';
export { insidePoint, pointOps, type PtRec, type PtResolved } from './points';
