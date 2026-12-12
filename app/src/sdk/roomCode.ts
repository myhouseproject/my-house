/** The room code people see ("R07"): a room created as R01 and renumbered to 7 shows R07 on the plan, so every
 *  drawing, sheet and title says the same (round 8: plan R07, room sheet R01, bathroom "7"). Ids that are not R-codes
 *  (imported names like "LAZ") stay as they are. */
export function roomCode(r: { id?: string; number?: number }): string | undefined {
  if (r.id && /^R\d+$/.test(r.id) && Number.isInteger(r.number) && r.number! > 0) return `R${String(r.number).padStart(2, '0')}`;
  return r.id;
}
