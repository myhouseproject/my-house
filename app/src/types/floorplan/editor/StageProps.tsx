// Construction stage pickers in the floor plan's Properties (owner decision 2026-12-12: a stage is a tag on an element
// and on each wall layer, never a container). "Default (…)" keeps the kind's default (contracts/stages.ts), so a wall
// changes stage only when the user says so.
import type { SolvedOpening, SolvedWall } from '../../../kernel/api';
import { defaultElementStage, defaultLayerStage, isBuildStage } from '../../../contracts/stages';
import { stageOptions } from '../../../contracts/stageLabels';
import { Select } from '../../../sdk/ui/kit';
import type { Emitted } from '../../../sdk/ui';

type Emit = (c: Emitted) => void;
type Staged = { stage?: string; layerStages?: Record<string, string> };
const own = (x: object) => (x as Staged);

/** One wall: the core's stage and one picker per non-core layer ('<fn>:<side>' rows as the Properties list them). */
export function WallStages({ w, rows, emit, readOnly }: { w: SolvedWall; rows: { key: string; fn: string; label?: string }[]; emit: Emit; readOnly?: boolean }) {
  const s = own(w);
  return <div className="fp-stages" data-testid="fp-wall-stages">
    <Select label="Construction stage" value={isBuildStage(s.stage) ? s.stage : ''} disabled={readOnly} options={stageOptions(defaultElementStage(w.kind))}
      onChange={v => emit({ type: 'floorplan.setStage', payload: { ids: [w.id], stage: v || null } })} />
    {rows.map(r => <Select key={r.key} label={`Stage · ${r.label ?? r.key}`} value={s.layerStages?.[r.key] ?? ''} disabled={readOnly} options={stageOptions(defaultLayerStage(r.fn))}
      onChange={v => emit({ type: 'floorplan.setStage', payload: { ids: [w.id], layer: r.key, stage: v || null } })} />)}
  </div>;
}

/** One opening: a window or an external door is raw closed by default, an internal door interior. */
export function OpeningStage({ o, hostKind, emit, readOnly }: { o: SolvedOpening; hostKind?: string; emit: Emit; readOnly?: boolean }) {
  const s = own(o).stage;
  return <Select label="Construction stage" value={isBuildStage(s) ? s : ''} disabled={readOnly} options={stageOptions(defaultElementStage(o.kind, hostKind))}
    onChange={v => emit({ type: 'floorplan.setStage', payload: { ids: [o.id], stage: v || null } })} />;
}

/** Several walls / openings: one picker; "Default" resets each to the default of its own kind. */
export function SelectionStage({ items, emit, readOnly }: { items: { id: string }[]; emit: Emit; readOnly?: boolean }) {
  if (!items.length) return null;
  const vals = items.map(x => own(x).stage ?? ''), same = vals.every(v => v === vals[0]);
  const opts = [{ value: '', label: 'Default of each element' }, ...stageOptions()];
  return <Select label="Construction stage" value={same ? vals[0] : ''} placeholder={same ? undefined : '— mixed —'} disabled={readOnly}
    options={same ? opts : opts.slice(1)} onChange={v => emit({ type: 'floorplan.setStage', payload: { ids: items.map(x => x.id), stage: v || null } })} />;
}
