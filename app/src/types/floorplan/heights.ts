// Room clear heights (owner feedback R2): the level default (Kondygnacja: wysokość w świetle) and per-room overrides
// (claim stacks – measured beats project) as first-class values. Pure helpers shared by compute (the per-field
// "why" published on Geometry.Level / RoomSet rooms), the editor (Wysokości view, Δ badges, one-click accept) and
// tests. No UI imports here – compute runs headless.
import type { PlanSolution } from '../../kernel/api';
import type { Param, ResolvedInputs } from '../../sdk';

export interface HeightReading {
  room: string; value: number; status: string; key: string; label: string; connectorId: string;
  /** Component part of the bind reference – the same rule as plan-model.readingsOf (spec.id or connector id). */
  component: string;
  expression?: string;
}

/** Survey readings that target a room's clear height: `target: { element: 'R01', quantity: 'height' }` (D's survey;
 *  older readings: `room` + a label containing "wysok"/"height"). */
export function heightReadings(inputs: ResolvedInputs | undefined): HeightReading[] {
  const out: HeightReading[] = [];
  for (const list of Object.values(inputs ?? {})) for (const { connectorId, payload } of list) {
    const m = payload as { readings?: unknown; spec?: { id?: string } } | undefined;
    if (!Array.isArray(m?.readings)) continue;
    const component = m!.spec?.id ?? connectorId.replace(/^c-measurements-/, '');
    for (const r of m!.readings as Record<string, unknown>[]) {
      if (typeof r.value_mm !== 'number' || !Number.isFinite(r.value_mm) || typeof r.key !== 'string') continue;
      const t = r.target as { element?: string; quantity?: string } | undefined;
      const room = t?.quantity === 'height' ? t.element : (typeof r.room === 'string' && !t && /wysok|height/i.test(String(r.label ?? '')) ? r.room : undefined);
      if (!room) continue;
      out.push({
        room: room.split('#').pop()!, value: r.value_mm, status: String(r.status ?? 'measured'), key: r.key, label: String(r.label ?? r.key),
        connectorId, component, ...(typeof r.expression === 'string' ? { expression: r.expression } : {}),
      });
    }
  }
  return out;
}

/** Bound-claim source id for a reading (R1-A5; same as the mapping dialog / R07 replay: 'bind:<survey>:measurements/<key>'). */
export const bindSource = (r: Pick<HeightReading, 'component' | 'key'>) => `bind:${r.component}:measurements/${r.key}`;

export interface RoomHeight {
  room: string; value: number; status: string;
  /** The room has its own value (claim stack) – otherwise it inherits the level default. */
  override: boolean; levelDefault: number;
  reading?: HeightReading;
  /** reading − effective value, when beyond the tolerance. */
  delta?: number;
  /** The effective value is already bound to the reading. */
  bound?: boolean;
}

export function roomHeights(sol: PlanSolution, readings: HeightReading[], params?: Map<string, Record<string, Param>> | ((room: string) => Param | undefined), tolerance = 5): RoomHeight[] {
  const def = sol.level.ceiling.v;
  const pOf = (id: string) => (typeof params === 'function' ? params(id) : params?.get(id)?.clearHeight);
  return sol.rooms.map(r => {
    const p = pOf(r.id);
    const override = !!p || !!r.clearHeight.from?.some(f => String(f).startsWith(`rooms/${r.id}/`));
    const reading = readings.find(x => x.room === r.id);
    const delta = reading ? Math.round((reading.value - r.clearHeight.v) * 10) / 10 : undefined;
    const top = p ? effectiveClaim(p) : undefined;
    const bound = !!reading && top?.source_id === bindSource(reading);
    return {
      room: r.id, value: r.clearHeight.v, status: r.clearHeight.status, override, levelDefault: def,
      ...(reading ? { reading } : {}), ...(delta !== undefined && Math.abs(delta) > tolerance ? { delta } : {}), ...(bound ? { bound } : {}),
    };
  });
}

export const effectiveClaim = (p: Param) => [...p.claims].reverse().find(c => c.value === p.value && c.status === p.status) ?? p.claims[p.claims.length - 1];

const STATUS_PL: Record<string, [string, string]> = {
  measured: ['zmierzona', 'measured'], project: ['z projektu', 'design'], assumed: ['założona', 'assumed'], ordered: ['z zamówienia', 'ordered'], derived: ['wyliczona', 'derived'],
};

/** "Why" text of a room's clear height: level default vs room override vs measurement. */
export function heightWhy(roomParam: Param | undefined, levelDefault: number, effective: number, locale: 'pl' | 'en' = 'pl'): { derivation: string; source?: string } {
  const pl = locale === 'pl';
  if (!roomParam) return { derivation: pl ? `domyślna wysokość w świetle kondygnacji: ${levelDefault} mm (pomieszczenie nie ma własnej wartości)` : `level default clear height: ${levelDefault} mm (no room override)`, source: 'level/ceiling' };
  const top = effectiveClaim(roomParam);
  const st = (STATUS_PL[roomParam.status] ?? [roomParam.status, roomParam.status])[pl ? 0 : 1];
  const meas = top?.source_id?.startsWith('bind:') ? (pl ? `, z pomiaru ${top.source_id.slice(5)}` : `, from reading ${top.source_id.slice(5)}`) : '';
  const others = roomParam.claims.filter(c => c !== top).map(c => `${c.value} (${c.status})`).join(', ');
  const derivation = pl
    ? `pomieszczenie: ${effective} mm (${st}${top?.expression ? `, „${top.expression}”` : ''}${meas}) – nadpisuje domyślną kondygnacji ${levelDefault} mm${others ? `; inne twierdzenia: ${others}` : ''}`
    : `room: ${effective} mm (${st}${top?.expression ? `, "${top.expression}"` : ''}${meas}) – overrides the level default ${levelDefault} mm${others ? `; other claims: ${others}` : ''}`;
  return { derivation, ...(top?.source_id ? { source: top.source_id } : {}) };
}
