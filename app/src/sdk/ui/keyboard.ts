// Keyboard schemes (E36-F02-S03, ux.md §6.5): one registry of editor actions with bindings for the default,
// SketchUp-like and AutoCAD-like schemes. Shown in tooltips and the '?' sheet; conflicts are detected by a
// test (keyConflicts) so a broken scheme fails CI. Multi-key sequences ('M O') are typed in order.
export type SchemeId = 'default' | 'sketchup' | 'autocad';
export const SCHEMES: { id: SchemeId; label: { pl: string; en: string } }[] = [
  { id: 'default', label: { pl: 'Domyślny', en: 'Default' } },
  { id: 'sketchup', label: { pl: 'Jak SketchUp', en: 'SketchUp-like' } },
  { id: 'autocad', label: { pl: 'Jak AutoCAD', en: 'AutoCAD-like' } },
];

export interface ActionDef { id: string; label: { pl: string; en: string }; group: 'tools' | 'edit' | 'view' | 'snap'; keys: Record<SchemeId, string[]> }

const k = (d: string[], su: string[] = d, ac: string[] = d): Record<SchemeId, string[]> => ({ default: d, sketchup: su, autocad: ac });

/** Editor actions. Key syntax: 'Ctrl+Z', 'Shift+Arrow', 'F3', 'M', 'R O' (sequence). */
export const ACTIONS: ActionDef[] = [
  { id: 'tool.select', group: 'tools', label: { pl: 'Zaznacz', en: 'Select' }, keys: k(['V'], ['Space'], ['Escape Escape']) },
  { id: 'tool.wall', group: 'tools', label: { pl: 'Ściana', en: 'Wall' }, keys: k(['W'], ['L'], ['W A']) },
  { id: 'tool.opening', group: 'tools', label: { pl: 'Otwór (drzwi, okno)', en: 'Opening (door, window)' }, keys: k(['D'], ['D'], ['D O']) },
  { id: 'tool.room', group: 'tools', label: { pl: 'Pomieszczenie', en: 'Room' }, keys: k(['R'], ['G'], ['R M']) },
  { id: 'tool.move', group: 'tools', label: { pl: 'Przesuń', en: 'Move' }, keys: k(['M'], ['M'], ['M V']) },
  { id: 'tool.copy', group: 'tools', label: { pl: 'Kopiuj', en: 'Copy' }, keys: k(['C'], ['Ctrl+M'], ['C O']) },
  { id: 'tool.rotate', group: 'tools', label: { pl: 'Obróć', en: 'Rotate' }, keys: k(['R O'], ['Q'], ['R O T']) },
  { id: 'tool.mirror', group: 'tools', label: { pl: 'Odbij lustrzanie', en: 'Mirror' }, keys: k(['M M'], ['Shift+F'], ['M I']) },
  { id: 'tool.array', group: 'tools', label: { pl: 'Szyk', en: 'Array' }, keys: k(['A R'], ['Shift+A'], ['A R']) },
  { id: 'tool.match', group: 'tools', label: { pl: 'Dopasuj właściwości', en: 'Match properties' }, keys: k(['M A'], ['B'], ['M A T']) },
  { id: 'tool.dimension', group: 'tools', label: { pl: 'Wymiar', en: 'Dimension' }, keys: k(['Ctrl+D'], ['T'], ['D I']) },
  { id: 'tool.text', group: 'tools', label: { pl: 'Tekst', en: 'Text' }, keys: k(['X'], ['Shift+T'], ['T E']) },
  { id: 'edit.delete', group: 'edit', label: { pl: 'Usuń', en: 'Delete' }, keys: k(['Delete', 'Backspace'], ['Delete', 'Backspace'], ['Delete', 'E']) },
  { id: 'edit.escape', group: 'edit', label: { pl: 'Anuluj / wyczyść zaznaczenie', en: 'Cancel / clear selection' }, keys: k(['Escape']) },
  { id: 'edit.cycle', group: 'edit', label: { pl: 'Następny kandydat pod kursorem', en: 'Next candidate under cursor' }, keys: k(['Tab']) },
  { id: 'edit.nudge', group: 'edit', label: { pl: 'Przesuń o 10 mm', en: 'Nudge 10 mm' }, keys: k(['Arrow']) },
  { id: 'edit.nudgeFine', group: 'edit', label: { pl: 'Przesuń o 1 mm', en: 'Nudge 1 mm' }, keys: k(['Shift+Arrow']) },
  { id: 'edit.selectAll', group: 'edit', label: { pl: 'Zaznacz wszystko', en: 'Select all' }, keys: k(['Ctrl+A']) },
  { id: 'view.fit', group: 'view', label: { pl: 'Pokaż wszystko', en: 'Zoom to fit' }, keys: k(['Z F'], ['Shift+Z'], ['Z E']) },
  { id: 'view.fitSelection', group: 'view', label: { pl: 'Pokaż zaznaczenie', en: 'Zoom to selection' }, keys: k(['Z S'], ['Shift+S'], ['Z O']) },
  { id: 'view.ghost', group: 'view', label: { pl: 'Kondygnacja poniżej (cień)', en: 'Level below (ghost)' }, keys: k(['G'], ['Shift+G'], ['G H']) },
  { id: 'view.help', group: 'view', label: { pl: 'Skróty klawiszowe', en: 'Keyboard shortcuts' }, keys: k(['?']) },
  { id: 'snap.toggle', group: 'snap', label: { pl: 'Przyciąganie wł./wył.', en: 'Snapping on/off' }, keys: k(['F3']) },
  { id: 'snap.suppress', group: 'snap', label: { pl: 'Chwilowo bez przyciągania (przytrzymaj)', en: 'Suppress snapping (hold)' }, keys: k(['Alt']) },
  { id: 'snap.ortho', group: 'snap', label: { pl: 'Tylko poziomo/pionowo (przytrzymaj)', en: 'Ortho lock (hold)' }, keys: k(['Shift'], ['Shift'], ['F8']) },
];

/** Normalised key name of a keyboard event ('Ctrl+Z', 'Shift+Arrow', 'W', 'F3', '?'). */
export function keyOf(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean }): string {
  let key = e.key;
  if (key.startsWith('Arrow')) key = 'Arrow';
  else if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  const printable = key.length === 1 && !/[A-Z0-9]/.test(key);   // '?', '+', … already include Shift
  const mods = [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && key !== 'Alt' && 'Alt', e.shiftKey && !printable && key !== 'Shift' && 'Shift'].filter(Boolean);
  return [...mods, key].join('+');
}

/** Sequence matcher: feed keys, get an action id when a binding completes. */
export class KeyMatcher {
  private buf: string[] = [];
  private t = 0;
  constructor(private scheme: SchemeId, private timeoutMs = 900) {}
  setScheme(s: SchemeId) { this.scheme = s; this.buf = []; }
  /** Returns the action id, 'pending' while a longer sequence may still match, or null. */
  feed(key: string, now: number): string | 'pending' | null {
    if (now - this.t > this.timeoutMs) this.buf = [];
    this.t = now;
    this.buf.push(key);
    const seq = this.buf.join(' ');
    let exact: string | null = null, longer = false;
    for (const a of ACTIONS) for (const b of a.keys[this.scheme]) {
      if (b === seq) exact = a.id;
      else if (b.startsWith(seq + ' ')) longer = true;
    }
    if (longer && !exact) return 'pending';
    if (longer && exact) return 'pending';         // resolved by flush() after the timeout
    this.buf = [];
    if (exact) return exact;
    // the last key alone may start or complete another binding
    if (seq.includes(' ')) return this.feed(key, now);
    return null;
  }
  /** After a timeout: the exact binding of the buffered prefix, if any. */
  flush(): string | null {
    const seq = this.buf.join(' ');
    this.buf = [];
    for (const a of ACTIONS) if (a.keys[this.scheme].includes(seq)) return a.id;
    return null;
  }
}

/** Bindings that collide inside a scheme (same key for two actions, excluding hold-modifiers). */
export function keyConflicts(scheme: SchemeId): { key: string; actions: string[] }[] {
  const map = new Map<string, string[]>();
  for (const a of ACTIONS) for (const b of a.keys[scheme]) (map.get(b) ?? map.set(b, []).get(b)!).push(a.id);
  return [...map].filter(([, v]) => v.length > 1).map(([key, actions]) => ({ key, actions }));
}

export function shortcutOf(action: string, scheme: SchemeId): string {
  const a = ACTIONS.find(x => x.id === action);
  return a ? a.keys[scheme].join(' / ').replace(/Ctrl\+/g, typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+') : '';
}

/** Tooltip text: 'Ściana (W)'. */
export const withShortcut = (label: string, action: string, scheme: SchemeId) => { const s = shortcutOf(action, scheme); return s ? `${label} (${s})` : label; };

const STORE = 'myhouse.keyScheme';
export function loadScheme(): SchemeId {
  try { const v = globalThis.localStorage?.getItem(STORE); return v === 'sketchup' || v === 'autocad' ? v : 'default'; } catch { return 'default'; }
}
export function saveScheme(s: SchemeId) { try { globalThis.localStorage?.setItem(STORE, s); } catch { /* private mode */ } }
