// Survey → Floor plan mapping dialog (agent D). The shell (agent F) mounts `MappingDialog` – see
// docs/dev/INTERFACE_REQUESTS.md "R1 – D survey-underlay" for the route and the mount point.
export { MappingDialog, type MappingDialogProps } from './MappingDialog';
export { autoMatch, buildCommands, indexPlan, mappingOf, parseSpecs, type MappingRow, type MappingTarget, type Rule } from './match';
export { SlotMappingDialog } from './slot';
