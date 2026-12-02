import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute, parseUrn, R, type Route } from './router';

const roundTrip = (r: Route) => expect(parseRoute(formatRoute(r)).route).toEqual(r);

describe('router', () => {
  it('round-trips every canonical route', () => {
    const routes: Route[] = [
      R.home(), { page: 'create', ws: 'dom-demo', type: 'myhouse.cladding' }, { page: 'create', ws: undefined, type: undefined },
      R.projects(), R.catalog(), { page: 'help' },
      { page: 'settings', section: 'ds' }, { page: 'settings', section: undefined },
      R.ws('dom-demo', { folder: 'zrodla', cat: 'interiors', type: 'myhouse.room', status: 'stale', q: 'P07 i łazienka' }),
      { page: 'workspace', ws: 'dom-demo', tab: 'components', filters: { folder: undefined, cat: undefined, type: undefined, status: undefined, q: undefined } },
      // S5: connections / changes / recycle redirect (pages/routes.test.ts)
      ...(['variants', 'members', 'settings'] as const).map(tab => ({ page: 'workspace', ws: 'w', tab }) as Route),
      { page: 'component', ws: 'dom-demo', id: 'rzut-parter', params: { view: '3d', level: 'L0', sel: ['dom-demo/rzut-parter#W12', 'dom-demo/rzut-parter#D03'], pane: 'check', at: 'v2' } },
    ];
    routes.forEach(roundTrip);
  });

  it('formats stable deep links', () => {
    expect(formatRoute(R.component('dom-demo', 'model', { sel: ['dom-demo/model#P07'], pane: 'props' }))).toBe('#/w/dom-demo/c/model?sel=dom-demo%2Fmodel%23P07&pane=props');
    expect(formatRoute(R.connections('dom-demo', 'model', 'wire'))).toBe('#/w/dom-demo/connections?mode=wire&focus=model');
    expect(formatRoute(R.ws('a b'))).toBe('#/w/a%20b');
  });

  it('parses selection lists and ignores unknown pane values', () => {
    const { route } = parseRoute('#/w/x/c/y?sel=a,b&pane=bogus');
    expect(route).toEqual({ page: 'component', ws: 'x', id: 'y', params: { sel: ['a', 'b'], view: undefined, level: undefined, at: undefined, pane: undefined } });
  });

  it('redirects legacy links', () => {
    expect(parseRoute('#/item/plan-ground', { lastWorkspace: 'przykladowa' }).redirect).toBe('#/w/przykladowa/c/plan-ground');
    expect(parseRoute('#/item/plan-ground').redirect).toBe('#/home');
    expect(parseRoute('#/ws/przykladowa').redirect).toBe('#/w/przykladowa');
    expect(parseRoute('#/ws/przykladowa/links?focus=model').redirect).toBe('#/w/przykladowa/connections?focus=model');
    expect(parseRoute('').redirect).toBe('#/home');
    expect(parseRoute('#/projects').route).toEqual({ page: 'projects' });
    expect(parseRoute('#/w/a/components').redirect).toBe('#/w/a');
  });

  it('redirects the v1 hubs to their v2 place (E01-F04-S03)', () => {
    expect(parseRoute('#/browse')).toEqual({ route: { page: 'projects' }, redirect: '#/projects' });
    expect(parseRoute('#/browse?tab=catalog&q=x')).toEqual({ route: { page: 'projects' }, redirect: '#/projects' });
    expect(parseRoute('#/library')).toEqual({ route: { page: 'catalog' }, redirect: '#/catalog' });
    expect(parseRoute('#/approvals')).toEqual({ route: { page: 'home' }, redirect: '#/home' });
    expect(parseRoute('#/sources')).toEqual({ route: { page: 'settings', section: 'sources' }, redirect: '#/settings/sources' });
    // the redirect targets are canonical (no second redirect)
    for (const h of ['#/projects', '#/catalog', '#/home', '#/settings/sources']) expect(parseRoute(h).redirect).toBeUndefined();
    // the deprecated route objects still format to their old hash, which then redirects
    expect(parseRoute(formatRoute(R.browse('catalog'))).redirect).toBe('#/projects');
    expect(parseRoute(formatRoute({ page: 'library' })).redirect).toBe('#/catalog');
  });

  it('redirects the v1 panes to part dialogs (ux-v2 S2)', () => {
    for (const [pane, dialog] of [['io', 'deps'], ['yaml', 'text'], ['changes', 'history']] as const) {
      const { route } = parseRoute(`#/w/x/c/y?pane=${pane}`);
      expect(route.page === 'component' && [route.params.pane, route.params.dialog]).toEqual([undefined, dialog]);
    }
  });
  it('accepts the v2 pane names', () => {
    for (const pane of ['props', 'check', 'list', 'catalog', 'comments'] as const) {
      const { route } = parseRoute(`#/w/x/c/y?pane=${pane}`);
      expect(route.page === 'component' && route.params.pane).toBe(pane);
    }
  });

  it('reports unknown paths as notfound', () => {
    expect(parseRoute('#/nope/x').route).toEqual({ page: 'notfound', path: 'nope/x' });
  });

  it('splits element URNs', () => {
    expect(parseUrn('dom-demo/model#P07')).toEqual({ workspace: 'dom-demo', component: 'model', element: 'P07' });
    expect(parseUrn('model#W12.in')).toEqual({ component: 'model', element: 'W12.in' });
    expect(parseUrn('lib/plytki')).toEqual({ workspace: 'lib', component: 'plytki', element: undefined });
  });
});
