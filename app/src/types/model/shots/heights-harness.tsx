// Dev harness (never bundled): the real ModelEditor on the synthetic two-storey fixture with SIMULATED owner plans –
// `dispatchTo` applies floorplan.setRoom { clearHeight } / floorplan.setLevel { ceiling } to the level payloads, so
// height edits made in 3D round-trip – plus synthetic site inputs (terrain grid, parcels, neighbour volumes).
// All data is made up (no house data).
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { EditorProps, Json, LoadedComponent } from '../../../sdk';
import { applyCommand, computeOutput } from '../../../sdk';
import model from '../index';
import ModelEditor from '../editor/ModelEditor';
import { syntheticTexture } from './textures';

type Lvl = { level: { id: string; ceiling_mm: number }; rooms: { id: string; clearHeight_mm: number }[] };
const c = (await model.fixtures!()).cases[1];
const withSite = new URLSearchParams(location.search).has('site');
const dense = new URLSearchParams(location.search).has('dense');
// dense synthetic storey (?dense): 15 rooms on a 5 × 3 grid of uneven cells, 300 mm outer / 120 mm inner walls
function denseLevel() {
  const xs = [0, 2200, 5800, 7400, 11000, 13000], ys = [0, 3000, 4600, 8000];
  const T = 300, t = 120, W = xs[xs.length - 1], H = ys[ys.length - 1];
  const walls: Record<string, unknown>[] = [];
  const wall = (id: string, axis: 'x' | 'y', rect: number[], th: number) => walls.push({ urn: `demo/plan-l0#${id}`, id, group: id, kind: th > 200 ? 'wall_core' : 'partition', axis, rect,
    footprint: [[rect[2], rect[1]], [rect[2], rect[3]], [rect[0], rect[3]], [rect[0], rect[1]]], thickness_mm: th, length_mm: Math.max(rect[2] - rect[0], rect[3] - rect[1]), z_bottom_mm: 0, z_top_mm: 2700, status: 'project' });
  ys.forEach((y, j) => { const th = j === 0 || j === ys.length - 1 ? T : t; wall(`H${j}`, 'x', [-T / 2, y - th / 2, W + T / 2, y + th / 2], th); });
  xs.forEach((x, i) => { const th = i === 0 || i === xs.length - 1 ? T : t; wall(`V${i}`, 'y', [x - th / 2, T / 2, x + th / 2, H - T / 2], th); });
  const rooms: Record<string, unknown>[] = [];
  let n = 0;
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    n++; const id = `R${String(n).padStart(2, '0')}`;
    const x0 = xs[i] + (i === 0 ? T : t) / 2, x1 = xs[i + 1] - (i + 1 === xs.length - 1 ? T : t) / 2, y0 = ys[j] + (j === 0 ? T : t) / 2, y1 = ys[j + 1] - (j + 1 === ys.length - 1 ? T : t) / 2;
    rooms.push({ urn: `demo/plan-l0#${id}`, id, number: n, name: `Pomieszczenie ${n}`, polygon: [[x0, y1], [x0, y0], [x1, y0], [x1, y1]], area_m2: ((x1 - x0) * (y1 - y0)) / 1e6, perimeter_mm: 2 * (x1 - x0 + y1 - y0), clearHeight_mm: 2600, status: 'project' });
  }
  return { level: { id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_mm: 250 }, walls, frozen: [], openings: [], rooms, slabs: [], status: 'project' };
}
const c0 = c;
const cDense = dense ? { ...(await model.fixtures!()).cases[0] } : null;
if (cDense) cDense.inputs = { levels: [{ connectorId: 'c-l0', payload: denseLevel() as never }] };
const base = cDense ?? c0;

// synthetic site: 61×61 grid, 2 m step, gentle slope + a mound; parcels; three neighbour volumes and a tree row
const N = 61, step = 2000, o = -60000;
const z_mm = Array.from({ length: N * N }, (_, k) => { const x = o + (k % N) * step, y = o + Math.floor(k / N) * step; return Math.round(-300 + x * 0.012 + 900 * Math.exp(-((x - 30000) ** 2 + (y + 25000) ** 2) / 3e8)); });
const terrain = { origin: [o, o], colDir: [1, 0], rowDir: [0, 1], step_mm: step, cols: N, rows: N, z_mm, min_mm: Math.min(...z_mm), max_mm: Math.max(...z_mm), datum: 'PL-EVRF2007-NH', kind: 'dtm', status: 'assumed', source: { connector: 'file.asc', source: 'teren-syntetyczny.asc', at: '2026-01-01T00:00:00Z', policy: 'file', attribution: 'Dane syntetyczne' } };
const geo = { crs: 'EPSG:2180', heightDatum: 'PL-EVRF2007-NH', origin: { e: 500000, n: 500000, h: 100 }, rotationDeg: 0, lonLat: [19, 52], convergenceDeg: 0, trueNorthDeg: 8 };
const parcel = (id: string, outline: number[][], role: string) => ({ id, urn: `demo/site#parcel-${id}`, outline, area_m2: 0, role });
const site = { geo, parcels: [parcel('1', [[-6000, -8000], [16000, -8000], [16000, 16000], [-6000, 16000]], 'own'), parcel('2', [[16000, -8000], [36000, -8000], [36000, 16000], [16000, 16000]], 'neighbour')], setbacks: [], zoning: [], status: 'assumed' };
const box = (id: string, x0: number, y0: number, x1: number, y1: number, h: number) => ({ id, parent: 'site', layer: 'site', kind: 'other', material: 'site-building', pick: `demo/site#${id}`, geometry: { kind: 'extrusion', outline: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0: 0, z1: h } });
const tree = (id: string, x: number, y: number) => ({ id, parent: 'site', layer: 'site', kind: 'other', material: 'site-tree', pick: `demo/site#${id}`, geometry: { kind: 'extrusion', outline: Array.from({ length: 8 }, (_, i) => [x + 2 * Math.cos(i * Math.PI / 4), y + 2 * Math.sin(i * Math.PI / 4)]), z0: 2.5, z1: 8 } });
const context = { units: 'm', status: 'assumed', nodes: [{ id: 'site', name: 'Otoczenie', layer: 'site' }, box('b1', 20, -4, 30, 6, 7.5), box('b2', 20, 9, 27, 15, 5), box('b3', -18, -2, -9, 9, 9), tree('t1', 2, -6), tree('t2', 8, -6), tree('t3', 14, -6)],
  materials: [{ id: 'site-building', color: '#e5e1d8', roughness: 0.9 }, { id: 'site-tree', color: '#4d7c3a', roughness: 1 }] };
const background = { layers: [{ id: 'g3d', title: 'Google 3D', kind: 'tiles3d', sourceId: 'google-test', connector: 'google.tiles3d', policy: 'live', visible: true, opacity: 1, attribution: 'Google' }], geo, status: 'assumed' };

function App() {
  const [comp, setComp] = useState<LoadedComponent>(base.component);
  const [levels, setLevels] = useState(base.inputs.levels as { connectorId: string; payload: Lvl }[]);
  const [selection, select] = useState<string[]>([]);
  const routed = ((window as unknown as { __routed: unknown[] }).__routed ??= []);
  const inputs = useMemo(() => ({ ...base.inputs, levels, ...(withSite ? { site: [{ connectorId: 'c-site', payload: site }], terrain: [{ connectorId: 'c-ter', payload: terrain }], context: [{ connectorId: 'c-ctx', payload: context }], background: [{ connectorId: 'c-bg', payload: background }] } : {}) }) as typeof base.inputs, [levels]);
  const outputs = useMemo(() => Object.fromEntries(model.manifest.ports.outputs.map(p => [p.name, computeOutput(model, comp, p.name, inputs)])), [comp, inputs]);
  // owner plan parts as the 3D editor reads them: R02 has a MEASURED override (decision bar before a change)
  const project = { components: { 'plan-l0': { parts: { 'levels.yaml': { levels: [{ id: 'L0', ceiling_mm: levels.find(l => l.payload.level.id === 'L0')!.payload.level.ceiling_mm }] }, 'rooms.yaml': { rooms: [{ id: 'R01' }, { id: 'R02', clear_height: { value: 2550, status: 'measured' } }] } } } } } as unknown as EditorProps['project'];
  const dispatchTo: EditorProps['dispatchTo'] = (target, type, payload) => {
    routed.push({ target, type, payload });
    const p = payload as { room?: string; clearHeight?: number; ceiling?: number }, lid = target === 'plan-l1' ? 'L1' : 'L0';
    setLevels(ls => ls.map(l => {
      if (l.payload.level.id !== lid) return l;
      const pl = JSON.parse(JSON.stringify(l.payload)) as Lvl;
      if (type === 'floorplan.setRoom' && p.clearHeight) pl.rooms = pl.rooms.map(r => (r.id === p.room ? { ...r, clearHeight_mm: p.clearHeight! } : r));
      if (type === 'floorplan.setLevel' && p.ceiling) { const old = pl.level.ceiling_mm; pl.level.ceiling_mm = p.ceiling; pl.rooms = pl.rooms.map(r => (r.clearHeight_mm === old ? { ...r, clearHeight_mm: p.ceiling! } : r)); }
      return { ...l, payload: pl };
    }));
  };
  const props: EditorProps = {
    component: comp, status: undefined, inputs, outputs, locale: 'pl', selection, select, dispatchTo, project,
    dispatch: (type: string, payload: Json) => setComp(x => ({ ...x, parts: applyCommand(model, x, type, payload) })),
    blobUrl: p => syntheticTexture(p) ?? '',
  };
  (window as unknown as { __select: typeof select }).__select = select;
  (window as unknown as { __levels: () => unknown }).__levels = () => levels.map(l => ({ level: l.payload.level, rooms: l.payload.rooms.map(r => [r.id, r.clearHeight_mm]) }));
  return <ModelEditor {...props} />;
}
createRoot(document.getElementById('root')!).render(<App />);
(window as unknown as { __ready: boolean }).__ready = true;
