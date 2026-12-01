// "Źródła danych" – mount point for the shell (agent F): route #/sources → <SourcesPage />, and <SourcePicker />
// for "Nowy składnik → ze źródła". Importing this module installs the external sources service.
import './install';
export { SourcesPage, SourcePicker } from './SourcesPage';
export { sourceManager } from './install';
export { sourceBindings, registerSourceBinding, type SourceBinding } from '../../external';
