// List pane of the floor plan (ux-v2 spec §6, §13.2 – the keyboard path into the canvas): everything on the plan
// grouped by kind with counts – Rooms (area), Windows and Doors ("O1, Living room" · width × height), Walls (length) –
// with a search field. Selecting a row selects the element and reveals it on the drawing.
import { useState } from 'react';
import type { PlanSolution } from '../../../kernel/api';
import { fmtNum } from '../../../sdk';
import { ListRows, SearchBox, StateView, type ListGroup } from '../../../sdk/ui/kit';

/** Groups of the List pane (exported for tests). `q` filters by id, name, kind and rooms. */
export function listGroups(sol: PlanSolution, locale: 'pl' | 'en', q = ''): ListGroup[] {
  const cm = (mm: number) => fmtNum(Math.round(mm / 10), locale, 0);
  const roomName = new Map(sol.rooms.map(r => [r.id, r.name || r.id]));
  const match = (...xs: (string | undefined)[]) => !q.trim() || xs.some(x => x?.toLowerCase().includes(q.trim().toLowerCase()));
  const opening = (kind: 'window' | 'door' | 'other') => sol.openings
    .filter(o => (kind === 'other' ? o.kind !== 'window' && o.kind !== 'door' : o.kind === kind))
    .map(o => ({ o, where: o.rooms.map(r => roomName.get(r) ?? r).join(', ') }))
    .filter(({ o, where }) => match(o.id, where, o.kind))
    .map(({ o, where }) => ({ id: o.id, label: where ? `${o.id}, ${where}` : o.id, value: kind === 'door' ? cm(o.width.v) : `${cm(o.width.v)} × ${cm(o.head.v - o.sill.v)}`, testId: `fp-row-${o.id}` }));
  return [
    { id: 'rooms', label: 'Rooms', rows: sol.rooms.filter(r => match(r.id, r.name, 'room')).map(r => ({ id: r.id, label: r.name || r.id, value: `${fmtNum(r.area_m2.v, locale, 2)} m²`, testId: `fp-row-${r.id}` })) },
    { id: 'windows', label: 'Windows', rows: opening('window') },
    { id: 'doors', label: 'Doors', rows: opening('door') },
    { id: 'openings', label: 'Other openings', rows: opening('other') },
    { id: 'walls', label: 'Walls', rows: sol.walls.filter(w => match(w.id, w.kind, 'wall')).map(w => ({ id: w.id, label: w.id, value: `${fmtNum(w.length.v, locale, 0)} mm`, testId: `fp-row-${w.id}` })) },
  ];
}

export function PlanList({ sol, locale, selected, onSelect, onDelete, onDraw }: { sol: PlanSolution; locale: 'pl' | 'en'; selected: string | null; onSelect(id: string): void; onDelete?(id: string): void; onDraw?(): void }) {
  const [q, setQ] = useState('');
  const groups = listGroups(sol, locale, q);
  const empty = !sol.rooms.length && !sol.walls.length && !sol.openings.length;
  if (empty) return <StateView kind="empty" compact text="Nothing drawn yet." primary={onDraw ? { label: 'Draw walls', onClick: onDraw, testId: 'fp-list-draw' } : undefined} />;
  return <div className="fp-list">
    <SearchBox label="Search the plan" placeholder="Search rooms, windows, doors…" value={q} onChange={setQ} />
    <ListRows label="Elements of the plan" groups={groups} selected={selected} onSelect={onSelect} onDelete={onDelete}
      empty={<StateView kind="empty" compact text={`Nothing matches "${q}".`} primary={{ label: 'Clear search', onClick: () => setQ('') }} />} />
  </div>;
}
