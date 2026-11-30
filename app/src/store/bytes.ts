// Small byte helpers shared by stores, bundles and the migration (browser + Node, no Buffer).

export const utf8 = (s: string) => new TextEncoder().encode(s);
export const fromUtf8 = (b: Uint8Array) => new TextDecoder().decode(b);

/** SHA-256 hex of bytes or text (WebCrypto; content addressing of store objects and blobs). */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? utf8(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  svg: 'image/svg+xml', md: 'text/markdown', txt: 'text/plain', json: 'application/json', yaml: 'application/yaml',
  dwg: 'application/acad', dxf: 'image/vnd.dxf', ifc: 'application/x-step', glb: 'model/gltf-binary', obj: 'model/obj',
};
export const mimeOf = (name: string): string | undefined => MIME[name.split('.').pop()?.toLowerCase() ?? ''];
