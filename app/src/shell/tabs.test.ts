import { describe, expect, it } from 'vitest';
import { MAX_TABS, activateTab, closeTab, emptyTabs, moveTab, openTab, tabKey, togglePinTab, workspaceBadges } from './tabs';

const tab = (i: number, ws = 'a') => ({ ws, id: `c${i}`, name: `C${i}`, type: 'myhouse.survey' });
describe('component tabs (E01-F01-S03)', () => {
  it('max 12: the 13th evicts the least recently used unpinned tab', () => {
    let s = emptyTabs();
    for (let i = 0; i < MAX_TABS; i++) s = openTab(s, tab(i), i).state;
    s = togglePinTab(s, 'a/c0');
    s = activateTab(s, 'a/c5', 100);
    const r = openTab(s, tab(99), 200);
    expect(r.evicted?.id).toBe('c1');                       // c0 pinned, c1 oldest
    expect(r.state.tabs).toHaveLength(MAX_TABS);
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
