// Tiny inline test plugins and builders for engine tests (no dependency on the plugins agent).
// Test-only helpers; not imported by production code.
import type { Component, Connector, Json, LoadedComponent, Parts, ProjectState } from '../core/model';
import type { ComponentTypePlugin, InputPortDecl, OutputDef, OutputPortDecl, TypeRegistry } from '../sdk/plugin';
import { polygonAreaMm2, polygonPerimeterMm } from '../contracts/building';

export const WS = 'demo-house';
const L = (s: string) => ({ en: s, pl: s });

export function registryOf(...plugins: ComponentTypePlugin[]): TypeRegistry {
  const m = new Map<string, ComponentTypePlugin>(plugins.map(p => [p.manifest.id, p]));
  return { register: p => void m.set(p.manifest.id, p), get: id => m.get(id), list: () => [...m.values()] };
}

export function plugin(id: string, ports: { inputs?: Partial<InputPortDecl>[]; outputs: (Partial<OutputPortDecl> & { def: OutputDef })[] }, extra: Partial<ComponentTypePlugin> = {}): ComponentTypePlugin {
  return {
    manifest: {
      id, version: '1.0.0', name: L(id), description: L(id), category: 'building', icon: '', capabilities: ['compute'], maturity: 'basic',
      ports: {
        inputs: (ports.inputs ?? []).map(i => ({ name: 'in', contract: 'Table@^1', cardinality: '0..1', defaultPolicy: 'live', required: false, label: L('in'), ...i } as InputPortDecl)),
        outputs: ports.outputs.map(({ def: _d, ...o }) => ({ name: 'out', contract: 'Table@1.0.0', cost: 'cheap', label: L('out'), ...o } as OutputPortDecl)),
      },
    },
    definition: { parts: {}, create: () => ({}) },
    outputs: Object.fromEntries(ports.outputs.map(o => [o.name ?? 'out', o.def])),
    commands: [],
    ui: { editor: async () => ({ default: () => null }) },
    ...extra,
  };
}

type Reading = { key: string; label: string; value_mm: number; status: string };

/** Survey: parts['readings'] → Measurements. */
export const surveyType = plugin('test.survey', {
  outputs: [{ name: 'measurements', contract: 'Measurements@1.0.0', def: { dependsOn: { parts: ['readings'] }, compute: (_c, parts) => ({ readings: parts.readings }) } }],
});

/** Model: rooms from parts['rooms'] = [{ id, w: readingKey, d: readingKey }] sized by the connected Measurements. */
export const modelType = plugin('test.model', {
  inputs: [{ name: 'measurements', contract: 'Measurements@^1', cardinality: '1', required: true, defaultPolicy: 'review' }],
  outputs: [
    {
      name: 'rooms', contract: 'RoomSet@1.0.0', def: {
        dependsOn: { parts: ['rooms'], inputs: ['measurements'] },
        compute: (_c, parts, inputs) => {
          const rs = (inputs.measurements?.[0]?.payload as { readings: Reading[] } | undefined)?.readings ?? [];
          const val = (k: string) => rs.find(r => r.key === k)?.value_mm ?? 1000;
          return {
            rooms: (parts.rooms as { id: string; w: string; d: string }[]).map((r, i) => {
              const poly: [number, number][] = [[0, 0], [val(r.w), 0], [val(r.w), val(r.d)], [0, val(r.d)]];
              return { urn: `${WS}/model#${r.id}`, number: i + 1, name: r.id, level: 'L0', polygon: poly, area_m2: polygonAreaMm2(poly) / 1e6,
                perimeter_mm: polygonPerimeterMm(poly), openings: [], status: 'measured' };
            }),
          };
        },
      },
    },
    // cheap port that does not depend on any input
    { name: 'levels', contract: 'LevelDefs@1.0.0', def: { dependsOn: { parts: [], inputs: [], settings: false }, compute: () => ({ levels: [{ id: 'L0', name: 'Ground', elevation_mm: 0, ceiling_mm: 2600, slab_mm: 200 }] }) } },
  ],
});

/** Schedule: RoomSet (element-filterable) → Table of areas. */
export const scheduleType = plugin('test.schedule', {
  inputs: [{ name: 'rooms', contract: 'RoomSet@^1', cardinality: '1', required: true, filter: 'elements', defaultPolicy: 'live' }],
  outputs: [{
    name: 'table', contract: 'Table@1.0.0', def: {
      dependsOn: { inputs: ['rooms'] },
      compute: (_c, _p, inputs) => {
        const rooms = (inputs.rooms?.[0]?.payload as { rooms: { urn: string; area_m2: number }[] }).rooms;
        return { columns: [{ id: 'area', label: 'Area', type: 'number' }], rows: rooms.map(r => ({ id: r.urn, cells: { area: Math.round(r.area_m2 * 100) / 100 } })) };
      },
    },
  }],
});

/** Pass-through Table → Table (for chains / cycles). Second output 'meta' does not depend on the input. */
export const passType = plugin('test.pass', {
  inputs: [{ name: 'in', contract: 'Table@^1', cardinality: '0..1', required: false }],
  outputs: [
    { name: 'out', def: { dependsOn: { inputs: ['in'] }, compute: (_c, _p, inputs) => (inputs.in?.[0]?.payload ?? { columns: [{ id: 'x', label: 'x', type: 'number' }], rows: [] }) } },
    { name: 'meta', def: { dependsOn: { inputs: [] }, compute: () => ({ columns: [{ id: 'x', label: 'x', type: 'number' }], rows: [] }) } },
  ],
});

/** Produces a payload that violates its declared RoomSet contract. */
export const badType = plugin('test.bad', {
  outputs: [{ name: 'rooms', contract: 'RoomSet@1.0.0', def: { dependsOn: {}, compute: () => ({ rooms: [{ urn: 'x', area_m2: 'big' }] }) } }],
});

/** Non-deterministic compute (counter) – the purity guard must flag it. */
let counter = 0;
export const impureType = plugin('test.impure', {
  outputs: [{ name: 'out', def: { dependsOn: {}, compute: () => ({ columns: [{ id: 'n', label: 'n', type: 'number' }], rows: [{ id: 'r', cells: { n: ++counter } }] }) } }],
});

export const throwType = plugin('test.throw', {
  outputs: [{ name: 'out', def: { dependsOn: {}, compute: () => { throw new Error('boom'); } } }],
});

export const allTypes = () => registryOf(surveyType, modelType, scheduleType, passType, badType, impureType, throwType);

// ---------- builders ----------

const stamp = { at: '2026-01-01T00:00:00Z', by: 'owner' };

export function comp(id: string, type: string, opts: { parts?: Parts; connectors?: Connector[]; planned?: boolean; deleted?: boolean; settings?: Record<string, Json> } = {}): LoadedComponent {
  const parts = opts.parts ?? {};
  const component: Component = {
    schema: 'myhouse.component/1', id, workspace: WS, type: { id: type, version: '1.0.0' }, name: id,
    parts: Object.keys(parts).map(p => ({ path: p, schema: `${p}/1` })), settings: opts.settings ?? {}, connectors: opts.connectors ?? [],
    lifecycle: { created: stamp, modified: stamp, ...(opts.planned ? { planned: true } : {}), ...(opts.deleted ? { deleted: stamp } : {}) },
  };
  return { component, parts };
}

export function conn(id: string, port: string, source: string, sourcePort: string, policy: Connector['policy'] = 'live', extra: Partial<Connector> = {}): Connector {
  return { id, target: { port }, source: { component: source, port: sourcePort }, policy, ...extra };
}

export function project(...components: LoadedComponent[]): ProjectState {
  return {
    workspace: { schema: 'myhouse.workspace/1', id: WS, name: 'Demo house', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] },
    components: Object.fromEntries(components.map(c => [c.component.id, c])),
  };
}

export const readings = (w1 = 2650, d1 = 2400, w2 = 4000, d2 = 3000, status = 'measured'): Json => [
  { key: 'w1', label: 'R1 width', value_mm: w1, status, expression: '75+100+90cm' },
  { key: 'd1', label: 'R1 depth', value_mm: d1, status: 'measured' },
  { key: 'w2', label: 'R2 width', value_mm: w2, status: 'measured' },
  { key: 'd2', label: 'R2 depth', value_mm: d2, status: 'measured' },
];
export const roomsDef: Json = [{ id: 'R1', w: 'w1', d: 'd1' }, { id: 'R2', w: 'w2', d: 'd2' }];

/** Immutable update of one component. */
export function edit(state: ProjectState, id: string, f: (c: LoadedComponent) => LoadedComponent): ProjectState {
  return { ...state, components: { ...state.components, [id]: f(state.components[id]) } };
}
export const setParts = (state: ProjectState, id: string, parts: Parts) => edit(state, id, c => ({ ...c, parts: { ...c.parts, ...parts } }));
export const setConnector = (state: ProjectState, id: string, connId: string, patch: Partial<Connector>) =>
  edit(state, id, c => ({ ...c, component: { ...c.component, connectors: c.component.connectors.map(k => (k.id === connId ? { ...k, ...patch } : k)) } }));
