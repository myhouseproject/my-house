// Optional host capabilities an editor may use when the shell provides them. Not part of the frozen
// EditorProps yet – requested in INTERFACE_REQUESTS.md (R0-IR-01). Editors must degrade gracefully.
import type { EditorProps } from './types';


export interface StagedFile { path: string; sha256: string; size: number }

export interface EditorHostExtras {
  /** Store a file blob locally before save; returns the store path it will have (runtime.stageFile). */
  stageFile?(file: File): Promise<StagedFile>;
  /** Show a short message to the user (toast). */
  notify?(message: string): void;
  // explain / outputOf / transact / sourcePayload are frozen in EditorProps (R2).
}

export const hostExtras = (props: EditorProps): EditorHostExtras => props as EditorProps & EditorHostExtras;
