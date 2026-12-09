// Sections and façade elevations from Geometry.Building (E17-F01-S01/S02) with view templates (S03).
//   section:   vertical cut along a→b; cut walls/slabs/roof hatched (poché), elements beyond in thin lines,
//              FFL level marks, height dimension chains, ground line.
//   elevation: orthographic view from N/E/S/W (painter's algorithm: far → near with white fills), openings and
//              roof edges dimensioned, level marks.
// Model space of the output: x = distance along the view (mm), y = absolute height (mm, yUp).
import type { OutputDef, Parts, ResolvedInputs } from '../../sdk';
import { inputPayloads, readPart, weakest } from '../../sdk';
import { DrawingBuilder, bbox, declutterTexts, drawingExtents, fmtLevel, placeItems, templateOf, type DItem, type Drawing, type P } from '../../sdk/drawing';
import { SECTION, SectionPart, type BuildingIn } from './model';
import { englishLibraryName } from '../../kernel';
import { displayOpeningName } from '../../kernel/doors';
import { dt } from './strings';
import { defaultCut as defaultCutOf, planes3d, planesBeyond, profileBreaks, ridgeEave, roofPlanes, roofZ } from './roof';

export { defaultCut, roofPlanes } from './roof';

type Level = BuildingIn['levels'][number];
const frag = (u: string) => u.split('#').pop() ?? u;
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];

/** Parameter intervals [t0, t1] (0..1 along a→b) where the segment is inside the polygon (even-odd). */
export function lineIntervals(poly: P[], a: P, b: P): [number, number][] {
  const d: P = [b[0] - a[0], b[1] - a[1]];
  const ts: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], e: P = [q[0] - p[0], q[1] - p[1]];
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-9) continue;
    const w: P = [p[0] - a[0], p[1] - a[1]];
    const t = (w[0] * e[1] - w[1] * e[0]) / den, u = (w[0] * d[1] - w[1] * d[0]) / den;
    if (u >= -1e-9 && u < 1 - 1e-9) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) {
    const t0 = Math.max(0, ts[i]), t1 = Math.min(1, ts[i + 1]);
    if (t1 - t0 > 1e-9) out.push([t0, t1]);
  }
  return out;
}

const hatchFor = (kind: string) => (kind === 'partition' ? 'partition' as const : kind === 'column' ? 'rc' as const : 'masonry' as const);
function applyTemplate(d: Drawing, tplId: string): Drawing {
  const tpl = templateOf(tplId);
  const hidden = new Set<string>(tpl.hidden);
  const items = d.items.filter(i => !(i.cat && hidden.has(i.cat))).map(i => (tpl.weight !== 1 && i.pen ? { ...i, style: { ...(i.style ?? {}), width_mm: Math.round(((i.style?.width_mm ?? PEN_W[i.pen] ?? 0.25) * tpl.weight) * 1000) / 1000 } } : i))
    .map(i => (!tpl.hatches && i.hatch && i.hatch !== 'solid' ? (() => { const { hatch: _h, ...rest } = i; return rest as DItem; })() : i));
  return { ...d, items, scale: tpl.scale };
}
const PEN_W: Record<string, number> = { frame: 0.7, cut: 0.5, outline: 0.35, tile: 0.18, beyond: 0.18, dim: 0.18, thin: 0.13, hidden: 0.18, axis: 0.13, highlight: 0.5, cloud: 0.35 };

/** Storey FFL lines across the view (their labels are placed with the other marks by `sideMarks`). */
function levelMarks(b: DrawingBuilder, levels: Level[], s0: number, s1: number) {
  for (const L of levels) {
    const e = L.level.elevation_mm;
    b.line('levels', [s0 - 1200, e], [s1 + 1200, e], 'axis', { cat: 'annotation' });
  }
}
/** Height mark text: relative to ±0,00, with the absolute height (m n.p.m.) in brackets when ±0,00 is known. */
export function markText(z: number, part?: Pick<SectionPart, 'absolute_m'>): string {
  const abs = part?.absolute_m;
  return abs === null || abs === undefined ? fmtLvl(z) : `${fmtLvl(z)} (${(abs + z / 1000).toFixed(2)})`;
}
/** Level in metres, English notation (±0.00, +2.95, −0.30). */
export const fmtLvl = (mm: number) => fmtLevel(mm).replace(',', '.');
export interface Mark { z: number; label: string }
/** Paper gap (mm) between two height-mark labels: text 2,5 + air. */
const MARK_GAP = 2.8;
/** Label heights for marks sorted by z: each at its own height, pushed up just enough to keep `gap` from the label
 *  below. */
export function stackMarks(zs: number[], gap: number): number[] {
  const ys = [...zs];
  for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] < gap) ys[i] = ys[i - 1] + gap;
  return ys;
}
/** Height marks on the left: storey FFLs plus terrain, foundation bottom, top of the ceiling slab, top of the walls,
 *  eaves and ridge. Every height keeps its own ▼ at its true level (only exactly equal heights share one); labels too
 *  close to read apart are moved apart along a short leader. */
function sideMarks(b: DrawingBuilder, marks: Mark[], s0: number, levels: Level[], part: SectionPart) {
  const ffl: Mark[] = levels.map(L => ({ z: L.level.elevation_mm, label: L.level.name }));
  const all = [...ffl, ...marks.filter(m => Number.isFinite(m.z))].sort((p, q) => p.z - q.z || (ffl.includes(q) ? 1 : 0) - (ffl.includes(p) ? 1 : 0));
  const merged: Mark[] = [];
  for (const m of all) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(m.z - last.z) < 1) { if (!last.label.split(' / ').includes(m.label)) last.label += ` / ${m.label}`; } else merged.push({ ...m });
  }
  const ys = stackMarks(merged.map(m => m.z), MARK_GAP * templateOf(part.template).scale);
  merged.forEach((m, i) => {
    const isFfl = ffl.some(f => Math.abs(f.z - m.z) < 1);
    if (!isFfl) b.line('levels', [s0 - 1200, m.z], [s0 - 150, m.z], 'axis', { cat: 'annotation' });
    const x = s0 - 900, y = ys[i];
    b.text('levels', [x, m.z], '▼', { size: 2.2, anchor: 'middle', baseline: 'bottom' });
    if (Math.abs(y - m.z) > 1) b.line('levels', [x - 150, m.z], [x - 450, y], 'thin', { cat: 'annotation' });
    b.text('levels', [Math.abs(y - m.z) > 1 ? x - 450 : x, y], `   ${markText(m.z, part)}  ${m.label}   `, { size: 2.5, anchor: 'end', baseline: 'bottom' });
  });
}
/** Paper gap (mm) under which two heights of a dimension chain would overprint their texts (M3: "8 / 15 / 53,1"). */
const CHAIN_GAP = 3;
/** Heights for a chain with no segment shorter than `gap` (model mm): the bottom and the top always stay; a height too
 *  close to the one kept below it is left out (it is still marked on the left or dimensioned by its opening). */
export function thinChain(zs: number[], gap: number): number[] {
  if (zs.length < 3) return zs;
  const top = zs[zs.length - 1], out = [zs[0]];
  for (const z of zs.slice(1, -1)) if (z - out[out.length - 1] >= gap && top - z >= gap) out.push(z);
  out.push(top);
  return out;
}
/** Terrain: ground line + hatch outside [in0, in1] (the building's outer faces); across everything when unknown. */
function ground(b: DrawingBuilder, s0: number, s1: number, z = 0, inside?: [number, number]) {
  const spans: [number, number][] = inside && inside[1] > inside[0] ? [[s0 - 1500, inside[0]], [inside[1], s1 + 1500]] : [[s0 - 1500, s1 + 1500]];
  for (const [p, q] of spans) {
    if (q - p < 1) continue;
    b.line('ground', [p, z], [q, z], 'cut', { cat: 'structure' });
    b.rect('ground', p, z - 250, q, z, { pen: null, hatch: 'ground', cat: 'structure' });
  }
}
/** [a, b] minus the given intervals → the uncovered pieces. */
export function minus(a: number, b: number, cover: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [p, q] of cover) out = out.flatMap(([x, y]) => (q <= x || p >= y ? [[x, y]] : [...(p > x ? [[x, p]] : []), ...(q < y ? [[q, y]] : [])]) as [number, number][]);
  return out.filter(([x, y]) => y - x > 1);
}

// ---------- section ----------
/** The line the section is cut along: the stored one, else the default line through the building (ux-v2 S6d review: a
 *  new section shows a section as soon as a building is connected – Sheets can place it at once). */
export const effectiveCut = (part: SectionPart, B: BuildingIn | undefined) => part.cut ?? defaultCutOf(B);

export function sectionDrawing(partIn: SectionPart, B: BuildingIn | undefined): Drawing {
  const part = { ...partIn, cut: effectiveCut(partIn, B) };
  const b = new DrawingBuilder('sx');
  const title = dt('d.sectionTitle', { name: part.name }).toUpperCase();
  if (!B || !part.cut) {
    b.text('note', [0, 0], part.cut ? dt('d.noBuilding') : dt('d.noCut'), { size: 3.5, anchor: 'start' });
    return { ...b.drawing({ title: dt('d.section', { name: part.name }), yUp: true }), bounds: [0, -500, 8000, 3000] };
  }
  // viewer looks to the left of a→b on the y-down plan. Flip turns the viewer round, so the drawing is also mirrored
  // (rebuild bug 8): looking the other way, the cut line runs b→a from the viewer's left to right.
  const { a, b: bb } = part.flip ? { a: part.cut.b, b: part.cut.a } : part.cut;
  const L = Math.hypot(bb[0] - a[0], bb[1] - a[1]) || 1;
  const u: P = [(bb[0] - a[0]) / L, (bb[1] - a[1]) / L];
  const look: P = [u[1], -u[0]];
  const sOf = (p: P) => dot([p[0] - a[0], p[1] - a[1]], u), depthOf = (p: P) => dot([p[0] - a[0], p[1] - a[1]], look);
  const at = (t: number): P => [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t];
  const maxDepth = part.depth_mm ?? Infinity;
  const levels = [...B.levels].sort((x, y) => x.level.elevation_mm - y.level.elevation_mm);
  let sMin = Infinity, sMax = -Infinity;
  const cutWalls = new Set<string>();
  const vdims: number[] = [];
  const marks: Mark[] = [];
  const assumed: NonNullable<Drawing['assumed']> = [];
  const F = part.foundation, terrain = part.terrain_mm;

  // beyond (thin, drawn first)
  for (const Lv of levels) {
    const e = Lv.level.elevation_mm;
    for (const w of Lv.walls) {
      const iv = lineIntervals(w.footprint, a, bb);
      if (iv.length) { cutWalls.add(w.urn); continue; }
      const ds = w.footprint.map(depthOf);
      if (Math.max(...ds) <= 0 || Math.min(...ds) > maxDepth) continue;
      const ss = w.footprint.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss);
      if (s1 < 0 || s0 > L) continue;
      b.rect('beyond', Math.max(0, s0), e + w.z_bottom_mm, Math.min(L, s1), e + w.z_top_mm, { pen: 'beyond', pick: w.urn, cat: 'structure' });
    }
    for (const o of Lv.openings) {
      const ds = o.footprint.map(depthOf);
      if (Math.max(...ds) <= 0 || Math.min(...ds) > maxDepth) continue;
      const host = Lv.walls.find(w => frag(w.urn) === frag(o.host) || w.id === o.host);
      if (host && cutWalls.has(host.urn)) continue;
      const ss = o.footprint.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss);
      if (s1 - s0 < 50 || s1 < 0 || s0 > L) continue;
      b.rect('beyond', s0, e + o.sill_mm, s1, e + o.head_mm, { pen: 'beyond', pick: o.urn, cat: 'openings' });
    }
  }
  // cut elements
  let outer: [number, number] | undefined;           // outer faces of the lowest storey along the cut (terrain stops there)
  levels.forEach((Lv, li) => {
    const e = Lv.level.elevation_mm;
    const box = bbox(Lv.walls.flatMap(w => w.footprint));
    // slabs: the level's own (floor slab, ceiling slab over the storey); a floor slab across the outer wall bbox when none is published
    const own = Lv.slabs.map(s => ({ poly: s.outline, z1: e + s.top_mm, z0: e + s.top_mm - s.thickness_mm, urn: s.urn, over: !!s.over || s.top_mm > 1 }));
    const slabs = own.some(s => !s.over) || !(Lv.level.slab_mm > 0) || !Lv.walls.length ? own
      : [{ poly: [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] as P[], z1: e, z0: e - Lv.level.slab_mm, urn: `${Lv.level.id}#slab`, over: false }, ...own];
    const cuts = slabs.map(s => ({ ...s, iv: lineIntervals(s.poly, a, bb).map(([t0, t1]) => [t0 * L, t1 * L] as [number, number]) }));
    const floorCover = cuts.filter(s => !s.over).flatMap(s => s.iv);
    for (const w of Lv.walls) {
      for (const [t0, t1] of lineIntervals(w.footprint, a, bb)) {
        const s0 = t0 * L, s1 = t1 * L;
        sMin = Math.min(sMin, s0); sMax = Math.max(sMax, s1);
        if (li === 0 && w.kind !== 'partition') outer = outer ? [Math.min(outer[0], s0), Math.max(outer[1], s1)] : [s0, s1];
        const z0 = e + w.z_bottom_mm, z1 = e + w.z_top_mm;
        const ops = Lv.openings.filter(o => (frag(o.host) === frag(w.urn) || o.host === w.id) && lineIntervals(o.footprint, a, bb).length);
        const spans: [number, number][] = [[z0, z1]];
        for (const o of ops.sort((p, q) => p.sill_mm - q.sill_mm)) {
          const last = spans.pop()!, os = e + o.sill_mm, oh = e + o.head_mm;
          if (os > last[0]) spans.push([last[0], os]);
          if (oh < last[1]) spans.push([oh, last[1]]);
          // opening: glass line (window) or nothing (door) + sill/head dims
          if (o.type === 'window') { b.line('openings', [(s0 + s1) / 2, os], [(s0 + s1) / 2, oh], 'thin', { cat: 'openings', pick: o.urn }); b.line('openings', [s0, os], [s1, os], 'outline', { cat: 'openings' }); }
          b.line('openings', [s0, oh], [s1, oh], 'beyond', { cat: 'openings' });
          vdims.push(os, oh);
        }
        // a slab spanning the whole wall thickness caps it (the slab is drawn, not the wall under it)
        const caps = cuts.filter(c => c.over && c.iv.some(([p2, q2]) => p2 <= s0 + 1 && q2 >= s1 - 1)).map(c => c.z0);
        const cap = caps.length ? Math.min(...caps) : Infinity;
        for (const [p, q0] of spans) { const q = Math.min(q0, cap); if (q - p > 1) b.rect('cut', s0, p, s1, q, { pen: 'cut', hatch: hatchFor(w.kind), pick: w.urn, cat: 'structure' }); }
        // a ceiling slab rising above the wall tops: the façade layers continue around it (insulated rim)
        if (w.kind !== 'partition') for (const s of cuts.filter(c => c.over && c.z1 > z1 + 1 && c.z0 < z1 + 1)) {
          for (const [p, q] of minus(s0, s1, s.iv)) b.rect('cut', p, z1, q, s.z1, { pen: 'cut', hatch: 'insulation', pick: w.urn, cat: 'structure' });
        }
        // foundation under the load-bearing walls of the lowest storey: foundation wall + footing (ława)
        if (li === 0 && w.kind !== 'partition') {
          const zb = terrain - F.depth_mm, zf = zb + F.footing_mm, wd = s1 - s0, fw = Math.max(F.width_mm, wd + 200), c = (s0 + s1) / 2;
          b.rect('foundation', c - fw / 2, zb, c + fw / 2, zf, { pen: 'cut', hatch: 'rc', pick: w.urn, cat: 'structure' });
          const under = floorCover.filter(([p, q]) => q > s0 && p < s1);
          const slabBottom = Math.min(...cuts.filter(x => !x.over).map(x => x.z0), z0);
          for (const [p, q] of minus(s0, s1, under)) if (z0 > zf + 1) b.rect('foundation', p, zf, q, z0, { pen: 'cut', hatch: 'concrete', pick: w.urn, cat: 'structure' });
          for (const [p, q] of under.map(([p, q]) => [Math.max(p, s0), Math.min(q, s1)] as [number, number]).filter(([p, q]) => q - p > 1)) {
            if (slabBottom > zf + 1) b.rect('foundation', p, zf, q, slabBottom, { pen: 'cut', hatch: 'concrete', pick: w.urn, cat: 'structure' });
          }
          vdims.push(zb);
          marks.push({ z: zb, label: dt('d.footing') });
        }
        if (w.kind !== 'partition') marks.push({ z: z1, label: dt('d.topWall') });
        if (w.status === 'assumed' || w.status === 'to_verify') assumed.push({ urn: w.urn, label: dt('d.wall', { id: frag(w.urn) }), status: w.status });
      }
    }
    for (const s of cuts) for (const [p, q] of s.iv) {
      b.rect('cut', p, s.z0, q, s.z1, { pen: 'cut', hatch: 'rc', pick: s.urn, cat: 'structure' });
      sMin = Math.min(sMin, p); sMax = Math.max(sMax, q);
      if (s.over) { vdims.push(s.z0, s.z1); marks.push({ z: s.z1, label: dt('d.topSlab') }); }
    }
    vdims.push(e);
    if (Lv.level.ceiling_mm) vdims.push(e + Lv.level.ceiling_mm);
    // clear height of each room the cut passes through
    for (const r of Lv.rooms) {
      const h = r.clearHeight_mm ?? Lv.level.ceiling_mm;
      if (!(h > 0)) continue;
      for (const [t0, t1] of lineIntervals(r.polygon, a, bb)) {
        if ((t1 - t0) * L < 600) continue;
        const sc = ((t0 + t1) / 2) * L;
        b.dim('rooms', [sc, e], [sc, e + h], 0, part.units, { text: `h=${part.units === 'mm' ? Math.round(h) : (Math.round(h) / 10).toLocaleString('pl-PL')}`, pick: r.urn });
        if (r.name) b.text('rooms', [sc, e + h * 0.78], r.name, { size: 2.2, pick: r.urn, cat: 'annotation' });
      }
    }
  });
  // roof cut: the roof plane (underside of the rafters through the wall plate) sampled along the cut; rafters and
  // covering above it, insulation under it – only inside the heated storey (between the outer walls, above the wall tops)
  const RL = part.roofLayers;
  const structTop = Math.max(-Infinity, ...levels.flatMap(Lv => Lv.walls.filter(w => w.kind !== 'partition' && lineIntervals(w.footprint, a, bb).length).map(w => Lv.level.elevation_mm + w.z_top_mm)),
    ...levels.flatMap(Lv => Lv.slabs.filter(x => lineIntervals(x.outline, a, bb).length).map(x => Lv.level.elevation_mm + x.top_mm)));
  const legendAt: { x: number; z: number; urn: string; lines: string[] }[] = [];
  for (const r of B.roofs) {
    const planes = roofPlanes(r);
    const iv = lineIntervals(r.outline, a, bb);
    if (r.kind === 'flat' && r.buildup_mm !== undefined) {
      // flat roof (rebuild bug 7): the build-up under the finished roof, the parapet over the outer walls – no rafters
      const top = planes[0]?.eq[2] ?? r.ridge_mm, bu = r.buildup_mm, par = r.parapet_mm ?? 0;
      const on: [number, number][] = planes.flatMap(pl => lineIntervals(pl.outline, a, bb));
      for (const [t0, t1] of on) {
        b.rect('cut', t0 * L, top - bu, t1 * L, top, { pen: 'cut', hatch: 'insulation', pick: r.urn, cat: 'structure' });
        sMin = Math.min(sMin, t0 * L); sMax = Math.max(sMax, t1 * L);
      }
      if (on.length) {
        vdims.push(top); marks.push({ z: top, label: dt('d.roofTop') });
        if (par > 0) for (const [t0, t1] of iv) for (const [p, q] of minus(t0 * L, t1 * L, on.map(([u, v]) => [u * L, v * L] as [number, number]))) {
          b.rect('cut', p, top - bu, q, top + par, { pen: 'cut', hatch: 'masonry', pick: r.urn, cat: 'structure' });
        }
        if (par > 0) { vdims.push(top + par); marks.push({ z: top + par, label: dt('d.parapet') }); }
        const k = on[on.length - 1];
        legendAt.push({ x: (k[0] * 0.25 + k[1] * 0.75) * L, z: top, urn: r.urn, lines: [dt('d.flatRoof', { cm: Math.round(bu / 10) }), ...(par > 0 ? [dt('d.parapetH', { cm: Math.round(par / 10) })] : [])] });
      }
      if (r.status === 'assumed' || r.status === 'to_verify') assumed.push({ urn: r.urn, label: dt('d.roof', { id: frag(r.urn) }), status: r.status });
      continue;
    }
    const cos = Math.cos((r.pitchDeg * Math.PI) / 180) || 1;
    const lift = (RL.rafters_mm + RL.covering_mm) / cos;
    // roof planes beyond the cut (thin): eaves, ridge and hips seen behind the cut plane
    for (const pl of planesBeyond(planes, a, look, maxDepth)) {
      const pts = pl.outline.map(p => [sOf(p), pl.eq[0] * p[0] + pl.eq[1] * p[1] + pl.eq[2] + lift] as P);
      if (Math.abs(pts.reduce((acc, p, i) => { const q = pts[(i + 1) % pts.length]; return acc + p[0] * q[1] - q[0] * p[1]; }, 0)) < 1) continue;
      b.polygon('beyond', pts, { pen: 'beyond', pick: r.urn, cat: 'structure' });
    }
    const breaks = profileBreaks(planes, a, bb);
    for (const [t0, t1] of iv) {
      const n = 96, plane: P[] = [];
      const ts = [...new Set([...Array.from({ length: n + 1 }, (_, i) => t0 + ((t1 - t0) * i) / n), ...breaks.filter(t => t > t0 && t < t1)])].sort((x, y) => x - y);
      for (const t of ts) { const z = roofZ(planes, at(t)); if (z !== null) plane.push([t * L, z]); }
      if (plane.length < 2) continue;
      /** band between d0 and d1 measured up from the plane, perpendicular to the slope */
      const band = (d0: number, d1: number, hatch: 'wood' | 'insulation' | undefined, pts = plane) => {
        if (d1 - d0 < 1 || pts.length < 2) return;
        const upper = pts.map(([x, z]) => [x, z + d1 / cos] as P), lower = pts.map(([x, z]) => [x, z + d0 / cos] as P);
        b.polygon('cut', [...upper, ...lower.reverse()], { pen: 'cut', ...(hatch ? { hatch } : {}), pick: r.urn, cat: 'structure' });
      };
      const raf = RL.rafters_mm, cov = RL.covering_mm, ins = RL.insulation_mm;
      band(raf, raf + cov, undefined);
      band(0, raf, 'wood');
      if (raf + cov < 1) b.polyline('cut', plane, 'cut', { pick: r.urn, cat: 'structure' });
      const inner = plane.filter(([x, z]) => (!outer || (x >= outer[0] - 1 && x <= outer[1] + 1)) && z - ins / cos >= structTop - 1);
      // the insulated part is contiguous on each slope: split at gaps so one band never bridges the ridge cut-outs
      const runs: P[][] = [];
      for (const p of inner) { const last = runs[runs.length - 1]; if (last && Math.abs(p[0] - last[last.length - 1][0]) < ((t1 - t0) * L) / n * 1.5) last.push(p); else runs.push([p]); }
      for (const run of runs) band(-ins, 0, 'insulation', run);
      const top = plane.map(([x, z]) => [x, z + (raf + cov) / cos] as P);
      const zr = Math.max(...top.map(q => q[1])), ze = Math.min(top[0][1], top[top.length - 1][1]);
      vdims.push(zr);
      marks.push({ z: zr, label: dt('d.ridge') }, { z: ze, label: dt('d.eaves') });
      sMin = Math.min(sMin, t0 * L); sMax = Math.max(sMax, t1 * L);
      // build-up legend: beside the drawing on the right with a leader to the right slope (never struck by the roof line)
      const k = top.length - 1 - Math.floor((top.length - 1) / 4);
      legendAt.push({ x: top[k][0], z: top[k][1], urn: r.urn, lines: [dt('d.covering', { cm: Math.round(cov / 10) }), dt('d.rafters', { cm: Math.round(raf / 10) }), ...(ins > 0 ? [dt('d.insulation', { cm: Math.round(ins / 10) })] : [])] });
    }
    if (r.status === 'assumed' || r.status === 'to_verify') assumed.push({ urn: r.urn, label: dt('d.roof', { id: frag(r.urn) }), status: r.status });
  }
  if (!Number.isFinite(sMin)) { sMin = 0; sMax = L; }
  // marks and the height chain go outside everything drawn (the ground line excepted) – a cut line longer than the building also shows walls
  // beyond it, and the labels must not print over them (rebuild bug 15)
  let xMin = sMin, xMax = sMax;
  for (const i of b.items) for (const p of i.points) { if (p[0] < xMin) xMin = p[0]; if (p[0] > xMax) xMax = p[0]; }
  ground(b, sMin, sMax, terrain, outer);
  vdims.push(terrain);
  marks.push({ z: terrain, label: dt('d.ground') });
  levelMarks(b, levels, xMin, xMax);
  sideMarks(b, marks, xMin, levels, part);
  // height chain on the right
  const zs = thinChain([...new Set(vdims.map(z => Math.round(z)))].sort((p, q) => p - q), CHAIN_GAP * templateOf(part.template).scale);
  b.chain('dims', zs.map(z => [xMax + 900, z] as P), -6, part.units, -14);
  const sc = templateOf(part.template).scale;
  legendAt.slice(0, 1).forEach(g => {
    const lx = xMax + 900 + 22 * sc, ly = g.z + 4 * sc;
    b.line('roofLayers', [g.x, g.z], [lx - 1 * sc, ly - 1 * sc], 'thin', { cat: 'annotation' });
    g.lines.forEach((tx, i) => b.text('roofLayers', [lx, ly - i * 3.3 * sc], tx, { size: 2, anchor: 'start', baseline: 'middle', cat: 'annotation', pick: g.urn }));
  });
  // notes are stored in the unflipped drawing's coordinates: a flipped (mirrored) section mirrors them too
  for (const nt of part.notes) b.text('notes', part.flip ? [L - nt.at[0], nt.at[1]] : nt.at, nt.text, { size: 2.5, anchor: part.flip ? 'end' : 'start' });
  titleBlock(b, (sMin + sMax) / 2, title, part.template);
  const st = weakest([B.status, ...B.roofs.map(r => r.status)]);
  return declutterOpenings(applyTemplate(b.drawing({ title: dt('d.section', { name: part.name }), yUp: true, datum: datumText(part), ...(st ? { status: st } : {}), ...(assumed.length ? { assumed } : {}) }), part.template), part.template);
}
/** Opening names that would overlap other texts (dimension texts, marks, each other) at the template scale are
 *  lifted one line or dropped – the openings stay dimensioned. */
const declutterOpenings = (d: Drawing, template: string) => declutterTexts(d, templateOf(template).scale, i => i.layer === 'openings');
/** Drawing title in capitals, clear above everything drawn so far (level-mark labels, chains, the roof). No baked scale
 *  caption: the editor and the sheets state the scale the drawing is shown at (architect finding: titles collided
 *  with the caption, which named the template scale, not the real one). */
function titleBlock(b: DrawingBuilder, x: number, title: string, template: string) {
  const sc = templateOf(template).scale;
  const top = Math.max(0, ...b.items.filter(i => i.layer !== 'note').flatMap(i => i.points.map(p => p[1] + (i.kind === 'text' ? (i.size ?? 2.5) * sc : 0))));
  b.text('title', [x, top + 6 * sc], title, { size: 5, bold: true, baseline: 'bottom' });
}
const datumText = (part: SectionPart) => `${dt('d.datum')}${part.absolute_m !== null && part.absolute_m !== undefined ? dt('d.datumAbs', { m: part.absolute_m.toFixed(2) }) : ''}`;

// ---------- elevations ----------
const DIRS = { N: 0, E: 90, S: 180, W: 270 } as const;
export type Dir = keyof typeof DIRS;
export const DIR_NAME: Record<Dir, string> = { N: dt('d.N'), E: dt('d.E'), S: dt('d.S'), W: dt('d.W') };

/** The project north: the floor plan's `northDeg` (Geometry.Level@1.4, passed through Geometry.Building) of the lowest
 *  storey that publishes one; 0 (north = plan up) when no plan publishes it. */
export function projectNorth(B: BuildingIn | undefined): number {
  const lv = [...(B?.levels ?? [])].sort((x, y) => x.level.elevation_mm - y.level.elevation_mm).find(l => typeof l.northDeg === 'number' && Number.isFinite(l.northDeg));
  return lv ? ((lv.northDeg! % 360) + 360) % 360 : 0;
}

/** The building's main axes on the plan: the wall direction (deg clockwise from plan up, in [0, 90)) that most of the
 *  outer wall length runs along. Directions are taken modulo 90° and binned per degree; the heaviest ±1° window wins
 *  and is refined by the length-weighted mean inside it, so a small skewed wing never tilts the main façades.
 *  0 when there are no walls. Elevations are drawn square to these axes, never obliquely. */
export function buildingAxis(B: BuildingIn | undefined): number {
  const edges: { a: number; len: number }[] = [];
  for (const Lv of B?.levels ?? []) for (const w of Lv.walls) {
    if (w.kind === 'partition') continue;
    const f = w.footprint;
    for (let i = 0; i < f.length; i++) {
      const a = f[i], q = f[(i + 1) % f.length], dx = q[0] - a[0], dy = q[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      edges.push({ a: ((deg % 90) + 90) % 90, len });
    }
  }
  if (!edges.length) return 0;
  const bins = new Array<number>(90).fill(0);
  for (const e of edges) bins[Math.round(e.a) % 90] += e.len;
  let best = 0, bw = -1;
  for (let k = 0; k < 90; k++) { const w = bins[(k + 89) % 90] + bins[k] + bins[(k + 1) % 90]; if (w > bw + 1e-6) { bw = w; best = k; } }
  // weighted mean of the offsets from the winning bin, within ±1.5° (wrapping at 0/90)
  let sw = 0, so = 0;
  for (const e of edges) { const d = ((e.a - best + 135) % 90) - 45; if (Math.abs(d) <= 1.5) { sw += e.len; so += e.len * d; } }
  const r = Math.round(((((best + (sw ? so / sw : 0)) % 90) + 90) % 90) * 1000) / 1000;
  return r >= 90 ? 0 : r;
}

/** Plan bearing (deg clockwise from plan up) of the façade normal drawn as the `dir` elevation: the compass direction
 *  turned by the project north, then snapped to the nearest building axis so the façade is seen square-on. With north
 *  79.7° and a building square to the plan, the north elevation shows the façade facing plan right (90°). */
export function elevationBearing(dir: Dir, northDeg = 0, axisDeg = 0): number {
  // one rounding for all four directions, so they always stay four different façades
  const k = Math.round((northDeg - axisDeg) / 90);
  const snapped = axisDeg + DIRS[dir] + k * 90;
  return ((snapped % 360) + 360) % 360;
}

/** The section's deprecated own north is set (not 0) and differs from the project north. */
export const ownNorthIgnored = (own: number, project: number) => { const d = (((own - project) % 360) + 360) % 360; return own !== 0 && Math.min(d, 360 - d) > 0.05; };

/** Viewing direction (plan, y down) for the façade facing `dir`: the viewer stands on that side looking at the house.
 *  `axisDeg` (the building axis) snaps the view square to the walls; omit it for the raw compass direction. */
export function viewDir(dir: Dir, northDeg = 0, axisDeg?: number): P {
  const ang = ((axisDeg === undefined ? DIRS[dir] + northDeg : elevationBearing(dir, northDeg, axisDeg)) * Math.PI) / 180;
  const out: P = [Math.sin(ang), -Math.cos(ang)];   // outward normal of the façade (N = −y for northDeg 0)
  return [-out[0], -out[1]];
}

export const elevTitle = (dir: Dir) => { const t = dt('d.elevation', { dir: DIR_NAME[dir] }); return t[0].toUpperCase() + t.slice(1); };
/** Material legend under an elevation (finding m7): the fills the elevation uses. Façade finishes are not in the building
 *  geometry yet, so the walls say so instead of inventing a material. */
function materialLegend(b: DrawingBuilder, x: number, y: number, sc: number, roof: boolean, plinth: boolean) {
  const rows: { label: string; fill: string; hatch?: 'f-boards' | 'none' }[] = [
    { label: dt('d.lgFacade'), fill: '#FFFFFF' },
    ...(plinth ? [{ label: dt('d.lgPlinth'), fill: '#E6E3DD' }] : []),
    ...(roof ? [{ label: dt('d.lgRoof'), fill: '#F2F0EC', hatch: 'f-boards' as const }] : []),
    { label: dt('d.lgGlazing'), fill: '#EEF4F7' },
  ];
  rows.forEach((r, i) => {
    const yy = y - i * 4.5 * sc;
    b.rect('legend', x, yy - 3 * sc, x + 6 * sc, yy, { pen: 'thin', fill: r.fill, ...(r.hatch ? { hatch: r.hatch } : {}), cat: 'annotation' });
    b.text('legend', [x + 8 * sc, yy - 1.5 * sc], r.label, { size: 2.2, anchor: 'start', baseline: 'middle', cat: 'annotation' });
  });
}

export function elevationDrawing(part: SectionPart, B: BuildingIn | undefined, dir: Dir): Drawing {
  const b = new DrawingBuilder(`el${dir}`);
  if (!B) { b.text('note', [0, 0], 'Connect the building model (building geometry).', { size: 3.5, anchor: 'start' }); return { ...b.drawing({ title: elevTitle(dir), yUp: true }), bounds: [0, -500, 8000, 3000] }; }
  const v = viewDir(dir, projectNorth(B), buildingAxis(B)), right: P = [-v[1], v[0]];
  const sOf = (p: P) => dot(p, right), dOf = (p: P) => dot(p, v);
  const levels = [...B.levels].sort((x, y) => x.level.elevation_mm - y.level.elevation_mm);
  type Face = { depth: number; draw: () => void };
  const faces: Face[] = [];
  const allWalls = levels.flatMap(Lv => Lv.walls.map(w => ({ w, Lv })));
  const vdims: number[] = [];
  const sdims = new Set<number>();
  for (const { w, Lv } of allWalls) {
    const e = Lv.level.elevation_mm, ss = w.footprint.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss);
    const depth = Math.min(...w.footprint.map(dOf));
    faces.push({ depth, draw: () => b.rect('walls', s0, e + w.z_bottom_mm, s1, e + w.z_top_mm, { pen: w.kind === 'partition' ? 'beyond' : 'outline', fill: '#FFFFFF', pick: w.urn, cat: 'structure' }) });
  }
  // openings visible from outside: no other wall between the opening and the viewer
  const blocked = (o: Level['openings'][number], Lv: Level) => {
    const c: P = [o.footprint.reduce((s, p) => s + p[0], 0) / o.footprint.length, o.footprint.reduce((s, p) => s + p[1], 0) / o.footprint.length];
    for (let k = 200; k < 30000; k += 150) {
      const q: P = [c[0] - v[0] * k, c[1] - v[1] * k];
      for (const w of Lv.walls) if (frag(w.urn) !== frag(o.host) && w.id !== o.host && inside(q, w.footprint)) return true;
    }
    return false;
  };
  for (const Lv of levels) for (const o of Lv.openings) {
    const host = Lv.walls.find(w => frag(w.urn) === frag(o.host) || w.id === o.host);
    if (!host || host.kind === 'partition' || blocked(o, Lv)) continue;
    const ss = o.footprint.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss);
    if (s1 - s0 < 50) continue;   // opening seen edge-on
    const e = Lv.level.elevation_mm, z0 = e + o.sill_mm, z1 = e + o.head_mm;
    const depth = Math.min(...host.footprint.map(dOf)) - 1;
    faces.push({ depth, draw: () => {
      b.rect('openings', s0, z0, s1, z1, { pen: 'outline', fill: o.type === 'window' ? '#EEF4F7' : '#FFFFFF', pick: o.urn, cat: 'openings' });
      // frame and divisions (finding m7): a 60 mm frame, one mullion per ~1 m of width, opening marks per sash
      const f = Math.min(60, (s1 - s0) / 6, (z1 - z0) / 6), n = o.type === 'window' ? Math.max(1, Math.round((s1 - s0) / 1000)) : 1, w = (s1 - s0 - 2 * f) / n;
      if (o.type !== 'passage') b.rect('openings', s0 + f, z0 + (o.type === 'window' ? f : 0), s1 - f, z1 - f, { pen: 'thin', cat: 'openings' });
      for (let i = 1; i < n; i++) b.line('openings', [s0 + f + i * w, z0 + f], [s0 + f + i * w, z1 - f], 'thin', { cat: 'openings' });
      if (o.type === 'window') for (let i = 0; i < n; i++) {
        const a0 = s0 + f + i * w, a1 = a0 + w, am = (a0 + a1) / 2;
        b.line('openings', [a0, z1 - f], [am, z0 + f], 'hidden', { cat: 'openings' }); b.line('openings', [a1, z1 - f], [am, z0 + f], 'hidden', { cat: 'openings' });
      }
      // labels: windows under the sill, doors over the head – never stacked on the window above
      if (o.type === 'window') b.text('openings', [(s0 + s1) / 2, z0 - 100], openingLabel(o), { size: 2, baseline: 'top', cat: 'openings' });
      else b.text('openings', [(s0 + s1) / 2, z1 + 100], openingLabel(o), { size: 2, baseline: 'bottom', cat: 'openings' });
    } });
    vdims.push(z0, z1); sdims.add(Math.round(s0)); sdims.add(Math.round(s1));
  }
  // a flat roof with its build-up published: the planes are the finished roof already
  const isFlat = (r: BuildingIn['roofs'][number]) => r.kind === 'flat' && r.buildup_mm !== undefined;
  const lift = (r: BuildingIn['roofs'][number]) => isFlat(r) ? 0 : (part.roofLayers.rafters_mm + part.roofLayers.covering_mm) / (Math.cos((r.pitchDeg * Math.PI) / 180) || 1);
  for (const r of B.roofs) if (isFlat(r)) {
    // flat roof: the band from the wall plate to the top of the parapet (or of the roof) over the whole outline
    const top = (roofPlanes(r)[0]?.eq[2] ?? r.ridge_mm) + (r.parapet_mm ?? 0), z0 = top - (r.parapet_mm ?? 0) - r.buildup_mm!;
    const ss = r.outline.map(sOf), depth = Math.min(...r.outline.map(dOf)) - 0.25;
    vdims.push(top);
    // outer walls rising above it are the façade's top already (they act as the parapet)
    if (levels.some(Lv => Lv.walls.some(w => w.kind !== 'partition' && Lv.level.elevation_mm + w.z_top_mm >= top - 1))) continue;
    faces.push({ depth, draw: () => b.rect('roof', Math.min(...ss), z0, Math.max(...ss), top, { pen: 'outline', fill: '#FFFFFF', pick: r.urn, cat: 'structure' }) });
  }
  for (const r of B.roofs.filter(x => !isFlat(x))) {
    // silhouette (gable end seen from the side, eaves seen from the front): roof plane + build-up (fascia at the eaves)
    const up = lift(r), planes3 = planes3d(roofPlanes(r)).flat(), pts3 = [...planes3, ...planes3.map(([x, y, z]) => [x, y, z + up] as [number, number, number])];
    const hull = convexHull(pts3.map(([x, y, z]) => [sOf([x, y]), z] as P));
    const depth = Math.min(...pts3.map(([x, y]) => dOf([x, y]))) - 0.25;
    vdims.push(...planes3.map(q => q[2] + up));
    if (hull.length >= 3) faces.push({ depth, draw: () => b.polygon('roof', hull, { pen: 'outline', fill: '#FFFFFF', pick: r.urn, cat: 'structure' }) });
  }
  for (const r of B.roofs) for (const pl of planes3d(roofPlanes(r))) {
    const pts = pl.map(([x, y, z]) => [sOf([x, y]), z + lift(r)] as P);
    const area = Math.abs(pts.reduce((acc, p, i) => { const q = pts[(i + 1) % pts.length]; return acc + p[0] * q[1] - q[0] * p[1]; }, 0));
    if (area < 1) continue;   // plane seen edge-on
    const depth = Math.min(...pl.map(([x, y]) => dOf([x, y]))) - 0.5;
    faces.push({ depth, draw: () => b.polygon('roof', pts, { pen: 'outline', fill: '#F2F0EC', hatch: 'f-boards', pick: r.urn, cat: 'structure' }) });
  }
  // plinth (cokół) between the terrain and the ground floor walls
  const terrain = part.terrain_mm, e0 = levels[0]?.level.elevation_mm ?? 0;
  if (levels[0]) for (const w of levels[0].walls) {
    if (w.kind === 'partition' || e0 + w.z_bottom_mm <= terrain + 1) continue;
    const ss = w.footprint.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss), depth = Math.min(...w.footprint.map(dOf));
    faces.push({ depth, draw: () => b.rect('walls', s0, terrain, s1, e0 + w.z_bottom_mm, { pen: 'outline', fill: '#E6E3DD', pick: w.urn, cat: 'structure' }) });
  }
  faces.sort((p, q) => q.depth - p.depth).forEach(f => f.draw());
  const all = b.items.flatMap(i => i.points);
  const [s0, , s1] = all.length ? bbox(all) : [0, 0, 1000, 0];
  ground(b, s0, s1, terrain);
  levelMarks(b, levels, s0, s1);
  const marks: Mark[] = [{ z: terrain, label: dt('d.ground') }];
  for (const r of B.roofs) if (isFlat(r)) { const t = roofPlanes(r)[0]?.eq[2] ?? r.ridge_mm; marks.push({ z: t, label: dt('d.roofTop') }, ...(r.parapet_mm ? [{ z: t + r.parapet_mm, label: dt('d.parapet') }] : [])); }
  else { const re = ridgeEave(roofPlanes(r)); marks.push({ z: re.ridge + lift(r), label: dt('d.ridge') }, { z: re.eave + lift(r), label: dt('d.eaves') }); }
  sideMarks(b, marks, s0, levels, part);
  for (const Lv of levels) vdims.push(Lv.level.elevation_mm);
  vdims.push(terrain);
  const zs = thinChain([...new Set(vdims.map(z => Math.round(z)))].sort((p, q) => p - q), CHAIN_GAP * templateOf(part.template).scale);
  b.chain('dims', zs.map(z => [s1 + 900, z] as P), -6, part.units, -14);
  // horizontal dimensions: openings chained between the wall corners; the overall row gives the building width
  // (wall corner to wall corner) with the roof overhangs dimensioned separately beside it
  const outerWalls = allWalls.filter(x => x.w.kind !== 'partition').flatMap(x => x.w.footprint.map(sOf));
  const [wA, wB] = outerWalls.length ? [Math.round(Math.min(...outerWalls)), Math.round(Math.max(...outerWalls))] : [Math.round(s0), Math.round(s1)];
  const yd = Math.min(e0, terrain) - 400;
  const xs = [...new Set([wA, ...[...sdims].filter(x => x > wA && x < wB), wB])].sort((p, q) => p - q);
  if (xs.length > 2) b.chain('dims', xs.map(x => [x, yd] as P), -6, part.units);
  b.dim('dims', [wA, yd], [wB, yd], xs.length > 2 ? -13 : -6, part.units);
  const roofS = B.roofs.flatMap(r => planes3d(roofPlanes(r)).flat().map(([x, y]) => sOf([x, y])));
  if (roofS.length) {
    const rA = Math.round(Math.min(...roofS)), rB = Math.round(Math.max(...roofS)), off = xs.length > 2 ? -13 : -6;
    if (wA - rA > 1) b.dim('dims', [rA, yd], [wA, yd], off, part.units);
    if (rB - wB > 1) b.dim('dims', [wB, yd], [rB, yd], off, part.units);
  }
  materialLegend(b, s0, yd - 22 * templateOf(part.template).scale, templateOf(part.template).scale, B.roofs.length > 0, !!levels[0]?.walls.some(w => w.kind !== 'partition' && e0 + w.z_bottom_mm > terrain + 1));
  titleBlock(b, (s0 + s1) / 2, elevTitle(dir).toUpperCase(), part.template);
  const st = weakest([B.status, ...B.roofs.map(r => r.status)]);
  return declutterOpenings(applyTemplate(b.drawing({ title: elevTitle(dir), yUp: true, datum: datumText(part), ...(st ? { status: st } : {}) }), part.template), part.template);
}
export function convexHull(pts: P[]): P[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P[] = [], hi: P[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 1e-9) hi.pop(); hi.push(q); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}
function inside(p: P, poly: P[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], q = poly[j];
    if ((a[1] > p[1]) !== (q[1] > p[1]) && p[0] < ((q[0] - a[0]) * (p[1] - a[1])) / (q[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** All four façades in a 2×2 arrangement (N E / S W). */
export function elevationsSheet(part: SectionPart, B: BuildingIn | undefined): Drawing {
  const ds = (['N', 'E', 'S', 'W'] as Dir[]).map(d => elevationDrawing(part, B, d));
  // full extents (level-mark labels, titles, dimension chains) at the template scale, so the four never overlap
  const sc = templateOf(part.template).scale, bs = ds.map(d => drawingExtents(d, sc));
  const w = Math.max(...bs.map(x => x[2] - x[0])) + 15 * sc, h = Math.max(...bs.map(x => x[3] - x[1])) + 15 * sc;
  const items: DItem[] = [];
  ds.forEach((d, i) => {
    const ox = (i % 2) * w - bs[i][0], oy = (i < 2 ? h : 0) - bs[i][1];
    items.push(...placeItems(d.items, ([x, y]) => [x + ox, y + oy], true, true, `${'NESW'[i]}/`));
  });
  return { units: 'mm', layers: [...new Set(items.map(i => i.layer))].map(id => ({ id, name: id, visible: true })), items, yUp: true, title: dt('d.elevations'), scale: templateOf(part.template).scale, ...(ds[0].status ? { status: ds[0].status } : {}) };
}

/** Plan of the lowest level's walls (floor-plan orientation) with the cut line – for the editor and the plan marker. */
export function cutPlan(partIn: SectionPart, B: BuildingIn | undefined): Drawing {
  const part = { ...partIn, cut: effectiveCut(partIn, B) };
  const b = new DrawingBuilder('cp');
  const L = B?.levels.slice().sort((x, y) => x.level.elevation_mm - y.level.elevation_mm)[0];
  for (const w of L?.walls ?? []) b.polygon('walls', w.footprint, { pen: 'cut', hatch: hatchFor(w.kind), pick: w.urn, cat: 'structure' });
  for (const o of L?.openings ?? []) b.polygon('openings', o.footprint, { pen: 'thin', fill: '#FFFFFF', pick: o.urn, cat: 'openings' });
  if (part.cut) {
    const { a, b: q } = part.cut;
    const L2 = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, u: P = [(q[0] - a[0]) / L2, (q[1] - a[1]) / L2], look: P = part.flip ? [-u[1], u[0]] : [u[1], -u[0]];
    b.line('cut', a, q, 'axis', { cat: 'annotation' });
    for (const p of [a, q]) {
      b.line('cut', p, [p[0] + look[0] * 500, p[1] + look[1] * 500], 'cut', { cat: 'annotation' });
      b.text('cut', [p[0] - u[0] * 250 * (p === a ? 1 : -1), p[1] - u[1] * 250 * (p === a ? 1 : -1)], part.name.split('-')[0] || 'A', { size: 4, bold: true });
    }
  }
  return b.drawing({ title: dt('d.cutPlan') });
}

export const building = (inputs: ResolvedInputs) => inputPayloads<BuildingIn>(inputs, 'building')[0] as BuildingIn | undefined;
const sec = (parts: Parts) => SectionPart.parse(readPart<SectionPart>(parts, SECTION) ?? {});
/** An elevation that is not added to this part: only a note (Sheets does not offer a drawing that holds just a note). */
function notAdded(dir: Dir): Drawing {
  const b = new DrawingBuilder(`el${dir}`);
  b.text('note', [0, 0], `Add the ${DIR_NAME[dir]} elevation in this part (Elevation menu).`, { size: 3.5, anchor: 'start' });
  return { ...b.drawing({ title: elevTitle(dir), yUp: true }), bounds: [0, -500, 8000, 3000] };
}
export const outputs: Record<string, OutputDef> = {
  // acceptance-5 B: `view` is the section (or, for a part from v1 that had become an elevation, that elevation – viewAs);
  // `section` is always the section; elevations added alongside it are separate drawings
  view: { dependsOn: { parts: [SECTION], inputs: ['building'] }, compute: (_c, parts, inputs) => { const p = sec(parts); return p.viewAs === 'section' ? sectionDrawing(p, building(inputs)) : elevationDrawing(p, building(inputs), p.viewAs); } },
  section: { dependsOn: { parts: [SECTION], inputs: ['building'] }, compute: (_c, parts, inputs) => sectionDrawing(sec(parts), building(inputs)) },
  ...Object.fromEntries((['N', 'E', 'S', 'W'] as Dir[]).map(dir => [`elevation${dir}`, { dependsOn: { parts: [SECTION], inputs: ['building'] },
    compute: (_c: unknown, parts: Parts, inputs: ResolvedInputs) => { const p = sec(parts); return p.elevations.includes(dir) ? elevationDrawing(p, building(inputs), dir) : notAdded(dir); } } as OutputDef])),
  elevations: { dependsOn: { parts: [SECTION], inputs: ['building'] }, compute: (_c, parts, inputs) => elevationsSheet(sec(parts), building(inputs)) },
  plan: { dependsOn: { parts: [SECTION], inputs: ['building'] }, compute: (_c, parts, inputs) => cutPlan(sec(parts), building(inputs)) },
};

/** Section line from two clicks: within `tolDeg` (7°) of horizontal or vertical the second point snaps onto the axis
 *  through the first (keeping its distance along that axis); `free` (Alt held) keeps the exact angle. */
export function snapCut(a: P, b: P, free = false, tolDeg = 7): P {
  if (free) return b;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const ang = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI);          // 0…180
  const offH = Math.min(ang, 180 - ang), offV = Math.abs(90 - ang);
  if (offH <= tolDeg) return [b[0], a[1]];
  if (offV <= tolDeg) return [a[0], b[1]];
  return b;
}

/** Elevation label of an opening (acceptance-5 C): a library / size-form name follows the CURRENT size and type
 *  (kernel/doors.ts, display only); the user's own names are kept; no label → the opening mark. */
function openingLabel(o: { label?: string; urn: string; type: string; width_mm: number; sill_mm: number; head_mm: number }): string {
  if (!o.label) return frag(o.urn);
  // the level payload carries no swing / room names here: a stored garage-door name keeps the garage reading
  const garage = /brama|garage/i.test(o.label);
  return englishLibraryName(displayOpeningName({ kind: o.type, swing: garage ? 'none' : undefined, width: o.width_mm, height: o.head_mm - o.sill_mm, label: o.label }, garage ? ['garage'] : []));
}
