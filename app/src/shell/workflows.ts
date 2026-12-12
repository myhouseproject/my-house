// Workflows (owner decision 2026-12-12): entry presets, not separate data. "Land only", "Building only", "Installations
// only", "Interior only" and "One room" choose where a new workspace starts and which kinds of item New item offers
// first. Underneath the model is the same, so a room started on its own can later join a house ("Join the house").
import type { ItemGroupId } from './NewItemGallery';
import type { TemplateId } from './templates';

export const WORKFLOW_KEY = 'myhouse.workflow';
export type WorkflowId = 'house' | 'land' | 'building' | 'installations' | 'interior' | 'room';
export interface Workflow {
  /** Its label and lead are keyed in the i18n catalog: `nws.flow.<id>` and `nws.flow.<id>.lead` (shell/i18n/shell.ts). */
  id: WorkflowId;
  /** Item groups New item shows first (the others stay one click away); empty = all, in the usual order. */
  focus: ItemGroupId[];
  /** Ready-made items created with the workspace (shell/templates.ts); none = an empty workspace. */
  template?: TemplateId;
}
export const WORKFLOWS: Workflow[] = [
  { id: 'house', focus: [] },
  { id: 'land', focus: ['land'], template: 'blank-plot' },
  { id: 'building', focus: ['building'], template: 'new-house' },
  { id: 'installations', focus: ['interior'], template: 'installations' },
  { id: 'interior', focus: ['interior'] },
  { id: 'room', focus: ['interior'], template: 'one-room' },
];
export const workflowOf = (settings: Record<string, unknown> | undefined | null): Workflow | undefined =>
  WORKFLOWS.find(w => w.id === settings?.[WORKFLOW_KEY]);
