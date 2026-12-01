// Floor plan commands (ported from doc/commands.ts): every geometric write appends a claim to the parameter's
// claim stack. The claim comes from the command envelope (ApplyContext.claim; default: assumed). A measured or
// ordered value resists a weaker claim unless the intent is deliberate – the editor asks the owner first.
import { z } from 'zod';
import type { ApplyContext, ClaimInput, Parts } from '../../sdk';
import { addClaim, defineCommand, fmtMm, r1, readPart, resists, withPart, type Param } from '../../sdk';
import { wallById, wallRun } from './geometry';
import { OPENINGS, WALLS, type Opening, type OpeningsPart, type Wall, type WallsPart } from './model';

const claimOf = (ctx: ApplyContext): ClaimInput => ctx.claim ?? { status: 'assumed' };
const stamp = (ctx: ApplyContext) => ({ on: ctx.at.slice(0, 10), by: ctx.author });
const walls = (parts: Readonly<Parts>) => readPart<WallsPart>(parts, WALLS);
const openings = (parts: Readonly<Parts>) => readPart<OpeningsPart>(parts, OPENINGS);
const replace = <T extends { id: string }>(list: T[], items: T[]): T[] => { const m = new Map(items.map(i => [i.id, i])); return list.map(x => m.get(x.id) ?? x); };
const sign = (v: number, l: 'pl' | 'en') => (v > 0 ? '+' : '') + fmtMm(v, l);
const firstWall = (parts: Readonly<Parts>) => walls(parts).walls.slice(0, 1);
const firstOpening = (parts: Readonly<Parts>) => openings(parts).openings.slice(0, 1);

function moveRun(ctx: ApplyContext, parts: Readonly<Parts>, wallId: string, delta: (base: Wall) => number): Parts {
  const w = walls(parts), run = wallRun(w, wallId);
  if (!run.length) throw new Error(`No wall ${wallId}`);
  const d = delta(run.find(x => x.id === wallId)!);
  const moved = run.map(x => ({ ...x, line: addClaim(x.line, x.line.value + d, claimOf(ctx), stamp(ctx)) }));
  // openings hosted in the moved run follow it when they carry their own cross section
  const ids = new Set(run.map(x => x.id)), o = openings(parts);
  const loose = o.openings.filter(op => ids.has(op.host) && op.cross_mm).map(op => ({ ...op, cross_mm: [r1(op.cross_mm![0] + d), r1(op.cross_mm![1] + d)] as [number, number] }));
  const next = withPart(parts, WALLS, { ...w, walls: replace(w.walls, moved) });
  return loose.length ? withPart(next, OPENINGS, { openings: replace(o.openings, loose) }) : next;
}

export const moveWall = defineCommand<{ wall: string; delta: number }>({
  type: 'floorplan.moveWall',
  schema: z.object({ wall: z.string(), delta: z.number().finite() }),
  update: (ctx, parts, p) => moveRun(ctx, parts, p.wall, () => p.delta),
  describe: (p, l) => (l === 'pl' ? `Przesuń ${p.wall} o ${sign(p.delta, l)}` : `Move ${p.wall} by ${sign(p.delta, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, delta: 52.6 })),
});

export const setWallLine = defineCommand<{ wall: string; value: number }>({
  type: 'floorplan.setWallLine',
  schema: z.object({ wall: z.string(), value: z.number().finite() }),
  update: (ctx, parts, p) => moveRun(ctx, parts, p.wall, base => p.value - base.line.value),
  describe: (p, l) => (l === 'pl' ? `Oś ${p.wall} = ${fmtMm(p.value, l)}` : `${p.wall} axis = ${fmtMm(p.value, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, value: w.line.value + 100 })),
});

export const setThickness = defineCommand<{ wall: string; value: number }>({
  type: 'floorplan.setThickness',
  schema: z.object({ wall: z.string(), value: z.number().positive() }),
  update: (ctx, parts, p) => {
    const w = walls(parts), x = wallById(w, p.wall);
    if (!x) throw new Error(`No wall ${p.wall}`);
    return withPart(parts, WALLS, { ...w, walls: replace(w.walls, [{ ...x, thickness: addClaim(x.thickness, p.value, claimOf(ctx), stamp(ctx)) }]) });
  },
  describe: (p, l) => (l === 'pl' ? `Grubość ${p.wall} = ${fmtMm(p.value, l)}` : `${p.wall} thickness = ${fmtMm(p.value, l)}`),
  examples: parts => firstWall(parts).map(w => ({ wall: w.id, value: w.thickness.value + 20 })),
});

function setOpening(ctx: ApplyContext, parts: Readonly<Parts>, id: string, key: 'along' | 'width' | 'sill' | 'head', value: (o: Opening) => number): Parts {
  const o = openings(parts), x = o.openings.find(op => op.id === id);
  if (!x) throw new Error(`No opening ${id}`);
  return withPart(parts, OPENINGS, { openings: replace(o.openings, [{ ...x, [key]: addClaim(x[key], value(x), claimOf(ctx), stamp(ctx)) }]) });
}

export const moveOpening = defineCommand<{ opening: string; delta: number }>({
  type: 'floorplan.moveOpening',
  schema: z.object({ opening: z.string(), delta: z.number().finite() }),
  update: (ctx, parts, p) => setOpening(ctx, parts, p.opening, 'along', o => o.along.value + p.delta),
  describe: (p, l) => (l === 'pl' ? `Przesuń ${p.opening} o ${sign(p.delta, l)}` : `Move ${p.opening} by ${sign(p.delta, l)}`),
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id, delta: -50 })),
});

const OPENING_PARAM = z.enum(['along', 'width', 'sill', 'head']);
export const setOpeningParam = defineCommand<{ opening: string; param: 'along' | 'width' | 'sill' | 'head'; value: number }>({
  type: 'floorplan.setOpeningParam',
  schema: z.object({ opening: z.string(), param: OPENING_PARAM, value: z.number().finite() }),
  update: (ctx, parts, p) => setOpening(ctx, parts, p.opening, p.param, () => p.value),
  describe: (p, l) => `${p.opening}.${p.param} = ${fmtMm(p.value, l)}`,
  examples: parts => firstOpening(parts).map(o => ({ opening: o.id, param: 'width' as const, value: o.width.value + 100 })),
});

export const commands = [moveWall, setWallLine, setThickness, moveOpening, setOpeningParam];

/** The parameter a command writes – for the status rules in the editor (§5.6). */
export function targetParam(parts: Readonly<Parts>, type: string, p: Record<string, unknown>): Param | undefined {
  if (type === 'floorplan.moveWall' || type === 'floorplan.setWallLine') return wallById(walls(parts), String(p.wall))?.line;
  if (type === 'floorplan.setThickness') return wallById(walls(parts), String(p.wall))?.thickness;
  const o = openings(parts).openings.find(x => x.id === p.opening);
  if (!o) return undefined;
  if (type === 'floorplan.moveOpening') return o.along;
  if (type === 'floorplan.setOpeningParam') return o[p.param as 'along' | 'width' | 'sill' | 'head'];
  return undefined;
}

/** null when the command can go straight to the bus; otherwise why the owner must decide. */
export function resistanceOf(parts: Readonly<Parts>, type: string, payload: Record<string, unknown>, claim?: ClaimInput) {
  return resists(targetParam(parts, type, payload), claim);
}

/** Command for dragging an element by `delta` mm. */
export function moveCommandFor(parts: Readonly<Parts>, id: string, delta: number): { type: string; payload: { wall: string; delta: number } | { opening: string; delta: number } } | null {
  if (wallById(walls(parts), id)) return { type: moveWall.type, payload: { wall: id, delta } };
  if (openings(parts).openings.some(o => o.id === id)) return { type: moveOpening.type, payload: { opening: id, delta } };
  return null;
}
