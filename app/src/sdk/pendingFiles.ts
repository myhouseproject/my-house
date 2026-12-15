// Files handed to a part before or after its editor opens (acceptance-5 A, #840): the Home card "I have a plan"
// creates the project with its Documents item and opens a file chooser in the same click; the chosen file is handed
// to the Documents part, which uploads it and uses it as the PDF underlay. In memory only; taken once.
export interface PendingFiles { files: File[]; use?: 'underlay' }
const pending = new Map<string, PendingFiles>();
const waiting = new Map<string, (p: PendingFiles) => void>();

/** Hand files to a part: an open editor that waits for them (onFiles) takes them now, otherwise they wait for it. */
export function handFiles(componentId: string, p: PendingFiles): void {
  const cb = waiting.get(componentId);
  if (cb) cb(p); else pending.set(componentId, p);
}
export function takeFiles(componentId: string): PendingFiles | undefined { const p = pending.get(componentId); pending.delete(componentId); return p; }
/** An open editor takes files handed to it later (the file chooser closes after the editor opened). Returns the unsubscribe. */
export function onFiles(componentId: string, cb: (p: PendingFiles) => void): () => void {
  waiting.set(componentId, cb);
  return () => { if (waiting.get(componentId) === cb) waiting.delete(componentId); };
}
