// Messages between the underlay view (main thread) and the render worker.
export type Kind = 'pdf' | 'image';
interface Base { id: number; key: string; url: string; kind: Kind; page: number }
export type Req =
  | (Base & { type: 'open' })
  | (Base & { type: 'tile'; z: number; tx: number; ty: number })
  | (Base & { type: 'vectors' })
  | { type: 'close'; id: number; key: string };
export type Res =
  | { id: number; ok: true; size?: [number, number]; pages?: number; blob?: Blob; endpoints?: Float32Array; segments?: Float32Array; truncated?: boolean }
  | { id: number; ok: false; error: string };
