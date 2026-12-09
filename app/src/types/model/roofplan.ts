// Roof plan (rebuild bug 3): every roof seen from above, for a sheet – the roof edge, hips, ridges and valleys, the
// outer wall face under an overhang (dashed), a flat roof's parapet (its inner face) and build-up, the pitch and fall
// of each slope. Plan coordinates (mm, y down), like the floor plan; 1:100 by default.
import type { Drawing, P } from '../../sdk/drawing';
import { DrawingBuilder } from '../../sdk/drawing';
import type { SolvedRoofEx } from '../../kernel/building/roof';
import type { Assembly } from './compute';
import type { ModelPart, P2, RoofEdgeS } from './model';
import { edgeRoof } from './roofedges';
import { placeRoofWindows, roofPlanesOf } from './roofwindows';

const r1 = (v: number) => Math.round(v * 10) / 10;
const centre = (pts: P[]): P => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];
const same = (a: P[], b: P[]) => a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1 && Math.abs(p[1] - b[i][1]) < 1);

export function roofPlanDrawing(a: Assembly, part?: ModelPart, scale = 100): Drawing {
  const edgesOf = new Map<string, RoofEdgeS[]>((part?.roofs ?? []).filter(r => r.edges).map(r => [r.id, r.edges!]));
  const windowsOf = new Map((part?.roofs ?? []).filter(r => r.windows?.length).map(r => [r.id, r.windows!]));
  const b = new DrawingBuilder('rf'), pm = (mm: number) => mm * scale;
  b.layer('roof', 'Roof').layer('walls', 'Walls below').layer('notes', 'Notes');
  for (const L of a.building.levels) for (const r of L.roofs as SolvedRoofEx[]) {
    const pick = a.urn(L.level.id, r.id), plate = r.wallPlate as P[];
    // per-side roofs: the exact planes the 3D and the sections show (the kernel keeps only the closest single kind)
    const edges = edgesOf.get(r.id), exact = edges && plate.length >= 3 && !(r.kind === 'flat' && r.buildup !== undefined) ? edgeRoof(plate as P2[], r.base, edges) : null;
    const planes = exact?.planes ?? r.planes;
    const all = planes.flatMap(pl => pl.plan as P[]), xs = all.map(q => q[0]), ys = all.map(q => q[1]);
    const edge: P[] = exact && all.length ? [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]] : r.outline as P[];
    if (edge.length < 3) continue;
    b.polygon('roof', edge, { pen: 'outline', pick, cat: 'structure' });
    // the walls under an overhang; a parapet's inner face
    if (plate.length >= 3 && !same(plate, edge)) b.polygon('walls', plate, { pen: 'hidden', pick, cat: 'structure' });
    // a flat roof behind a parapet (or outer walls carried up): its edge at their inner face
    if (r.kind === 'flat' && !exact) for (const pl of planes) if (!same(pl.plan as P[], edge)) b.polygon('roof', pl.plan as P[], { pen: 'outline', pick, cat: 'structure' });
    for (const pl of planes) {
      const plan = pl.plan as P[];
      if (r.kind !== 'flat' || exact) b.polygon('roof', plan, { pen: 'thin', pick, cat: 'structure' });
      const [ea, eb] = pl.eq, slope = Math.hypot(ea, eb), c = centre(plan);
      if (slope < 1e-6) continue;
      // fall arrow: downhill, with the pitch
      const d: P = [-ea / slope, -eb / slope], tail: P = [c[0] - d[0] * pm(6), c[1] - d[1] * pm(6)], head: P = [c[0] + d[0] * pm(6), c[1] + d[1] * pm(6)];
      const side: P = [-d[1], d[0]];
      b.line('notes', tail, head, 'thin', { pick });
      b.polygon('notes', [head, [head[0] - d[0] * pm(2) + side[0] * pm(0.8), head[1] - d[1] * pm(2) + side[1] * pm(0.8)], [head[0] - d[0] * pm(2) - side[0] * pm(0.8), head[1] - d[1] * pm(2) - side[1] * pm(0.8)]].map(p => [r1(p[0]), r1(p[1])] as P), { pen: 'thin', fill: '#000', cat: 'annotation' });
      b.text('notes', [r1(c[0] + side[0] * pm(2.5)), r1(c[1] + side[1] * pm(2.5))], `${Math.round((Math.atan(slope) * 180) / Math.PI)}°`, { size: 2.2, pick });
    }
    // roof windows: the frame outline with a diagonal cross, and the mark
    if (windowsOf.has(r.id)) for (const w of placeRoofWindows(r.id, roofPlanesOf(r, edges), windowsOf.get(r.id)!).placed) {
      const wp = a.urn(L.level.id, w.id), q = w.plan as P[];
      b.polygon('roof', q, { pen: 'outline', pick: wp, cat: 'openings' });
      b.line('roof', q[0], q[2], 'thin', { pick: wp }); b.line('roof', q[1], q[3], 'thin', { pick: wp });
      b.text('notes', [r1(w.centre[0]), r1(w.centre[1] - pm(1) - (w.height_mm / 2))], `${w.id} ${w.width_mm / 10}×${w.height_mm / 10}`, { size: 2, pick: wp });
    }
    if (r.kind === 'flat') {
      const c = centre((r.parapet?.inner ?? edge) as P[]);
      b.text('notes', [c[0], c[1] - pm(2)], `Flat roof${r.buildup !== undefined ? `, build-up ${Math.round(r.buildup / 10)} cm` : ''}`, { size: 2.5, pick });
      b.text('notes', [c[0], c[1] + pm(2)], 'Waterproofing laid to falls towards the outlets', { size: 2, pick });
      if (r.parapet) b.text('notes', [c[0], c[1] + pm(5.5)], `Parapet, top +${(r.parapet.top / 1000).toFixed(2)}`, { size: 2, pick });
    }
  }
  return b.drawing({ title: 'Roof plan', scale });
}
