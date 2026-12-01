// Messages between the Documents editor and its pdf.js worker.
export type DocReq =
  | { id: number; type: 'inventory'; bytes: ArrayBuffer }
  | { id: number; type: 'render'; key: string; url: string; page: number; width: number };
export type DocRes =
  | { id: number; ok: true; pages?: { sizePt: [number, number]; vector?: boolean }[]; count?: number; blob?: Blob }
  | { id: number; ok: false; error: string };
