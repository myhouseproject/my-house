// This browser tab's identity (#910): an id kept in sessionStorage, so a reload keeps it and another tab has its
// own, held as a Web Lock for the tab's lifetime, so other tabs can tell an open tab from a closed one.
// A duplicated tab copies sessionStorage: its id is already held, so it takes a new one.
const KEY = 'myhouse.tab';
const lockName = (id: string) => `myhouse-tab:${id}`;
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export interface BrowserTab { id: string; alive(tab: string): Promise<boolean> }

export async function browserTab(): Promise<BrowserTab | null> {
  if (typeof sessionStorage === 'undefined') return null;
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  let id = sessionStorage.getItem(KEY) ?? newId();
  if (locks) {
    // hold the lock until the tab closes; a taken lock means another (duplicated) tab has this id
    const take = (name: string) => new Promise<boolean>(res => {
      void locks.request(name, { ifAvailable: true }, lock => { res(!!lock); return lock ? new Promise<void>(() => undefined) : undefined; });
    });
    if (!(await take(lockName(id)))) { id = newId(); await take(lockName(id)); }
  }
  sessionStorage.setItem(KEY, id);
  return {
    id,
    // without Web Locks no other tab can be told apart: treat it as open (never take over a draft that may be live)
    alive: async tab => {
      if (!locks) return true;
      const q = await locks.query();
      return (q.held ?? []).some(l => l.name === lockName(tab));
    },
  };
}
