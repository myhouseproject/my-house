// The stage slicer in the top bar (construction stages, 2026-12-12): "show up to raw closed" or "only developer state".
// Navigation stays by item; every view and quantity list of the workspace respects the choice (sdk/stageFilter.ts).
import { useEffect } from 'react';
import { BUILD_STAGES } from '../../contracts/stages';
import { STAGE_HINT, STAGE_LABEL } from '../../contracts/stageLabels';
import { setStageFilter, setStageScope, useStageFilter } from '../../sdk/stageFilter';

export function StageSlicer({ ws }: { ws: string | null }) {
  useEffect(() => { setStageScope(ws); }, [ws]);
  const f = useStageFilter();
  if (!ws) return null;
  const value = f ? `${f.mode}:${f.stage}` : '';
  return <label className="sh-stageslicer" data-testid="stage-slicer" title={f ? STAGE_HINT[f.stage] : 'Show the building up to a construction stage, or one stage only'}>
    <span className="ds-sr">Construction stage</span>
    <select value={value} className={f ? 'is-on' : undefined} onChange={e => {
      const [mode, stage] = e.target.value.split(':') as ['upTo' | 'only', (typeof BUILD_STAGES)[number]];
      setStageFilter(e.target.value ? { mode, stage } : null);
    }}>
      <option value="">All stages</option>
      <optgroup label="Show up to">
        {BUILD_STAGES.map(s => <option key={s} value={`upTo:${s}`}>Up to {STAGE_LABEL[s].en}</option>)}
      </optgroup>
      <optgroup label="Only">
        {BUILD_STAGES.map(s => <option key={s} value={`only:${s}`}>Only {STAGE_LABEL[s].en}</option>)}
      </optgroup>
    </select>
  </label>;
}
