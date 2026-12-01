// Room tool (E15-F03-S01): hover shows the closed loop under the cursor with its approximate area; click places
// the room seed (number = next free, name from the tool options). After placing, typing a name / number renames
// the new room (setRoom). Clicking inside an existing room selects it instead.
import type { DItem, PointerInfo, Pt, Tool, ValueField } from '../../../../sdk/ui';
import { parseNumber, pointInPolygon, rpt } from '../../../../sdk/ui';
import { fmtNum } from '../../../../sdk';
import { regionAt, type Region } from '../loops';
import { nextId, nextRoomNumber } from '../plan';
import type { PlanToolCtx } from './context';
import { T } from './context';

export class RoomTool implements Tool {
  readonly id = 'room';
  private hover: { at: Pt; region: Region | null; inside?: string } | null = null;
  private last: { id: string; number: number; name: string } | null = null;
  private created: string[] = [];
  constructor(private ctx: PlanToolCtx) {}

  hint(l: 'pl' | 'en') {
    const t = (pl: string, en: string) => (l === 'pl' ? pl : en);
    if (this.hover?.inside) return t(`Tu jest już ${this.hover.inside} – kliknij, aby zaznaczyć`, `${this.hover.inside} is already here – click to select`);
    if (this.hover && this.hover.region && !this.hover.region.closed) return t('Obszar nie jest zamknięty ścianami', 'The area is not closed by walls');
    return t('Pomieszczenie · kliknij wewnątrz obszaru zamkniętego ścianami', 'Room · click inside an area closed by walls');
  }
  busy() { return false; }

  private probe(at: Pt) {
    const s = this.ctx.sol(), inside = s.rooms.find(r => pointInPolygon(at, r.polygon))?.id;
    const cell = this.hover?.region?.cell ?? 50;
    if (this.hover && !inside && !this.hover.inside && Math.abs(this.hover.at[0] - at[0]) < cell && Math.abs(this.hover.at[1] - at[1]) < cell) return;
    this.hover = { at, inside, region: inside ? null : regionAt(s, at) };
  }
  move(p: PointerInfo) { this.probe(p.world); }
  up(p: PointerInfo) {
    this.hover = null; this.probe(p.world);
    const h = this.hover!;
    if (h.inside) { this.ctx.select([h.inside]); return; }
    if (!h.region?.closed) { this.ctx.notify(T(this.ctx)('Kliknij wewnątrz obszaru zamkniętego ścianami.', 'Click inside an area closed by walls.')); return; }
    const s = this.ctx.sol(), id = nextId(s, 'R', this.created), number = Math.max(nextRoomNumber(s), ...this.created.map(c => Number(c.slice(1)) + 1));
    const name = this.ctx.options().roomName || T(this.ctx)('Pomieszczenie', 'Room');
    this.created.push(id);
    this.ctx.emit({ type: 'floorplan.addRoom', payload: { id, number, name, seed: rpt(p.world) } });
    this.last = { id, number, name };
    this.hover = null;
  }
  cancel() { if (this.last) { this.last = null; return true; } return false; }

  fields(): ValueField[] {
    if (!this.last) return [];
    return [
      { id: 'name', kind: 'text', label: { pl: `Nazwa ${this.last.id}`, en: `${this.last.id} name` }, live: this.last.name },
      { id: 'number', kind: 'number', label: { pl: 'Numer', en: 'Number' }, live: String(this.last.number) },
    ];
  }
  submit(v: Record<string, string>): string | null {
    if (!this.last) return null;
    const payload: Record<string, unknown> = { room: this.last.id };
    if (v.name?.trim()) payload.name = v.name.trim();
    if (v.number !== undefined) { const n = parseNumber(v.number); if (n === null || n < 1 || !Number.isInteger(n)) return T(this.ctx)('Numer to liczba całkowita', 'The number is an integer'); payload.number = n; }
    this.ctx.emit({ type: 'floorplan.setRoom', payload });
    this.last = { ...this.last, name: (payload.name as string) ?? this.last.name, number: (payload.number as number) ?? this.last.number };
    return null;
  }

  overlay(): DItem[] {
    const h = this.hover, out: DItem[] = [];
    if (!h?.region?.closed) return out;
    const { cell: c, x0, y0, runs } = h.region;
    for (const [j, i0, i1] of runs) out.push({ k: 'path', pts: [[x0 + i0 * c, y0 + j * c], [x0 + (i1 + 1) * c, y0 + j * c], [x0 + (i1 + 1) * c, y0 + (j + 1) * c], [x0 + i0 * c, y0 + (j + 1) * c]], closed: true, style: { fill: 'rgba(30,78,140,0.16)' } });
    out.push({ k: 'text', at: h.at, text: `≈ ${fmtNum(h.region.area_m2, this.ctx.locale(), 2)} m²`, size: 12, weight: 600, color: '#1E4E8C', halo: '#fff', baseline: 'bottom' });
    return out;
  }
}
