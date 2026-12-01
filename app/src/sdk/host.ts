// Optional host capabilities an editor may use when the shell provides them. Not part of the frozen
// EditorProps yet – requested in INTERFACE_REQUESTS.md (R0-IR-01). Editors must degrade gracefully.
import type { EditorProps } from './types';


export interface StagedFile { path: string; sha256: string; size: number }

export interface EditorHostExtras {
  /** Store a file blob locally before save; returns the store path it will have (runtime.stageFile). */
  stageFile?(file: File): Promise<StagedFile>;
  /** Show a short message to the user (toast). */
  notify?(message: string): void;
  /** R2 E06-F02-S10: open "Why is this value what it is?" for an element (URN, optionally 'R07.S2.netArea_m2'). */
  explain?(urn: string, field?: string): void;
  /** R1 D-05: read-only output of another component (e.g. the plan that consumes this survey). */
  outputOf?(component: string, port: string): unknown;
}

export const hostExtras = (props: EditorProps): EditorHostExtras => props as EditorProps & EditorHostExtras;
