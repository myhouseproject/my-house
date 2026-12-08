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
  /** Make sure a wall type is in the plan library (copied from the default library when needed). */
  /** Copy a wall type into the plan on first use: from the plan's own types (a mirrored '<id>~' variant), from `def`
   *  (a Catalog type carried with the command; it wins over a default type of the same id) or from the default library. */
  ensureType(id: string, def?: { id: string; name: string; priority: number; layers: { name: string; material: string; thickness: number; fn: WallType['layers'][number]['fn'] }[] }): void {
    if (this.pp.walls.types.some(t => t.id === id)) return;
    const base = id.endsWith('~') ? id.slice(0, -1) : id;
    if (def && def.id === base && !this.pp.walls.types.some(t => t.id === base)) {
      // a Catalog type without a structure layer is copied as it is: the solver takes its thickest layer as core and warns
      this.pp.walls.types.push({ id: def.id, name: def.name, priority: def.priority, source: 'library', layers: def.layers.map(l => ({ name: l.name, material: l.material, fn: l.fn, thickness: param(l.thickness, 'project') })) });
      this.touch('walls');
      if (id === base) return;
    }
    const lib = new Map<string, WallType>(DEFAULT_WALL_TYPES.map(t => [t.id, t]));
    for (const t of this.pp.walls.types) lib.set(t.id, { ...t, layers: t.layers.map(l => ({ ...l, thickness: { value: l.thickness.value, status: l.thickness.status } })) });
    const t = lookupType(lib, id);
    if (!t) throw new Error(`Unknown wall type ${id}`);
    const tp: WallTypeP = { id: t.id, name: t.name, priority: t.priority, layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: param(l.thickness.value, l.thickness.status), fn: l.fn })), source: 'library' };
    this.pp.walls.types.push(tp);
  }
  /** Layer functions of a plan type from side −1 to +1 (after ensureType), with the kernel's zones. */
  typeZones(id: string): { fn: string; zone: -1 | 0 | 1 }[] {
    const t = this.pp.walls.types.find(x => x.id === id);
    if (!t) return [];
    let c0 = t.layers.findIndex(l => l.fn === 'core');
    if (c0 < 0) { let k = 0; t.layers.forEach((l, i) => { if (l.thickness.value > t.layers[k].thickness.value) k = i; }); c0 = k; }
    let c1 = c0; while (c1 + 1 < t.layers.length && t.layers[c1 + 1].fn === 'core') c1++;
    return t.layers.map((l, i) => ({ fn: l.fn, zone: i < c0 ? -1 : i > c1 ? 1 : 0 }));
    this.touch('walls');
  }
}

export const prov = (ctx: ApplyContext) => ({ status: (ctx.claim?.status ?? 'assumed') as Param['status'], note: `Utworzone w edytorze (${ctx.at.slice(0, 10)}, ${ctx.author})` });
