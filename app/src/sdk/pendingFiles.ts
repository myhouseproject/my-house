// Files handed to a part before its editor opens (acceptance-5 A): the Home card "I have a plan" opens a file chooser,
// creates the project and hands the chosen file to its Documents part, which uploads it and uses it as the PDF
// underlay. In memory only; taken once.
export interface PendingFiles { files: File[]; use?: 'underlay' }
const pending = new Map<string, PendingFiles>();

export function handFiles(componentId: string, p: PendingFiles): void { pending.set(componentId, p); }
export function takeFiles(componentId: string): PendingFiles | undefined { const p = pending.get(componentId); pending.delete(componentId); return p; }
