// Properties pane of the tile layout (ux-v2 spec §5–§6; was the editor's own right column `cl-right`). The subject is
// the surface on the drawing:
//   main       Band (when several) · Finish · Tile length · Tile width · Pattern · Grout joint   (≤ 6, Basic)
//              then a fact block: what to order (units, waste %, packs) and how the layout splits
//   more       product, orientation, rotation, joint colour, start point (u, v + centre / corner), band heights and
//              split, kind-specific fields (paint colour, wallpaper, slats, ceiling, floor build-up), skirting and
//              trims, the minimum cut rule
//   technical  band and surface ids, start point in surface coordinates, the quantity derivation (Pro)
// A surface without a finish shows the first step: "Lay tiles".
import { useState } from 'react';
import type { P } from '../../../kernel/tiles';
import { bboxOf } from '../../../kernel/tiles';
import { Button, Checkbox, FieldHeader, FieldList, FieldRow, Input, NumberField, PropsSection, Select, StateView } from '../../../sdk/ui/kit';
import type { ProductQuantity, ProductRec, SurfaceRec } from '../engine';
import { findProduct } from '../engine';
import type { BandDesign, SurfaceDesign } from '../model';
import { isGenericSized } from '../model';
import { BAND_KINDS, bandKindName, isPieceKind, surfaceKindWord, unitName } from './names';

/** Field marker focused by ribbon commands ("Pattern", "Grout", "Tile size"). */
export const FOCUS_ATTR = 'data-cl-focus';
export const DEFAULT_TILE: [number, number] = [600, 600];

export interface ClPropsInput {
  rec: SurfaceRec;
  design?: SurfaceDesign;
  band?: BandDesign;
  products: ProductRec[];
  patterns: readonly { id: string; name: { pl: string; en: string } }[];
  quantity?: ProductQuantity;
  minCut: { fraction?: number; mm?: number };
  readOnly: boolean;
  mode: 'basic' | 'pro';
  onBand(id: string): void;
  onEdit(patch: Partial<BandDesign>): void;
  onTileSize(length: number, width: number, replace?: boolean): void;
  onOrigin(o: P): void;
  onCentre(mode: 'tile' | 'joint'): void;
  onSplit(at: number): void;
  onRemoveBand(id: string): void;
  onSkirting(product: string | null): void;
  onTrims(payload: Record<string, unknown>): void;
  onRules(mc: { fraction?: number; mm?: number }): void;
  onCatalog(): void;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const fmt = (x: number, d = 2) => x.toLocaleString('en-GB', { maximumFractionDigits: d });

export function propsSubtitle(rec: SurfaceRec | undefined): string {
  return rec ? `${surfaceKindWord(rec.kind)} shown on the drawing` : 'The tile layout itself – no surface yet';
}

export function ClProps(p: ClPropsInput) {
  const { rec, design, band, readOnly } = p;
  if (!design || !band) return <>
    <FieldHeader title={rec.name} kind={surfaceKindWord(rec.kind)} />
    <StateView kind="empty" compact text="This surface has no finish yet. Lay tiles to start a layout, or pick a product in the Catalog."
      primary={readOnly ? undefined : { label: `Lay tiles ${DEFAULT_TILE[0]} × ${DEFAULT_TILE[1]} mm`, onClick: () => p.onTileSize(DEFAULT_TILE[0], DEFAULT_TILE[1]), testId: 'cl-lay-tiles' }}
      secondary={readOnly ? undefined : { label: 'Open the Catalog', onClick: p.onCatalog }} />
  </>;
  const prod = findProduct(p.products, band.product);
  const generic = prod?.source === 'local' && isGenericSized(prod.id);
  const word = ({ tiles: 'Tile', boards: 'Board', panel: 'Panel', veneer: 'Piece' } as Record<string, string>)[band.kind] ?? 'Tile';
  const piece = isPieceKind(band.kind);
  const b = bboxOf(rec.outline);
  const wall = rec.kind !== 'floor' && rec.kind !== 'ceiling';
  const focus = (f: string) => ({ [FOCUS_ATTR]: f });
  return <>
    <FieldHeader title={rec.name} kind={`${surfaceKindWord(rec.kind)} · ${bandKindName(band.kind)}`} />
    <PropsSection tier="main">
      {design.bands.length > 1 && <Select label="Band" value={band.id} disabled={false} onChange={p.onBand}
        options={[...design.bands].reverse().map(x => ({ value: x.id, label: `${x.id} · ${bandKindName(x.kind)} (${fmt(Math.max(x.from_mm, b[1]) / 10, 0)}–${fmt(Math.min(x.to_mm, b[3]) / 10, 0)} cm)` }))} />}
      <Select label="Finish" value={band.kind} disabled={readOnly} onChange={v => p.onEdit({ kind: v as BandDesign['kind'] })} options={BAND_KINDS.map(k => ({ value: k, label: bandKindName(k) }))} />
      {piece ? <>
        {!prod || generic ? <>
          <NumberField label={`${word} length`} value={prod?.length_mm ?? null} emptyText="no product" unit="mm" min={20} max={4000} readOnly={readOnly} data-testid="cl-tile-length" {...focus('length')}
            onCommit={v => p.onTileSize(v, prod?.width_mm ?? v)} />
          <NumberField label={`${word} width`} value={prod?.width_mm ?? null} emptyText="no product" unit="mm" min={20} max={4000} readOnly={readOnly} data-testid="cl-tile-width" {...focus('width')}
            onCommit={v => p.onTileSize(prod?.length_mm ?? v, v)} />
        </> : <>
          <FieldRow label={`${word} size`} value={prod.length_mm && prod.width_mm ? `${prod.length_mm} × ${prod.width_mm} mm · ${prod.name}` : prod.name} />
          <Button size="sm" disabled={readOnly || !prod.length_mm} data-testid="cl-replace-size" {...focus('length')}
            title={`${prod.name} keeps its own size, price and pack. This swaps it for a plain piece you can resize.`}
            onClick={() => p.onTileSize(prod.length_mm ?? DEFAULT_TILE[0], prod.width_mm ?? DEFAULT_TILE[1], true)}>Replace with a plain {prod.length_mm ?? DEFAULT_TILE[0]} × {prod.width_mm ?? DEFAULT_TILE[1]} mm piece</Button>
        </>}
        <div {...focus('pattern')}><Select label="Pattern" value={band.pattern} disabled={readOnly} onChange={v => p.onEdit({ pattern: v })}
          options={p.patterns.map(q => ({ value: q.id, label: q.name.en }))} /></div>
        <NumberField label="Grout joint" value={band.joint.width_mm} unit="mm" min={0} max={30} step={0.5} readOnly={readOnly} {...focus('joint')}
          onCommit={v => p.onEdit({ joint: { ...band.joint, width_mm: v } })} />
      </> : <>
        <Select label="Product" value={band.product ?? ''} disabled={readOnly} placeholder="— none —" onChange={v => p.onEdit({ product: v || undefined })}
          options={p.products.map(q => ({ value: q.id, label: q.name }))} />
        {band.kind === 'paint' && <NumberField label="Coats" kind="number" value={band.coats ?? 2} min={1} max={5} readOnly={readOnly} onCommit={v => p.onEdit({ coats: Math.round(v) })} />}
      </>}
    </PropsSection>
    <QuantityFacts q={p.quantity} />
    <PropsSection tier="more" kind="cladding-band" marked={band.rotationDeg !== 0 || band.orientation !== 'horizontal'}>
      {piece && <Select label="Product" value={band.product ?? ''} disabled={readOnly} placeholder="— none —" onChange={v => p.onEdit({ product: v || undefined })}
        options={p.products.map(q => ({ value: q.id, label: q.name }))} />}
      {piece && <>
        <Select label="Orientation" value={band.orientation} disabled={readOnly} onChange={v => p.onEdit({ orientation: v as 'horizontal' | 'vertical' })}
          options={[{ value: 'horizontal', label: 'Long side horizontal' }, { value: 'vertical', label: 'Long side vertical' }]} />
        <NumberField label="Rotation" kind="number" unit="°" value={band.rotationDeg} min={-360} max={360} readOnly={readOnly} onCommit={v => p.onEdit({ rotationDeg: v })} />
        <Input label="Joint colour" type="color" value={band.joint.color} disabled={readOnly} onChange={e => p.onEdit({ joint: { ...band.joint, color: e.target.value } })} />
        <NumberField label="Start point from the corner, along" value={r1(band.origin[0] - b[0])} unit="mm" readOnly={readOnly} onCommit={v => p.onOrigin([b[0] + v, band.origin[1]])} />
        <NumberField label="Start point from the corner, up" value={r1(band.origin[1] - b[1])} unit="mm" readOnly={readOnly} onCommit={v => p.onOrigin([band.origin[0], b[1] + v])} />
        <div className="cl-acts">
          <Button size="sm" disabled={readOnly} onClick={() => p.onCentre('tile')}>Tile on the centre line</Button>
          <Button size="sm" disabled={readOnly} onClick={() => p.onCentre('joint')}>Joint on the centre line</Button>
          <Button size="sm" disabled={readOnly} onClick={() => p.onOrigin([b[0], b[1]])}>From the corner</Button>
        </div>
        <p className="ds-hint">On the drawing, drag the start point handle (it snaps to edges, axes and points; hold Shift to place it freely) or use the arrow keys: 1 mm, Shift 10 mm, Alt 0.1 mm.</p>
        {band.kind === 'boards' && <Select label="Board direction" value={band.direction ?? 'u'} disabled={readOnly} onChange={v => p.onEdit({ direction: v as 'u' | 'v' })}
          options={[{ value: 'u', label: 'Along the surface' }, { value: 'v', label: 'Across the surface' }]} />}
      </>}
      {wall && <>
        <NumberField label="Band from" value={Math.max(r1(band.from_mm), r1(b[1]))} unit="mm" readOnly={readOnly} onCommit={v => p.onEdit({ from_mm: v })} />
        <NumberField label="Band to" value={Math.min(r1(band.to_mm), r1(b[3]))} unit="mm" readOnly={readOnly} onCommit={v => p.onEdit({ to_mm: v })} />
        <SplitField readOnly={readOnly} onSplit={p.onSplit} />
        {design.bands.length > 1 && <Button size="sm" disabled={readOnly} onClick={() => p.onRemoveBand(band.id)}>Remove band {band.id}</Button>}
      </>}
      <KindFields band={band} readOnly={readOnly} onEdit={p.onEdit} floor={rec.kind === 'floor'} />
      {rec.kind === 'floor' && <Select label="Skirting" value={design.skirting?.product ?? ''} disabled={readOnly} placeholder="none" onChange={v => p.onSkirting(v || null)}
        options={p.products.filter(q => q.kind === 'skirting').map(q => ({ value: q.id, label: q.name }))} />}
      <TrimFields rec={rec} design={design} products={p.products} readOnly={readOnly} onTrims={p.onTrims} />
      {piece && <>
        <NumberField label="Narrowest allowed cut" value={p.minCut.mm ?? 0} unit="mm" min={0} max={2000} readOnly={readOnly} onCommit={v => p.onRules({ ...p.minCut, mm: v })} />
        <Select label="…or as a part of the tile" value={String(p.minCut.fraction ?? 0)} disabled={readOnly} onChange={v => p.onRules({ ...p.minCut, fraction: Number(v) })}
          options={[[0, 'no rule'], [0.25, 'a quarter'], [1 / 3, 'a third'], [0.5, 'a half']].map(([v, l]) => ({ value: String(v), label: String(l) }))} />
      </>}
    </PropsSection>
    <PropsSection tier="technical" mode={p.mode}>
      <FieldList className="ds-flist" rows={[
        ['Surface', rec.urn],
        ['Band', `${band.id} (${r1(band.from_mm)} to ${r1(band.to_mm)} mm)`],
        ['Start point (u, v)', `${r1(band.origin[0])}, ${r1(band.origin[1])} mm`],
        ['Product id', band.product ?? '—'],
        ...(p.quantity ? [['How the order was counted', p.quantity.derivation] as [string, string]] : []),
      ]} />
    </PropsSection>
  </>;
}

/** What to order for the band's product, always with units and the waste allowance. */
function QuantityFacts({ q }: { q?: ProductQuantity }) {
  if (!q) return null;
  const rows: [string, string][] = q.tiles ? [
    ['Order', `${q.qty} pcs${q.boxes !== undefined ? ` · ${q.boxes} packs` : ''}`],
    ['Waste allowance', `${fmt(q.wastePct, 1)}%`],
    ['In the layout', `${q.tiles.fullPieces} full + ${q.tiles.cutPieces} cut${q.tiles.reused ? ` (${q.tiles.reused} from offcuts)` : ''}`],
    ['Area', `${fmt(q.area_m2)} m²`],
  ] : [
    ['Order', `${fmt(q.qty)} ${unitName(q.unit)}${q.boxes !== undefined ? ` · ${q.boxes} packs` : ''}`],
    ['Waste allowance', `${fmt(q.wastePct, 1)}%`],
    ['Area', `${fmt(q.area_m2)} m²`],
  ];
  return <section className="cl-facts" aria-label={`Quantities of ${q.name}`} data-testid="cl-qty">
    <h3 className="ds-props__title">Quantities · {q.name}{q.scope.length > 1 ? ` (${q.scope.length} surfaces)` : ''}</h3>
    <FieldList className="ds-flist" rows={rows} />
  </section>;
}

function SplitField({ readOnly, onSplit }: { readOnly: boolean; onSplit(at: number): void }) {
  const [at, setAt] = useState(1200);
  return <div className="cl-split">
    <NumberField label="Split the band at height" value={at} unit="mm" min={1} readOnly={readOnly} onCommit={setAt} />
    <Button size="sm" disabled={readOnly} onClick={() => onSplit(at)}>Tiles below, paint above</Button>
  </div>;
}

function KindFields({ band, readOnly, onEdit, floor }: { band: BandDesign; readOnly: boolean; onEdit(p: Partial<BandDesign>): void; floor: boolean }) {
  const m = band.module, c = band.ceiling;
  const colour = band.kind === 'paint' || band.kind === 'plaster' || band.kind === 'resin';
  return <>
    {colour && <>
      <Select label="Colour system" value={band.colour?.system ?? ''} disabled={readOnly} placeholder="—"
        onChange={v => onEdit({ colour: v ? { system: v as 'NCS', code: band.colour?.code ?? '-', ...(band.colour?.hex ? { hex: band.colour.hex } : {}) } : undefined })}
        options={['NCS', 'RAL', 'manufacturer', 'hex'].map(x => ({ value: x, label: x === 'manufacturer' ? 'Manufacturer code' : x }))} />
      {band.colour && <Input label="Colour code" defaultValue={band.colour.code} disabled={readOnly} onBlur={e => e.target.value && e.target.value !== band.colour!.code && onEdit({ colour: { ...band.colour!, code: e.target.value } })} />}
      <Checkbox label="Primer first" checked={!!band.primer} disabled={readOnly} onChange={v => onEdit({ primer: v })} />
    </>}
    {band.kind === 'wallpaper' && <>
      <NumberField label="Roll width" value={m?.width_mm ?? 530} unit="mm" min={100} readOnly={readOnly} onCommit={v => onEdit({ module: { ...m, width_mm: v } })} />
      <NumberField label="Pattern repeat" value={m?.repeat_mm ?? 0} unit="mm" min={0} readOnly={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 530, ...m, repeat_mm: v } })} />
      <Select label="Match" value={m?.match ?? 'straight'} disabled={readOnly} onChange={v => onEdit({ module: { width_mm: m?.width_mm ?? 530, ...m, match: v as 'straight' } })}
        options={[{ value: 'straight', label: 'Straight' }, { value: 'offset', label: 'Offset' }, { value: 'random', label: 'Random' }]} />
    </>}
    {band.kind === 'slats' && <>
      <NumberField label="Slat width" value={m?.width_mm ?? 30} unit="mm" min={5} readOnly={readOnly} onCommit={v => onEdit({ module: { ...m, width_mm: v } })} />
      <NumberField label="Gap" value={m?.gap_mm ?? 15} unit="mm" min={0} readOnly={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 30, ...m, gap_mm: v } })} />
      <NumberField label="Slat length" value={m?.length_mm ?? 2700} unit="mm" min={100} readOnly={readOnly} onCommit={v => onEdit({ module: { width_mm: m?.width_mm ?? 30, ...m, length_mm: v } })} />
    </>}
    {band.kind === 'ceiling' && <>
      <Select label="Ceiling system" value={c?.system ?? 'plasterboard'} disabled={readOnly} onChange={v => onEdit({ ceiling: { ...c, system: v as 'plasterboard' } })}
        options={[['plasterboard', 'Plasterboard'], ['suspended', 'Suspended grid'], ['stretch', 'Stretch'], ['slats', 'Slats'], ['acoustic', 'Acoustic']].map(([v, l]) => ({ value: v, label: l }))} />
      <NumberField label="Drop" value={c?.drop_mm ?? 0} unit="mm" min={0} readOnly={readOnly} onCommit={v => onEdit({ ceiling: { system: c?.system ?? 'plasterboard', ...c, drop_mm: v } })} />
      <NumberField label="Access hatches" kind="number" value={c?.hatches ?? 0} min={0} readOnly={readOnly} onCommit={v => onEdit({ ceiling: { system: c?.system ?? 'plasterboard', ...c, hatches: Math.round(v) } })} />
    </>}
    {floor && <div className="cl-layers" role="group" aria-label="Floor build-up, bottom up">
      <span className="ds-label">Floor build-up (bottom up): +{(band.layers ?? []).reduce((a, l) => a + l.thickness_mm, 0)} mm above the slab</span>
      {(band.layers ?? []).map((l, i) => <div key={i} className="cl-layer">
        <NumberField label={l.material} value={l.thickness_mm} unit="mm" min={0} readOnly={readOnly} onCommit={v => onEdit({ layers: (band.layers ?? []).map((x, j) => (j === i ? { ...x, thickness_mm: v } : x)) })} />
        <Button size="sm" variant="ghost" disabled={readOnly} aria-label={`Remove layer ${l.material}`} onClick={() => onEdit({ layers: (band.layers ?? []).filter((_, j) => j !== i) })}>Remove</Button>
      </div>)}
      <div className="cl-acts">{([['Screed', 50], ['Insulation', 50], ['Underfloor heating', 0], ['Membrane', 0], ['Waterproofing', 2], ['Adhesive', 5]] as const).map(([m2, th]) =>
        <Button key={m2} size="sm" disabled={readOnly} onClick={() => onEdit({ layers: [...(band.layers ?? []), { material: m2, thickness_mm: th }] })}>+ {m2}</Button>)}</div>
    </div>}
  </>;
}

function TrimFields({ rec, design, products, readOnly, onTrims }: { rec: SurfaceRec; design: SurfaceDesign; products: ProductRec[]; readOnly: boolean; onTrims(p: Record<string, unknown>): void }) {
  const offered = rec.kind === 'floor' ? (['transition'] as const) : rec.kind === 'ceiling' ? (['cornice'] as const) : (['corner_bead', 'edge'] as const);
  const label = { cornice: 'Cornice', transition: 'Door transitions', corner_bead: 'Corner beads at openings', edge: 'Tile edge profile' } as const;
  const cur = design.trims ?? [];
  const pool = products.filter(q => ['cornice', 'profile', 'skirting'].includes(q.kind));
  if (!pool.length && !cur.length) return null;
  return <>{offered.map(k => <Select key={k} label={label[k]} value={cur.find(x => x.kind === k)?.product ?? ''} disabled={readOnly} placeholder="none"
    onChange={v => onTrims({ trims: [...cur.filter(x => x.kind !== k), ...(v ? [{ kind: k, product: v }] : [])] })}
    options={pool.map(q => ({ value: q.id, label: q.name }))} />)}
    {rec.kind === 'floor' && <NumberField label="Expansion gap" value={design.expansionGap_mm ?? 0} unit="mm" min={0} max={50} readOnly={readOnly} onCommit={v => onTrims({ expansionGap_mm: v })} />}
  </>;
}
