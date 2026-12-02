// Small field helpers of the catalog editor. TextField follows the stored value until the user types, so leaving a
// field never re-sends a stale value after an undo or a change made elsewhere (the floor plan's NameDraft rule).
import { useEffect, useRef, useState } from 'react';
import { Input } from '../../../sdk/ui/kit';

/** Pure draft state (unit-tested): follow the stored value unless the user is typing; commit only typed changes. */
export class TextDraft {
  private typed = false;
  private focused = false;
  constructor(public value: string) {}
  sync(stored: string) { if (!this.focused || !this.typed) this.value = stored; }
  focus() { this.focused = true; this.typed = false; }
  change(v: string) { this.value = v; this.typed = true; }
  revert(stored: string) { this.value = stored; this.typed = false; }
  /** The text to save (trimmed; '' clears an optional field), or null when nothing was typed or it equals the stored. */
  commit(stored: string, blur = true): string | null {
    const v = this.value.trim(), out = this.typed && v !== stored.trim() ? v : null;
    this.typed = false;
    if (blur) this.focused = false;
    if (out === null) this.value = stored;
    return out;
  }
}

export function TextField({ label, value, onCommit, readOnly, required, hint, placeholder, testId, focusKey }: {
  label: string; value: string; onCommit(v: string): void; readOnly?: boolean; required?: boolean; hint?: string; placeholder?: string; testId?: string; focusKey?: string;
}) {
  const draft = useRef(new TextDraft(value));
  const [, force] = useState(0);
  draft.current.sync(value);
  useEffect(() => { force(n => n + 1); }, [value]);
  const commit = (blur: boolean) => {
    const v = draft.current.commit(value, blur);
    if (v !== null && (v || !required)) onCommit(v);
    force(n => n + 1);
  };
  return (
    <Input label={label} value={draft.current.value} readOnly={readOnly} hint={hint} placeholder={placeholder} data-testid={testId} data-lib-focus={focusKey}
      onFocus={() => draft.current.focus()}
      onChange={e => { draft.current.change(e.target.value); force(n => n + 1); }}
      onBlur={() => commit(true)}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); commit(false); }
        else if (e.key === 'Escape') { draft.current.revert(value); force(n => n + 1); }
      }} />
  );
}

/** Number parsed from a typed text (decimal comma allowed); undefined when empty or invalid. */
export const num = (s: string): number | undefined => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) ? v : undefined; };
export const money = (v: number) => v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const perUnit = (u: string) => (u === 'm2' ? 'm²' : u);
