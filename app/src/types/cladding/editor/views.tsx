// Non-drawing views of the tile layout canvas (the view bar's "Show" switch) and the List / Catalog panes:
//   VariantsView     "Compare variants": the variants A/B/C side by side (radiogroup = the active variant), duplicate,
//                    rename, delete – replaces the host's old options bar;
//   QuantitiesView   what to order for the active variant: quantity with unit, waste %, packs, cost;
//   CutsView         the cut list of the surface on the drawing (narrow cuts first) – "Check cuts".
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Piece } from '../../../kernel/tiles';
import { Button, CatalogGrid, Input, ListRows, Select, type ListGroup } from '../../../sdk/ui/kit';
import type { OptionLayout, ProductRec } from '../engine';
import { findProduct, surfaceArea_m2 } from '../engine';
import { ProductKind as ProductKindSchema, type ProductKind } from '../model';
import { tilesText } from './tileText';
import { cutKindName, productKindName, productSlug, readableProduct, surfaceGroupName, unitName } from './names';

const fmt = (x: number, d = 2) => x.toLocaleString('en-GB', { maximumFractionDigits: d });
const r1 = (x: number) => Math.round(x * 10) / 10;
const pln = (x: number) => `${Math.round(x).toLocaleString('en-GB')} PLN`;

export function VariantsView({ layouts, active, readOnly, maxed, next, onActivate, onDuplicate, onRename, onDelete, compare }: {
  layouts: OptionLayout[]; active: string; readOnly: boolean; maxed: boolean; next: string;
  /** Drawings of one surface in every variant, side by side (owner request 2026-12-10). */
  compare?: ReactNode;
  onActivate(id: string): void; onDuplicate(): void; onRename(id: string, name: string): void; onDelete(id: string): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = layouts[(i + d + layouts.length) % layouts.length];
    if (!readOnly) onActivate(n.option.id);
    ref.current?.querySelector<HTMLElement>(`[data-variant="${n.option.id}"]`)?.focus();
  };
  const cost = (l: OptionLayout) => l.quantities.reduce((a, q) => a + (q.cost ?? 0), 0);
  const cur = layouts.find(l => l.option.id === active) ?? layouts[0];
  return <div className="cl-view cl-variants" data-testid="cl-variants">
    <h2 className="cl-view__title">Variants of this tile layout</h2>
    <p className="ds-hint">Each variant keeps its own finishes for the same surfaces. The active one is used by the rest of the project (quantities, costs, sheets).</p>
    <div ref={ref} role="radiogroup" aria-label="Active variant" className="cl-variant-cards">
      {layouts.map((l, i) => {
        const on = l.option.id === active;
        return <button key={l.option.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} data-variant={l.option.id} data-testid={`variant-opt-${l.option.id}`}
          className={'cl-variant' + (on ? ' is-on' : '')} disabled={readOnly && !on} onClick={() => { if (!on && !readOnly) onActivate(l.option.id); }} onKeyDown={e => onKey(e, i)}>
          <span className="cl-variant__id">Variant {l.option.id}</span>
          {l.option.name !== l.option.id && <span className="cl-variant__name">{l.option.name}</span>}
          <span className="cl-variant__facts">{tilesText(l.totals)} · {l.totals.small} too narrow</span>
          <span className="cl-variant__facts">{fmt(l.totals.area_m2)} m² tiled · waste {fmt(l.totals.wastePct, 1)}%{cost(l) ? ` · ${pln(cost(l))}` : ''}</span>
          {l.totals.unassigned > 0 && <span className="cl-variant__facts">{l.totals.unassigned} {l.totals.unassigned === 1 ? 'surface' : 'surfaces'} without a finish</span>}
          {on && <span className="cl-variant__badge">Active</span>}
        </button>;
      })}
    </div>
    {compare}
    <div className="cl-acts">
      <Button size="sm" disabled={readOnly || maxed} title={maxed ? 'A part holds at most 8 variants.' : undefined} data-testid="variant-duplicate" onClick={onDuplicate}>Duplicate variant {active} as {next}</Button>
      <RenameVariant key={cur.option.id} id={cur.option.id} name={cur.option.name} readOnly={readOnly} onRename={onRename} />
      <Button size="sm" variant="ghost" disabled={readOnly || layouts.length < 2} title={layouts.length < 2 ? 'The only variant cannot be deleted.' : undefined} data-testid="variant-delete" onClick={() => onDelete(active)}>Delete variant {active}</Button>
    </div>
    {layouts.length > 1 && <table className="cl-table" aria-label="Variants compared">
      <thead><tr><th scope="col">Variant</th><th scope="col" className="r">Tiles laid</th><th scope="col" className="r">To buy</th><th scope="col" className="r">Cut tiles</th><th scope="col" className="r">Too narrow</th><th scope="col" className="r">Packs</th><th scope="col" className="r">Waste</th><th scope="col" className="r">Area</th><th scope="col" className="r">Cost</th></tr></thead>
      <tbody>{layouts.map(l => <tr key={l.option.id} className={l.option.id === active ? 'is-on' : ''}>
        <th scope="row">{l.option.id}{l.option.name !== l.option.id ? ` · ${l.option.name}` : ''}</th>
        <td className="r">{l.totals.laid ?? l.totals.pieces} pcs</td><td className="r">{l.totals.pieces} pcs</td><td className="r">{l.totals.cuts} pcs</td><td className="r">{l.totals.small} pcs</td><td className="r">{l.totals.boxes}</td>
        <td className="r">{fmt(l.totals.wastePct, 1)}%</td><td className="r">{fmt(l.totals.area_m2)} m²</td><td className="r">{cost(l) ? pln(cost(l)) : '—'}</td></tr>)}</tbody>
    </table>}
  </div>;
}

function RenameVariant({ id, name, readOnly, onRename }: { id: string; name: string; readOnly: boolean; onRename(id: string, name: string): void }) {
  const [v, setV] = useState(name);
  useEffect(() => setV(name), [name]);
  const commit = () => { const n = v.trim(); if (n && n !== name) onRename(id, n.slice(0, 60)); else setV(name); };
  return <Input label={`Name of variant ${id}`} value={v} disabled={readOnly} maxLength={60} onChange={e => setV(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setV(name); }} />;
}

export function QuantitiesView({ layout }: { layout: OptionLayout }) {
  const total = layout.quantities.reduce((a, q) => a + (q.cost ?? 0), 0);
  return <div className="cl-view" data-testid="cl-quantities">
    <h2 className="cl-view__title">What to order · variant {layout.option.id}</h2>
    {layout.quantities.length ? <table className="cl-table" aria-label={`Quantities of variant ${layout.option.id}`}>
      <thead><tr><th scope="col">Product</th><th scope="col" className="r">Area</th><th scope="col" className="r">Order</th><th scope="col" className="r">Waste</th><th scope="col" className="r">Packs</th><th scope="col" className="r">Cost</th></tr></thead>
      <tbody>{layout.quantities.map(q => <tr key={q.kind + q.product}>
        <th scope="row">{q.name}{q.tiles && <div className="ds-hint">{q.tiles.fullPieces} full + {q.tiles.cutPieces} cut{q.tiles.reused ? `, ${q.tiles.reused} from offcuts` : ''}{q.tiles.adhesive_kg !== undefined ? ` · adhesive ${q.tiles.adhesive_kg} kg` : ''}{q.tiles.grout_kg !== undefined ? ` · grout ${q.tiles.grout_kg} kg` : ''}</div>}</th>
        <td className="r">{q.area_m2 ? `${fmt(q.area_m2)} m²` : '—'}</td><td className="r">{fmt(q.qty)} {unitName(q.unit)}</td><td className="r">{fmt(q.wastePct, 1)}%</td>
        <td className="r">{q.boxes ?? '—'}</td><td className="r">{q.cost !== undefined ? pln(q.cost) : '—'}</td></tr>)}</tbody>
      <tfoot><tr><th scope="row" colSpan={5}>Total of the priced products</th><td className="r">{pln(total)}</td></tr></tfoot>
    </table> : <p className="ds-hint">Nothing to order yet – give a surface a finish first.</p>}
    {layout.quantities.some(q => q.extra?.length) && <ul className="cl-extra" aria-label="Accessories">{layout.quantities.flatMap(q => (q.extra ?? []).map((x, i) => <li key={q.product + i}>{q.name}: {fmt(x.qty)} {unitName(x.unit)} {x.item}</li>))}</ul>}
  </div>;
}

export function CutsView({ surface, pieces, minCut }: { surface: string; pieces: Piece[]; minCut: { fraction?: number; mm?: number } }) {
  const cuts = pieces.filter(p => !p.full).sort((a, b) => Number(b.small) - Number(a.small));
  const small = cuts.filter(p => p.small).length;
  return <div className="cl-view" data-testid="cl-cuts">
    <h2 className="cl-view__title">Cuts · {surface}</h2>
    <p className="ds-hint">{cuts.length} cut tiles, {small} narrower than {minCut.mm ? `${minCut.mm} mm` : ''}{minCut.mm && minCut.fraction ? ' or ' : ''}{minCut.fraction ? `${Math.round(minCut.fraction * 100)}% of a tile` : ''}.{small ? ' "Optimise start point" usually removes them.' : ''}</p>
    {cuts.length > 0 && <table className="cl-table" aria-label={`Cut list of ${surface}`}>
      <thead><tr><th scope="col">Cut</th><th scope="col" className="r">Size</th><th scope="col">Kind</th><th scope="col">From the offcut of</th></tr></thead>
      <tbody>{cuts.map(p => <tr key={p.band + p.id} className={p.small ? 'is-small' : ''}>
        <th scope="row">{p.label ?? p.id}{p.small ? ' – too narrow' : ''}</th><td className="r">{r1(p.cutDims[0])} × {r1(p.cutDims[1])} mm</td><td>{cutKindName(p.kind)}</td><td>{p.reuseOf ?? '—'}</td></tr>)}</tbody>
    </table>}
  </div>;
}

/** List pane: the surfaces grouped by kind, one key value (finish + area). */
export function listGroups(layout: OptionLayout, products: readonly ProductRec[]): ListGroup[] {
  return ['floor', 'wall', 'ceiling', 'reveal'].map(k => ({
    id: k, label: surfaceGroupName(k),
    rows: layout.surfaces.filter(s => s.rec.kind === k).map(s => {
      const prod = [...new Set(s.design?.bands.map(b => findProduct(products, b.product)?.name ?? (b.product ? readableProduct(b.product) : undefined)).filter(Boolean))].join(', ');
      return { id: s.rec.urn, label: s.rec.name, value: `${prod || 'no finish'} · ${fmt(surfaceArea_m2(s))} m²`, testId: `cl-surface-${s.rec.urn.replace(/[^A-Za-z0-9_-]/g, '_')}` };
    }),
  }));
}

export function SurfaceList({ groups, selected, onSelect, onAddRoom, readOnly }: { groups: ListGroup[]; selected?: string; onSelect(urn: string): void; onAddRoom(): void; readOnly: boolean }) {
  return <ListRows label="Surfaces" groups={groups} selected={selected} onSelect={onSelect}
    empty={<div className="ds-state ds-state--empty ds-state--compact"><p className="ds-state__text">No surfaces yet.</p>{!readOnly && <Button size="sm" variant="primary" onClick={onAddRoom}>Add a room by hand</Button>}</div>} />;
}

const PRODUCT_KINDS = ProductKindSchema.options;

export function ProductCatalog({ products, surface, readOnly, onPick, onAdd }: { products: ProductRec[]; surface?: string; readOnly: boolean; onPick(id: string): void; onAdd(p: Record<string, unknown>): void }) {
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<{ name: string; kind: ProductKind; L: string; W: string } | null>(null);
  const q = query.trim().toLowerCase();
  const items = products.filter(p => !q || p.name.toLowerCase().includes(q)).map(p => ({
    id: p.id, title: p.name, testId: `cl-product-${p.id}`,
    subtitle: `${p.length_mm && p.width_mm ? `${p.length_mm} × ${p.width_mm} mm` : productKindName(p.kind)}${p.source === 'library' ? ' · from the catalog part' : ' · this part only'}`,
    thumb: <span className="cl-swatch" style={{ background: p.color }} />,
  }));
  return <div className="cl-catalog">
    <CatalogGrid label="Finishes" items={items} query={query} onQuery={setQuery} onPick={id => { if (!readOnly && surface) onPick(id); }}
      hint={surface ? `Click a product to lay it on ${surface}.` : 'Add a room or a wall first, then click a product to lay it.'} />
    {!readOnly && (form ? <form className="cl-form" onSubmit={e => {
      e.preventDefault();
      const id = productSlug(form.name) || `p${products.length + 1}`;
      const L = Number(form.L.replace(',', '.')), Wd = Number(form.W.replace(',', '.'));
      onAdd({ id, name: form.name.trim() || id, kind: form.kind, ...(L > 0 && Wd > 0 ? { length_mm: L, width_mm: Wd } : {}) });
      setForm(null);
    }}>
      <Input label="Name" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
      <Select label="Kind" value={form.kind} onChange={v => setForm({ ...form, kind: v as ProductKind })} options={PRODUCT_KINDS.map(k => ({ value: k, label: productKindName(k) }))} />
      <Input label="Length (mm)" inputMode="decimal" value={form.L} onChange={e => setForm({ ...form, L: e.target.value })} />
      <Input label="Width (mm)" inputMode="decimal" value={form.W} onChange={e => setForm({ ...form, W: e.target.value })} />
      <div className="cl-acts"><Button size="sm" type="button" onClick={() => setForm(null)}>Cancel</Button><Button size="sm" variant="primary" type="submit">Add product</Button></div>
    </form> : <Button size="sm" onClick={() => setForm({ name: '', kind: 'tile', L: '600', W: '300' })}>New product…</Button>)}
  </div>;
}
