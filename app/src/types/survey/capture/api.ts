// Host interface of the phone Capture flow (E13-F02-S01). The shell mounts it at route `#/capture` (agent F, see
// INTERFACE_REQUESTS.md "R1 – D"): `registry.get('myhouse.survey').ui.capture()` → `{ default: CaptureFlow }`.
import type { ComponentType } from 'react';
import type { ProjectRuntime } from '../../../core/runtime';
import type { TypeRegistry } from '../../../sdk';

export interface CaptureProps {
  runtime: ProjectRuntime;
  /** Used to find components whose outputs are plan geometry (Geometry.Level) – optional; falls back to payload shape. */
  registry?: TypeRegistry;
  locale: 'pl' | 'en';
  /** Deep-link preselection: `#/capture?ws=&survey=&room=`. */
  initial?: { ws?: string; survey?: string; room?: string };
  /** Leave Capture (back to the previous route). */
  onClose?(): void;
  /** Open the Survey → Floor plan mapping dialog after committing (shell/mapping). Hidden when absent. */
  onReview?(args: { target: string; connectorId: string }): void;
  /** Where drafts are kept (default: window.localStorage). Tests pass an in-memory Storage. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Author written on readings (default: 'owner'). */
  author?: string;
}

export interface CaptureModule { default: ComponentType<CaptureProps> }
