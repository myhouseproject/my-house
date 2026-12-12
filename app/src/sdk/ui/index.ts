// @myhouse/sdk/ui – editor primitives (React). Plugins import these only from editor modules (lazy chunks).
// The one UI kit (./kit: tokens, Button, Field, NumberField, Toolbar, StateView, RemarkCard, …) is re-exported
// here, so editors and the shell build from the same components (ux-v2 plan S1a). The explicit exports below win
// over the kit's names: `Icon` keeps the editors' 18 px default, `StatusPill` stays the reading-status pill
// (the kit's freshness pill is `FreshnessPill`).
export * from './kit';
export { Icon, ICONS } from './Icon';
export { L, tr } from './i18n';
export { ProvenanceGlyph, StatusPill } from './ProvenanceGlyph';
export { InspectorHeader, InspectorRows, ParamRow } from './InspectorRows';
export { ValueBox, DecisionBar, type ResistDecision } from './ValueBox';
export { Viewport, fitView, type ViewBox, type Bounds, type ViewportApi, type ToolHandlers } from './Viewport';
export { plannedEditorFor } from './PlannedEditor';
export { ProvenanceLegend, STATUS_GLYPH, STATUS_HINT } from './ProvenanceGlyph';
export type { ParamRowProps } from './InspectorRows';
// R1 editor primitives (E03-F03-S02): display list + Canvas2D/SVG backends, view math, spatial index, selection,
// inference snaps, tool state machines, length parser, keyboard schemes, floating value box, overlays.
export * from './geom2d';
export * from './display';
export * from './view';
export { renderCanvas, type Ctx2D, type RenderOptions } from './canvas';
export { renderSvg } from './svg';
export { SpatialIndex, type PickHit } from './spatial';
export * from './selection';
export * from './snaps';
export * from './tools';
export { parseLength as parseLengthExpr, parseNumber, type ParseLengthResult } from './length';
export * from './keyboard';
export { revealInPane } from './reveal';
export { CanvasView, type CanvasViewApi, type CanvasViewProps, type CanvasPointer } from './CanvasView';
export { FloatingValueBox, type FloatingValueBoxProps } from './FloatingValueBox';
export { BottomSheet, ContextMenu, PhoneViewerContext, ShortcutSheet, useIsPhone, type ContextItem } from './Overlays';
export { poleOfInaccessibility, boxInPolygon, LabelSet, textWidthPx } from './labels';
export { WhyButton } from './WhyButton';
