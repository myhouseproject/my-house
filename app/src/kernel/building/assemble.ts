// Vertical assembly: storeys sorted by elevation; slabs, roofs and stairs resolved across levels.
// `assemble(levels)` (frozen Kernel signature) resolves what the storeys already carry; `assembleBuilding` also takes
// the elements authored by the Building model (its own slabs/roofs/stairs part), so the port graph stays acyclic.
import type { BuildingSolution, KProblem, KRoof, KSlab, KStair, Loop, PlanSolution, PValue } from '../api';
import { problem } from './cells';
import { solveRoof } from './roof';
import { solveSlab } from './slab';
import { solveStair } from './stair';

export interface AuthoredBuilding {
  slabs?: (KSlab & { level: string })[];
  roofs?: (KRoof & { level: string })[];
  stairs?: (KStair & { from: string })[];
  /** Generate a slab per storey (outer core outline, level slab thickness) where none is authored. Default true. */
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
  const authoredSlabLevels = new Set((authored.slabs ?? []).map(s => s.level));
  for (const s of authored.slabs ?? []) {
    const lvl = ids.get(s.level);
    if (!lvl) { missing('Slab', s.id, s.level); continue; }
    const r = solveSlab(s, lvl, voids.get(s.level) ?? []);
    lvl.slabs.push(r.slab); problems.push(...r.problems);
  }
  if (authored.autoSlabs !== false) {
    for (const lvl of levels) {
      if (authoredSlabLevels.has(lvl.level.id) || lvl.slabs.length || !lvl.walls.length) continue;
      const t: PValue = { value: lvl.level.slab.v, status: lvl.level.slab.status };
      const r = solveSlab({ id: `SL-${lvl.level.id}`, thickness: t, boundary: { follow: 'outer-core' } }, lvl, voids.get(lvl.level.id) ?? []);
      lvl.slabs.push(r.slab); problems.push(...r.problems);
    }
  }
  for (const r of authored.roofs ?? []) {
    const lvl = ids.get(r.level);
    if (!lvl) { missing('Roof', r.id, r.level); continue; }
    const s = solveRoof(r, lvl);
    lvl.roofs.push(s.roof); problems.push(...s.problems);
  }
  return { levels, problems };
}

/** Frozen entry point (Kernel.assemble): sort storeys and resolve what they carry. */
export const assemble = (levels: PlanSolution[]): BuildingSolution => assembleBuilding(levels, { autoSlabs: false });
