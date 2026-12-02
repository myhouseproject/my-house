import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute } from '../router';
import { RP } from './routes';

describe('S5 routes', () => {
  it('round-trips Projects, Dependencies, History and Custom workflows', () => {
    for (const r of [RP.projects(), RP.deps('demo'), RP.deps('demo', { view: 'table', sel: 'plan' }), RP.deps('demo', { view: 'edit', mode: 'wire', canvas: 'c1' }), RP.history('demo'), RP.workflows('demo')]) {
      const h = formatRoute(r as never);
      const p = parseRoute(h);
      expect(p.redirect).toBeUndefined();
      expect(formatRoute(p.route)).toBe(h);
    }
    expect(formatRoute(RP.projects() as never)).toBe('#/projects');
  });
  it('redirects old connections links to Dependencies › Diagram (selection kept)', () => {
    expect(parseRoute('#/w/demo/connections').redirect).toBe('#/w/demo/deps');
    expect(parseRoute('#/w/demo/connections?mode=wire&focus=plan').redirect).toBe('#/w/demo/deps?sel=plan');
  });
  it('redirects the old changes and recycle tabs to History', () => {
    expect(parseRoute('#/w/demo/changes').redirect).toBe('#/w/demo/history');
    expect(parseRoute('#/w/demo/recycle').redirect).toBe('#/w/demo/history');
  });
  it('keeps the project page and editor routes', () => {
    expect(parseRoute('#/w/demo').route).toMatchObject({ page: 'workspace', tab: 'components' });
    expect(parseRoute('#/w/demo/c/plan').route).toMatchObject({ page: 'component', id: 'plan' });
    expect(parseRoute('#/w/demo/settings').route).toMatchObject({ page: 'workspace', tab: 'settings' });
  });
});
