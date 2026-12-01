// Empty-state strip: shown only when nothing is authored AND (no connections OR outputs empty), or as the plugin
// declares; dismissal is remembered per component.
import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../../sdk/catalog';
import type { LoadedComponent } from '../../core/model';
import { hasContent, isEmptyComponent, modesDismissed } from './ModesStrip';

const reg = createBuiltinRegistry();
const model = reg.get('myhouse.model')!;
const lcOf = (connectors: unknown[] = []): LoadedComponent => ({
  component: { schema: 'myhouse.component/1', id: 'model', workspace: 'ws', type: { id: model.manifest.id, version: model.manifest.version }, name: 'Model', parts: [], settings: {}, connectors: connectors as never,
    lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' } } },
  parts: model.definition.create({ workspace: 'ws', id: 'model', at: '2026-01-01T00:00:00Z', author: 'owner' }, {}),
});
const k = [{ id: 'c1', target: { port: 'levels' }, source: { component: 'plan', port: 'level' }, policy: 'live' }];

describe('empty-state authoring strip', () => {
  it('a fresh unconnected component is empty', () => expect(isEmptyComponent(model, lcOf(), { scene: { nodes: [], materials: [] } })).toBe(true));
  it('a Building model fed by connected plans is NOT empty although its parts are pristine', () => {
    expect(isEmptyComponent(model, lcOf(k), { scene: { nodes: [{ id: 'w1' }], materials: [] }, building: { levels: [{}] } })).toBe(false);
  });
  it('connected but nothing arrived yet → still empty', () => expect(isEmptyComponent(model, lcOf(k), { scene: { nodes: [], materials: [], status: 'project' } })).toBe(true));
  it('the plugin can declare isEmpty(parts, outputs)', () => {
    expect(isEmptyComponent({ ...model, isEmpty: () => false }, lcOf())).toBe(false);
    expect(isEmptyComponent({ ...model, isEmpty: (_p, o) => !o.x }, lcOf(k), { x: 1 })).toBe(false);
  });
  it('hasContent ignores status/titles', () => {
    expect(hasContent({ status: 'project', title: 'x', items: [] })).toBe(false);
    expect(hasContent({ rows: [{ id: 1 }] })).toBe(true);
  });
  it('dismissal is remembered per component', () => {
    const lc = lcOf();
    expect(modesDismissed(lc)).toBe(false);
    globalThis.localStorage?.setItem('myhouse.modes.dismissed.ws/model', '1');
    if (globalThis.localStorage) expect(modesDismissed(lc)).toBe(true);
  });
});
