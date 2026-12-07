// Small pure state machines of the floor plan editor (unit-tested without a DOM).
//   NameDraft      – a text field that follows the stored value until the user types (no stale value is re-sent on
//                    blur after an undo / a fix / a change elsewhere – review of S3);
//   KeyCrosshair   – the keyboard crosshair of the drawing tools: arrows move it, Enter places the point; it re-seeds
//                    from the tool's anchor (last point of a chain) whenever it is not active, and any real pointer
//                    event deactivates it.
export type Pt = [number, number];

export class NameDraft {
  private typed = false;
  private focused = false;
  constructor(public value: string) {}
  /** The stored value changed (undo, fix, other tab): follow it unless the user is typing. */
  sync(stored: string) { if (!this.focused || !this.typed) this.value = stored; }
  focus() { this.focused = true; this.typed = false; }
  change(v: string) { this.value = v; this.typed = true; }
  /** Esc: back to the stored value. */
  revert(stored: string) { this.value = stored; this.typed = false; }
  /** Enter / blur: the name to save, or null when nothing was typed since focus (or it equals the stored one). */
  commit(stored: string, blur = true): string | null {
    const v = this.value.trim(), out = this.typed && v && v !== stored ? v : null;
    this.typed = false;
    if (blur) this.focused = false;
    if (!out) this.value = stored;
    return out;
  }
}

export class KeyCrosshair {
  at: Pt | null = null;
  active = false;
  /** Arrow: the next point. Not active → start from the tool's anchor, else the last point, else the view centre. */
  move(dx: number, dy: number, step: number, anchor: Pt | undefined, centre: Pt): Pt {
    const from = this.active && this.at ? this.at : anchor ?? this.at ?? centre;
    this.at = [from[0] + dx * step, from[1] + dy * step];
    this.active = true;
    return this.at;
  }
  /** Enter: the point to place (once), or null when the crosshair is not active. */
  place(): Pt | null {
    if (!this.active || !this.at) return null;
    this.active = false;
    return this.at;
  }
  /** A real pointer event: the mouse / touch is in charge again. */
  pointer() { this.active = false; }
  reset() { this.at = null; this.active = false; }
}

/** Controls inside the drawing whose keys are their own (acceptance-5 review): a key pressed on the decision bar's
 *  Cancel, a link, a dialog or a field never reaches a tool (Enter would place a point). Only keys on the drawing
 *  surface itself, or on non-control children of it, are tool keys. */
export const CONTROL_SELECTOR = 'input,textarea,select,button,a,[role=dialog],[role=alertdialog],[role=menu]';
export function keyBelongsToControl(target: { closest?(sel: string): unknown } | null, surface: unknown): boolean {
  return !!target && target !== surface && !!target.closest?.(CONTROL_SELECTOR);
}
