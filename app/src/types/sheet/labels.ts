// Design stage labels (title block, editor) – page rendering only, kept out of model.ts (boot chunk).
import type { Stage } from './model';

export const STAGE_LABEL: Record<Stage, { pl: string; en: string; block: { pl: string; en: string } }> = {
  concept: { pl: 'Koncepcja', en: 'Concept', block: { pl: 'KONCEPCJA', en: 'CONCEPT' } },
  permit: { pl: 'Projekt budowlany', en: 'Building permit design', block: { pl: 'PROJEKT BUDOWLANY', en: 'PERMIT DESIGN' } },
  construction: { pl: 'Projekt wykonawczy', en: 'Construction design', block: { pl: 'PROJEKT WYKONAWCZY', en: 'CONSTRUCTION DESIGN' } },
  survey: { pl: 'Inwentaryzacja', en: 'As-built survey', block: { pl: 'INWENTARYZACJA', en: 'AS-BUILT SURVEY' } },
};
