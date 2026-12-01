import { describe, expect, it } from 'vitest';
import type { Problem, ProjectState } from '../core/model';
import { statusReason } from './statusReason';

const comp = (id: string, name: string, sources: string[] = []) => ({ component: { id, name, connectors: sources.map((s, i) => ({ id: `c${i}`, target: { port: 'in' }, source: { component: s, port: 'out' } })) } });
const state = { components: { rzut: comp('rzut', 'Rzut'), model: comp('model', 'Model budynku', ['rzut']) } } as unknown as Pick<ProjectState, 'components'>;
const p = (component: string, severity: Problem['severity'], message: string): Problem => ({ id: `${component}:${message}`, component, severity, message });

describe('status chip reason', () => {
  it('own problem first (errors before warnings)', () => {
    expect(statusReason('model', [p('model', 'warning', 'W'), p('model', 'error', 'E')], state, undefined)).toEqual({ message: 'E', component: 'model' });
  });
  it('else the first problem of an input source, named and pointing at that source', () => {
    expect(statusReason('model', [p('rzut', 'error', 'R01 i R02 leżą w jednym obrysie')], state, undefined))
      .toEqual({ message: 'Wejście „Rzut”: R01 i R02 leżą w jednym obrysie', component: 'rzut' });
  });
  it('else a port error; nothing → undefined', () => {
    expect(statusReason('model', [], state, { component: 'model', freshness: 'error', problems: 0, ports: [{ port: 'x', freshness: 'error', error: 'compute failed' }] })).toEqual({ message: 'compute failed', component: 'model' });
    expect(statusReason('model', [p('rzut', 'info', 'i')], state, undefined)).toBeUndefined();
  });
});
