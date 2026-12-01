// Phone capture hook (E34-F01-S01): the phone's Capture ⊕ opens route #/capture, which renders a capture view
// provided by a plugin through the registry (the survey plugin in R1). OPTIONAL extension of the plugin `ui`
// (requested for freezing in INTERFACE_REQUESTS.md, R1 – F platform, IR-F-02):
//
//   ui: { editor, capture: { label: { pl: 'Pomiar', en: 'Measure' }, order: 10, view: () => import('./capture') } }
//
// The view gets the workspace's components of its type and writes ONLY through dispatch (same bus, same undo stack).
import type { ComponentType } from 'react';
import type { ClaimInput, ComponentId, Json, LoadedComponent, WorkspaceId } from '../core/model';
import type { ComponentTypePlugin, Localized } from './plugin';

export interface CaptureProps {
  workspace: WorkspaceId;
  /** Live components of the plugin's type in the open workspace (may be empty). */
  components: LoadedComponent[];
  locale: 'pl' | 'en';
  /** Write to one of `components` (or one created through createComponent). */
  dispatch(component: ComponentId, type: string, payload: Json, opts?: { label?: string; claim?: ClaimInput }): void;
  /** Create a component of the plugin's type (one undo step) and return its id. */
  createComponent(name: string): ComponentId;
  stageFile?(file: File): Promise<{ path: string; sha256: string; size: number }>;
  /** Leave capture (back to where the user came from). */
  done(): void;
}

export interface CaptureHook {
  label: Localized;
  /** Lower first when several types offer capture. */
  order?: number;
  view: () => Promise<{ default: ComponentType<CaptureProps> }>;
}

export const captureOf = (plugin: ComponentTypePlugin): CaptureHook | undefined =>
  (plugin.ui as ComponentTypePlugin['ui'] & { capture?: CaptureHook }).capture;
