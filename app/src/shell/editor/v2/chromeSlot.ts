// What the editor of the open part has published to the host: its v2 chrome (setChrome), or – legacy – its ribbon
// and status items (setRibbon / setStatus), plus the on-object toolbar anchor channel (setObjectAnchor).
// Every publication is stored under the part key of the frame that sent it. The host selects its part with
// `use(key)`: only that key's entries are shown, entries of other keys are dropped, and late publications of an old
// part (an unmounting editor) never touch the new part – so switching between two parts of the same type never
// wipes the new part's chrome, whatever the order of the editors' effects.
// Three subscriptions keep re-renders small:
//   shape  – the host frame (ribbon, toolbars, view bar, status): a new chrome object, ribbon or status;
//   tick   – the open pane only: the editor re-rendered with the same visible shape (useEditorChrome re-sends the
//            same object);
//   anchor – the on-object toolbar position only (pan / zoom / drag), coalesced to animation frames.
// Legacy publications (setRibbon / setStatus) are compared by their visible shape (functions left out): an editor that
// re-publishes the same ribbon or status on every render (an effect whose dependencies change identity each render)
// must not re-render the host – that re-rendered the editor, which published again: React error #185 (maximum update
// depth) in Finishes. The ribbon the host shows holds trampolines that run the LATEST onClick by command id.
import type { EditorChrome, ObjectAnchor } from '../../../sdk/chrome';
import type { FrameRibbonGroup, FrameRibbonTab, FrameStatusItem } from '../../../sdk/frame';

export interface SlotShape {
  chrome: EditorChrome | null;
  ribbon: { tabs: FrameRibbonTab[]; home: FrameRibbonGroup[] };
  status: FrameStatusItem[];
}
interface Entry {
  chrome?: EditorChrome | null; ribbon?: SlotShape['ribbon']; status?: FrameStatusItem[]; anchor?: ObjectAnchor | null;
  ribbonSig?: string; statusSig?: string; latestRibbon?: SlotShape['ribbon'];
}
/** Visible shape of a legacy publication: everything but the handlers. */
export const legacySignature = (x: unknown): string => JSON.stringify(x, (_k, v) => (typeof v === 'function' ? undefined : v));
const EMPTY_RIBBON = { tabs: [] as FrameRibbonTab[], home: [] as FrameRibbonGroup[] };
const EMPTY_STATUS: FrameStatusItem[] = [];

export function createChromeSlot(raf: (f: () => void) => unknown = f => (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(f) : setTimeout(f, 16))) {
  let key = '';
  const entries = new Map<string, Entry>();
  let pendingAnchor: { key: string; value: ObjectAnchor | null } | null = null;
  let shape: SlotShape = { chrome: null, ribbon: EMPTY_RIBBON, status: EMPTY_STATUS };
  let tick = 0;
  const subs = { shape: new Set<() => void>(), tick: new Set<() => void>(), anchor: new Set<() => void>() };
  const emit = (s: Set<() => void>) => s.forEach(f => f());
  const entry = (k: string) => { let e = entries.get(k); if (!e) { e = {}; entries.set(k, e); } return e; };
  const compute = (): SlotShape => {
    const e = entries.get(key);
    return { chrome: e?.chrome ?? null, ribbon: e?.ribbon ?? EMPTY_RIBBON, status: e?.status ?? EMPTY_STATUS };
  };
  const rebuild = () => {
    const next = compute();
    if (next.chrome !== shape.chrome || next.ribbon !== shape.ribbon || next.status !== shape.status) { shape = next; emit(subs.shape); }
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
    setRibbon(k: string, tabs: FrameRibbonTab[], home: FrameRibbonGroup[]) {
      const e = entry(k);
      e.latestRibbon = { tabs, home };
      const sig = legacySignature(e.latestRibbon);
      if (e.ribbon && sig === e.ribbonSig) return;          // same visible ribbon: the trampolines already run the latest handlers
      e.ribbonSig = sig;
      const latest = (id: string) => { const r = entries.get(k)?.latestRibbon; return r && [...r.home, ...r.tabs.flatMap(t => t.groups)].flatMap(g => g.commands).find(c => c.id === id); };
      const group = (g: FrameRibbonGroup): FrameRibbonGroup => ({ ...g, commands: g.commands.map(c => ({ ...c, onClick: () => latest(c.id)?.onClick() })) });
      e.ribbon = { tabs: tabs.map(t => ({ ...t, groups: t.groups.map(group) })), home: home.map(group) };
      if (k === key) rebuild();
    },
    setStatus(k: string, items: FrameStatusItem[]) {
      const e = entry(k);
      const sig = legacySignature(items);
      if (e.status && sig === e.statusSig) return;
      e.statusSig = sig; e.status = items;
      if (k === key) rebuild();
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
