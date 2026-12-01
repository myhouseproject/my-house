// Workflow UI (Przepływy pracy) – mount points for the shell (see docs/dev/INTERFACE_REQUESTS.md "R2 – H workflows"):
//  - NewWorkspaceFlowDialog / WorkflowPicker: "Nowy obszar roboczy → wybierz przepływ pracy" (default: Bez przepływu);
//  - WorkflowView: above the components list on the workspace page (task lane, statuses, next step, create-for-task);
//  - TaskPanel: task details (also rendered by WorkflowView); useTaskAssignItems: ⋯ row menu "Przypisz do zadania";
//  - WorkflowCanvasOverlay / canvasTaskGroups: task groups on the connections canvas.
export { WorkflowPicker, WorkflowPickerDialog, NewWorkspaceFlowDialog, FlowPreview, readWorkflowFile } from './WorkflowPicker';
export { WorkflowView, WorkflowCanvasOverlay, canvasTaskGroups, type TaskSelection, type WorkflowViewProps, type CanvasTaskGroup } from './WorkflowView';
export { TaskPanel, useTaskAssignItems, type TaskPanelProps } from './TaskPanel';
export { useWorkflows, workflowRunner, createWorkspaceWithFlow, componentsOfTask, setComponentDrag, readComponentDrag, DRAG_MIME, COPY, tr } from './useWorkflows';
