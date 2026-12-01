// Vertical assembly: storeys sorted by elevation; slabs, roofs and stairs resolved across levels.
// `assemble(levels)` (frozen Kernel signature) resolves what the storeys already carry; `assembleBuilding` also takes
// the elements authored by the Building model (its own slabs/roofs/stairs part), so the port graph stays acyclic.
import type { BuildingSolution, KProblem, KRoof, KSlab, KStair, Loop, PlanSolution, PValue } from '../api';
import { problem } from './cells';
import { solveRoof } from './roof';
import { solveCeilingSlab, solveSlab, type SolvedSlabEx } from './slab';
import { solveStair } from './stair';

export interface AuthoredBuilding {
  /** `over`: the slab above that storey (strop nad kondygnacją, under the roof) instead of the one under its floor. */
  slabs?: (KSlab & { level: string; over?: boolean })[];
  roofs?: (KRoof & { level: string })[];
  stairs?: (KStair & { from: string })[];
  /** Generate a slab per storey (outer core outline, level slab thickness) where none is authored, and the ceiling slab
   *  over the top storey when its rooms have a flat ceiling below the wall tops (ceiling ≤ wall top). Default true. */
  autoSlabs?: boolean;
}

const byElevation = (a: PlanSolution, b: PlanSolution) => a.level.elevation.v - b.level.elevation.v || a.level.id.localeCompare(b.level.id);

export function assembleBuilding(input: PlanSolution[], authored: AuthoredBuilding = {}): BuildingSolution {
  const problems: KProblem[] = [];
  const levels = input.map(l => ({ ...l, slabs: [...l.slabs], roofs: [...l.roofs], stairs: [...l.stairs], problems: [...l.problems] })).sort(byElevation);
  const ids = new Map<string, PlanSolution>();
  for (const l of levels) {
    if (ids.has(l.level.id)) problems.push(problem('level-duplicate', 'error', `Level ${l.level.id} is connected twice`, `Kondygnacja ${l.level.id} jest podłączona dwa razy`, [l.level.id]));
    ids.set(l.level.id, l);
  }
  // storeys must not overlap: next FFL ≥ this FFL + wall top (the slab sits on the walls below)
  for (let i = 0; i + 1 < levels.length; i++) {
    const a = levels[i], b = levels[i + 1], top = a.level.elevation.v + a.level.wallTop.v;
    if (b.level.elevation.v < top - 0.5) problems.push(problem('level-overlap', 'warning', `Level ${b.level.id} starts ${Math.round(top - b.level.elevation.v)} mm below the wall tops of ${a.level.id}`, `Kondygnacja ${b.level.id} zaczyna się ${Math.round(top - b.level.elevation.v)} mm poniżej wieńca ${a.level.id}`, [a.level.id, b.level.id]));
  }
  const missing = (what: string, id: string, lvl: string) => problems.push(problem('unknown-level', 'error', `${what} ${id}: level ${lvl} is not connected`, `${what === 'Slab' ? 'Strop' : what === 'Roof' ? 'Dach' : 'Schody'} ${id}: kondygnacja ${lvl} nie jest podłączona`, [id]));

  // stairs first: their outlines become voids in the slab of the target level
  const voids = new Map<string, Loop[]>();
  const addVoid = (lvl: string, loop: Loop) => { if (loop.length >= 3 && ids.has(lvl)) (voids.get(lvl) ?? voids.set(lvl, []).get(lvl)!).push(loop); };
  // stairs the storeys already carry (solved by the plan solver) also cut the slab of their target level
  for (const l of levels) for (const s of l.stairs as { to?: string; outline: Loop }[]) if (s.to) addVoid(s.to, s.outline);
  for (const s of authored.stairs ?? []) {
    const from = ids.get(s.from);
    if (!from) { missing('Stair', s.id, s.from); continue; }
    const r = solveStair(s, from, ids.get(s.to));
    from.stairs.push(r.stair); problems.push(...r.problems);
    addVoid(s.to, r.void);
  }
  const authoredSlabLevels = new Set((authored.slabs ?? []).filter(s => !s.over).map(s => s.level));
  const overLevels = new Set<string>();
  for (const s of authored.slabs ?? []) {
    const lvl = ids.get(s.level);
    if (!lvl) { missing('Slab', s.id, s.level); continue; }
    const r = s.over ? solveCeilingSlab(s, lvl) : solveSlab(s, lvl, voids.get(s.level) ?? []);
    if (s.over) overLevels.add(s.level);
    lvl.slabs.push(r.slab); problems.push(...r.problems);
  }
  if (authored.autoSlabs !== false) {
    for (const lvl of levels) {
      if (authoredSlabLevels.has(lvl.level.id) || (lvl.slabs as SolvedSlabEx[]).some(x => !x.over) || !lvl.walls.length) continue;
      const t: PValue = { value: lvl.level.slab.v, status: lvl.level.slab.status };
      const r = solveSlab({ id: `SL-${lvl.level.id}`, thickness: t, boundary: { follow: 'outer-core' } }, lvl, voids.get(lvl.level.id) ?? []);
      lvl.slabs.push(r.slab); problems.push(...r.problems);
    }
    // strop nad kondygnacją: the ceiling slab over the top storey (flat ceilings only – an attic's ceiling is the roof)
    const top = levels[levels.length - 1];
    if (top && top.walls.length && !overLevels.has(top.level.id) && top.level.ceiling.v <= top.level.wallTop.v + 0.5 && top.level.slab.v > 0) {
      const r = solveCeilingSlab({ id: `SL-${top.level.id}-top`, thickness: { value: top.level.slab.v, status: top.level.slab.status }, boundary: { follow: 'outer-core' } }, top);
      top.slabs.push(r.slab); problems.push(...r.problems);
    }
  }
  for (const r of authored.roofs ?? []) {
    const lvl = ids.get(r.level);
    if (!lvl) { missing('Roof', r.id, r.level); continue; }
    // a roof on a storey with a ceiling slab rising above the wall tops sits on that slab (wall plate on the wieniec)
    const over = (lvl.slabs as SolvedSlabEx[]).filter(x => x.over).map(x => x.top.v);
    const s = solveRoof(r, lvl, over.length ? { base: Math.max(...over) } : {});
    lvl.roofs.push(s.roof); problems.push(...s.problems);
  }
  return { levels, problems };
}

/** Frozen entry point (Kernel.assemble): sort storeys and resolve what they carry. */
export const assemble = (levels: PlanSolution[]): BuildingSolution => assembleBuilding(levels, { autoSlabs: false });
