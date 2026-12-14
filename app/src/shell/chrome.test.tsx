// v2 shell chrome (ux-v2 S1b): landmarks, aria-current, the part switcher button, the search combobox and the rail's
// open-project group, rendered with the fake runtime (node, react-dom/server – no DOM library).
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ShellProvider } from './context';
import { Rail, TopBar, railKey } from './chrome';
import { createPrefs } from './format';
import { openTab } from './tabs';
import { createFakeRegistry } from './dev/fakeRegistry';
import { createFakeRuntime } from './dev/fakeRuntime';
import { R } from './router';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const g = globalThis as unknown as { location?: { hash: string } };
afterEach(() => { delete g.location; });

async function render(hash: string, open: { id: string; name: string; type: string }[] = []) {
  g.location = { hash };
  const registry = createFakeRegistry();
  const runtime = createFakeRuntime(registry, { latencyMs: 0 });
  await runtime.openWorkspace('dom-demo');
  const prefs = createPrefs(mem());
  let tabs = prefs.get().tabs;
  open.forEach((t, i) => { tabs = openTab(tabs, { ws: 'dom-demo', ...t }, i + 1).state; });
  prefs.setTabs(tabs);
  return renderToStaticMarkup(
    <ShellProvider runtime={runtime} registry={registry} isPhone={false} prefs={prefs}>
      <TopBar /><Rail />
    </ShellProvider>,
  );
}

describe('shell chrome (spec §3.1–3.2)', () => {
  it('home: one header, Breadcrumb and Main navigation, Home is current, the search is a combobox', async () => {
    const html = await render('#/home');
    expect(html.match(/<header/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('aria-label="Main"');
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*data-testid="rail-home"/);
    const input = html.match(/<input[^>]*data-testid="top-search"[^>]*>/)?.[0] ?? '';
    expect(input).toContain('role="combobox"');
    expect(input).toContain('aria-label="Search or type a command"');
    expect(input).toContain('aria-expanded="false"');
    expect(html).toContain('aria-keyshortcuts="Control+K"');
    expect(html).toContain('aria-label="my-house – home"');
    expect(html).toContain('role="status"');                      // save state live region
    // removed from the top bar: Undo/Redo, Problems, Object explorer; removed from the rail: v1 hubs
    expect(html).not.toMatch(/Undo \(Ctrl Z\)|Object explorer|>Problems</);
    expect(html).not.toMatch(/Browse|Approvals|Assistant|Data sources/);
    expect(html).not.toContain('Share');                          // Share only inside a project
  });

  it('editor: Projects / project / part switcher, the open workspace group lists all its items by name', async () => {
    const html = await render('#/w/dom-demo/c/rzut-parter', [{ id: 'model', name: 'Model', type: 'myhouse.model' }, { id: 'rzut-parter', name: 'Rzut parteru', type: 'myhouse.floorplan' }]);
    expect(html).toMatch(/<a class="sh-crumb" href="#\/projects"><span>Workspaces<\/span><\/a>/);
    expect(html).toMatch(/aria-haspopup="menu"[^>]*aria-label="[^"]+ – switch item"/);
    expect(html).toMatch(/role="group" aria-label="Open workspace: [^"]+"/);
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*data-testid="rail-part-rzut-parter"/);
    expect(html).toContain('data-testid="rail-part-model"');
    expect(html).toContain('data-testid="top-share"');
    // usability round 1: every item of the workspace, by its own name, in a stable order (building items by name)
    expect(html).toMatch(/data-testid="rail-part-model"[^>]*data-tip="[^"]+"/);
    expect(html).toContain('data-testid="rail-new-item"');
    expect(html).toContain('data-testid="rail-expand"');
  });

  it('SHL-NAV-004 (#698): no icon-only rail entry – each has a label tip and a name (visible text or aria-label)', async () => {
    const html = await render('#/w/dom-demo/c/rzut-parter', [{ id: 'rzut-parter', name: 'Rzut parteru', type: 'myhouse.floorplan' }]);
    const nav = html.slice(html.indexOf('<nav class="sh-rail'), html.indexOf('</nav>', html.indexOf('<nav class="sh-rail')));
    const entries = [...nav.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)];
    expect(entries.length).toBeGreaterThan(5);
    for (const [, , attrs, inner] of entries) {
      const tip = attrs.match(/data-tip="([^"]+)"/)?.[1];
      expect(tip, attrs).toBeTruthy();
      expect(attrs).not.toMatch(/\stitle=/);                                    // no second, slow native tooltip
      const label = attrs.match(/aria-label="([^"]+)"/)?.[1] ?? inner.match(/class="sh-rail__label">([^<]+)</)?.[1];
      expect(label, attrs).toBeTruthy();
      expect(tip!.startsWith(label!)).toBe(true);                                // the tip says the accessible name
    }
  });

  it('marks the rail item of every page', () => {
    expect(railKey(R.home())).toBe('home');
    expect(railKey(R.projects())).toBe('projects');
    expect(railKey(R.catalog())).toBe('catalog');
    expect(railKey(R.ws('w'))).toBe('project');
    expect(railKey(R.component('w', 'p'))).toBe('part:p');
    expect(railKey(R.settings('sources'))).toBe('settings');
    expect(railKey(R.help())).toBe('help');
  });
});
