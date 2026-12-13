// The stage slicer in the 3D view: the stage of a scene item – its own (Scene3D@1.5 node `stage`), else the default of
// its kind; finishes and furniture are interior, services developer state, the site land, annotations of no stage.
import { defaultElementStage, isBuildStage, type BuildStage } from '../../../contracts/stages';
import type { SceneItem } from '../scene/adapter';

export function sceneItemStage(i: Pick<SceneItem, 'stage' | 'category' | 'kind'>): BuildStage | null {
  if (isBuildStage(i.stage)) return i.stage;
  switch (i.category) {
    case 'finishes': case 'furniture': return 'interior';
    case 'services': return 'developer';
    case 'site': return 'land';
    case 'annotation': return null;
    default: return defaultElementStage(i.kind ?? (i.category === 'roof' ? 'roof' : i.category === 'openings' ? 'window' : 'wall'));
  }
}
