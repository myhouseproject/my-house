// Cost estimate editor: the priced lines are the canvas (one table grouped by the item they come from); a price is
// typed straight into its cell. Your own lines (labour, transport…) and the VAT rate live in Properties.
import { useEffect, useMemo, useRef, useState } from 'react';
import './commands.impl';   // the command bodies (lazy chunk) are always there while the editor is open
import './costs.css';
import type { EditorProps, Json } from '../../sdk';
import { frameOf, readPart, useEditorChrome } from '../../sdk';
import { Button, Input, PropsSection, Select, StateView } from '../../sdk/ui/kit';
import { estimate, unitText, type CostRow, type PriceFrom } from './compute';
import { CostsPart, PART, UNITS, VAT_RATES, type ExtraLine } from './model';

const ICON = {
  add: 'M12 5v14M5 12h14',
  vat: 'M19 5 5 19M7 7h.01M17 17h.01',
  export: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
  props: 'M4 6h16M4 12h10M4 18h7',
};
const FROM: Record<PriceFrom, string> = { yours: 'Your price', catalog: 'Catalogue', estimate: 'Typical price', none: 'No price yet' };
const money = (v: number) => new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const parseNum = (s: string): number | null => { const t = s.replace(/\s/g, '').replace(',', '.'); if (!t) return null; const v = Number(t); return Number.isFinite(v) && v >= 0 ? v : NaN; };

function download(name: string, data: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + data], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** CSV for Excel: one row per line, then net, VAT and gross. */
export function toCsv(rows: CostRow[], nameOf: (id: string) => string, e: { net: number; vat: number; gross: number }, vatRate: number): string {
  const esc = (s: string) => (/[,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const n = (v: number | null) => (v === null ? '' : v.toFixed(2));
  const out = ['From,Item,Product,Supplier,Qty,Unit,Unit price (net PLN),Total (net PLN),Price from'];
  for (const r of rows.filter(x => !x.excluded)) out.push([r.extra ? 'Your lines' : nameOf(r.source), r.item, r.product, r.supplier, n(r.qty), unitText(r.unit), n(r.price), n(r.price === null ? null : r.total), FROM[r.from]].map(x => esc(String(x))).join(','));
  out.push(`,Total (net),,,,,,${e.net.toFixed(2)},`, `,VAT ${Math.round(vatRate * 100)}%,,,,,,${e.vat.toFixed(2)},`, `,Total (gross),,,,,,${e.gross.toFixed(2)},`);
  return out.join('\n');
}

/** A number typed into a cell: Enter or leaving it saves; Esc restores; empty = back to the listed price. */
function PriceCell({ value, placeholder, label, onSave, disabled }: { value: number | null; placeholder: string; label: string; onSave(v: number | null): void; disabled: boolean }) {
  const shown = value === null ? '' : value.toFixed(2);
  const [text, setText] = useState(shown), typed = useRef(false);
  useEffect(() => { if (!typed.current) setText(shown); }, [shown]);
  const bad = Number.isNaN(parseNum(text));
  return <input className={`co-price${bad ? ' is-bad' : ''}`} inputMode="decimal" aria-label={label} aria-invalid={bad || undefined} value={text} placeholder={placeholder} disabled={disabled}
    onFocus={e => e.currentTarget.select()}
    onChange={e => { typed.current = true; setText(e.target.value); }}
    onBlur={() => { const v = parseNum(text); typed.current = false; if (Number.isNaN(v)) { setText(shown); return; } if (text !== shown) onSave(v); }}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); typed.current = false; setText(shown); } }} />;
}

export default function CostsEditor(props: EditorProps) {
  const { component, inputs, dispatch, project } = props;
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const part = CostsPart.parse(readPart<CostsPart>(component.parts, PART) ?? {});
  const e = useMemo(() => estimate(part, inputs), [part, inputs]);
  const run = (type: string, payload: unknown, label?: string) => { if (!ro) dispatch(type, payload as Json, label ? { label } : undefined); };
  const nameOf = (id: string) => project.components[id]?.component.name ?? id;
  const groups = useMemo(() => {
    const m = new Map<string, CostRow[]>();
    for (const r of e.rows) { const k = r.extra ? '' : r.source; (m.get(k) ?? m.set(k, []).get(k)!).push(r); }
    return [...m.entries()].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : 0));
  }, [e.rows]);
  const fileName = `${component.component.name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() || 'cost-estimate'}.csv`;
  const exportCsv = () => { download(fileName, toCsv(e.rows, nameOf, e, part.vat)); frame?.report?.(`Exported ${e.rows.length} lines to ${fileName}`); };
  const vatPct = Math.round(part.vat * 100);
  const READ_ONLY = { reason: 'This item is open for viewing. Switch to Edit to change it.' };
  const empty = !e.rows.length ? { reason: 'There are no lines to export yet.' } : undefined;

  useEditorChrome(props, () => ({
    tabs: [{ id: 'costs', label: 'Estimate', commands: [
      { id: 'costs.addLine', label: 'Add a line', icon: ICON.add, keywords: ['labour', 'transport', 'own line', 'robocizna'], run: () => frame?.openPane?.('props'), ...(ro ? { disabled: READ_ONLY } : {}) },
      { id: 'costs.vat', label: `VAT ${vatPct}%`, icon: ICON.vat, kind: 'menu', keywords: ['tax', 'vat rate'], ...(ro ? { disabled: READ_ONLY } : {}),
        items: VAT_RATES.map(r => ({ id: `costs.vat-${Math.round(r * 100)}`, label: `${Math.round(r * 100)}%`, icon: ICON.vat, active: r === part.vat, run: () => run('costs.setVat', { rate: r }) })) },
    ] }],
    trailing: [{ id: 'costs.export', label: 'Export to Excel (CSV)', icon: ICON.export, keywords: ['csv', 'excel', 'xlsx', 'download'], run: exportCsv, ...(empty ? { disabled: empty } : {}) }],
    panes: { props: { subtitle: 'Cost estimate', render: c => <CostsProps part={part} readOnly={ro || c.readOnly} run={run} e={e} /> } },
    status: {
      hint: !e.rows.length ? 'Connect items with quantities, or add your own lines in Properties.' : e.unpriced ? 'Type a unit price into an empty cell to count that line.' : 'Click a price to change it. Leave it empty to use the listed price again.',
      facts: [{ id: 'net', text: `Net ${money(e.net)} PLN` }, { id: 'gross', text: `Gross ${money(e.gross)} PLN` }, ...(e.unpriced ? [{ id: 'unpriced', text: `${e.unpriced} without a price`, tone: 'warning' as const }] : [])],
    },
    canvasSummary: `Cost estimate: ${e.rows.length} lines, net ${money(e.net)} PLN, gross ${money(e.gross)} PLN`,
    elementLabel: urn => e.rows.find(r => r.key === urn)?.item,
  }));

  return (
    <div className="co" data-canvas-focus="" tabIndex={-1} role="region" aria-label="Cost estimate">
      <div className="co-sum" role="group" aria-label="Totals">
        <div className="co-card"><span>Total (net)</span><strong>{money(e.net)} PLN</strong></div>
        <div className="co-card"><span>VAT {vatPct}%</span><strong>{money(e.vat)} PLN</strong></div>
        <div className="co-card is-main"><span>Total (gross)</span><strong>{money(e.gross)} PLN</strong></div>
        {e.unpriced > 0 && <div className="co-card is-warn"><span>Without a price</span><strong>{e.unpriced} {e.unpriced === 1 ? 'line' : 'lines'}</strong></div>}
      </div>
      {!e.rows.length
        ? <StateView kind="empty" title="No lines yet" text="This estimate prices the quantities of the items it is connected to: kitchen, furniture, finishes, lights, plumbing. Add one of those to the workspace, or add your own lines (labour, transport) in Properties." />
        : <table className="co-grid">
          <thead><tr><th scope="col">Count</th><th scope="col">Item</th><th scope="col">Product</th><th scope="col" className="r">Qty</th><th scope="col">Unit</th><th scope="col" className="r">Unit price (net PLN)</th><th scope="col">Price from</th><th scope="col" className="r">Total (net PLN)</th></tr></thead>
          {groups.map(([src, rows]) => {
            const sub = rows.reduce((a, r) => a + r.total, 0);
            return <tbody key={src || 'own'}>
              <tr className="co-group"><th scope="rowgroup" colSpan={7}>{src ? nameOf(src) : 'Your lines'}</th><td className="r num">{money(sub)}</td></tr>
              {rows.map(r => <tr key={r.key} className={r.excluded ? 'is-out' : r.price === null ? 'is-unpriced' : undefined}>
                <td>{r.extra
                  ? <Button size="sm" variant="ghost" disabled={ro} onClick={() => run('costs.putLine', { id: r.key, remove: true }, `Remove ${r.item}`)} aria-label={`Remove ${r.item}`}>Remove</Button>
                  : <input type="checkbox" checked={!r.excluded} disabled={ro} aria-label={`Count ${r.item}`} onChange={ev => run('costs.setPrice', { key: r.key, excluded: !ev.target.checked })} />}</td>
                <td>{r.item}</td>
                <td>{r.product}{r.supplier ? <span className="co-sup"> · {r.supplier}</span> : null}</td>
                <td className="r num">{r.qty.toLocaleString('en-GB', { maximumFractionDigits: 2 })}</td>
                <td>{unitText(r.unit)}</td>
                <td className="r">{r.extra
                  ? <PriceCell value={r.price} placeholder="0.00" label={`Unit price of ${r.item}`} disabled={ro} onSave={v => run('costs.putLine', { id: r.key, price: v ?? 0 })} />
                  : <PriceCell value={r.from === 'yours' ? r.price : null} placeholder={r.price === null ? 'type a price' : money(r.price)} label={`Unit price of ${r.item}`} disabled={ro || r.excluded}
                    onSave={v => run('costs.setPrice', { key: r.key, amount: v }, v === null ? undefined : `Price of ${r.item}`)} />}</td>
                <td className={`co-from is-${r.from}`}>{r.excluded ? 'Left out' : FROM[r.from]}</td>
                <td className="r num">{r.price === null || r.excluded ? '–' : money(r.total)}</td>
              </tr>)}
            </tbody>;
          })}
          <tfoot>
            <tr><th scope="row" colSpan={7}>Total (net)</th><td className="r num">{money(e.net)}</td></tr>
            <tr><th scope="row" colSpan={7}>VAT {vatPct}%</th><td className="r num">{money(e.vat)}</td></tr>
            <tr className="is-main"><th scope="row" colSpan={7}>Total (gross)</th><td className="r num">{money(e.gross)}</td></tr>
          </tfoot>
        </table>}
      {e.skipped > 0 && <p className="co-note">{e.skipped} {e.skipped === 1 ? 'line repeats' : 'lines repeat'} a product in another unit (for example pieces and boxes of the same tile) and {e.skipped === 1 ? 'is' : 'are'} not counted twice.</p>}
    </div>);
}

function CostsProps({ part, readOnly, run, e }: { part: CostsPart; readOnly: boolean; run(type: string, payload: unknown, label?: string): void; e: { rows: CostRow[] } }) {
  const [item, setItem] = useState(''), [unit, setUnit] = useState<ExtraLine['unit']>('lump'), [qty, setQty] = useState('1'), [price, setPrice] = useState('');
  const q = parseNum(qty), p = parseNum(price);
  const ok = !!item.trim() && q !== null && !Number.isNaN(q) && p !== null && !Number.isNaN(p);
  const add = () => { if (!ok) return; run('costs.putLine', { item: item.trim(), unit, qty: q, price: p }, `Add ${item.trim()}`); setItem(''); setPrice(''); setQty('1'); };
  const own = e.rows.filter(r => r.extra).length, yours = Object.keys(part.prices).length;
  return <>
    <PropsSection title="Add a line" tier="main">
      <Input label="What" value={item} placeholder="e.g. Tiling labour" maxLength={120} disabled={readOnly} onChange={ev => setItem(ev.target.value)} onKeyDown={ev => { if (ev.key === 'Enter') add(); }} />
      <Input label="Quantity" inputMode="decimal" value={qty} disabled={readOnly} onChange={ev => setQty(ev.target.value)} />
      <Select label="Unit" value={unit} disabled={readOnly} onChange={v => setUnit(v as ExtraLine['unit'])} options={UNITS.map(u => ({ value: u, label: unitText(u) }))} />
      <Input label="Unit price (net PLN)" inputMode="decimal" value={price} placeholder="0.00" disabled={readOnly} onChange={ev => setPrice(ev.target.value)} onKeyDown={ev => { if (ev.key === 'Enter') add(); }} />
      <Button variant="primary" icon={ICON.add} disabled={readOnly || !ok} onClick={add}>Add line</Button>
    </PropsSection>
    <PropsSection title="Tax" tier="main">
      <Select label="VAT rate" value={String(part.vat)} disabled={readOnly} onChange={v => run('costs.setVat', { rate: Number(v) })} options={VAT_RATES.map(r => ({ value: String(r), label: `${Math.round(r * 100)}%` }))} />
      <p className="co-hint">In Poland, building work on a home up to 300 m² is usually 8%; materials you buy yourself are 23%.</p>
    </PropsSection>
    <PropsSection title="Summary" tier="more">
      <p className="co-hint">{own} of your own {own === 1 ? 'line' : 'lines'}, {yours} {yours === 1 ? 'price' : 'prices'} typed by you. Prices are net, in PLN.</p>
    </PropsSection>
  </>;
}
