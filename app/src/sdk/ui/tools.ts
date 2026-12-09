// Tool state machines (system-design §7.1): a tool receives world-space pointer events (already snapped by the
// inference engine), keeps its own gesture state, draws a preview overlay (display items) and emits commands.
// No DOM: tools are unit-tested by feeding events and asserting on the emitted command payloads.
import type { DItem } from './display';
import type { Pt } from './geom2d';
import type { Snap } from './snaps';

export interface PointerInfo {
  world: Pt;                 // raw cursor in mm
  at: Pt;                    // snapped cursor in mm (= world when no snap)
  snap: Snap | null;
  shift?: boolean; ctrl?: boolean; alt?: boolean;
  touch?: boolean;
  /** Element under the cursor (top pick candidate) – element id, not URN. */
  hit?: string | null;
  /** All pick candidates under the cursor, best first. */
  hits?: string[];
}

export interface ValueField {
  id: string;
  label: { pl: string; en: string };
  kind: 'length' | 'angle' | 'number' | 'text';
  /** Current value shown in the box while the gesture runs (live). */
  live?: string;
  /** Relative entries ('+52,6') allowed. */
  relative?: boolean;
}

/** A one-key action of the current tool step, offered as a button in the value box ('Do ściany', End). */
export interface ToolAction { id: string; label: { pl: string; en: string }; key?: string; /** a toggle (e.g. ortho lock): the typed values stay and the value box stays open */ toggle?: boolean }

export interface Emitted { type: string; payload: Record<string, unknown>; label?: string }
export type Emit = (cmd: Emitted) => void;

export interface Tool {
  readonly id: string;
  /** Status bar hint for the current step. */
  hint(locale: 'pl' | 'en'): string;
  /** Previous point of the gesture for axis / perpendicular / parallel inference. */
  anchor?(): Pt | undefined;
  /** Whether the pointer should be snapped for this tool right now. */
  snaps?(): boolean;
  down?(p: PointerInfo): void;
  move?(p: PointerInfo): void;
  up?(p: PointerInfo): void;
  /** Fields of the floating value box for the current step (empty = no box). */
  fields(): ValueField[];
  /** Typed values (field id → text). Returns an error text or null when accepted. */
  submit?(values: Record<string, string>, locale: 'pl' | 'en'): string | null;
  overlay(mmPerPx: number): DItem[];
  /** Esc: cancel the running gesture; false when there was nothing to cancel. */
  cancel(): boolean;
  /** A gesture is in progress (Esc cancels it rather than the tool). */
  busy(): boolean;
  /** Values being typed in the value box (not yet applied) – for a live preview of the typed result. */
  typing?(values: Record<string, string>): void;
  /** One-key actions of the current step (shown in the value box). */
  actions?(): ToolAction[];
  /** Run an action; returns an error text or null. */
  action?(id: string, locale: 'pl' | 'en'): string | null;
}

/** Run a scripted sequence of events against a tool (tests and replays). */
export function drive(tool: Tool, steps: Array<['down' | 'move' | 'up', Pt, Partial<PointerInfo>?] | ['submit', Record<string, string>] | ['cancel']>): (string | null)[] {
  const out: (string | null)[] = [];
  for (const s of steps) {
    if (s[0] === 'submit') out.push(tool.submit?.(s[1], 'en') ?? null);
    else if (s[0] === 'cancel') tool.cancel();
    else { const p: PointerInfo = { world: s[1], at: s[1], snap: null, ...(s[2] ?? {}) }; tool[s[0]]?.(p); }
  }
  return out;
}
