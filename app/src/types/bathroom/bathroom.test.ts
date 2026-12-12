import { describe, expect, it } from 'vitest';
import { computeAll } from '../../sdk';
import { BUILTIN_TYPES } from '../../sdk/catalog';
import { createRegistry } from '../../sdk';
import { contracts } from '../../contracts';
import { formatReport, runConformance } from '../../sdk/conformance';
import { formatFuzzReport, runFuzz } from '../../sdk/fuzz';
import type { ProjectState } from '../../core/model';
import plugin, { templates } from './index';
import { view } from './compute';
import { bathroomInputs, scopedPart } from './fixtures';
import { planBathroomFitOut } from './template';

const registry = createRegistry(BUILTIN_TYPES);
const state = (extra: ProjectState['components'] = {}): ProjectState => ({
  workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] } as never,
  components: extra,
});

describe('bathroom façade', () => {
  it('collects member outputs for the scoped room; requests resolved by plumbing points disappear', () => {
    const v = view(scopedPart(), bathroomInputs());
    expect(v.room!.id).toBe('R01');
    expect(v.placements.length).toBe(3);
    expect(v.points.length).toBe(4);
    expect(v.openRequests.map(r => r.urn)).toEqual(['demo/furniture#F2.req.water_cold']);
    const out = computeAll(plugin, { component: { id: 'bathroom', workspace: 'demo', settings: {} } as never, parts: { 'bathroom.yaml': scopedPart() } as never }, bathroomInputs()) as { summary: { rows: { id: string; cells: { count: number } }[] } };
    expect(out.summary.rows.find(r => r.id === 'requests')!.cells.count).toBe(1);
  });
  it('counts finished surfaces from FinishLayout.finishes (active option, this room, not "none")', () => {
    const band = (kind: string) => [{ id: 'B1', kind, product: 'tile-1', from_mm: 0, to_mm: 2000, rotationDeg: 0 }];
    const f = (surface: string, option: string, kind = 'tiles') => ({ surface: `demo/model#${surface}`, room: 'demo/model#R01', option, outline: [], holes: [], bands: band(kind), pieces: [], quantities: [], status: 'project' });
    const layout = { options: [{ id: 'A', name: 'A', active: false }, { id: 'B', name: 'B', active: true }], status: 'derived',
      finishes: [f('R01.S1', 'B'), f('R01.S2', 'B'), f('R01.S3', 'B'), f('R01.S4', 'B'), f('R01.F', 'B', 'none'), f('R01.S1', 'A'), { ...f('R02.S1', 'B'), room: 'demo/model#R02' }] };
    const inputs = { ...bathroomInputs(), layout: [{ payload: layout }] } as never;
    const out = computeAll(plugin, { component: { id: 'bathroom', workspace: 'demo', settings: {} } as never, parts: { 'bathroom.yaml': scopedPart() } as never }, inputs) as { summary: { rows: { id: string; cells: { count: number } }[] } };
    expect(out.summary.rows.find(r => r.id === 'finishes')!.cells.count).toBe(4);
  });
});

describe('bathroom fit-out template', () => {
  const opts = { room: 'R07', roomUrn: 'demo/model#R07', rooms: { component: 'model', port: 'rooms' }, level: { component: 'plan-l0', port: 'level' }, surfaces: { component: 'model', port: 'surfaces' } };
  it('creates room sheet, cladding, furniture, plumbing, lighting and the façade, wired in one changeset', () => {
    const plan = planBathroomFitOut(state(), opts, registry);
    const created = plan.commands.filter(c => c.type === 'core.createComponent').map(c => (c.payload as { type: string }).type);
    expect(created).toEqual(['myhouse.room', 'myhouse.library', 'myhouse.cladding', 'myhouse.furnishing', 'myhouse.plumbing', 'myhouse.lighting', 'myhouse.bathroom']);
    const connects = plan.commands.filter(c => c.type === 'core.connect');
    // every connector targets a real input port whose contract the source output satisfies
    const typeOf = (id: string) => (plan.commands.find(c => c.type === 'core.createComponent' && (c.payload as { id: string }).id === id)?.payload as { type: string } | undefined)?.type;
    const outContract: Record<string, string> = { 'model:rooms': 'RoomSet@1.1.0', 'model:surfaces': 'SurfaceSet@1.1.0', 'plan-l0:level': 'Geometry.Level@1.2.0' };
    for (const c of connects) {
      const target = c.target.split('/')[1], k = (c.payload as { connector: { target: { port: string }; source: { component: string; port: string } } }).connector;
      const inp = registry.get(typeOf(target) ?? (target === 'plan-l0' ? 'myhouse.floorplan' : ''))!.manifest.ports.inputs.find(i => i.name === k.target.port);
      expect(inp, `${target}.${k.target.port}`).toBeDefined();
      const srcType = typeOf(k.source.component);
      const out = srcType ? registry.get(srcType)!.manifest.ports.outputs.find(o => o.name === k.source.port)!.contract : outContract[`${k.source.component}:${k.source.port}`];
      expect(out, `${k.source.component}.${k.source.port}`).toBeDefined();
      const want = contracts.resolve(inp!.contract), have = contracts.resolve(out);
      expect(have?.id).toBe(want?.id);
    }
    expect(connects.length).toBeGreaterThanOrEqual(15);
    expect(plan.commands.at(-1)!.type).toBe('bathroom.setScope');
    expect(plan.focus).toBe(plan.created.bathroom);
  });
  it('reuses an existing room sheet that already covers the room', () => {
    const roomSheet = { component: { schema: 'myhouse.component/1', id: 'karta-r07', workspace: 'demo', type: { id: 'myhouse.room', version: '1' }, name: 'Karta R07', parts: [], settings: {}, connectors: [{ id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'model', port: 'rooms' }, policy: 'live', filter: { kind: 'elements', urns: ['demo/model#R07'] } }], lifecycle: { created: { at: 'x', by: 'o' }, modified: { at: 'x', by: 'o' } } }, parts: {} };
    const plan = planBathroomFitOut(state({ 'karta-r07': roomSheet as never }), opts, registry);
    expect(plan.reused.room).toBe('karta-r07');
    expect(plan.commands.filter(c => c.type === 'core.createComponent').map(c => (c.payload as { type: string }).type)).not.toContain('myhouse.room');
  });
  it('is exposed as a template on the plugin', () => { expect(templates[0].id).toBe('bathroom-fit-out'); });
});

describe('kit', () => {
  it('conformance', { timeout: 60_000 }, async () => { const r = await runConformance(plugin); expect(r.ok, formatReport(r)).toBe(true); });
  it('300-step fuzz', { timeout: 120_000 }, async () => { const fx = await plugin.fixtures!(); const rep = runFuzz(plugin, { fixture: fx.cases[0], steps: 300, seed: 11 }); expect(rep.ok, formatFuzzReport(rep)).toBe(true); });
});

describe('bathroom room (never silently the first room)', () => {
  const sq = (x: number): [number, number][] => [[x, 0], [x + 3000, 0], [x + 3000, 2500], [x, 2500]];
  const rooms = (names: string[]) => ({ rooms: [{ connectorId: 'c-rooms', payload: { rooms: names.map((n, i) => ({ urn: `demo/plan#R0${i + 1}`, id: `R0${i + 1}`, number: i + 1, name: n, level: 'L0', polygon: sq(i * 4000), openings: [] })) } }] });
  it('picks the room named łazienka / WC, else asks', async () => {
    const { roomForPurpose } = await import('./rooms');
    expect(view({ room: null, members: {} }, rooms(['Garaż', 'Salon', 'Łazienka'])).room?.id).toBe('R03');
    expect(view({ room: null, members: {} }, rooms(['Garaż', 'Salon', 'Łazienka'])).guessed).toBe(true);
    expect(view({ room: null, members: {} }, rooms(['Garaż', 'WC', 'Lazienka gościnna'])).room?.id).toBe('R03');
    expect(view({ room: null, members: {} }, rooms(['Garaż', 'Salon'])).room).toBeUndefined();
    expect(view({ room: null, members: {} }, rooms(['Garaż'])).room?.id).toBe('R01');            // element-filtered input
    expect(view({ room: 'R02', members: {} }, rooms(['Garaż', 'Salon', 'Łazienka'])).room?.id).toBe('R02');
    expect(roomForPurpose([{ name: 'Hol' }, { name: 'Salon z aneksem kuchennym' }], 'kitchen')?.name).toBe('Salon z aneksem kuchennym');
  });
});

describe('open requests in Check (acceptance-5 minor 10)', () => {
  it('Check says the same number as the status bar', async () => {
    const { openRequestsProblem } = await import('./compute');
    expect(openRequestsProblem('b', { rows: [{ id: 'requests', cells: { count: 0 } }] })).toEqual([]);
    const [p] = openRequestsProblem('b', { rows: [{ id: 'requests', cells: { count: 11 } }] });
    expect(p.text).toMatchObject({ en: expect.stringMatching(/^11 open requests\n/) });
    expect(p.basis?.kind).toBe('practice');
  });
});
