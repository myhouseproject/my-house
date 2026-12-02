// Tool keys of a v2 chrome (ux-v2 spec §4.2, sdk/chrome.ts `shortcut` / `action`). The host binds them while focus
// is in the drawing area – the canvas region outside the on-object toolbar and the view bar – never while typing,
// never when the editor already handled the key (defaultPrevented), and only for migrated editors (legacy editors
// keep their own key handling).
//   `action`   → the keys of the user's keyboard scheme (sdk/ui/keyboard.ts: 'V', 'Space', 'Ctrl+D', 'W A' …),
//                matched with the scheme's KeyMatcher (sequences time out after 900 ms, then the prefix runs);
//   `shortcut` → one letter or digit (F is reserved for focus mode).
import type { ChromeCommand, EditorChrome } from '../../../sdk/chrome';
import { KeyMatcher, keyOf, loadScheme, shortcutOf, type SchemeId } from '../../../sdk/ui/keyboard';

/** Commands that can carry a key: ribbon tabs (with their menus) and the trailing command. */
export function keyedCommands(c: EditorChrome): ChromeCommand[] {
  const out: ChromeCommand[] = [];
  const add = (xs?: ChromeCommand[]) => { for (const x of xs ?? []) { if (x.shortcut || x.action) out.push(x); add(x.items); } };
  for (const t of c.tabs) add(t.commands);
  add(c.trailing);
  return out;
}

/** The key text shown next to a command ('W', 'Ctrl+D', 'W A'). */
export const displayKey = (c: Pick<ChromeCommand, 'shortcut' | 'action'>, scheme: SchemeId = loadScheme()): string | undefined =>
  (c.action ? shortcutOf(c.action, scheme) || undefined : c.shortcut && c.shortcut.length === 1 ? c.shortcut.toUpperCase() : c.shortcut);

/** aria-keyshortcuts value for a displayed key (single chords only; sequences are not expressible). */
export function ariaKeys(k: string | undefined): string | undefined {
  if (!k) return undefined;
  const alts = k.split(' / ').filter(x => x && !x.includes(' ')).map(x => x.replace(/^Ctrl\+/, 'Control+').replace(/^⌘/, 'Meta+'));
  return alts.join(' ') || undefined;
}

type KeyEv = { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean };

export function createToolKeys(getScheme: () => SchemeId = loadScheme, timeoutMs = 900) {
  let scheme = getScheme();
  const matcher = new KeyMatcher(scheme, timeoutMs);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    /** The command a key press runs, or null. `onLate` receives a command completed by the sequence timeout. */
    handle(chrome: EditorChrome, e: KeyEv, now: number, onLate?: (c: ChromeCommand) => void): ChromeCommand | null {
      const cmds = keyedCommands(chrome).filter(c => !c.disabled);
      if (!cmds.length) return null;
      const s = getScheme();
      if (s !== scheme) { scheme = s; matcher.setScheme(s); }
      if (timer) { clearTimeout(timer); timer = undefined; }
      if (cmds.some(c => c.action)) {
        const r = matcher.feed(keyOf(e), now);
        if (r === 'pending') {
          timer = setTimeout(() => { timer = undefined; const id = matcher.flush(); const c = id ? cmds.find(x => x.action === id) : undefined; if (c && onLate) onLate(c); }, timeoutMs);
          return null;
        }
        if (r) { const c = cmds.find(x => x.action === r); if (c) return c; }
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return null;
      const k = e.key.toLowerCase();
      return cmds.find(c => !c.action && c.shortcut?.toLowerCase() === k) ?? null;
    },
  };
}

/** Whether a key event on the canvas region may be used for tool keys. */
export function toolKeyTarget(e: { defaultPrevented: boolean; target: EventTarget | null }): boolean {
  if (e.defaultPrevented) return false;
  const el = e.target as HTMLElement | null;
  return !el?.closest?.('input, textarea, select, [contenteditable=true], .ev2-ot, .ev2-viewbar, [role=menu]');
}
