import { describe, expect, it } from 'vitest';
import type { LoadedComponent } from '../../core/model';
import { STAGE_SETS } from '../../flows/stages';
import { partCompleteForStage, surfacesTargeted } from './project';

const interiors = STAGE_SETS['new-house'].stages.find(s => s.id === 'interiors')!;
const cladding = (room: string | null, filter?: string[]): LoadedComponent => ({
  component: { id: 'fin', type: { id: 'myhouse.cladding' }, name: 'Finishes', lifecycle: {},
    connectors: [{ id: 'c-surfaces', target: { port: 'surfaces' }, source: { component: 'model', port: 'surfaces' }, policy: 'review', ...(filter ? { filter: { kind: 'elements', urns: filter } } : {}) }] },
  parts: { 'cladding.yaml': { room } },
} as unknown as LoadedComponent);
const surfaces = { surfaces: ['R04.F', 'R04.S1', 'R04.S2', 'R04.C', 'R04.S1.r1', 'R05.F'].map(u => ({ urn: `demo/model#${u}`, room: `demo/model#${u.split('.')[0]}`, kind: u.endsWith('.F') ? 'floor' : u.endsWith('.C') ? 'ceiling' : u.includes('.r') ? 'reveal' : 'wall' })) };
const layout = (done: string[]) => ({ layout: { options: [{ id: 'A', active: true }], finishes: done.map(u => ({ surface: `demo/model#${u}`, option: 'A', bands: [{ kind: 'tiles' }] })) } });

describe('finishes part complete for Interiors (acceptance-5 review #7)', () => {
  it('targets every surface it is connected to (room filter, element filter, no reveals)', () => {
    expect(surfacesTargeted(cladding('R04'), { model: { surfaces } }).map(u => u.split('#')[1])).toEqual(['R04.F', 'R04.S1', 'R04.S2', 'R04.C']);
    expect(surfacesTargeted(cladding(null, ['R04.F']), { model: { surfaces } }).map(u => u.split('#')[1])).toEqual(['R04.F']);
  });
  it('is complete only when every targeted surface has a finish – a floor-only part targeting just its floor is complete', () => {
    const t = (lc: LoadedComponent) => surfacesTargeted(lc, { model: { surfaces } });
    expect(partCompleteForStage(cladding('R04'), interiors, layout(['R04.F']), t)).toBe(false);
    expect(partCompleteForStage(cladding('R04'), interiors, layout(['R04.F', 'R04.S1', 'R04.S2', 'R04.C']), t)).toBe(true);
    expect(partCompleteForStage(cladding(null, ['R04.F']), interiors, layout(['R04.F']), t)).toBe(true);
  });
});
