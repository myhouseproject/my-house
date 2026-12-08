// What the editor of the open part has published to the host: its chrome (setChrome) and the on-object toolbar
// anchor channel (setObjectAnchor).
// Every publication is stored under the part key of the frame that sent it. The host selects its part with
// `use(key)`: only that key's entries are shown, entries of other keys are dropped, and late publications of an old
// part (an unmounting editor) never touch the new part – so switching between two parts of the same type never
// wipes the new part's chrome, whatever the order of the editors' effects.
// Three subscriptions keep re-renders small:
//   shape  – the host frame (ribbon, toolbars, view bar, status): a new chrome object;
//   tick   – the open pane only: the editor re-rendered with the same visible shape (useEditorChrome re-sends the
//            same object);
//   anchor – the on-object toolbar position only (pan / zoom / drag), coalesced to animation frames.
// useEditorChrome re-sends the same object when the visible shape is unchanged, so the host frame re-renders only on
// a visible change (re-rendering it on every publication re-rendered the editor, which published again: React error
// #185, maximum update depth).
import type { EditorChrome, ObjectAnchor } from '../../../sdk/chrome';

export interface SlotShape { chrome: EditorChrome | null }
interface Entry { chrome?: EditorChrome | null; anchor?: ObjectAnchor | null }

export function createChromeSlot(raf: (f: () => void) => unknown = f => (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(f) : setTimeout(f, 16))) {
  let key = '';
  const entries = new Map<string, Entry>();
  let pendingAnchor: { key: string; value: ObjectAnchor | null } | null = null;
  let shape: SlotShape = { chrome: null };
  let tick = 0;
  const subs = { shape: new Set<() => void>(), tick: new Set<() => void>(), anchor: new Set<() => void>() };
  const emit = (s: Set<() => void>) => s.forEach(f => f());
  const entry = (k: string) => { let e = entries.get(k); if (!e) { e = {}; entries.set(k, e); } return e; };
  const compute = (): SlotShape => {
    const e = entries.get(key);
    return { chrome: e?.chrome ?? null };
  };
  const rebuild = () => {
    const next = compute();
    if (next.chrome !== shape.chrome) { shape = next; emit(subs.shape); }
  };
  const sub = (s: Set<() => void>) => (f: () => void) => { s.add(f); return () => { s.delete(f); }; };
  return {
    /** Select the part this host shows; drops entries of other parts. `silent` (during the host's render): no
     *  subscriber is notified – the host reads shape() right after. */
    use(k: string, silent = false) {
      if (k === key) return;
      key = k;
      for (const x of [...entries.keys()]) if (x !== k) entries.delete(x);
      if (silent) { shape = compute(); return; }
      rebuild(); emit(subs.anchor);
    },
    setChrome(k: string, c: EditorChrome | null) {
      const e = entry(k);
      if (c && e.chrome === c) { if (k === key) { tick++; emit(subs.tick); } return; }   // same shape: pane content only
      e.chrome = c;
      if (k === key) { tick++; rebuild(); emit(subs.tick); }
    },
    setAnchor(k: string, a: ObjectAnchor | null) {
      const first = !pendingAnchor;
      pendingAnchor = { key: k, value: a };
      if (!first) return;
      raf(() => { const p = pendingAnchor; pendingAnchor = null; if (!p) return; entry(p.key).anchor = p.value; if (p.key === key) emit(subs.anchor); });
    },
    shape: () => shape,
    tick: () => tick,
    anchor: (): ObjectAnchor | null => entries.get(key)?.anchor ?? null,
    subscribeShape: sub(subs.shape),
    subscribeTick: sub(subs.tick),
    subscribeAnchor: sub(subs.anchor),
  };
}
export type ChromeSlot = ReturnType<typeof createChromeSlot>;
