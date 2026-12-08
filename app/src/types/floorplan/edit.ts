// Editing helpers shared by the floor plan commands: claims from the command envelope, id allocation,
// typed part writes (only touched parts are written, always in the v2 shape).
import type { ApplyContext, ClaimInput, Param, Parts } from '../../sdk';
import { addClaim, param, r1, withPart } from '../../sdk';
import { DEFAULT_WALL_TYPES, lookupType, type WallType } from '../../kernel';
import { planParts, type PlanParts } from './plan-model';
import { ANNOTATIONS, LEVELS, OPENINGS, ROOMS, WALLS, type WallTypeP } from './model';

export const claimOf = (ctx: ApplyContext, expression?: string): ClaimInput => ({ ...(ctx.claim ?? { status: 'assumed' }), ...(expression ? { expression } : {}) });
export const stamp = (ctx: ApplyContext) => ({ on: ctx.at.slice(0, 10), by: ctx.author });
/** Append a claim (protected values resist weaker claims – sdk/claims.ts); creates the param when missing. */
export function setP(p: Param | undefined, value: number, ctx: ApplyContext, expression?: string): Param {
  const c = claimOf(ctx, expression);
  if (!p) {
    const extra = { on: stamp(ctx).on, by: stamp(ctx).by, ...(c.expression ? { expression: c.expression } : {}), ...(c.sourceId ? { source_id: c.sourceId } : {}), ...(c.note ? { note: c.note } : {}), ...(c.intent ? { intent: c.intent } : {}) };
    return param(r1(value), c.status, extra);
  }
  return addClaim(p, value, c, stamp(ctx));
}
/** New param with the envelope's claim (new elements). */
export const newP = (value: number, ctx: ApplyContext, expression?: string): Param => setP(undefined, value, ctx, expression);

export class Edit {
  readonly pp: PlanParts;
  private touched = new Set<keyof PlanParts>();
  constructor(readonly ctx: ApplyContext, readonly parts: Readonly<Parts>) {
    const p = planParts(parts);
    // deep copies of the parts we may change (inputs are frozen)
    this.pp = JSON.parse(JSON.stringify(p)) as PlanParts;
  }
  touch(...k: (keyof PlanParts)[]) { k.forEach(x => this.touched.add(x)); return this; }
  done(): Parts {
    const path: Record<keyof PlanParts, string> = { walls: WALLS, openings: OPENINGS, rooms: ROOMS, levels: LEVELS, annotations: ANNOTATIONS };
    let out: Parts = { ...this.parts };
    for (const k of [...this.touched].sort()) out = withPart(out, path[k], this.pp[k]);
    return out;
  }
  wall(id: string) { const w = this.pp.walls.walls.find(x => x.id === id); if (!w) throw new Error(`No wall ${id}`); return w; }
  opening(id: string) { const o = this.pp.openings.openings.find(x => x.id === id); if (!o) throw new Error(`No opening ${id}`); return o; }
  room(id: string) { const r = this.pp.rooms.rooms.find(x => x.id === id); if (!r) throw new Error(`No room ${id}`); return r; }
  /** All element ids of the plan (for unique id allocation). */
  ids(): Set<string> {
    const p = this.pp;
    return new Set([...p.walls.walls, ...p.walls.frozen_walls, ...p.walls.nodes, ...p.walls.dimensions, ...p.openings.openings, ...p.rooms.rooms, ...p.rooms.separators,
      ...p.annotations.annotations].map(x => x.id));
  }
  nextId(prefix: string, sep = ''): string {
    const ids = this.ids();
    let n = 1;
    for (const id of ids) { const m = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${sep}(\\d+)$`).exec(id); if (m) n = Math.max(n, Number(m[1]) + 1); }
    while (ids.has(`${prefix}${sep}${n}`)) n++;
    return `${prefix}${sep}${n}`;
  }
  fresh(id: string | undefined, prefix: string): string {
    if (id) { if (this.ids().has(id)) throw new Error(`Id ${id} already exists`); return id; }
    return this.nextId(prefix);
  }
  levelId(): string { const s = this.ctx.component.settings?.level; return (typeof s === 'string' && this.pp.levels.levels.some(l => l.id === s)) ? s : this.pp.levels.levels[0].id; }
  level() { const id = this.levelId(); return this.pp.levels.levels.find(l => l.id === id)!; }
  /** Make sure a wall type is in the plan library (copied from the default library when needed). `defs`: definitions
   *  the editor sends along for types of a linked catalog (Catalog → "Wall and opening types" → plan "Wall types"):
   *  commands have no inputs, so the catalog type travels in the payload and is kept in the plan with source
   *  'catalog'; a definition for an existing catalog copy replaces it (so the copy, which the walls keep when the
   *  catalog is unlinked, stays current). While linked, the catalog's definition wins at solve time (plan-model.ts
   *  buildModel). A mirrored id '<id>~' stores the base type only; the kernel mirrors it (lookupType). */
  ensureType(id: string, defs: readonly TypeDef[] = []): void {
    const list = this.pp.walls.types, find = (x: string) => list.find(t => t.id === x);
    const def = defs.find(d => d.id === id) ?? (id.endsWith('~') ? defs.find(d => d.id === id.slice(0, -1)) : undefined);
    const cur = def ? find(def.id) : undefined;
    // a catalog definition is added, or refreshes the plan's catalog copy (never a 'user' or 'library' type)
    if (def && (!cur || cur.source === 'catalog')) {
      if (!def.layers.some(l => l.fn === 'core')) throw new Error(`${def.id}: a wall type needs a core layer`);
      const t: WallTypeP = { id: def.id, name: def.name, priority: def.priority, source: 'catalog',
        layers: def.layers.map(l => ({ name: l.name, material: l.material, fn: l.fn, thickness: param(r1(l.thickness), 'project') })) };
      if (cur) list[list.indexOf(cur)] = t; else list.push(t);
      this.touch('walls');
      return;
    }
    if (find(id) || (id.endsWith('~') && find(id.slice(0, -1)))) return;
    const lib = new Map<string, WallType>(DEFAULT_WALL_TYPES.map(t => [t.id, t]));
    for (const t of this.pp.walls.types) lib.set(t.id, { ...t, layers: t.layers.map(l => ({ ...l, thickness: { value: l.thickness.value, status: l.thickness.status } })) });
    const t = lookupType(lib, id);
    if (!t) throw new Error(`Unknown wall type ${id}`);
    const tp: WallTypeP = { id: t.id, name: t.name, priority: t.priority, layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: param(l.thickness.value, l.thickness.status), fn: l.fn })), source: 'library' };
    this.pp.walls.types.push(tp);
    this.touch('walls');
  }
}

/** A wall type definition carried in a command payload (same shape as floorplan.upsertWallType's `type`). */
export interface TypeDef { id: string; name: string; priority: number; layers: { name: string; material: string; thickness: number; fn: 'core' | 'finish' | 'insulation' | 'membrane' | 'air' }[] }

export const prov = (ctx: ApplyContext) => ({ status: (ctx.claim?.status ?? 'assumed') as Param['status'], note: `Utworzone w edytorze (${ctx.at.slice(0, 10)}, ${ctx.author})` });
