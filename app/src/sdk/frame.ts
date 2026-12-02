// Editor frame (E03-F03-S01) and tab lifecycle contract (E01-F01-S04) – OPTIONAL host extras next to the frozen
// EditorProps (requested for freezing in INTERFACE_REQUESTS.md, R1 – F platform, IR-F-01). The shell passes
// `frame` to every editor; editors must work without it (conformance renders them without a frame).
//
//   const frame = frameOf(props);
//   useEffect(() => frame?.registerLifecycle({
//     onDeactivate: () => ({ camera, tool }),               // cached while the tab is in the background
//     hasUncommittedToolState: () => !!pendingPolyline,     // closing the tab asks save / discard / cancel
//     commitToolState: () => finishPolyline(), discardToolState: () => cancelPolyline(),
//   }), [frame]);
//   const restored = frame?.restored as { camera?: Camera } | undefined;   // state from the last onDeactivate
//   useEffect(() => frame?.setRibbon([{ id: 'walls', label: 'Ściany', groups: [...] }]), [frame, ...]);
//   frame?.beginInteraction(); … dispatch(…) … frame?.endInteraction();  // E06-F02-S05: drag preview / pointer-up
//
// ux-v2 (plan S2): the v2 members below are optional and additive. An editor that calls `setChrome` (normally via
// `useEditorChrome`) switches the host from the legacy adapter (setRibbon / setStatus) to the editor contract
// (sdk/chrome.ts, docs/dev/editor-contract.md). setRibbon / setStatus stay until the cleanup stage (S7).
import { useEffect, useMemo, useRef } from 'react';
import type { Json, Urn } from '../core/model';
import type { EditorProps } from './plugin';
import type { EditorChrome, ObjectAnchor, PaneId } from './chrome';
import { chromeSignature, trampolined } from './chrome';
import type { Text } from './i18n';

/** Tab lifecycle contract: heavy (3D) editors are unmounted when their tab is deactivated – WebGL contexts are
 *  released – and get their view state back through `frame.restored` on return. */
export interface EditorLifecycle {
  /** false = keep this tab active (e.g. mid-gesture); the shell retries later. */
  canDeactivate?(): boolean;
  /** View state to cache while the tab is in the background (camera, selection, active tool). Plain JSON. */
  onDeactivate?(): Json | undefined;
  /** True when the editor holds tool state that is not a command yet (an unfinished polyline). */
  hasUncommittedToolState?(): boolean;
  /** "Save" in the close prompt: turn the tool state into commands. */
  commitToolState?(): void;
  /** "Discard" in the close prompt. */
  discardToolState?(): void;
}

export interface FrameRibbonCommand {
  id: string; label: string; icon: string; onClick(): void;
  size?: 'large' | 'small'; disabled?: boolean; active?: boolean; shortcut?: string;
}
export interface FrameRibbonGroup { id: string; label: string; commands: FrameRibbonCommand[] }
/** A type-specific ribbon tab shown after the common Home / Insert / Analyze / View tabs. */
export interface FrameRibbonTab { id: string; label: string; groups: FrameRibbonGroup[] }

export interface FrameStatusItem { id: string; text: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' }

export interface DisplayPrefs {
  /** Display unit for lengths; storage stays mm quantised to 0.1 mm (E01-F06-S03). */
  units: 'mm' | 'cm' | 'm';
  density: 'comfortable' | 'compact';
  touch: boolean;
  keyboard: 'default' | 'cad';
}

export interface EditorFrame {
  /** View state returned by the last `onDeactivate` of this tab (undefined on first open). */
  readonly restored?: Json;
  registerLifecycle(l: EditorLifecycle): () => void;
  /** Type-specific ribbon tabs + groups merged into the common Home group. */
  setRibbon(tabs: FrameRibbonTab[], home?: FrameRibbonGroup[]): void;
  setStatus(items: FrameStatusItem[]): void;
  /** Element URNs to highlight (hover in the Inputs & outputs panel). */
  readonly highlight: Urn[];
  /** Past version (?at=) or no edit rights: the editor must not dispatch. */
  readonly readOnly: boolean;
  readonly focusMode: boolean;
  readonly prefs: DisplayPrefs;
  /** Drag preview (E06-F02-S05): between begin and end, propagation is coalesced to animation frames. */
  beginInteraction(): void;
  endInteraction(): void;
  /** Continuous edit: every call with the same group merges into one undo step. */
  dispatchGrouped(type: string, payload: Json, group: string, opts?: { label?: string }): void;
  /** Legacy: a short message. The host routes it by the notification policy (success/neutral → status bar,
   *  warning/danger → the single transient message). v2 editors use `report` for results of the user's actions. */
  notify(message: string, tone?: 'neutral' | 'success' | 'warning' | 'danger'): void;

  // ---- v2 (optional; absent in conformance renders and older hosts) ----
  /** Declare the whole chrome; null clears it. Calling it switches the host from the legacy adapter to the contract.
   *  Use useEditorChrome – it publishes stable trampolines and only re-publishes on a visible change. */
  setChrome?(chrome: EditorChrome | null): void;
  /** Position of the on-object toolbar (selection bounds, px in the canvas area) – a separate, cheap channel for
   *  pan / zoom / drag: it does not re-render the host. null hides the toolbar's anchor (falls back to
   *  objectToolbar.anchor). */
  setObjectAnchor?(anchor: ObjectAnchor | null): void;
  /** Basic / Pro density preference of the user (default 'basic'). Never changes capability. */
  readonly mode?: 'basic' | 'pro';
  /** Open a pane (null closes the pane). Selecting an element should NOT call this – the host keeps the open pane. */
  openPane?(pane: PaneId | null): void;
  /** Result of the user's own action → status bar (polite live region), with Undo when `undo` is true. */
  report?(text: Text, opts?: { undo?: boolean }): void;
  /** Reveal elements on the canvas from host panes ("Show on the plan"); returns the unregister function. */
  onReveal?(handler: (urns: Urn[]) => void): () => void;
}

export const frameOf = (props: EditorProps): EditorFrame | undefined => (props as EditorProps & { frame?: EditorFrame }).frame;

/** v2: publish the editor's chrome. Call it once per render with a builder – no dependency list:
 *
 *    useEditorChrome(props, () => ({ tabs: [...], panes: { props: { render: ctx => <Props/> } },
 *      status: { hint: 'Click to place a wall.' }, canvasSummary: `${rooms} rooms` }));
 *
 *  `build` runs on every render and the latest declaration is kept. The host receives a copy whose handlers are stable
 *  trampolines (they call the LATEST run / onChange / render by id), and it re-renders the ribbon, toolbars, view bar
 *  and status only when the visible shape changes (chromeSignature: ids, labels, enabled / reasons, active, shortcuts,
 *  tabs, values, hint …); otherwise only the open pane re-renders. Cleared on unmount. Returns the frame (undefined
 *  without a host, e.g. in tests): the editor keeps working without it. */
export function useEditorChrome(props: EditorProps, build: () => EditorChrome): EditorFrame | undefined {
  const frame = frameOf(props);
  const chrome = build();
  const latest = useRef(chrome);
  latest.current = chrome;
  const sig = chromeSignature(chrome);
  const published = useMemo(() => trampolined(() => latest.current), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const frameRef = useRef(frame);
  frameRef.current = frame;
  // every commit: the same object again means "content may have changed" (the host refreshes the pane only)
  useEffect(() => { frame?.setChrome?.(published); });
  useEffect(() => () => frameRef.current?.setChrome?.(null), []);
  return frame;
}

const UNIT = { mm: 1, cm: 10, m: 1000 } as const;
/** Format a length stored in mm for display in the user's unit (en by default; pl: decimal comma). */
export function formatDisplayLength(mm: number, units: DisplayPrefs['units'] = 'mm', locale: 'pl' | 'en' = 'en'): string {
  const v = mm / UNIT[units];
  const digits = units === 'mm' ? (Number.isInteger(Math.round(mm * 10) / 10) ? 0 : 1) : units === 'cm' ? 1 : 3;
  const s = new Intl.NumberFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: 0, maximumFractionDigits: digits }).format(v);
  return `${s} ${units}`;
}
/** Parse a typed length in the user's unit back to mm (quantised to 0.1 mm). Accepts '2,65', '265 cm', '2.65m'. */
export function parseDisplayLength(text: string, units: DisplayPrefs['units'] = 'mm'): number | undefined {
  const m = text.trim().replace(',', '.').match(/^(-?\d+(?:\.\d+)?)\s*(mm|cm|m)?$/i);
  if (!m) return undefined;
  const u = (m[2]?.toLowerCase() ?? units) as DisplayPrefs['units'];
  return Math.round(Number(m[1]) * UNIT[u] * 10) / 10;
}
