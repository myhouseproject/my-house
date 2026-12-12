// Workflows (owner decision 2026-12-12): entry presets, not separate data. "Land only", "Building only", "Installations
// only", "Interior only" and "One room" choose where a new workspace starts and which kinds of item New item offers
// first. Underneath the model is the same, so a room started on its own can later join a house ("Join the house").
import type { ItemGroupId } from './NewItemGallery';
import type { TemplateId } from './templates';

export const WORKFLOW_KEY = 'myhouse.workflow';
export type WorkflowId = 'house' | 'land' | 'building' | 'installations' | 'interior' | 'room';
export interface Workflow {
  id: WorkflowId;
  label: string;
  lead: string;
  /** Item groups New item shows first (the others stay one click away); empty = all, in the usual order. */
  focus: ItemGroupId[];
  /** Ready-made items created with the workspace (shell/templates.ts); none = an empty workspace. */
  template?: TemplateId;
}
export const WORKFLOWS: Workflow[] = [
  { id: 'house', label: 'Whole house', lead: 'Plot, building, installations and interiors – add items one by one.', focus: [] },
  { id: 'land', label: 'Land only', lead: 'Plot, map, terrain, surroundings and garden – no building needed.', focus: ['land'], template: 'blank-plot' },
  { id: 'building', label: 'Building only', lead: 'Walls, storeys, roof and the 3D model – start by drawing walls.', focus: ['building'], template: 'new-house' },
  { id: 'installations', label: 'Installations only', lead: 'An electrical scheme without walls – board, circuits and points; place them in rooms later.', focus: ['interior'], template: 'installations' },
  { id: 'interior', label: 'Interior only', lead: 'Design rooms on their own floors – no architectural drawings needed.', focus: ['interior'] },
  { id: 'room', label: 'One room', lead: 'Measure and finish a single room.', focus: ['interior'], template: 'one-room' },
];
export const workflowOf = (settings: Record<string, unknown> | undefined | null): Workflow | undefined =>
  WORKFLOWS.find(w => w.id === settings?.[WORKFLOW_KEY]);
