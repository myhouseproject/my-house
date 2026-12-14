// The Stages overview (construction stages, 2026-12-12): per stage what is in it, what is missing and what it costs.
// Pure: it reads the open workspace (items + their outputs) and never writes. Items are counted by their stage (own
// setting or type default); building elements by the `stage` column of the semantic model. Costs come from the cost
// estimate (its Budget lines, gross: a line's own stage, else the stage of the item it comes from), so the stages add
// up to the estimate's total; without an estimate, from the priced lines of the items' Quantities outputs.
import { BUILD_STAGES, isBuildStage, itemStage, type BuildStage } from '../../contracts/stages';
import type { ComponentId, LoadedComponent } from '../../core/model';

export interface StageItem { id: ComponentId; name: string; type: string; stage: BuildStage | null; own: boolean }
export interface StageQuantity { label: string; value: number; unit: string }
export interface StageRow {
  stage: BuildStage;
  items: StageItem[];
  quantities: StageQuantity[];
  missing: string[];
  cost: number;            // PLN, priced lines only
  unpriced: number;        // lines with no price
}
export interface Overview {
  stages: StageRow[]; mixed: StageItem[];
  /** when the workspace has a cost estimate: its gross total and the part of it in no stage */
  estimate?: { gross: number; unstaged: number; unstagedLines: number };
}

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const typeOf = (c: LoadedComponent) => c.component.type.id.replace(/^myhouse\./, '');

export function stageOverview(live: LoadedComponent[], outputs: Record<ComponentId, Record<string, unknown>>): Overview {
  const items: StageItem[] = live.map(c => ({ id: c.component.id, name: c.component.name, type: c.component.type.id,
    stage: itemStage(c.component.type.id, c.component.settings), own: c.component.settings?.['myhouse.stage'] !== undefined }));
  const has = (...types: string[]) => live.some(c => types.includes(typeOf(c)));
  // semantic tables of every building model (one per house, usually)
  const tables: Record<string, Row[]> = {};
  for (const c of live) {
    const t = (outputs[c.component.id]?.semantic as { tables?: Record<string, Row[]> } | undefined)?.tables;
    for (const [k, rows] of Object.entries(t ?? {})) tables[k] = [...(tables[k] ?? []), ...(rows ?? [])];
  }
  const of = (table: string, s: BuildStage, where: (r: Row) => boolean = () => true) => (tables[table] ?? []).filter(r => r.stage === s && where(r));
  // priced lines of each item's Quantities, counted in the item's stage
  const money = new Map<BuildStage, { cost: number; unpriced: number }>();
  for (const it of items) {
    if (!it.stage) continue;
    const lines = (outputs[it.id]?.quantities as { lines?: Row[] } | undefined)?.lines ?? [];
    const m = money.get(it.stage) ?? { cost: 0, unpriced: 0 };
    for (const l of lines) {
      const price = (l.unitPrice as { amount?: number } | undefined)?.amount;
      if (typeof price === 'number') m.cost += num(l.qty) * (1 + num(l.waste)) * price; else m.unpriced++;
    }
    money.set(it.stage, m);
  }
  // the cost estimate, when there is one, replaces the rough per-item prices
  const budgets = live.filter(c => typeOf(c) === 'costs').map(c => outputs[c.component.id]?.budget as { lines?: Row[] } | undefined).filter(b => b?.lines);
  let estimate: Overview['estimate'];
  if (budgets.length) {
    money.clear();
    const stageOf = new Map(items.map(i => [i.id, i.stage]));
    let gross = 0, unstaged = 0, unstagedLines = 0;
    for (const b of budgets) for (const l of b!.lines!) {
      const amount = num(l.total) + num(l.vat), ref = String(l.quantityRef ?? '');
      const st = isBuildStage(l.stage) ? l.stage : ref.includes('#') ? stageOf.get(ref.split('#')[0]) ?? null : null;
      gross += amount;
      if (!st) { unstaged += amount; unstagedLines++; continue; }
      const m = money.get(st) ?? { cost: 0, unpriced: 0 };
      m.cost += amount; money.set(st, m);
    }
    estimate = { gross: r2(gross), unstaged: r2(unstaged), unstagedLines };
  }
  const building = has('floorplan', 'model');
  const stages: StageRow[] = BUILD_STAGES.map(stage => {
    const q: StageQuantity[] = [];
    const add = (label: string, value: number, unit: string) => { if (value > 0) q.push({ label, value: unit === 'pcs' ? value : r1(value), unit }); };
    const walls = of('Walls', stage), layers = of('WallLayers', stage), ops = of('Openings', stage), slabs = of('Slabs', stage), roofs = of('Roofs', stage), stairs = of('Stairs', stage);
    add('Walls', walls.reduce((a, r) => a + num(r.netArea_m2), 0), 'm²');
    // wall layers by material (core blocks, insulation, plaster…), largest first
    const byMat = new Map<string, number>();
    for (const l of layers) byMat.set(String(l.material || l.name || l.fn), (byMat.get(String(l.material || l.name || l.fn)) ?? 0) + num(l.area_m2));
    [...byMat].sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([m, a]) => add(`Wall layer · ${m}`, a, 'm²'));
    add('Ceilings and slabs', slabs.reduce((a, r) => a + num(r.area_m2), 0), 'm²');
    add('Stairs', stairs.length, 'pcs');
    add('Roof', roofs.reduce((a, r) => a + num(r.slopeArea_m2), 0), 'm²');
    add('Windows', ops.filter(o => o.kind === 'window').length, 'pcs');
    add('Doors', ops.filter(o => o.kind === 'door').length, 'pcs');
    const missing: string[] = [];
    const tablesIn = Object.keys(tables).length > 0;
    if (stage === 'land' && !has('site')) missing.push('No plot yet');
    if (stage === 'raw-open') {
      if (!building) missing.push('No walls drawn yet');
      else if (tablesIn && !of('Walls', stage).length) missing.push('No walls in this stage');
      if (building && tablesIn && !of('Slabs', stage).length) missing.push('No ceilings or slabs');
    }
    if (stage === 'raw-closed' && building) {
      if (tablesIn && !roofs.length) missing.push('No roof');
      if (tablesIn && !ops.some(o => o.kind === 'window')) missing.push('No windows');
      if (tablesIn && !ops.some(o => o.kind === 'door')) missing.push('No external door');
    }
    if (stage === 'developer') {
      if (!has('plumbing')) missing.push('No water and heating installation');
      if (!has('lighting', 'electrical')) missing.push('No electrics');
      if (building && tablesIn && !of('WallLayers', stage, r => r.fn === 'insulation').length) missing.push('No insulation on the walls');
      if (building && tablesIn && !of('WallLayers', stage, r => r.fn === 'finish').length) missing.push('No plaster on the walls');
    }
    if (stage === 'interior') {
      if (!has('cladding', 'bathroom')) missing.push('No floor and wall finishes');
      if (!has('furnishing', 'kitchen')) missing.push('No furniture or kitchen');
      if (!has('lighting')) missing.push('No lighting');
    }
    const m = money.get(stage) ?? { cost: 0, unpriced: 0 };
    return { stage, items: items.filter(i => i.stage === stage), quantities: q, missing, cost: estimate ? r2(m.cost) : Math.round(m.cost), unpriced: m.unpriced };
  });
  const BUILDING = new Set(['myhouse.floorplan', 'myhouse.model']);
  return { stages, mixed: items.filter(i => !i.stage && BUILDING.has(i.type)), ...(estimate ? { estimate } : {}) };
}
