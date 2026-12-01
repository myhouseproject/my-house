// Parity check (E11-F05-S04) – LOCAL ONLY, never in public CI: solves the floor plan(s) of a project bundle
// with the kernel and compares against the legacy derivation (src/doc/derive.ts, the document/2 reference)
// and, when a legacy checkout is given, the legacy Python pipeline output (build/current/lista_elementow.json):
//   room areas ± 0.01 m², wall and opening positions ± 0.1 mm.
// Usage: cd app && npx vite-node scripts/parity.ts -- <bundle.myhouse.json> [<legacy-checkout>] [--verbose]
// Prints numbers only; writes nothing. House data stays outside the repository.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import floorplan from '../src/types/floorplan';
import { buildModel, solveParts } from '../src/types/floorplan/plan-model';
import { solvePlan } from '../src/kernel';
import { loadParts, type Json, type LoadedComponent, type Parts } from '../src/sdk';
import { derive } from '../src/doc/derive';
import type { Doc } from '../src/doc/schema';

const args = process.argv.slice(2).filter(a => a !== '--');
const verbose = args.includes('--verbose');
const [bundlePath, legacyRoot] = args.filter(a => !a.startsWith('--'));
if (!bundlePath) { console.error('usage: parity.ts <bundle.myhouse.json> [<legacy-checkout>] [--verbose]'); process.exit(2); }

const AREA_TOL = 0.01, POS_TOL = 0.1;
const bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as { files: Record<string, string> };
const files = bundle.files;
const plans = Object.keys(files).filter(p => p.endsWith('/component.yaml')).map(p => ({ dir: p.slice(0, -'component.yaml'.length), comp: yaml.load(files[p]) as LoadedComponent['component'] }))
  .filter(x => x.comp?.type?.id === 'myhouse.floorplan');

// legacy Python: floor areas per room (category 'podlogi', '<room>_…_posadzka')
const python = new Map<string, number>();
if (legacyRoot) {
  const p = join(legacyRoot, 'build', 'current', 'lista_elementow.json');
  if (existsSync(p)) {
    const d = JSON.parse(readFileSync(p, 'utf8')) as { scenes: Record<string, { category: string; name: string; source_id: string; plan_area_m2: number }[]> };
    for (const list of Object.values(d.scenes)) for (const x of list) if (x.category === 'podlogi' && /_posadzka$/.test(x.name) && /^R\d+$/.test(x.source_id)) python.set(x.source_id, x.plan_area_m2);
  } else console.log(`(no legacy Python output at ${p})`);
}

const rectOf = (pts: readonly (readonly number[])[]) => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const maxDiff = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
let failures = 0;

for (const { dir, comp } of plans) {
  const parts: Parts = {};
  for (const ref of comp.parts) if (files[dir + ref.path] !== undefined) parts[ref.path] = yaml.load(files[dir + ref.path]) as Json;
  for (const path of Object.keys(floorplan.definition.parts)) if (!(path in parts)) parts[path] = floorplan.definition.create({ workspace: comp.workspace, id: comp.id, at: '2026-01-01T00:00:00Z', author: 'owner' }, {})[path];
  const loaded = loadParts(floorplan, { component: comp, parts });
  if (loaded.errors.length) { console.log(`${comp.id}: load errors: ${loaded.errors.join('; ')}`); failures++; continue; }
  const t0 = performance.now();
  const { solution: s } = solveParts(loaded.parts, comp.settings);
  const cold = performance.now() - t0;
  const model = buildModel(loaded.parts, comp.settings).model, times: number[] = [];
  for (let i = 0; i < 15; i++) { const t = performance.now(); solvePlan(model, { preview: i % 2 === 1 }); times.push(performance.now() - t); }
  const full = times.filter((_, i) => i % 2 === 0).sort((a, b) => a - b), prev = times.filter((_, i) => i % 2 === 1).sort((a, b) => a - b);
  const ms = full[full.length >> 1];
  const v1 = parts as Record<string, { walls?: Doc['walls']; frozen_walls?: Doc['frozen_walls']; openings?: Doc['openings']; rooms?: Doc['rooms'] }>;
  const doc = { walls: v1['walls.yaml']?.walls ?? [], frozen_walls: v1['walls.yaml']?.frozen_walls ?? [], openings: v1['openings.yaml']?.openings ?? [], rooms: v1['rooms.yaml']?.rooms ?? [] } as unknown as Doc;
  const legacyOk = doc.walls.every(w => 'thickness' in (w as object));
  console.log(`\n== ${comp.id}: ${s.walls.length} walls, ${s.openings.length} openings, ${s.rooms.length} rooms – full solve ${ms.toFixed(1)} ms warm (${cold.toFixed(0)} ms cold), preview ${prev[prev.length >> 1].toFixed(1)} ms`);
  const errs = s.problems.filter(p => p.severity === 'error');
  console.log(`kernel problems: ${errs.length} errors, ${s.problems.filter(p => p.severity === 'warning').length} warnings, ${s.problems.filter(p => p.severity === 'info').length} info`);
  if (verbose) for (const p of s.problems.filter(p => p.severity !== 'info')) console.log(`  [${p.severity}] ${p.code} ${p.elements.join(',')}: ${p.message.en}`);
  if (!legacyOk) { console.log('parts are not document/2 (v1) – no legacy reference'); continue; }
  const d = derive(doc);
  // rooms
  let rOk = 0, rBad = 0, worst = 0;
  for (const r of doc.rooms) {
    const k = s.rooms.find(x => x.id === r.id), l = d.rooms.get(r.id)!.area_m2;
    const diff = k ? k.area_m2.v - l : NaN;
    worst = Math.max(worst, Math.abs(diff) || 0);
    if (k && Math.abs(diff) <= AREA_TOL) rOk++; else { rBad++; console.log(`  room ${r.id}: kernel ${k?.area_m2.v ?? '—'} m² vs derive.ts ${l.toFixed(4)} m² (Δ ${diff.toFixed(4)})`); }
  }
  console.log(`rooms vs derive.ts: ${rOk}/${doc.rooms.length} within ±${AREA_TOL} m² (max |Δ| ${worst.toFixed(4)} m²)`);
  failures += rBad;
  if (python.size) {
    let pOk = 0, pN = 0, pw = 0;
    for (const r of doc.rooms) {
      const py = python.get(r.id); if (py === undefined) continue; pN++;
      const k = s.rooms.find(x => x.id === r.id)?.area_m2.v ?? NaN, diff = k - py;
      pw = Math.max(pw, Math.abs(diff) || 0);
      if (Math.abs(diff) <= AREA_TOL) pOk++; else console.log(`  room ${r.id}: kernel ${k} m² vs Python ${py} m² (Δ ${diff.toFixed(4)})`);
    }
    console.log(`rooms vs legacy Python: ${pOk}/${pN} within ±${AREA_TOL} m² (max |Δ| ${pw.toFixed(4)} m²)`);
  }
  // walls
  let wOk = 0, wBad = 0, ww = 0;
  for (const w of doc.walls) {
    const k = s.walls.find(x => x.id === w.id), l = d.walls.get(w.id)!;
    const diff = k && k.outline.length ? maxDiff(rectOf(k.outline), l) : NaN;
    ww = Math.max(ww, Number.isFinite(diff) ? diff : 0);
    if (diff <= POS_TOL) wOk++; else { wBad++; if (verbose || wBad <= 15) console.log(`  wall ${w.id}: kernel ${k ? JSON.stringify(rectOf(k.outline)) : '—'} vs derive.ts ${JSON.stringify(l)}`); }
  }
  console.log(`walls vs derive.ts: ${wOk}/${doc.walls.length} within ±${POS_TOL} mm (max |Δ| ${ww.toFixed(1)} mm)`);
  failures += wBad;
  // openings
  let oOk = 0, oBad = 0, ow = 0, cross = 0;
  for (const o of doc.openings) {
    if (o.cross_mm) { cross++; continue; }
    const k = s.openings.find(x => x.id === o.id), l = d.openings.get(o.id)!;
    const diff = k && k.gap.length ? maxDiff(rectOf(k.gap), l) : NaN;
    ow = Math.max(ow, Number.isFinite(diff) ? diff : 0);
    if (diff <= POS_TOL) oOk++; else { oBad++; console.log(`  opening ${o.id}: kernel ${k ? JSON.stringify(rectOf(k.gap)) : '—'} vs derive.ts ${JSON.stringify(l)}`); }
  }
  console.log(`openings vs derive.ts: ${oOk}/${doc.openings.length - cross} within ±${POS_TOL} mm (max |Δ| ${ow.toFixed(1)} mm)${cross ? `; ${cross} with a legacy cross-section override not compared` : ''}`);
  failures += oBad;
}
console.log(failures ? `\nPARITY: ${failures} difference(s)` : '\nPARITY: OK');
process.exit(failures ? 1 : 0);
