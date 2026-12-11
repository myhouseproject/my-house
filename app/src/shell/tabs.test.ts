import { describe, expect, it } from 'vitest';
import { MAX_PER_PROJECT, MAX_TABS, activateTab, openParts, closeTab, emptyTabs, moveTab, openTab, tabKey, togglePinTab, workspaceBadges } from './tabs';

const tab = (i: number, ws = 'a') => ({ ws, id: `c${i}`, name: `C${i}`, type: 'myhouse.survey' });
describe('component tabs (E01-F01-S03)', () => {
  it('past MAX_PER_PROJECT the next one evicts that project\'s least recently used unpinned part', () => {
    let s = emptyTabs();
    for (let i = 0; i < MAX_PER_PROJECT; i++) s = openTab(s, tab(i), i).state;
    s = openTab(s, tab(0, 'b'), 50).state;                 // another project is untouched
    s = togglePinTab(s, 'a/c0');
    s = activateTab(s, 'a/c3', 100);
    const r = openTab(s, tab(99), 200);
    expect(r.evicted?.id).toBe('c1');
    expect(r.state.tabs.filter(x => x.ws === 'a')).toHaveLength(MAX_PER_PROJECT);
    expect(r.state.tabs.some(x => x.ws === 'b')).toBe(true);
    // stable order: the order of opening, the newcomer last
    const order = ['c0', ...Array.from({ length: MAX_PER_PROJECT - 2 }, (_, i) => `c${i + 2}`), 'c99'];
    expect(openParts(r.state, 'a').map(x => x.id)).toEqual(order);
    expect(openParts(activateTab(r.state, 'a/c0', 300), 'a').map(x => x.id)).toEqual(order);
  });
  it('never evicts a part with unfinished work; refuses when every candidate has some', () => {
    let s = emptyTabs();
    for (let i = 0; i < MAX_PER_PROJECT; i++) s = openTab(s, tab(i), i).state;
    const busy = new Set(['a/c0', 'a/c1']);
    const r = openTab(s, tab(50), 100, k => busy.has(k));
    expect(r.evicted?.id).toBe('c2');
    const all = openTab(s, tab(51), 100, () => true);
    expect(all.refused).toBe(true);
    expect(all.evicted).toBeUndefined();
    expect(all.state.tabs.some(x => x.id === 'c51')).toBe(false);
    expect(all.state.tabs).toHaveLength(MAX_PER_PROJECT);
  });
  it('past MAX_TABS overall the next one evicts the least recently used unpinned tab', () => {
    let s = emptyTabs();
    for (let i = 0; i < MAX_TABS; i++) s = openTab(s, tab(i % 4, 'w' + Math.floor(i / 4)), i).state;   // 4 per workspace
    expect(s.tabs).toHaveLength(MAX_TABS);
    s = togglePinTab(s, 'w0/c0');
    s = activateTab(s, 'w0/c2', 100);
    const r = openTab(s, tab(0, 'wnew'), 200);
    expect(r.evicted && tabKey(r.evicted)).toBe('w0/c1');   // w0/c0 pinned, w0/c1 oldest
    expect(r.state.tabs).toHaveLength(MAX_TABS);
    expect(r.state.active).toBe('wnew/c0');
  });
  it('legacy overall check', () => {
    let s = emptyTabs();
    for (let i = 0; i < MAX_PER_PROJECT; i++) s = openTab(s, tab(i), i).state;
    s = togglePinTab(s, 'a/c0');
    s = activateTab(s, 'a/c4', 100);
    const r = openTab(s, tab(99), 200);
    expect(r.evicted?.id).toBe('c1');                       // c0 pinned, c1 oldest
    expect(r.state.active).toBe('a/c99');
  });
  it('reorder, close moves focus to the neighbour, re-open activates', () => {
    let s = emptyTabs();
    for (let i = 0; i < 3; i++) s = openTab(s, tab(i), i).state;
    s = moveTab(s, 'a/c2', 0);
    expect(s.tabs.map(tabKey)).toEqual(['a/c2', 'a/c0', 'a/c1']);
    s = activateTab(s, 'a/c0', 5);
    s = closeTab(s, 'a/c0');
    expect(s.active).toBe('a/c1');
    s = openTab(s, tab(2), 10).state;
    expect(s.active).toBe('a/c2');
    expect(s.tabs).toHaveLength(2);
  });
  it('workspace badges only with more than one workspace', () => {
    let s = openTab(emptyTabs(), tab(1), 1).state;
    expect(workspaceBadges(s)).toBeNull();
    s = openTab(s, tab(2, 'b'), 2).state;
    expect([...workspaceBadges(s)!.entries()]).toEqual([['a', 1], ['b', 2]]);
  });
});
