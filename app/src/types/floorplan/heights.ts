// Room clear heights (owner feedback R2): the level default (Kondygnacja: wysokość w świetle) and per-room overrides
// (claim stacks – measured beats project) as first-class values. Pure helpers shared by compute (the per-field
// "why" published on Geometry.Level / RoomSet rooms), the editor (Wysokości view, Δ badges, one-click accept) and
// tests. No UI imports here – compute runs headless.
import type { Param } from '../../sdk';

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
