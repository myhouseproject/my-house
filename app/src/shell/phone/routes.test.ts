import { describe, expect, it } from 'vitest';
import { parseRoute, formatRoute } from '../router';
import { PHONE_NAV, desktopOnlyWhat, navKey, phoneScreen } from './routes';
import { PHONE } from '../i18n/phone';

describe('phone routes (S6p)', () => {
  it('parses and formats #/walk and #/comments', () => {
    expect(parseRoute('#/walk').route).toEqual({ page: 'walk' });
    expect(parseRoute('#/comments').route).toEqual({ page: 'comments' });
    expect(formatRoute({ page: 'walk' })).toBe('#/walk');
    expect(formatRoute({ page: 'comments' })).toBe('#/comments');
    expect(parseRoute('#/walk/x').route.page).toBe('notfound');
  });
  it('has exactly four destinations in the agreed order', () => {
    expect(PHONE_NAV).toEqual(['project', 'measure', 'walk', 'comments']);
  });
  it('marks the destination of each route', () => {
    const typeOf = (id: string) => (id === 'm' ? 'myhouse.model' : 'myhouse.floorplan');
    expect(navKey({ page: 'capture' }, typeOf)).toBe('measure');
    expect(navKey({ page: 'component', ws: 'w', id: 'm' }, typeOf)).toBe('walk');
    expect(navKey({ page: 'component', ws: 'w', id: 'p' }, typeOf)).toBe('project');
    expect(navKey({ page: 'workspace', ws: 'w', tab: 'components' }, typeOf)).toBe('project');
    expect(navKey({ page: 'comments' }, typeOf)).toBe('comments');
    expect(navKey({ page: 'catalog' }, typeOf)).toBeUndefined();
  });
  it('shows "Open on a computer" for everything the phone does not do', () => {
    expect(phoneScreen({ page: 'workspace', tab: 'components' })).toBe('overview');
    expect(phoneScreen({ page: 'component' })).toBe('viewer');
    for (const r of [{ page: 'catalog' }, { page: 'settings' }, { page: 'create' }, { page: 'workspace', tab: 'deps' }, { page: 'workspace', tab: 'history' }])
      expect(phoneScreen(r), JSON.stringify(r)).toBe('desktop-only');
    for (const r of [{ page: 'catalog' }, { page: 'workspace', tab: 'deps' }, { page: 'settings' }, { page: 'nothing' }])
      expect(Object.keys(PHONE)).toContain(desktopOnlyWhat(r));
  });
});
