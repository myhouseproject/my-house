// Command preparation (pure): the typed expression goes into the payload only where the catalogue has an
// `expression` slot, otherwise into the claim; the claim status comes from the inspector chips (default assumed).
import type { Status } from '../../../kernel/api';
import type { ClaimInput } from '../../../sdk';
import type { Emitted } from '../../../sdk/ui';

export const EXPR_IN_PAYLOAD = new Set(['floorplan.setWallLine', 'floorplan.setThickness', 'floorplan.setOpeningParam', 'floorplan.setLayer', 'floorplan.setOpeningFromCorner', 'floorplan.addDimension', 'floorplan.setDimension', 'floorplan.setWallEnd']);

export function prepare(raw: Emitted, status?: Status): { cmd: Emitted; claim: ClaimInput; expression?: string } {
  const payload = { ...raw.payload };
  const expression = typeof payload.expression === 'string' ? payload.expression : undefined;
  if (!EXPR_IN_PAYLOAD.has(raw.type)) delete payload.expression;
  return { cmd: { ...raw, payload }, claim: { status: status ?? 'assumed', ...(expression ? { expression } : {}) }, expression };
}
