// Cladding outputs: FinishLayout (all options), Quantities (active option), Drawing2D (unfolded surfaces of the active
// option), Table (cut list for the tiler's sheets), VariantSet (options with measures). Measures and checks.
import type { Drawing2D, Table, VariantSet } from '../../contracts/deliverables';
import type { Quantities } from '../../contracts/money';
import type { FinishLayoutV1_1 as FinishLayout } from '../../contracts/r2';
import { bboxOf, pieceOutline } from '../../kernel/tiles';
import type { CheckDef, ComputeContext, MeasureDef, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import type { Json } from '../../sdk';
import type { OptionLayout } from './engine';
import { finishLayout, layoutAll, optionLayoutCached, pointsInPieces, pointsOn, readCladding, evalContext, weakest } from './engine';
import { CLADDING, FINISHES, FREE_PREFIX, OPTIONS, freeUrn } from './model';

const deps = { parts: [CLADDING, FINISHES, OPTIONS], settings: true, inputs: ['surfaces', 'products', 'patterns'] };
const layoutDeps = { parts: [CLADDING, FINISHES, OPTIONS], settings: true, inputs: ['surfaces', 'products', 'patterns', 'placements'] };   // fixtures on the surfaces
const cutDeps = { parts: [CLADDING, FINISHES, OPTIONS], settings: true, inputs: ['surfaces', 'products', 'patterns', 'points'] };
export const partsOf = (parts: Readonly<Parts>, settings?: Readonly<Record<string, Json>>) => readCladding(parts, settings);
const all = (parts: Parts, inputs: ResolvedInputs, settings: Readonly<Record<string, Json>>) => { const p = partsOf(parts, settings); return layoutAll(p.part, p.options, inputs, [parts[CLADDING], parts[FINISHES], parts[OPTIONS], p.options.active]); };
const activeOf = (layouts: OptionLayout[], active: string) => layouts.find(l => l.option.id === active) ?? layouts[0];
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Typical net prices (PLN/kg, 2026) so a cost estimate prices adhesive and grout until you type your own: flexible
 *  C2TE adhesive ~75 PLN per 25 kg bag, cement grout ~30 PLN per 2 kg. */
const TYPICAL_KG = { adhesive: 3, grout: 15 };
const typical = (amount: number) => ({ unitPrice: { amount, currency: 'PLN' as const, source: 'typical price' } });

export function quantitiesPayload(o: OptionLayout): Quantities {
  const lines: Quantities['lines'] = [];
  for (const q of o.quantities) {
    const base = { product: q.product, scope: q.scope, status: q.status, waste: Math.min(1, q.wastePct / 100) };
    if (q.tiles) {
      lines.push({ id: `${o.option.id}:${q.product}:m2`, item: `${q.name} – area`, unit: 'm2', qty: q.area_m2, ...base, derivation: `sum of the net band areas with this product (${q.scope.length} surfaces)` });
      lines.push({ id: `${o.option.id}:${q.product}:pcs`, item: `${q.name} – pieces`, unit: 'pcs', qty: q.qty, ...base, derivation: q.derivation + (q.cost !== undefined ? ` · cost ${q.cost.toFixed(2)} PLN` : '') });
      if (q.boxes !== undefined) lines.push({ id: `${o.option.id}:${q.product}:pack`, item: `${q.name} – packs`, unit: 'pack', qty: q.boxes, ...base, derivation: q.derivation.split('; ').find(x => x.startsWith('opakowania')) ?? q.derivation });
      if (q.tiles.adhesive_kg !== undefined) lines.push({ id: `${o.option.id}:${q.product}:adhesive`, item: `Tile adhesive (${q.name})`, unit: 'kg', qty: q.tiles.adhesive_kg, product: q.product, scope: q.scope, status: q.status, derivation: q.derivation.split('; ').find(x => x.startsWith('klej')) ?? '', ...typical(TYPICAL_KG.adhesive) });
      if (q.tiles.grout_kg !== undefined) lines.push({ id: `${o.option.id}:${q.product}:grout`, item: `Grout (${q.name})`, unit: 'kg', qty: q.tiles.grout_kg, product: q.product, scope: q.scope, status: q.status, derivation: q.derivation.split('; ').find(x => x.startsWith('fuga')) ?? '', ...typical(TYPICAL_KG.grout) });
      continue;
    }
    const cost = q.cost !== undefined ? ` · cost ${q.cost.toFixed(2)} PLN` : '';
    const key = `${o.option.id}:${q.kind}:${q.product}`;
    if (['skirting', 'cornice', 'transition', 'corner_bead', 'edge'].includes(q.kind)) {
      lines.push({ id: `${key}:m`, item: q.kind === 'skirting' ? `${q.name} – skirting` : q.name, unit: 'm', qty: q.qty, ...base, derivation: q.derivation + cost });
      if (q.boxes !== undefined) lines.push({ id: `${key}:pcs`, item: `${q.name} – lengths`, unit: 'pcs', qty: q.boxes, ...base, derivation: q.derivation });
    } else {
      if (q.unit !== 'm2' && q.area_m2 > 0) lines.push({ id: `${key}:m2`, item: `${q.name} – area`, unit: 'm2', qty: q.area_m2, ...base, derivation: 'suma powierzchni netto' });
      lines.push({ id: `${key}:${q.unit}`, item: q.name, unit: q.unit, qty: q.qty, ...base, derivation: q.derivation + cost });
      if (q.boxes !== undefined && q.unit !== 'pcs') lines.push({ id: `${key}:pack`, item: `${q.name} – packs`, unit: 'pack', qty: q.boxes, ...base, derivation: q.derivation });
    }
    (q.extra ?? []).forEach((x, i) => lines.push({ id: `${key}:${x.role ?? 'x'}${i}`, item: `${q.name} – ${x.item}`, unit: x.unit, qty: x.qty, product: q.product, scope: q.scope, status: q.status, derivation: x.derivation }));
  }
  const st = lines.length ? weakest(lines.map(l => l.status)) : undefined;
  return { lines, ...(st ? { status: st } : {}) };
}

/** Unfolded surfaces of one option side by side (mm, v up), with tiles, cut tint, labels and overall dimensions. */
export function drawingPayload(o: OptionLayout): Drawing2D {
  const items: Drawing2D['items'] = [];
  let x0 = 0;
  for (const s of o.surfaces) {
    if (!s.layout) continue;
    const b = bboxOf(s.rec.outline), dx = x0 - b[0];
    const T = (p: [number, number]): [number, number] => [r1(p[0] + dx), r1(p[1])];
    const id = s.rec.name;
    items.push({ id: `${id}:outline`, layer: 'outline', kind: 'polygon', points: s.rec.outline.map(T), style: { stroke: '#1F2937', width_mm: 0.35 }, pick: s.rec.urn });
    s.rec.holes.forEach((h, i) => items.push({ id: `${id}:hole${i + 1}`, layer: 'openings', kind: 'polygon', points: h.map(T), style: { stroke: '#1F2937', fill: '#FFFFFF', width_mm: 0.25 } }));
    for (const bl of s.layout.bands) for (const p of bl.pieces) {
      items.push({ id: `${id}:${bl.band.id}:${p.id}`, layer: p.full ? 'tiles' : p.small ? 'cuts-small' : 'cuts', kind: 'polygon', points: pieceOutline(p).map(T),
        style: { stroke: '#6B7280', width_mm: 0.13, fill: p.full ? '#F3F0EA' : p.small ? '#F8C9C2' : '#F7E3BE' } });
      if (!p.full && p.label) { const c = bboxOf(p.shape.outer); items.push({ id: `${id}:${bl.band.id}:${p.id}:label`, layer: 'labels', kind: 'text', points: [T([(c[0] + c[2]) / 2, (c[1] + c[3]) / 2])], text: p.label }); }
    }
    items.push({ id: `${id}:w`, layer: 'dims', kind: 'dimension', points: [T([b[0], b[1] - 250]), T([b[2], b[1] - 250])], text: String(r1(b[2] - b[0])) });
    items.push({ id: `${id}:h`, layer: 'dims', kind: 'dimension', points: [T([b[0] - 250, b[1]]), T([b[0] - 250, b[3]])], text: String(r1(b[3] - b[1])) });
    items.push({ id: `${id}:title`, layer: 'labels', kind: 'text', points: [T([b[0], b[3] + 200])], text: `${id} · variant ${o.option.id}` });
    x0 += b[2] - b[0] + 800;
  }
  return {
    units: 'mm',
    layers: ['outline', 'openings', 'tiles', 'cuts', 'cuts-small', 'labels', 'dims'].map(l => ({ id: l, name: l, visible: true })),
    items,
  };
}

/** Cut list for the tiler: every cut part of the active option, with label, size and reuse. */
export function cutTable(o: OptionLayout, inputs?: ResolvedInputs): Table {
  const rows: Table['rows'] = [];
  for (const s of o.surfaces) if (s.layout) {
   const hits = pointsInPieces(s.layout, pointsOn(s.rec, inputs));
   for (const bl of s.layout.bands) for (const p of bl.pieces) {
    const pts = hits.get(`${bl.band.id}|${p.id}`);
    if (p.full && !pts) continue;
    rows.push({
      id: `${s.rec.urn}|${bl.band.id}|${p.id}`, status: s.rec.status,
      cells: { surface: s.rec.name, label: p.label ?? '', piece: p.id, product: p.product, a: r1(p.cutDims[0]), b: r1(p.cutDims[1]), kind: p.full ? 'hole' : p.kind, small: p.small, reuse: p.reuseOf ?? '',
        points: pts ? pts.map(q => `${q.label} (u ${Math.round(q.u)}, h ${Math.round(q.v)})`).join('; ') : '' },
    });
   }
  }
  return {
    title: { pl: `Lista docinek – opcja ${o.option.id}`, en: `Cut list – option ${o.option.id}` },
    columns: [
      { id: 'surface', label: { pl: 'Powierzchnia', en: 'Surface' }, type: 'string' },
      { id: 'label', label: { pl: 'Docinka', en: 'Cut' }, type: 'string' },
      { id: 'piece', label: { pl: 'Płytka', en: 'Tile' }, type: 'string' },
      { id: 'product', label: { pl: 'Produkt', en: 'Product' }, type: 'string' },
      { id: 'a', label: { pl: 'Długość', en: 'Length' }, type: 'number', unit: 'mm', digits: 1 },
      { id: 'b', label: { pl: 'Szerokość', en: 'Width' }, type: 'number', unit: 'mm', digits: 1 },
      { id: 'kind', label: { pl: 'Rodzaj cięcia', en: 'Cut kind' }, type: 'string' },
      { id: 'small', label: { pl: 'Poniżej minimum', en: 'Below minimum' }, type: 'boolean' },
      { id: 'reuse', label: { pl: 'Z odpadu płytki', en: 'From offcut of' }, type: 'string' },
      { id: 'points', label: { pl: 'Otwory na punkty', en: 'Holes for points' }, type: 'string' },
    ],
    rows,
    ...(rows.length ? { status: weakest(rows.map(r => r.status)) } : {}),
  };
}

/** sdk/options `variants` measures for one option view (one option laid out, not all of them). */
export function optionMeasures(view: { id: string; name: string; parts: Parts }, ctx: ComputeContext, inputs: ResolvedInputs): Record<string, number> {
  const { part, options } = readCladding(view.parts, { ...ctx.settings, option: view.id });
  const opt = options.options.find(o => o.id === view.id);
  if (!opt) return {};
  const l = optionLayoutCached(part, inputs, () => evalContext(part, options, inputs), opt);
  const cost = l.quantities.reduce((a, q) => a + (q.cost ?? 0), 0), area = l.surfaces.reduce((a, s) => a + (s.design && s.layout ? s.layout.area_mm2 : 0), 0) / 1e6;
  return { 'tiles.pieces': l.totals.pieces, 'tiles.laid': l.totals.laid ?? l.totals.pieces, 'tiles.cuts': l.totals.cuts, 'tiles.small': l.totals.small, 'tiles.boxes': l.totals.boxes, 'tiles.waste_pct': l.totals.wastePct, 'tiles.area_m2': l.totals.area_m2,
    'finishes.area_m2': Math.round(area * 100) / 100, 'finishes.cost_pln': Math.round(cost * 100) / 100, 'finishes.unfinished': l.totals.unassigned };
}
/** One line per variant (English): what the variant costs in material and how good its layout is. */
export const optionSummary = (_v: unknown, m: Record<string, number>) => {
  const parts = [`${m['finishes.area_m2'] ?? 0} m² of finishes${m['finishes.cost_pln'] ? `, ${m['finishes.cost_pln']} PLN` : ''}`];
  // #949: tiles laid (full + cut) first, the tiles to buy apart when offcuts are reused – as the status bar says it
  const laid = m['tiles.laid'] ?? m['tiles.pieces'], buy = m['tiles.pieces'];
  if (laid) parts.push(`tiles ${laid} pcs${buy !== undefined && buy !== laid ? ` (${buy} to buy)` : ''}, ${m['tiles.cuts'] ?? 0} cut (${m['tiles.small'] ?? 0} below the minimum), waste ${m['tiles.waste_pct'] ?? 0}%`);
  if (m['finishes.unfinished']) parts.push(`${m['finishes.unfinished']} ${m['finishes.unfinished'] === 1 ? 'surface' : 'surfaces'} without a finish`);
  return parts.join('; ');
};

export function variantPayload(layouts: OptionLayout[], componentId: string): VariantSet {
  return {
    options: layouts.map(l => ({
      id: l.option.id, label: l.option.name, ownerComponent: componentId,
      summary: `${l.totals.laid ?? l.totals.pieces} tiles, ${l.totals.cuts} cut${l.totals.reused ? `, ${l.totals.reused} from offcuts, ${l.totals.pieces} to buy` : ''} (${l.totals.small} below the minimum), ${l.totals.boxes} packs, ${l.totals.area_m2} m², waste ${l.totals.wastePct}%`,
      measures: { 'tiles.pieces': l.totals.pieces, 'tiles.laid': l.totals.laid ?? l.totals.pieces, 'tiles.cuts': l.totals.cuts, 'tiles.small': l.totals.small, 'tiles.boxes': l.totals.boxes, 'tiles.waste_pct': l.totals.wastePct, 'tiles.area_m2': l.totals.area_m2 },
    })),
  };
}

export const outputs: Record<string, OutputDef> = {
  layout: { dependsOn: layoutDeps, compute: (_c: ComputeContext, parts, inputs) => { const { ctx, layouts } = all(parts, inputs, _c.settings); return finishLayout(ctx, layouts, inputs) satisfies FinishLayout; } },
  quantities: { dependsOn: deps, compute: (_c, parts, inputs) => { const { ctx, layouts } = all(parts, inputs, _c.settings); return quantitiesPayload(activeOf(layouts, ctx.options.active)); } },
  view: { dependsOn: deps, compute: (_c, parts, inputs) => { const { ctx, layouts } = all(parts, inputs, _c.settings); return drawingPayload(activeOf(layouts, ctx.options.active)); } },
  cuts: { dependsOn: cutDeps, compute: (_c, parts, inputs) => { const { ctx, layouts } = all(parts, inputs, _c.settings); return cutTable(activeOf(layouts, ctx.options.active), inputs); } },
  };

/** Measures over the published layout (active option): tiles.pieces, tiles.cuts, tiles.boxes, tiles.waste_pct. */
const activeQuantities = (p: unknown) => {
  const f = p as FinishLayout | undefined;
  const active = f?.options.find(o => o.active)?.id ?? 'A';
  return (f?.finishes ?? []).filter(x => x.option === active).flatMap(x => x.quantities);
};
export const measures: MeasureDef[] = [
  { id: 'tiles.pieces', label: { pl: 'Płytki (szt.)', en: 'Tiles (pcs)' }, unit: 'pcs', port: 'layout', evaluate: p => activeQuantities(p).reduce((a, q) => a + q.pieces, 0) },
  { id: 'tiles.cuts', label: { pl: 'Docinki (szt.)', en: 'Cuts (pcs)' }, unit: 'pcs', port: 'layout', evaluate: p => activeQuantities(p).reduce((a, q) => a + q.cutPieces, 0) },
  { id: 'tiles.boxes', label: { pl: 'Opakowania', en: 'Boxes' }, unit: 'pack', port: 'layout', evaluate: p => activeQuantities(p).reduce((a, q) => a + (q.boxes ?? 0), 0) },
  { id: 'tiles.waste_pct', label: { pl: 'Zapas (%)', en: 'Waste (%)' }, unit: '%', port: 'layout', evaluate: p => { const q = activeQuantities(p).filter(x => x.pieces > 0); const a = q.reduce((s, x) => s + x.area_m2, 0); return a ? r2(q.reduce((s, x) => s + x.wastePct * x.area_m2, 0) / a) : 0; } },
];

export const checks: CheckDef[] = [{
  id: 'cladding.layout',
  run: (ctx, parts, outs): Problem[] => {
    const f = outs.layout as FinishLayout | undefined;
    const { options, part } = partsOf(parts, ctx.settings);
    const out: Problem[] = [];
    const active = options.active;
    const min = [part.minCut.mm ? `${part.minCut.mm} mm` : '', part.minCut.fraction ? `${Math.round(part.minCut.fraction * 100)}% of a tile` : ''].filter(Boolean).join(' or ') || 'the minimum';
    const name = (urn: string) => part.surfaces.find(x => freeUrn(x.id) === urn)?.name ?? urn.split('#').pop() ?? urn;
    for (const s of f?.finishes.filter(x => x.option === active) ?? []) {
      const small = s.pieces.filter(p => p.cut?.small).length;
      if (small) {
        const en = `${name(s.surface)}: ${small} ${small === 1 ? 'cut tile is' : 'cut tiles are'} narrower than ${min}\nSlivers break easily and look poor at the edges. Use "Optimise start point" on the Layout tab, or move the start point by hand.`;
        out.push({ id: `${ctx.componentId}:small:${s.surface}`, severity: 'warning', component: ctx.componentId, urn: s.surface, message: en.replace('\n', '. '), text: { en }, basis: { kind: 'practice', label: 'Good tiling practice: no cut narrower than a third of a tile' } });
      }
      if ((s.status === 'assumed' || s.status === 'to_verify') && !s.surface.startsWith(FREE_PREFIX)) {
        const en = `${name(s.surface)}: the layout rests on assumed dimensions\nMeasure the surface on site – the cuts may change.`;
        out.push({ id: `${ctx.componentId}:assumed:${s.surface}`, severity: 'info', component: ctx.componentId, urn: s.surface, message: en.replace('\n', '. '), text: { en }, basis: { kind: 'practice', label: 'Measure before ordering tiles' } });
      }
    }
    const opt = options.options.find(o => o.id === active);
    for (const fin of opt?.finishes ?? []) for (const b of fin.bands) {
      if (['tiles', 'boards', 'panel'].includes(b.kind) && !b.product) {
        const en = `${name(fin.surface)}: band ${b.id} has no product\nPick a tile or board in Properties so the quantities can be counted.`;
        out.push({ id: `${ctx.componentId}:noproduct:${fin.surface}:${b.id}`, severity: 'warning', component: ctx.componentId, urn: fin.surface, message: en.replace('\n', '. '), text: { en }, basis: { kind: 'practice', label: 'Needed for the quantities' } });
      }
    }
    return out;
  },
}];
