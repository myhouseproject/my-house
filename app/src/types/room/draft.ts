// A text field draft that follows the stored value until the user types (review of S6b): a blur without typing never
// writes, and what is written keeps the text exactly as typed (line breaks in notes included).
export class TextDraft {
  private typed = false;
  private focused = false;
  constructor(public value: string) {}
  /** The stored value changed (undo, another tab): follow it unless the user is typing. */
  sync(stored: string) { if (!this.focused || !this.typed) this.value = stored; }
  focus() { this.focused = true; this.typed = false; }
  change(v: string) { this.value = v; this.typed = true; }
  revert(stored: string) { this.value = stored; this.typed = false; }
  /** Blur: the text to save, or null when nothing was typed since focus (or it equals the stored text). */
  commit(stored: string): string | null {
    const out = this.typed && this.value !== stored ? this.value : null;
    this.typed = false; this.focused = false;
    if (out === null) this.value = stored;
    return out;
  }
}
