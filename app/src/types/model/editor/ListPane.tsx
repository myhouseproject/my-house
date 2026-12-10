// List pane of the building model (ux-v2 spec §6, plan S4a): the model's own elements (roofs, slabs, stairs, railings) and the
// rooms of every level, one key value per row. Selecting a row selects the element and frames it in 3D – the
// keyboard path into the canvas.
import { fmtNum } from '../../../sdk';
import { ListRows, StateView, type ListGroup } from '../../../sdk/ui/kit';

export interface ModelListItem { urn: string; id: string; label: string; value?: string }
export function ModelList({ roofs, slabs, stairs, railings = [], posts = [], rooms, selected, locale, onSelect, onAddRoof }: {
  roofs: ModelListItem[]; slabs: ModelListItem[]; stairs: ModelListItem[]; railings?: ModelListItem[]; posts?: ModelListItem[]; rooms: (ModelListItem & { area: number })[];
  selected: string | null; locale: 'pl' | 'en'; onSelect(urn: string): void; onAddRoof?(): void;
}) {
  const row = (x: ModelListItem) => ({ id: x.urn, label: x.label, value: x.value, testId: `me-row-${x.id}` });
  const groups: ListGroup[] = [
    { id: 'roofs', label: 'Roofs', rows: roofs.map(row) },
    { id: 'slabs', label: 'Slabs', rows: slabs.map(row) },
    { id: 'stairs', label: 'Stairs', rows: stairs.map(row) },
    { id: 'railings', label: 'Railings', rows: railings.map(row) },
    { id: 'posts', label: 'Posts', rows: posts.map(row) },
    { id: 'rooms', label: 'Rooms', rows: rooms.map(r => ({ ...row(r), value: `${fmtNum(r.area, locale, 1)} m²` })) },
  ].filter(g => g.rows.length);
  if (!groups.length) return <StateView kind="empty" compact text="Nothing in the model yet. Connect a floor plan, then add the roof."
    primary={onAddRoof ? { label: 'Add the roof', onClick: onAddRoof } : undefined} />;
  return <ListRows label="Building model" groups={groups} selected={selected} onSelect={onSelect} />;
}
