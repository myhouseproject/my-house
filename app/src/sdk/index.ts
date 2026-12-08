// @myhouse/sdk – what a component type plugin imports (non-UI). Editor primitives: '../../sdk/ui'.
export * from './types';
export * from './define';
export * from './ports';
export * from './parts';
export * from './claims';
export * from './expr';
export * from './parseLength';
export * from './urn';
export * from './json';
export { manifestProblems, pluginProblems, CATEGORIES } from './manifest';
export { hostExtras, type EditorHostExtras, type PartDecision, type StagedFile } from './host';
export { definePlannedPlugin, unknownTypePlugin, NotesPart, type PlannedSpec } from './planned';
export { computeContext, computeOutput, computeAll, applyCommand } from './compute';
export * from './cells';
export { frameOf, formatDisplayLength, parseDisplayLength, useEditorChrome } from './frame';
export type { EditorFrame, EditorLifecycle, FrameRibbonTab, FrameRibbonGroup, FrameRibbonCommand, FrameStatusItem, DisplayPrefs } from './frame';
export { captureOf } from './capture';
export type { CaptureProps, CaptureHook } from './capture';
export * from './options';
export * from './authoring';
export { problemFix, fixCommand } from './problems';
export { msg, type Text } from './i18n';
// ux-v2 S2 – the editor contract (docs/dev/editor-contract.md)
export { CHROME_LIMITS, defineChrome, chromeCommands, chromeCommandIds, chromeProblems, chromeSignature, trampolined } from './chrome';
export type { EditorChrome, ChromeCommand, ChromeTab, ChromePanes, ChromeStatus, StatusTone, ObjectToolbar, ObjectAnchor, ViewBar, ViewItem, ViewOption, PaneId, PaneContext, PaneSlot } from './chrome';
