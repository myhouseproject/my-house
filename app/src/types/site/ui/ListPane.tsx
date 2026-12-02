// List pane of the site editor (ux-v2 spec §6, §13.2 – the keyboard path into the map): the building, the plots,
// setback lines, background layers and the surroundings by kind. Selecting the building or a plot selects it and
// shows it on the map; layers and surroundings open their Properties section.
import type { SitePart } from '../model';
import { ListRows, StateView, type ListGroup } from '../../../sdk/ui/kit';

const KIND: Record<string, string> = { building: 'Buildings', road: 'Roads', tree: 'Trees', utility: 'Utilities', water: 'Water', fence: 'Fences', landuse: 'Land use', annotation: 'Notes', other: 'Other' };

export function listGroups(p: SitePart, opts: { hasBuilding: boolean; area(id: string): number | undefined }): ListGroup[] {
  const m2 = (v: number | undefined) => (v === undefined ? undefined : `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(v)} m²`);
  const kinds = [...new Set(p.features.map(f => f.kind))];
  return [
    { id: 'building', label: 'Building', rows: opts.hasBuilding ? [{ id: 'building', label: 'House', value: p.geo ? 'on the map' : 'not placed', testId: 'st-row-building' }] : [] },
    { id: 'plots', label: 'Plots', rows: p.parcels.map(x => ({ id: `parcel:${x.id}`, label: `${x.role === 'own' ? 'Plot' : 'Neighbour plot'} ${x.number ?? x.id}`, value: m2(opts.area(x.id)), testId: `st-row-parcel-${x.id}` })) },
    { id: 'setbacks', label: 'Setback lines', rows: p.setbacks.map(s => ({ id: `setback:${s.id}`, label: s.edges ? `Sides ${s.edges.map(e => e + 1).join(', ')}` : 'All sides', value: `${(s.distance_mm / 1000).toFixed(1)} m` })) },
    { id: 'layers', label: 'Background layers', rows: p.layers.map(l => ({ id: `layer:${l.id}`, label: l.title, value: l.visible ? 'shown' : 'hidden' })) },
    { id: 'context', label: 'Surroundings', rows: kinds.map(k => ({ id: `kind:${k}`, label: KIND[k] ?? k, value: String(p.features.filter(f => f.kind === k).length) })) },
  ].filter(g => g.rows.length);
}

export function SiteList({ part, hasBuilding, area, selected, onSelect, onStart }: {
  part: SitePart; hasBuilding: boolean; area(id: string): number | undefined; selected: string | null; onSelect(id: string): void; onStart?(): void;
}) {
  const groups = listGroups(part, { hasBuilding, area });
  if (!groups.length) return <StateView kind="empty" compact text="Nothing on the site yet. Draw the plot or find it on the map." primary={onStart ? { label: 'Draw the plot', onClick: onStart, testId: 'st-list-draw' } : undefined} />;
  return <ListRows label="Everything on the site" groups={groups} selected={selected} onSelect={onSelect} />;
}
